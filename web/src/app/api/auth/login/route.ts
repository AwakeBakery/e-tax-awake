import { NextRequest, NextResponse } from "next/server";
import {
  checkLoginRateLimit,
  clearFailedLogins,
  getClientIp,
  recordFailedLogin,
  setSessionCookie,
  verifyAdminPin,
} from "@/lib/admin-auth";

export async function POST(req: NextRequest) {
  const ip = getClientIp(req);
  const rate = checkLoginRateLimit(ip);
  if (!rate.allowed) {
    return NextResponse.json(
      {
        error: "rate_limited",
        message: `ลองผิดหลายครั้งเกินไป กรุณารอ ${rate.retryAfterSeconds} วินาที`,
      },
      { status: 429 }
    );
  }

  let body: { pin?: unknown };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json(
      { error: "invalid_json", message: "รูปแบบคำขอไม่ถูกต้อง" },
      { status: 400 }
    );
  }

  const result = await verifyAdminPin(String(body.pin ?? ""));
  if (!result.ok) {
    recordFailedLogin(ip);
    const status =
      result.code === "forbidden_role"
        ? 403
        : result.code === "db_error"
          ? 500
          : 401;
    return NextResponse.json(
      { error: result.code, message: result.message },
      { status }
    );
  }

  clearFailedLogins(ip);
  await setSessionCookie(result.user);

  return NextResponse.json({
    ok: true,
    user: result.user,
  });
}
