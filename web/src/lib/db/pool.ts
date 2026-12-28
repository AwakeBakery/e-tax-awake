import { Pool } from "pg";

declare global {
  // eslint-disable-next-line no-var
  var __awakeEtaxAuthPool: Pool | undefined;
}

export function getReadOnlyPool(): Pool {
  if (!global.__awakeEtaxAuthPool) {
    const connectionString =
      process.env.AWAKE_DATABASE_URL?.trim() ||
      process.env.DATABASE_URL?.trim();

    if (!connectionString) {
      throw new Error("AWAKE_DATABASE_URL (or DATABASE_URL) is not configured.");
    }

    global.__awakeEtaxAuthPool = new Pool({
      connectionString,
      max: 4,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 5_000,
    });
  }
  return global.__awakeEtaxAuthPool;
}
