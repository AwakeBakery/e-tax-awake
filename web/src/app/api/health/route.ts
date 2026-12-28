import { NextResponse } from "next/server";

export async function GET() {
  return NextResponse.json({
    status: "ok",
    service: "etax-awake-web",
    timestamp: new Date().toISOString(),
  });
}
