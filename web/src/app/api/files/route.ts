import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { getSessionUserFromRequest } from "@/lib/admin-auth";
import {
  FileRecord,
  findOrCreateMonthFolder,
  readCatalog,
  sanitizeExtension,
  saveBlob,
  writeCatalog,
} from "@/lib/storage";

export async function POST(req: NextRequest) {
  const user = await getSessionUserFromRequest(req);
  if (!user) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  try {
    const formData = await req.formData();
    const uploaded = formData.get("file");
    if (!(uploaded instanceof File)) {
      return NextResponse.json(
        { error: "missing_file", message: "กรุณาเลือกไฟล์ที่ต้องการอัปโหลด" },
        { status: 400 }
      );
    }

    const arrayBuffer = await uploaded.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);
    if (buffer.length === 0) {
      return NextResponse.json(
        { error: "empty_file", message: "ไฟล์ว่างเปล่า" },
        { status: 400 }
      );
    }

    const folderIdRaw = String(formData.get("folderId") || "").trim();
    const vendorName = String(formData.get("vendorName") || "").trim();
    const taxId = String(formData.get("taxId") || "").trim();
    const invoiceNo = String(formData.get("invoiceNo") || "").trim();
    const docDate =
      String(formData.get("docDate") || "").trim() ||
      new Date().toISOString().slice(0, 10);
    const description = String(formData.get("description") || "").trim();
    const subtotalRaw = String(formData.get("subtotal") || "").trim();
    const vatRaw = String(formData.get("vatAmount") || "").trim();
    const totalRaw = String(formData.get("totalAmount") || "").trim();

    const monthKey = /^\d{4}-\d{2}/.test(docDate)
      ? docDate.slice(0, 7)
      : new Date().toISOString().slice(0, 7);

    const catalog = readCatalog();
    let targetFolderId: string | null = folderIdRaw || null;
    if (!targetFolderId) {
      const monthFolder = findOrCreateMonthFolder(catalog, monthKey);
      targetFolderId = monthFolder.id;
    }

    const id = crypto.randomUUID();
    const ext = sanitizeExtension(uploaded.name, uploaded.type);
    const blobFileName = saveBlob(id, ext, buffer);
    const now = new Date().toISOString();

    const fileRecord: FileRecord = {
      id,
      folderId: targetFolderId,
      name: uploaded.name,
      originalName: uploaded.name,
      mimeType: uploaded.type || "application/pdf",
      extension: ext.replace(".", "").toUpperCase(),
      sizeBytes: buffer.length,
      blobFileName,
      isFavorite: false,
      isTrashed: false,
      source: "manual-upload",
      description: description || `อัปโหลดโดย ${user.name}`,
      tax: {
        docType: "ใบกำกับภาษี (VAT)",
        vendorName: vendorName || "-",
        taxId: taxId || "-",
        invoiceNo: invoiceNo || "-",
        docDate,
        monthKey,
        subtotal: subtotalRaw ? Number(subtotalRaw) : null,
        vatAmount: vatRaw ? Number(vatRaw) : null,
        totalAmount: totalRaw ? Number(totalRaw) : null,
        confidence: 1,
        status: "manual",
      },
      createdAt: now,
      updatedAt: now,
    };

    catalog.files.unshift(fileRecord);
    writeCatalog(catalog);

    return NextResponse.json({ ok: true, file: fileRecord }, { status: 201 });
  } catch (err) {
    console.error("File upload error:", err);
    return NextResponse.json(
      { error: "upload_failed", message: "อัปโหลดไฟล์ไม่สำเร็จ" },
      { status: 500 }
    );
  }
}
