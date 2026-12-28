import {
  createHmac,
  scrypt as scryptCallback,
  timingSafeEqual,
} from "node:crypto";
import { promisify } from "node:util";
import { cookies } from "next/headers";
import type { NextRequest } from "next/server";
import { getReadOnlyPool } from "@/lib/db/pool";

const scryptAsync = promisify(scryptCallback) as (
  password: string,
  salt: string,
  keylen: number
) => Promise<Buffer>;

export const PIN_LENGTH = 6;
export const SESSION_COOKIE_NAME = "awake_etax_session";
export const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7; // 7 days

export type AdminRole = "root" | "owner";

export interface AdminUser {
  id: string;
  name: string;
  role: AdminRole;
  version: number;
}

const loginAttempts = new Map<string, { count: number; resetAt: number }>();
const MAX_ATTEMPTS = 8;
const WINDOW_MS = 10 * 60 * 1000;

export function checkLoginRateLimit(ip: string): {
  allowed: boolean;
  retryAfterSeconds?: number;
} {
  const now = Date.now();
  const entry = loginAttempts.get(ip);
  if (!entry || entry.resetAt <= now) {
    return { allowed: true };
  }
  if (entry.count >= MAX_ATTEMPTS) {
    return {
      allowed: false,
      retryAfterSeconds: Math.ceil((entry.resetAt - now) / 1000),
    };
  }
  return { allowed: true };
}

export function recordFailedLogin(ip: string): void {
  const now = Date.now();
  const entry = loginAttempts.get(ip);
  if (!entry || entry.resetAt <= now) {
    loginAttempts.set(ip, { count: 1, resetAt: now + WINDOW_MS });
  } else {
    entry.count += 1;
  }
}

export function clearFailedLogins(ip: string): void {
  loginAttempts.delete(ip);
}

export function normalizePin(value: string): string {
  return value.replace(/[๐-๙]/g, (digit) =>
    String(digit.charCodeAt(0) - 0x0e50)
  );
}

export function parsePin(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const digits = normalizePin(value.trim());
  return digits.length === PIN_LENGTH && /^\d+$/.test(digits) ? digits : null;
}

function getSessionSecret(): string {
  const secret =
    process.env.AWAKE_SESSION_KEY?.trim() ||
    process.env.SESSION_SECRET?.trim() ||
    process.env.ETAX_API_KEY?.trim();
  if (!secret) {
    if (process.env.NODE_ENV === "production") {
      throw new Error(
        "SESSION_SECRET or AWAKE_SESSION_KEY must be configured in production."
      );
    }
    return "awake-etax-local-dev-session-secret";
  }
  return secret;
}

function signPayload(payload: string): string {
  return createHmac("sha256", getSessionSecret()).update(payload).digest("hex");
}

function isAdminRole(role: unknown): role is AdminRole {
  return role === "root" || role === "owner";
}

function isLocalDevMockMode(): boolean {
  return (
    process.env.NODE_ENV !== "production" &&
    !process.env.AWAKE_DATABASE_URL?.trim() &&
    !process.env.DATABASE_URL?.trim()
  );
}

/**
 * Verifies a 6-digit PIN against awake-webapp's PostgreSQL `accounts` & `account_settings`
 * tables using the exact same scrypt(pin, salt, 32) contract.
 */
export async function verifyAdminPin(
  rawPin: string
): Promise<
  | { ok: true; user: AdminUser }
  | {
      ok: false;
      code: "invalid_pin" | "forbidden_role" | "db_error";
      message: string;
    }
