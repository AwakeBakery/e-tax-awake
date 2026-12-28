import { NextRequest, NextResponse } from "next/server";
import { getSessionUserFromRequest } from "@/lib/admin-auth";
import { readCatalog } from "@/lib/storage";

function csvEscape(val: unknown): string {
  const s = val === null || val === undefined ? "" : String(val);
  if (/[",\n\r]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export async function GET(req: NextRequest) {
  const user = await getSessionUserFromRequest(req);
  if (!user) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const folderId = req.nextUrl.searchParams.get("folderId");
  const catalog = readCatalog();
  const files = catalog.files.filter(
    (f) => !f.isTrashed && (!folderId || f.folderId === folderId)
  );

  const header = [
    "ลำดับ",
    "เดือนภาษี",
    "วันที่เอกสาร",
    "ผู้ขาย / บริษัท",
    "เลขประจำตัวผู้เสียภาษี",
    "เลขที่ใบกำกับภาษี",
    "ยอดก่อน VAT",
    "VAT 7%",
    "ยอดรวมสุทธิ",
    "ชื่อไฟล์",
    "สถานะ",
    "ลิงก์ Google Drive",
  ];

  const rows = files.map((f, idx) => [
    idx + 1,
    f.tax.monthKey,
    f.tax.docDate,
    f.tax.vendorName,
    f.tax.taxId,
    f.tax.invoiceNo,
    f.tax.subtotal ?? "",
    f.tax.vatAmount ?? "",
    f.tax.totalAmount ?? "",
    f.name,
    f.tax.status,
    f.tax.driveWebViewLink ?? "",
  ]);

  const csv =
    "\uFEFF" +
    [header, ...rows].map((row) => row.map(csvEscape).join(",")).join("\r\n");

  const folderName = folderId
    ? catalog.folders.find((fl) => fl.id === folderId)?.name || "month"
    : "all";

  return new NextResponse(csv, {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="etax-awake-${folderName}.csv"`,
    },
  });
}
