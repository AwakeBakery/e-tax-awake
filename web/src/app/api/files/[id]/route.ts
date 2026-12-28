import { NextRequest, NextResponse } from "next/server";
import { getSessionUserFromRequest } from "@/lib/admin-auth";
import { deleteBlob, readCatalog, writeCatalog } from "@/lib/storage";

export async function PATCH(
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

  const body = (await req.json()) as Record<string, unknown>;
  if (typeof body.name === "string" && body.name.trim()) {
    file.name = body.name.trim();
  }
  if (typeof body.description === "string") {
    file.description = body.description;
  }
  if (typeof body.isFavorite === "boolean") {
    file.isFavorite = body.isFavorite;
  }
  if (typeof body.isTrashed === "boolean") {
    file.isTrashed = body.isTrashed;
    file.trashedAt = body.isTrashed ? new Date().toISOString() : undefined;
  }
  if (body.folderId === null || typeof body.folderId === "string") {
    file.folderId = body.folderId;
  }

  if (body.tax && typeof body.tax === "object") {
    const t = body.tax as Record<string, unknown>;
    if (typeof t.vendorName === "string") file.tax.vendorName = t.vendorName;
    if (typeof t.taxId === "string") file.tax.taxId = t.taxId;
    if (typeof t.invoiceNo === "string") file.tax.invoiceNo = t.invoiceNo;
    if (typeof t.docDate === "string") {
      file.tax.docDate = t.docDate;
      if (/^\d{4}-\d{2}/.test(t.docDate)) {
        file.tax.monthKey = t.docDate.slice(0, 7);
      }
    }
    if (t.subtotal === null || typeof t.subtotal === "number") {
      file.tax.subtotal = t.subtotal;
    }
    if (t.vatAmount === null || typeof t.vatAmount === "number") {
      file.tax.vatAmount = t.vatAmount;
    }
    if (t.totalAmount === null || typeof t.totalAmount === "number") {
      file.tax.totalAmount = t.totalAmount;
    }
    if (
      t.status === "verified" ||
      t.status === "needs_review" ||
      t.status === "password_protected" ||
      t.status === "manual"
    ) {
      file.tax.status = t.status;
    }
  }

  file.updatedAt = new Date().toISOString();
  writeCatalog(catalog);

  return NextResponse.json({ ok: true, file });
}

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const user = await getSessionUserFromRequest(req);
  if (!user) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const { id } = await context.params;
  const catalog = readCatalog();
  const idx = catalog.files.findIndex((f) => f.id === id);
  if (idx === -1) {
    return NextResponse.json({ error: "not_found" }, { status: 404 });
  }

  const [removed] = catalog.files.splice(idx, 1);
  deleteBlob(removed.blobFileName);
  writeCatalog(catalog);

  return NextResponse.json({ ok: true });
}