> {
  const pin = parsePin(rawPin);
  if (!pin) {
    return {
      ok: false,
      code: "invalid_pin",
      message: "กรุณากรอกรหัส PIN ตัวเลข 6 หลัก",
    };
  }

  if (isLocalDevMockMode()) {
    const devPin = process.env.DEV_MOCK_PIN?.trim() || "123456";
    if (pin !== devPin) {
      return {
        ok: false,
        code: "invalid_pin",
        message: "รหัส PIN ไม่ถูกต้อง (Dev mode default: 123456)",
      };
    }
    return {
      ok: true,
      user: { id: "dev-owner", name: "AWAKE Owner (Dev)", role: "owner", version: 1 },
    };
  }

  const pool = getReadOnlyPool();
  const client = await pool.connect();

  try {
    await client.query("BEGIN TRANSACTION READ ONLY");
    await client.query("SET LOCAL statement_timeout = '5000'");

    const settingsRes = await client.query<{ salt: string }>(
      "SELECT salt FROM account_settings WHERE id = 1 LIMIT 1"
    );
    const salt = settingsRes.rows[0]?.salt;
    if (!salt) {
      await client.query("COMMIT");
      return {
        ok: false,
        code: "db_error",
        message: "ไม่พบข้อมูลการตั้งค่าบัญชีในระบบ",
      };
    }

    const derived = await scryptAsync(pin, salt, 32);
    const hash = derived.toString("hex");

    const accountRes = await client.query<{
      id: string;
      name: string;
      role: string;
      version: number;
    }>(
      "SELECT id, name, role, version FROM accounts WHERE pin_hash = $1 LIMIT 1",
      [hash]
    );
    await client.query("COMMIT");

    const account = accountRes.rows[0];
    if (!account) {
      return {
        ok: false,
        code: "invalid_pin",
        message: "รหัส PIN ไม่ถูกต้อง กรุณาลองใหม่อีกครั้ง",
      };
    }

    if (!isAdminRole(account.role)) {
      return {
        ok: false,
        code: "forbidden_role",
        message: "บัญชีนี้ไม่มีสิทธิ์ใช้งาน (รองรับเฉพาะ Root และ Owner)",
      };
    }

    return {
      ok: true,
      user: {
        id: account.id,
        name: account.name,
        role: account.role,
        version: Number(account.version),
      },
    };
  } catch (err) {
    try {
      await client.query("ROLLBACK");
    } catch {
      // ignore rollback error
    }
    console.error("PIN verification failed:", err);
    return {
      ok: false,
      code: "db_error",
      message: "ไม่สามารถตรวจสอบรหัสผ่านกับฐานข้อมูลได้",
    };
  } finally {
    client.release();
  }
}

export function createSessionToken(user: AdminUser): string {
  const expires = Date.now() + SESSION_TTL_SECONDS * 1000;
  const payload = Buffer.from(
    JSON.stringify({
      id: user.id,
      version: user.version,
      exp: expires,
    }),
    "utf8"
  ).toString("base64url");
  const sig = signPayload(payload);
  return `${payload}.${sig}`;
}

export async function verifySessionToken(
  token: string | undefined
): Promise<AdminUser | null> {
  if (!token) return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;

  const [payloadB64, signature] = parts;
  if (!payloadB64 || !/^[a-f0-9]{64}$/.test(signature)) return null;

  const expected = signPayload(payloadB64);
  if (
    !timingSafeEqual(
      Buffer.from(signature, "hex"),
      Buffer.from(expected, "hex")
    )
  ) {
    return null;
  }

  let parsed: { id?: string; version?: number; exp?: number };
  try {
    parsed = JSON.parse(Buffer.from(payloadB64, "base64url").toString("utf8"));
  } catch {
    return null;
  }

  if (
    !parsed.id ||
    typeof parsed.version !== "number" ||
    typeof parsed.exp !== "number" ||
    parsed.exp <= Date.now()
  ) {
    return null;
  }

  if (isLocalDevMockMode() && parsed.id === "dev-owner") {
    return { id: "dev-owner", name: "AWAKE Owner (Dev)", role: "owner", version: 1 };
  }

  const pool = getReadOnlyPool();
  const client = await pool.connect();
  try {
    await client.query("BEGIN TRANSACTION READ ONLY");
    await client.query("SET LOCAL statement_timeout = '5000'");
    const res = await client.query<{
      id: string;
      name: string;
      role: string;
      version: number;
    }>(
      "SELECT id, name, role, version FROM accounts WHERE id = $1 AND version = $2 LIMIT 1",
      [parsed.id, parsed.version]
    );
    await client.query("COMMIT");

    const account = res.rows[0];
    if (!account || !isAdminRole(account.role)) return null;

    return {
      id: account.id,
      name: account.name,
      role: account.role,
      version: Number(account.version),
    };
  } catch {
    try {
      await client.query("ROLLBACK");
    } catch {
      // ignore
    }
    return null;
  } finally {
    client.release();
  }
}

export async function getSessionUserFromRequest(
  req: NextRequest
): Promise<AdminUser | null> {
  const token = req.cookies.get(SESSION_COOKIE_NAME)?.value;
  return verifySessionToken(token);
}

export async function getSessionUserFromCookies(): Promise<AdminUser | null> {
  const jar = await cookies();
  return verifySessionToken(jar.get(SESSION_COOKIE_NAME)?.value);
}

export async function setSessionCookie(user: AdminUser): Promise<void> {
  const token = createSessionToken(user);
  const jar = await cookies();
  jar.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_TTL_SECONDS,
  });
}

export async function clearSessionCookie(): Promise<void> {
  const jar = await cookies();
  jar.delete(SESSION_COOKIE_NAME);
}

export function getClientIp(req: NextRequest): string {
  const forwarded = req.headers.get("x-forwarded-for");
  if (forwarded) {
    return forwarded.split(",")[0].trim();
  }
  return req.headers.get("x-real-ip") || "unknown";
}
