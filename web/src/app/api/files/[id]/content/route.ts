import { NextRequest, NextResponse } from "next/server";
import { getSessionUserFromRequest } from "@/lib/admin-auth";
import { readBlob, readCatalog } from "@/lib/storage";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const user = await getSessionUserFromRequest(req);
  if (!user) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const { id } = await context.params;
  const catalog = readCatalog();
  const file = catalog.files.find((f) => f.id === id);
  if (!file) {
    return NextResponse.json({ error: "not_found" }, { status: 404 });
  }

  const buffer = readBlob(file.blobFileName);
  if (!buffer) {
    return NextResponse.json({ error: "blob_missing" }, { status: 404 });
  }

  const download = req.nextUrl.searchParams.get("download") === "1";
  const encodedName = encodeURIComponent(file.name);

  return new NextResponse(new Uint8Array(buffer), {
    status: 200,
    headers: {
      "Content-Type": file.mimeType || "application/pdf",
      "Content-Disposition": `${download ? "attachment" : "inline"}; filename*=UTF-8''${encodedName}`,
      "Content-Length": String(buffer.length),
      "Cache-Control": "private, max-age=3600",
    },
  });
}
