import { NextRequest, NextResponse } from "next/server";
import { getSessionUserFromRequest } from "@/lib/admin-auth";
import { createFolder, deleteFolder } from "@/lib/storage";

export async function POST(req: NextRequest) {
  const user = await getSessionUserFromRequest(req);
  if (!user) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  try {
    const body = (await req.json()) as { name?: string; parentId?: string | null };
    if (!body.name || !body.name.trim()) {
      return NextResponse.json(
        { error: "validation_error", message: "กรุณาระบุชื่อโฟลเดอร์" },
        { status: 400 }
      );
    }
    const folder = createFolder(body.name, body.parentId ?? null);
    return NextResponse.json({ ok: true, folder }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: "bad_request", message: err instanceof Error ? err.message : "สร้างโฟลเดอร์ไม่สำเร็จ" },
      { status: 400 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  const user = await getSessionUserFromRequest(req);
  if (!user) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const id = req.nextUrl.searchParams.get("id");
  if (!id) {
    return NextResponse.json({ error: "missing_id" }, { status: 400 });
  }
  const deleted = deleteFolder(id);
  if (!deleted) {
    return NextResponse.json({ error: "not_found" }, { status: 404 });
  }
  return NextResponse.json({ ok: true });
}
