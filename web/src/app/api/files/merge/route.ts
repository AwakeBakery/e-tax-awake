import { NextRequest, NextResponse } from "next/server";
import { PDFDocument } from "pdf-lib";
import { getSessionUserFromRequest } from "@/lib/admin-auth";
import { readBlob, readCatalog } from "@/lib/storage";

export async function POST(req: NextRequest) {
  const user = await getSessionUserFromRequest(req);
  if (!user) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  let body: { fileIds?: unknown };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "invalid_json" }, { status: 400 });
  }

  const fileIds = Array.isArray(body.fileIds)
    ? body.fileIds.filter((id): id is string => typeof id === "string" && id.trim().length > 0)
    : [];

  if (fileIds.length === 0) {
    return NextResponse.json(
      { error: "no_files", message: "กรุณาเลือกไฟล์อย่างน้อย 1 ไฟล์" },
      { status: 400 }
    );
  }

  if (fileIds.length > 50) {
    return NextResponse.json(
      { error: "too_many_files", message: "รวมไฟล์ได้สูงสุดครั้งละ 50 ใบ" },
      { status: 400 }
    );
  }

  const catalog = readCatalog();
  const merged = await PDFDocument.create();
  let mergedCount = 0;
  const skipped: string[] = [];

  for (const id of fileIds) {
    const file = catalog.files.find((f) => f.id === id);
    if (!file || !file.blobFileName) {
      skipped.push(id);
      continue;
    }
    const buf = readBlob(file.blobFileName);
    if (!buf) {
      skipped.push(file.name);
      continue;
    }
    try {
      const srcDoc = await PDFDocument.load(buf, { ignoreEncryption: true });
      const pages = await merged.copyPages(srcDoc, srcDoc.getPageIndices());
      for (const page of pages) {
        merged.addPage(page);
      }
      mergedCount += 1;
    } catch {
      skipped.push(file.name);
    }
  }

  if (mergedCount === 0) {
    return NextResponse.json(
      {
        error: "merge_failed",
        message: "ไม่สามารถรวมไฟล์ที่เลือกได้ (อาจติดรหัสผ่านหรือไฟล์ไม่สมบูรณ์)",
        skipped,
      },
      { status: 422 }
    );
  }

  const pdfBytes = await merged.save();
  const download = req.nextUrl.searchParams.get("download") === "1";

  return new NextResponse(new Uint8Array(pdfBytes), {
    status: 200,
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `${download ? "attachment" : "inline"}; filename="etax-batch-${mergedCount}-files.pdf"`,
      "Content-Length": String(pdfBytes.length),
      "X-Merged-Count": String(mergedCount),
      "X-Skipped-Count": String(skipped.length),
      "Cache-Control": "no-store",
    },
  });
}
