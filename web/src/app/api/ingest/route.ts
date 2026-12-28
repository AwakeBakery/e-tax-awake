import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import {
  FileRecord,
  TaxStatus,
  findOrCreateMonthFolder,
  readCatalog,
  sanitizeExtension,
  saveBlob,
  writeCatalog,
} from "@/lib/storage";

function verifyIngestKey(req: NextRequest): boolean {
  const expected = process.env.ETAX_INGEST_KEY?.trim();
  if (!expected) return false;
  const headerKey =
    req.headers.get("x-api-key")?.trim() ||
    req.headers.get("authorization")?.replace(/^Bearer\s+/i, "").trim() ||
    "";
  if (!headerKey || headerKey.length !== expected.length) return false;
  return crypto.timingSafeEqual(Buffer.from(headerKey), Buffer.from(expected));
}

function parseNullableNumber(val: unknown): number | null {
  if (val === null || val === undefined || val === "") return null;
  const n = Number(val);
  return Number.isFinite(n) ? n : null;
}

/**
 * Internal webhook called by n8n after saving a VAT Tax Invoice to Google Drive & Sheets.
 * Accepts multipart/form-data (with `file` + `metadata` JSON) OR application/json (with base64 `fileBase64`).
 */
export async function POST(req: NextRequest) {
  if (!verifyIngestKey(req)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  try {
    let buffer: Buffer | null = null;
    let fileName = "tax-invoice.pdf";
    let mimeType = "application/pdf";
    let meta: Record<string, unknown> = {};

    const contentType = req.headers.get("content-type") || "";
    if (contentType.includes("multipart/form-data")) {
      const form = await req.formData();
      const uploaded = form.get("file");
      if (uploaded instanceof File) {
        buffer = Buffer.from(await uploaded.arrayBuffer());
        fileName = uploaded.name || fileName;
        mimeType = uploaded.type || mimeType;
      }
      const metaRaw = form.get("metadata");
      if (typeof metaRaw === "string" && metaRaw.trim()) {
        meta = JSON.parse(metaRaw) as Record<string, unknown>;
      } else {
        for (const [k, v] of form.entries()) {
          if (k !== "file" && typeof v === "string") meta[k] = v;
        }
      }
    } else {
      const body = (await req.json()) as Record<string, unknown>;
      meta = body;
      if (typeof body.fileName === "string" && body.fileName.trim()) {
        fileName = body.fileName.trim();
      }
      if (typeof body.mimeType === "string" && body.mimeType.trim()) {
        mimeType = body.mimeType.trim();
      }
      if (typeof body.fileBase64 === "string" && body.fileBase64.trim()) {
        buffer = Buffer.from(body.fileBase64, "base64");
      }
    }

    const catalog = readCatalog();
    const gmailMessageId =
      typeof meta.gmailMessageId === "string" ? meta.gmailMessageId.trim() : "";

    // Deduplicate by gmailMessageId + fileName
    if (gmailMessageId) {
      const dup = catalog.files.find(
        (f) =>
          f.tax.gmailMessageId === gmailMessageId &&
          (f.originalName === fileName || f.name === fileName)
      );
      if (dup) {
        return NextResponse.json({ ok: true, deduplicated: true, file: dup });
      }
    }

    const docDate =
      typeof meta.docDate === "string" && /^\d{4}-\d{2}-\d{2}/.test(meta.docDate)
        ? meta.docDate.slice(0, 10)
        : new Date().toISOString().slice(0, 10);
    const monthKey =
      typeof meta.monthKey === "string" && /^\d{4}-\d{2}$/.test(meta.monthKey)
        ? meta.monthKey
        : docDate.slice(0, 7);

    const driveFolderId =
      typeof meta.driveFolderId === "string" ? meta.driveFolderId : undefined;
    const folder = findOrCreateMonthFolder(catalog, monthKey, driveFolderId);

    const id = crypto.randomUUID();
    const ext = sanitizeExtension(fileName, mimeType);
    const blobFileName = buffer ? saveBlob(id, ext, buffer) : "";
    const now = new Date().toISOString();

    const rawStatus = String(meta.status || "verified");
    const status: TaxStatus =
      rawStatus === "needs_review" ||
      rawStatus === "password_protected" ||
      rawStatus === "manual"
        ? rawStatus
        : "verified";

    const displayName =
      typeof meta.displayName === "string" && meta.displayName.trim()
        ? meta.displayName.trim()
        : fileName;

    const record: FileRecord = {
      id,
      folderId: folder.id,
      name: displayName,
      originalName: fileName,
      mimeType,
      extension: ext.replace(".", "").toUpperCase(),
      sizeBytes: buffer ? buffer.length : Number(meta.sizeBytes) || 0,
      blobFileName,
      isFavorite: false,
      isTrashed: false,
      source: "n8n-gmail",
      description:
        typeof meta.description === "string" && meta.description.trim()
          ? meta.description.trim()
          : typeof meta.gmailSubject === "string"
            ? `จากอีเมล: ${meta.gmailSubject}`
            : "จัดเก็บอัตโนมัติจาก Gmail โดย n8n",
      tax: {
        docType: String(meta.docType || "ใบกำกับภาษี (VAT)"),
        vendorName: String(meta.vendorName || "-"),
        taxId: String(meta.taxId || "-"),
        invoiceNo: String(meta.invoiceNo || "-"),
        docDate,
        monthKey,
        subtotal: parseNullableNumber(meta.subtotal),
        vatAmount: parseNullableNumber(meta.vatAmount),
        totalAmount: parseNullableNumber(meta.totalAmount),
        confidence: parseNullableNumber(meta.confidence),
        status,
        gmailMessageId: gmailMessageId || undefined,
        gmailSubject:
          typeof meta.gmailSubject === "string" ? meta.gmailSubject : undefined,
        gmailFrom: typeof meta.gmailFrom === "string" ? meta.gmailFrom : undefined,
        driveFileId:
          typeof meta.driveFileId === "string" ? meta.driveFileId : undefined,
        driveWebViewLink:
          typeof meta.driveWebViewLink === "string"
            ? meta.driveWebViewLink
            : undefined,
      },
      createdAt: now,
      updatedAt: now,
    };

    catalog.files.unshift(record);
    writeCatalog(catalog);

    return NextResponse.json({ ok: true, file: record }, { status: 201 });
  } catch (err) {
    console.error("Ingest error:", err);
    return NextResponse.json(
      { error: "ingest_failed", message: "ไม่สามารถบันทึกเอกสารได้" },
      { status: 500 }
    );
  }
}
