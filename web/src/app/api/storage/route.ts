import { NextRequest, NextResponse } from "next/server";
import { getSessionUserFromRequest } from "@/lib/admin-auth";
import { getStorageStats, readCatalog } from "@/lib/storage";

export async function GET(req: NextRequest) {
  const user = await getSessionUserFromRequest(req);
  if (!user) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const catalog = readCatalog();
  const stats = getStorageStats(catalog);

  // Sort folders newest month first
  const folders = [...catalog.folders].sort((a, b) =>
    b.name.localeCompare(a.name, "en", { numeric: true })
  );

  // Sort files newest first
  const files = [...catalog.files].sort(
    (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
  );

  return NextResponse.json({
    user,
    folders,
    files,
    stats,
  });
}
