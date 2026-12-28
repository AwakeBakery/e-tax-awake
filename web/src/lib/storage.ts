import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

export type TaxStatus =
  | "verified"
  | "needs_review"
  | "password_protected"
  | "manual";

export interface TaxMetadata {
  docType: string;
  vendorName: string;
  taxId: string;
  invoiceNo: string;
  docDate: string; // YYYY-MM-DD
  monthKey: string; // YYYY-MM
  subtotal: number | null;
  vatAmount: number | null;
  totalAmount: number | null;
  confidence: number | null;
  status: TaxStatus;
  gmailMessageId?: string;
  gmailSubject?: string;
  gmailFrom?: string;
  driveFileId?: string;
  driveWebViewLink?: string;
}

export interface FolderRecord {
  id: string;
  name: string;
  parentId: string | null;
  monthKey?: string;
  driveFolderId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface FileRecord {
  id: string;
  folderId: string | null;
  name: string;
  originalName: string;
  mimeType: string;
  extension: string;
  sizeBytes: number;
  blobFileName: string;
  isFavorite: boolean;
  isTrashed: boolean;
  trashedAt?: string;
  source: "n8n-gmail" | "manual-upload";
  description: string;
  tax: TaxMetadata;
  createdAt: string;
  updatedAt: string;
}

export interface CatalogData {
  version: number;
  folders: FolderRecord[];
  files: FileRecord[];
}

export function getDataDir(): string {
  const dir = process.env.ETAX_DATA_DIR?.trim() || path.join(process.cwd(), "data");
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  return dir;
}

export function getBlobsDir(): string {
  const dir = path.join(getDataDir(), "blobs");
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  return dir;
}

function getCatalogPath(): string {
  return path.join(getDataDir(), "catalog.json");
}

function createInitialCatalog(): CatalogData {
  const now = new Date();
  const currentMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
  const iso = now.toISOString();
  return {
    version: 1,
    folders: [
      {
        id: crypto.randomUUID(),
        name: currentMonth,
        parentId: null,
        monthKey: currentMonth,
        createdAt: iso,
        updatedAt: iso,
      },
    ],
    files: [],
  };
}

export function readCatalog(): CatalogData {
  const catalogPath = getCatalogPath();
  if (!fs.existsSync(catalogPath)) {
    const initial = createInitialCatalog();
    writeCatalog(initial);
    return initial;
  }
  try {
    const raw = fs.readFileSync(catalogPath, "utf8");
    const parsed = JSON.parse(raw) as CatalogData;
    return {
      version: parsed.version || 1,
      folders: Array.isArray(parsed.folders) ? parsed.folders : [],
      files: Array.isArray(parsed.files) ? parsed.files : [],
    };
  } catch {
    return createInitialCatalog();
  }
}

export function writeCatalog(data: CatalogData): void {
  const catalogPath = getCatalogPath();
  const tmpPath = `${catalogPath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), "utf8");
  fs.renameSync(tmpPath, catalogPath);
}

export function sanitizeExtension(filename: string, mimeType?: string): string {
  const ext = path.extname(filename).toLowerCase().replace(/[^a-z0-9.]/g, "");
  if (ext && ext.length <= 8) return ext;
  if (mimeType === "application/pdf") return ".pdf";
  if (mimeType?.includes("spreadsheet") || mimeType?.includes("excel")) return ".xlsx";
  if (mimeType === "text/csv") return ".csv";
  return ".pdf";
}

export function saveBlob(fileId: string, ext: string, buffer: Buffer): string {
  const blobFileName = `${fileId}${ext}`;
  const fullPath = path.join(getBlobsDir(), blobFileName);
  fs.writeFileSync(fullPath, buffer);
  return blobFileName;
}

export function readBlob(blobFileName: string): Buffer | null {
  const safeName = path.basename(blobFileName);
  const fullPath = path.join(getBlobsDir(), safeName);
  if (!fs.existsSync(fullPath)) return null;
  return fs.readFileSync(fullPath);
}

export function deleteBlob(blobFileName: string): void {
  const safeName = path.basename(blobFileName);
  const fullPath = path.join(getBlobsDir(), safeName);
  if (fs.existsSync(fullPath)) {
    fs.unlinkSync(fullPath);
  }
}

export function findOrCreateMonthFolder(
  catalog: CatalogData,
  monthKey: string,
  driveFolderId?: string
): FolderRecord {
  const normalized = /^\d{4}-\d{2}$/.test(monthKey)
    ? monthKey
    : new Date().toISOString().slice(0, 7);

  let existing = catalog.folders.find(
    (f) => f.parentId === null && (f.monthKey === normalized || f.name === normalized)
  );
  if (existing) {
    if (driveFolderId && !existing.driveFolderId) {
      existing.driveFolderId = driveFolderId;
      existing.updatedAt = new Date().toISOString();
    }
    return existing;
  }

  const now = new Date().toISOString();
  existing = {
    id: crypto.randomUUID(),
    name: normalized,
    parentId: null,
    monthKey: normalized,
    driveFolderId,
    createdAt: now,
    updatedAt: now,
  };
  catalog.folders.push(existing);
  return existing;
}

export function createFolder(name: string, parentId: string | null = null): FolderRecord {
  const catalog = readCatalog();
  const trimmed = name.trim().slice(0, 120);
  if (!trimmed) {
    throw new Error("ชื่อโฟลเดอร์ห้ามว่าง");
  }
  const now = new Date().toISOString();
  const folder: FolderRecord = {
    id: crypto.randomUUID(),
    name: trimmed,
    parentId,
    monthKey: /^\d{4}-\d{2}$/.test(trimmed) ? trimmed : undefined,
    createdAt: now,
    updatedAt: now,
  };
  catalog.folders.push(folder);
  writeCatalog(catalog);
  return folder;
}

export function deleteFolder(folderId: string): boolean {
  const catalog = readCatalog();
  const idx = catalog.folders.findIndex((f) => f.id === folderId);
  if (idx === -1) return false;
  catalog.folders.splice(idx, 1);
  // Move files inside this folder to root (or keep safe)
  for (const file of catalog.files) {
    if (file.folderId === folderId) {
      file.folderId = null;
      file.updatedAt = new Date().toISOString();
    }
  }
  for (const sub of catalog.folders) {
    if (sub.parentId === folderId) {
      sub.parentId = null;
    }
  }
  writeCatalog(catalog);
  return true;
}

export function getStorageStats(catalog: CatalogData) {
  const activeFiles = catalog.files.filter((f) => !f.isTrashed);
  const usedBytes = activeFiles.reduce((acc, f) => acc + (f.sizeBytes || 0), 0);
  const quotaBytes =
    Number(process.env.STORAGE_QUOTA_BYTES) || 5 * 1024 * 1024 * 1024; // 5 GB default
  const needsReviewCount = activeFiles.filter(
    (f) => f.tax.status === "needs_review" || f.tax.status === "password_protected"
  ).length;
  const totalVat = activeFiles.reduce(
    (acc, f) => acc + (typeof f.tax.vatAmount === "number" ? f.tax.vatAmount : 0),
    0
  );
  const totalAmount = activeFiles.reduce(
    (acc, f) => acc + (typeof f.tax.totalAmount === "number" ? f.tax.totalAmount : 0),
    0
  );

  // Compute folder sizes & file counts
  const folderMeta: Record<string, { fileCount: number; sizeBytes: number; totalVat: number }> = {};
  for (const folder of catalog.folders) {
    folderMeta[folder.id] = { fileCount: 0, sizeBytes: 0, totalVat: 0 };
  }
  for (const file of activeFiles) {
    if (file.folderId && folderMeta[file.folderId]) {
      folderMeta[file.folderId].fileCount += 1;
      folderMeta[file.folderId].sizeBytes += file.sizeBytes || 0;
      folderMeta[file.folderId].totalVat += file.tax.vatAmount || 0;
    }
  }

  return {
    usedBytes,
    quotaBytes,
    totalFiles: activeFiles.length,
    totalFolders: catalog.folders.length,
    needsReviewCount,
    totalVat: Math.round(totalVat * 100) / 100,
    totalAmount: Math.round(totalAmount * 100) / 100,
    folderMeta,
    googleSheetUrl: process.env.GOOGLE_SHEET_URL?.trim() || "",
    googleDriveUrl: process.env.GOOGLE_DRIVE_FOLDER_URL?.trim() || "",
    n8nUrl: process.env.N8N_PUBLIC_URL?.trim() || "",
  };
}
