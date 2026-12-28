"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Bell,
  Building2,
  CheckCircle2,
  ChevronRight,
  Clock,
  Download,
  ExternalLink,
  FileSpreadsheet,
  FileText,
  FolderPlus,
  HardDrive,
  LayoutGrid,
  List,
  Lock,
  LogOut,
  MoreVertical,
  Pencil,
  Plus,
  Printer,
  RefreshCw,
  RotateCcw,
  Search,
  Star,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import type { AdminUser } from "@/lib/admin-auth";
import type { FileRecord, FolderRecord, TaxStatus } from "@/lib/storage";
import { DocTypeIcon, FolderIcon } from "@/components/file-icon";

interface StorageStats {
  usedBytes: number;
  quotaBytes: number;
  totalFiles: number;
  totalFolders: number;
  needsReviewCount: number;
  totalVat: number;
  totalAmount: number;
  folderMeta: Record<string, { fileCount: number; sizeBytes: number; totalVat: number }>;
  googleSheetUrl: string;
  googleDriveUrl: string;
  n8nUrl: string;
}

type NavTab = "storage" | "invoices" | "vendors" | "recents" | "review" | "favorites" | "trash";
type SortField = "date" | "name" | "vendor" | "total";
type SortDir = "asc" | "desc";

function getSenderGroupInfo(file: FileRecord): { key: string; label: string; subLabel: string } {
  const fromRaw = (file.tax.gmailFrom || "").trim();
  const emailMatch = fromRaw.match(/<([^>]+)>/) || fromRaw.match(/([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/);
  const email = emailMatch ? emailMatch[1].toLowerCase() : "";
  const vendor = (file.tax.vendorName || "").trim();
  const hasVendor = vendor && vendor !== "-" && vendor !== "Unknown";

  if (email) {
    return {
      key: `email:${email}`,
      label: hasVendor ? vendor : email.split("@")[0],
      subLabel: email,
    };
  }
  if (hasVendor) {
    const normalized = vendor.toLowerCase().replace(/\s+/g, " ");
    return {
      key: `vendor:${normalized}`,
      label: vendor,
      subLabel: "ผู้ขาย / บริษัท",
    };
  }
  return {
    key: "unknown",
    label: "ไม่ระบุผู้ส่ง",
    subLabel: "-",
  };
}

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  let i = 0;
  let val = bytes;
  while (val >= 1024 && i < units.length - 1) {
    val /= 1024;
    i++;
  }
  return `${val < 10 && i > 0 ? val.toFixed(1) : Math.round(val)} ${units[i]}`;
}

function formatMoney(val: number | null | undefined): string {
  if (val === null || val === undefined || Number.isNaN(val)) return "-";
  return new Intl.NumberFormat("th-TH", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(val);
}

function formatDateTime(iso: string): string {
  try {
    const d = new Date(iso);
    return d.toLocaleString("th-TH", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return iso;
  }
}

function StatusBadge({ status }: { status: TaxStatus }) {
  if (status === "verified") {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-emerald-50 text-emerald-700 border border-emerald-200/70 whitespace-nowrap shrink-0">
        <CheckCircle2 className="w-3 h-3 shrink-0" />
        VAT ตรวจแล้ว
      </span>
    );
  }
  if (status === "password_protected") {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-amber-50 text-amber-700 border border-amber-200/70 whitespace-nowrap shrink-0">
        <Lock className="w-3 h-3 shrink-0" />
        ติดรหัสผ่าน
      </span>
    );
  }
  if (status === "needs_review") {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-rose-50 text-rose-700 border border-rose-200/70 whitespace-nowrap shrink-0">
        <AlertTriangle className="w-3 h-3 shrink-0" />
        ควรตรวจซ้ำ
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-indigo-50 text-[#4f5bf8] border border-indigo-200/70 whitespace-nowrap shrink-0">
      อัปโหลดเอง
    </span>
  );
}

export function EtaxShell({ initialUser }: { initialUser: AdminUser }) {
  const [user] = useState<AdminUser>(initialUser);
  const [folders, setFolders] = useState<FolderRecord[]>([]);
  const [files, setFiles] = useState<FileRecord[]>([]);
  const [stats, setStats] = useState<StorageStats | null>(null);
  const [loading, setLoading] = useState(true);

  const [activeTab, setActiveTab] = useState<NavTab>("storage");
  const [currentFolderId, setCurrentFolderId] = useState<string | null>(null);
  const [selectedSenderKey, setSelectedSenderKey] = useState<string | null>(null);
  const [checkedIds, setCheckedIds] = useState<string[]>([]);
  const [batchPrinting, setBatchPrinting] = useState(false);
  const [sortField, setSortField] = useState<SortField>("date");
  const [sortDir, setSortDir] = useState<SortDir>("desc");
  const [viewMode, setViewMode] = useState<"list" | "grid">("list");
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedFileId, setSelectedFileId] = useState<string | null>(null);
  const [previewOpen, setPreviewOpen] = useState(true);
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);

  // Modals
  const [showCreateFolder, setShowCreateFolder] = useState(false);
  const [newFolderName, setNewFolderName] = useState("");
  const [showUploadModal, setShowUploadModal] = useState(false);
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [uploadVendor, setUploadVendor] = useState("");
  const [uploadTaxId, setUploadTaxId] = useState("");
  const [uploadInvoiceNo, setUploadInvoiceNo] = useState("");
  const [uploadDocDate, setUploadDocDate] = useState(
    new Date().toISOString().slice(0, 10)
  );
  const [uploadSubtotal, setUploadSubtotal] = useState("");
  const [uploadVat, setUploadVat] = useState("");
  const [uploadTotal, setUploadTotal] = useState("");
  const [submitting, setSubmitting] = useState(false);

  // Edit metadata in preview drawer
  const [editingMeta, setEditingMeta] = useState(false);
  const [editForm, setEditForm] = useState({
    vendorName: "",
    taxId: "",
    invoiceNo: "",
    docDate: "",
    subtotal: "",
    vatAmount: "",
    totalAmount: "",
    description: "",
    status: "verified" as TaxStatus,
  });

  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const loadStorage = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/storage", { cache: "no-store" });
      if (res.status === 401) {
        window.location.reload();
        return;
      }
      const data = await res.json();
      setFolders(data.folders || []);
      setFiles(data.files || []);
      setStats(data.stats || null);
      setSelectedFileId((prev) => {
        if (prev && (data.files || []).some((f: FileRecord) => f.id === prev)) {
          return prev;
        }
        const firstActive = (data.files || []).find((f: FileRecord) => !f.isTrashed);
        return firstActive ? firstActive.id : null;
      });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadStorage();
  }, [loadStorage]);

  // Cmd+K / Ctrl+K shortcut for search
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const selectedFile = useMemo(
    () => files.find((f) => f.id === selectedFileId) || null,
    [files, selectedFileId]
  );

  const currentFolder = useMemo(
    () => folders.find((f) => f.id === currentFolderId) || null,
    [folders, currentFolderId]
  );

  const activeFiles = useMemo(() => files.filter((f) => !f.isTrashed), [files]);
  const recentFiles = useMemo(() => activeFiles.slice(0, 4), [activeFiles]);

  const senderGroups = useMemo(() => {
    const map = new Map<
      string,
      {
        key: string;
        label: string;
        subLabel: string;
        fileCount: number;
        totalVat: number;
        totalAmount: number;
        lastUpdated: string;
      }
    >();
    const q = searchQuery.trim().toLowerCase();
    for (const f of activeFiles) {
      const info = getSenderGroupInfo(f);
      if (q && !info.label.toLowerCase().includes(q) && !info.subLabel.toLowerCase().includes(q)) {
        continue;
      }
      const existing = map.get(info.key);
      if (existing) {
        existing.fileCount += 1;
        existing.totalVat += f.tax.vatAmount || 0;
        existing.totalAmount += f.tax.totalAmount || 0;
        if (new Date(f.updatedAt).getTime() > new Date(existing.lastUpdated).getTime()) {
          existing.lastUpdated = f.updatedAt;
        }
      } else {
        map.set(info.key, {
          ...info,
          fileCount: 1,
          totalVat: f.tax.vatAmount || 0,
          totalAmount: f.tax.totalAmount || 0,
          lastUpdated: f.updatedAt,
        });
      }
    }
    return Array.from(map.values()).sort((a, b) => b.fileCount - a.fileCount);
  }, [activeFiles, searchQuery]);

  const selectedSenderGroup = useMemo(
    () => senderGroups.find((g) => g.key === selectedSenderKey) || null,
    [senderGroups, selectedSenderKey]
  );

  const filteredFolders = useMemo(() => {
    if (activeTab !== "storage") return [];
    const q = searchQuery.trim().toLowerCase();
    return folders.filter((fl) => {
      if (fl.parentId !== currentFolderId) return false;
      if (!q) return true;
      return fl.name.toLowerCase().includes(q);
    });
  }, [folders, activeTab, currentFolderId, searchQuery]);

  const filteredFiles = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = files.filter((f) => {
      if (activeTab === "trash") {
        if (!f.isTrashed) return false;
      } else {
        if (f.isTrashed) return false;
      }

      if (activeTab === "storage" && !q) {
        if (f.folderId !== currentFolderId) return false;
      } else if (activeTab === "vendors") {
        if (!selectedSenderKey) return false;
        if (getSenderGroupInfo(f).key !== selectedSenderKey) return false;
      } else if (activeTab === "favorites") {
        if (!f.isFavorite) return false;
      } else if (activeTab === "review") {
        if (
          f.tax.status !== "needs_review" &&
          f.tax.status !== "password_protected"
        ) {
          return false;
        }
      }

      if (!q) return true;
      const haystack = [
        f.name,
        f.tax.vendorName,
        f.tax.gmailFrom || "",
        f.tax.taxId,
        f.tax.invoiceNo,
        f.tax.monthKey,
        f.description,
      ]
        .join(" ")
        .toLowerCase();
      return haystack.includes(q);
    });

    const dir = sortDir === "asc" ? 1 : -1;
    return [...list].sort((a, b) => {
      if (sortField === "name") {
        return a.name.localeCompare(b.name, "th", { numeric: true }) * dir;
      }
      if (sortField === "vendor") {
        const av = `${a.tax.vendorName || ""}|${a.tax.status}`;
        const bv = `${b.tax.vendorName || ""}|${b.tax.status}`;
        return av.localeCompare(bv, "th", { numeric: true }) * dir;
      }
      if (sortField === "total") {
        const at = a.tax.totalAmount ?? -1;
        const bt = b.tax.totalAmount ?? -1;
        return (at - bt) * dir;
      }
      // default: date
      const ad = a.tax.docDate || a.updatedAt.slice(0, 10);
      const bd = b.tax.docDate || b.updatedAt.slice(0, 10);
      const cmp = ad.localeCompare(bd);
      if (cmp !== 0) return cmp * dir;
      return (new Date(a.updatedAt).getTime() - new Date(b.updatedAt).getTime()) * dir;
    });
  }, [files, activeTab, currentFolderId, selectedSenderKey, searchQuery, sortField, sortDir]);

  function handleSort(field: SortField) {
    if (sortField === field) {
      setSortDir((prev) => (prev === "asc" ? "desc" : "asc"));
    } else {
      setSortField(field);
      setSortDir(field === "name" || field === "vendor" ? "asc" : "desc");
    }
  }

  function renderSortIcon(field: SortField) {
    if (sortField !== field) {
      return <ArrowUpDown className="w-3.5 h-3.5 text-[#c0c5d4] inline ml-1" />;
    }
    return sortDir === "asc" ? (
      <ArrowUp className="w-3.5 h-3.5 text-[#4f5bf8] inline ml-1" />
    ) : (
      <ArrowDown className="w-3.5 h-3.5 text-[#4f5bf8] inline ml-1" />
    );
  }

  const allVisibleChecked =
    filteredFiles.length > 0 && filteredFiles.every((f) => checkedIds.includes(f.id));

  const checkedSummary = useMemo(() => {
    const selected = files.filter((f) => checkedIds.includes(f.id));
    return {
      count: selected.length,
      totalVat: selected.reduce((acc, f) => acc + (f.tax.vatAmount || 0), 0),
      totalAmount: selected.reduce((acc, f) => acc + (f.tax.totalAmount || 0), 0),
    };
  }, [files, checkedIds]);

  function toggleCheck(fileId: string) {
    setCheckedIds((prev) =>
      prev.includes(fileId) ? prev.filter((id) => id !== fileId) : [...prev, fileId]
    );
  }

  function toggleCheckAllVisible() {
    if (allVisibleChecked) {
      const visibleSet = new Set(filteredFiles.map((f) => f.id));
      setCheckedIds((prev) => prev.filter((id) => !visibleSet.has(id)));
    } else {
      setCheckedIds((prev) => Array.from(new Set([...prev, ...filteredFiles.map((f) => f.id)])));
    }
  }

  async function handleBatchPdf(download: boolean) {
    if (checkedIds.length === 0 || batchPrinting) return;
    setBatchPrinting(true);
    try {
      const res = await fetch(`/api/files/merge${download ? "?download=1" : ""}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fileIds: checkedIds }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        alert(err.message || "ไม่สามารถรวมไฟล์ PDF ได้");
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      if (download) {
        const a = document.createElement("a");
        a.href = url;
        a.download = `etax-batch-${checkedIds.length}-files.pdf`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 5000);
      } else {
        const win = window.open(url, "_blank");
        if (!win) {
          alert("เบราว์เซอร์บล็อกหน้าต่างใหม่ กรุณาอนุญาต Pop-up เพื่อพิมพ์หลายใบ");
        }
      }
    } finally {
      setBatchPrinting(false);
    }
  }

  function openFilePreview(file: FileRecord) {
    setSelectedFileId(file.id);
    setPreviewOpen(true);
    setEditingMeta(false);
  }

  function startEditMetadata(file: FileRecord) {
    setEditForm({
      vendorName: file.tax.vendorName === "-" ? "" : file.tax.vendorName,
      taxId: file.tax.taxId === "-" ? "" : file.tax.taxId,
      invoiceNo: file.tax.invoiceNo === "-" ? "" : file.tax.invoiceNo,
      docDate: file.tax.docDate || "",
      subtotal: file.tax.subtotal !== null ? String(file.tax.subtotal) : "",
      vatAmount: file.tax.vatAmount !== null ? String(file.tax.vatAmount) : "",
      totalAmount: file.tax.totalAmount !== null ? String(file.tax.totalAmount) : "",
      description: file.description || "",
      status: file.tax.status,
    });
    setEditingMeta(true);
  }

  async function saveMetadata() {
    if (!selectedFile) return;
    setSubmitting(true);
    try {
      await fetch(`/api/files/${selectedFile.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          description: editForm.description,
          tax: {
            vendorName: editForm.vendorName || "-",
            taxId: editForm.taxId || "-",
            invoiceNo: editForm.invoiceNo || "-",
            docDate: editForm.docDate,
            subtotal: editForm.subtotal ? Number(editForm.subtotal) : null,
            vatAmount: editForm.vatAmount ? Number(editForm.vatAmount) : null,
            totalAmount: editForm.totalAmount ? Number(editForm.totalAmount) : null,
            status: editForm.status,
          },
        }),
      });
      setEditingMeta(false);
      await loadStorage();
    } finally {
      setSubmitting(false);
    }
  }

  async function toggleFavorite(file: FileRecord) {
    await fetch(`/api/files/${file.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ isFavorite: !file.isFavorite }),
    });
    await loadStorage();
  }

  async function toggleTrash(file: FileRecord, isTrashed: boolean) {
    await fetch(`/api/files/${file.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ isTrashed }),
    });
    setOpenMenuId(null);
    await loadStorage();
  }

  async function deletePermanently(file: FileRecord) {
    if (!confirm(`ลบไฟล์ "${file.name}" ถาวรใช่หรือไม่?`)) return;
    await fetch(`/api/files/${file.id}`, { method: "DELETE" });
    setOpenMenuId(null);
    await loadStorage();
  }

  async function handleCreateFolder(e: React.FormEvent) {
    e.preventDefault();
    if (!newFolderName.trim()) return;
    setSubmitting(true);
    try {
      const res = await fetch("/api/folders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: newFolderName.trim(),
          parentId: currentFolderId,
        }),
      });
      if (res.ok) {
        setNewFolderName("");
        setShowCreateFolder(false);
        await loadStorage();
      }
    } finally {
      setSubmitting(false);
    }
  }

  async function handleUpload(e: React.FormEvent) {
    e.preventDefault();
    if (!uploadFile) return;
    setSubmitting(true);
    try {
      const fd = new FormData();
      fd.append("file", uploadFile);
      if (currentFolderId) fd.append("folderId", currentFolderId);
      fd.append("vendorName", uploadVendor);
      fd.append("taxId", uploadTaxId);
      fd.append("invoiceNo", uploadInvoiceNo);
      fd.append("docDate", uploadDocDate);
      fd.append("subtotal", uploadSubtotal);
      fd.append("vatAmount", uploadVat);
      fd.append("totalAmount", uploadTotal);

      const res = await fetch("/api/files", { method: "POST", body: fd });
      if (res.ok) {
        const data = await res.json();
        setShowUploadModal(false);
        setUploadFile(null);
        setUploadVendor("");
        setUploadTaxId("");
        setUploadInvoiceNo("");
        setUploadSubtotal("");
        setUploadVat("");
        setUploadTotal("");
        await loadStorage();
        if (data.file?.id) {
          setSelectedFileId(data.file.id);
          setPreviewOpen(true);
        }
      }
    } finally {
      setSubmitting(false);
    }
  }

  async function handleLogout() {
    await fetch("/api/auth/logout", { method: "POST" });
    window.location.reload();
  }

  const usagePercent = stats
    ? Math.min(100, Math.max(2, (stats.usedBytes / stats.quotaBytes) * 100))
    : 2;

  const navItems: Array<{
    id: NavTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    badge?: number;
  }> = [
    { id: "storage", label: "คลังเอกสารของฉัน", icon: HardDrive },
    { id: "vendors", label: "แยกตามผู้ส่ง / ร้าน", icon: Building2 },
    { id: "invoices", label: "ใบกำกับภาษี (VAT)", icon: FileText },
    { id: "recents", label: "เอกสารล่าสุด", icon: Clock },
    {
      id: "review",
      label: "ต้องตรวจสอบ",
      icon: AlertTriangle,
      badge: stats?.needsReviewCount || 0,
    },
    { id: "favorites", label: "รายการโปรด", icon: Star },
    { id: "trash", label: "ถังขยะ", icon: Trash2 },
  ];

  const pageTitle =
    activeTab === "storage"
      ? currentFolder
        ? currentFolder.name
        : "คลังเอกสารของฉัน"
      : activeTab === "vendors"
        ? selectedSenderGroup
          ? selectedSenderGroup.label
          : "แยกตามผู้ส่ง / ร้าน"
        : navItems.find((n) => n.id === activeTab)?.label || "คลังเอกสารของฉัน";

  return (
    <div className="h-screen w-screen overflow-hidden bg-white flex">
      {/* LEFT DARK SIDEBAR (Incloud Aesthetic) */}
      <aside className="w-[232px] shrink-0 bg-[#14151a] text-white flex flex-col justify-between p-4 select-none">
        <div>
          {/* Brand */}
          <div className="flex items-center gap-2.5 px-2.5 pt-2 pb-7">
            <div className="w-7 h-7 rounded-lg bg-[#4f5bf8] flex items-center justify-center shadow-md shadow-[#4f5bf8]/30">
              <svg viewBox="0 0 24 24" className="w-4 h-4 text-white" fill="currentColor">
                <path d="M5 17h4v-5H5v5zm5-9h4v9h-4V8zm5-4h4v13h-4V4z" />
              </svg>
            </div>
            <span className="font-bold text-[16px] tracking-tight">E-TAX AWAKE</span>
          </div>

          {/* Nav Links */}
          <nav className="space-y-1">
            {navItems.map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setActiveTab(item.id);
                    if (item.id !== "storage") setCurrentFolderId(null);
                    if (item.id !== "vendors") setSelectedSenderKey(null);
                  }}
                  className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl text-[13.5px] font-medium transition cursor-pointer ${
                    isActive
                      ? "bg-[#4f5bf8] text-white shadow-sm shadow-[#4f5bf8]/30"
                      : "text-[#989db2] hover:text-white hover:bg-white/5"
                  }`}
                >
                  <span className="flex items-center gap-3">
                    <Icon className="w-4 h-4" />
                    {item.label}
                  </span>
                  {item.badge ? (
                    <span
                      className={`text-[11px] font-semibold px-1.5 py-0.5 rounded-full ${
                        isActive
                          ? "bg-white/20 text-white"
                          : "bg-rose-500/20 text-rose-300"
                      }`}
                    >
                      {item.badge}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </nav>
        </div>

        {/* Bottom Storage & Sheet Card */}
        <div className="bg-[#1e2028] border border-[#282b36] rounded-2xl p-4">
          <div className="flex items-center justify-between mb-2">
            <span className="text-[13px] font-semibold text-white">พื้นที่จัดเก็บ</span>
            <span className="text-[11px] text-[#8f95ab]">
              {stats?.totalFiles ?? 0} ใบ
            </span>
          </div>
          <div className="w-full h-1.5 bg-[#2e313f] rounded-full overflow-hidden mb-2">
            <div
              className="h-full bg-[#4f5bf8] rounded-full transition-all duration-500"
              style={{ width: `${usagePercent}%` }}
            />
          </div>
          <p className="text-[11.5px] text-[#8f95ab] mb-1">
            ใช้ไป {formatBytes(stats?.usedBytes ?? 0)} จาก{" "}
            {formatBytes(stats?.quotaBytes ?? 5368709120)}
          </p>
          <p className="text-[11px] text-[#b4bad0] mb-3.5">
            VAT รวม: <span className="font-semibold text-white">฿{formatMoney(stats?.totalVat)}</span>
          </p>

          {stats?.googleSheetUrl ? (
            <a
              href={stats.googleSheetUrl}
              target="_blank"
              rel="noreferrer"
              className="w-full h-9 rounded-xl bg-[#4f5bf8] hover:bg-[#404ce6] text-white text-[12.5px] font-semibold flex items-center justify-center gap-1.5 transition"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              เปิด Google Sheet
            </a>
          ) : (
            <a
              href={`/api/export${currentFolderId ? `?folderId=${currentFolderId}` : ""}`}
              className="w-full h-9 rounded-xl bg-[#4f5bf8] hover:bg-[#404ce6] text-white text-[12.5px] font-semibold flex items-center justify-center gap-1.5 transition"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              ส่งออก CSV (VAT)
            </a>
          )}
        </div>
      </aside>

      {/* MAIN AREA + RIGHT INSPECTOR */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* TOP HEADER */}
        <header className="h-[68px] shrink-0 border-b border-[#eef0f6] px-6 flex items-center justify-between gap-4 bg-white">
          <div className="relative w-full max-w-[380px]">
            <Search className="w-4 h-4 text-[#9aa0b4] absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              ref={searchInputRef}
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="ค้นหาชื่อไฟล์, ชื่อผู้ขาย, เลขผู้เสียภาษี..."
              className="w-full h-10 pl-10 pr-14 rounded-xl bg-[#f6f7fb] border border-transparent focus:border-[#4f5bf8]/40 focus:bg-white text-[13px] text-[#161822] placeholder:text-[#9aa0b4] outline-none transition"
            />
            <span className="absolute right-2.5 top-1/2 -translate-y-1/2 px-1.5 py-0.5 rounded-md bg-white border border-[#e6e8f0] text-[10.5px] font-medium text-[#8b90a3]">
              ⌘+K
            </span>
          </div>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={loadStorage}
              title="รีเฟรชข้อมูล"
              className="w-9 h-9 rounded-xl hover:bg-[#f5f6fa] text-[#6b7085] flex items-center justify-center transition cursor-pointer"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} />
            </button>

            <a
              href={`/api/export${currentFolderId ? `?folderId=${currentFolderId}` : ""}`}
              title="ดาวน์โหลดตาราง CSV"
              className="w-9 h-9 rounded-xl hover:bg-[#f5f6fa] text-[#6b7085] flex items-center justify-center transition"
            >
              <Download className="w-4 h-4" />
            </a>

            <button
              type="button"
              onClick={() => {
                setActiveTab("review");
                setCurrentFolderId(null);
              }}
              title="รายการที่ต้องตรวจสอบ"
              className="relative w-9 h-9 rounded-xl hover:bg-[#f5f6fa] text-[#6b7085] flex items-center justify-center transition cursor-pointer"
            >
              <Bell className="w-4 h-4" />
              {(stats?.needsReviewCount ?? 0) > 0 && (
                <span className="w-2 h-2 rounded-full bg-rose-500 absolute top-2 right-2" />
              )}
            </button>

            <div className="h-5 w-px bg-[#e8eaf2] mx-1" />

            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-full bg-[#4f5bf8]/12 text-[#4f5bf8] font-bold text-xs flex items-center justify-center uppercase">
                {user.name.slice(0, 2)}
              </div>
              <div className="hidden sm:block leading-tight">
                <p className="text-[13px] font-semibold text-[#161822]">
                  {user.name}
                </p>
                <p className="text-[11px] text-[#8b90a3] uppercase">{user.role}</p>
              </div>
              <button
                type="button"
                onClick={handleLogout}
                title="ออกจากระบบ"
                className="ml-1 w-8 h-8 rounded-lg hover:bg-red-50 hover:text-red-600 text-[#8b90a3] flex items-center justify-center transition cursor-pointer"
              >
                <LogOut className="w-4 h-4" />
              </button>
            </div>
          </div>
        </header>

        {/* WORKSPACE + INSPECTOR */}
        <div className="flex-1 flex min-h-0 overflow-hidden">
          {/* CENTER CONTENT */}
          <main className="flex-1 overflow-y-auto px-7 py-6 min-w-0">
            {/* Title + Upload / Create buttons */}
            <div className="flex items-center justify-between gap-4 mb-6">
              <div className="flex items-center gap-1.5 min-w-0">
                {currentFolder ? (
                  <>
                    <button
                      type="button"
                      onClick={() => setCurrentFolderId(null)}
                      className="text-lg font-semibold text-[#8b90a3] hover:text-[#161822] transition cursor-pointer"
                    >
                      คลังเอกสารของฉัน
                    </button>
                    <ChevronRight className="w-4 h-4 text-[#9aa0b4]" />
                    <h1 className="text-xl font-bold text-[#161822] truncate">
                      {currentFolder.name}
                    </h1>
                  </>
                ) : activeTab === "vendors" && selectedSenderGroup ? (
                  <>
                    <button
                      type="button"
                      onClick={() => setSelectedSenderKey(null)}
                      className="text-lg font-semibold text-[#8b90a3] hover:text-[#161822] transition cursor-pointer"
                    >
                      แยกตามผู้ส่ง / ร้าน
                    </button>
                    <ChevronRight className="w-4 h-4 text-[#9aa0b4]" />
                    <div className="min-w-0">
                      <h1 className="text-xl font-bold text-[#161822] truncate">
                        {selectedSenderGroup.label}
                      </h1>
                      <p className="text-xs text-[#8b90a3] truncate">
                        {selectedSenderGroup.subLabel}
                      </p>
                    </div>
                  </>
                ) : (
                  <h1 className="text-xl font-bold text-[#161822] truncate">
                    {pageTitle}
                  </h1>
                )}
              </div>

              <div className="flex items-center gap-2.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setShowUploadModal(true)}
                  className="h-9 px-3.5 rounded-xl bg-[#f5f6fa] hover:bg-[#ebedf5] text-[#161822] text-[13px] font-semibold inline-flex items-center gap-2 transition cursor-pointer"
                >
                  <Upload className="w-4 h-4 text-[#4f5bf8]" />
                  อัปโหลด
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const now = new Date();
                    setNewFolderName(
                      `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`
                    );
                    setShowCreateFolder(true);
                  }}
                  className="h-9 px-3.5 rounded-xl bg-[#f5f6fa] hover:bg-[#ebedf5] text-[#161822] text-[13px] font-semibold inline-flex items-center gap-2 transition cursor-pointer"
                >
                  <FolderPlus className="w-4 h-4 text-[#4f5bf8]" />
                  สร้างโฟลเดอร์
                </button>
              </div>
            </div>

            {/* RECENT FILES ROW (only on root My storage without search) */}
            {activeTab === "storage" && !currentFolderId && !searchQuery && recentFiles.length > 0 && (
              <section className="mb-7">
                <div className="flex items-center justify-between mb-3">
                  <h2 className="text-[13.5px] font-semibold text-[#161822]">
                    ไฟล์ล่าสุด
                  </h2>
                  <span className="text-[12px] text-[#8b90a3]">
                    ล่าสุด {recentFiles.length} ไฟล์
                  </span>
                </div>
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
                  {recentFiles.map((file) => {
                    const isSelected = selectedFileId === file.id && previewOpen;
                    return (
                      <button
                        key={file.id}
                        type="button"
                        onClick={() => openFilePreview(file)}
                        className={`group text-left rounded-2xl p-4 flex flex-col items-center justify-center transition cursor-pointer border ${
                          isSelected
                            ? "border-[#4f5bf8] bg-white ring-2 ring-[#4f5bf8]/15 shadow-sm"
                            : "border-transparent bg-[#f7f8fc] hover:bg-[#f0f2f9]"
                        }`}
                      >
                        <div className="my-2">
                          <DocTypeIcon ext={file.extension} size="lg" />
                        </div>
                        <p className="mt-2 text-[12.5px] font-semibold text-[#161822] truncate w-full text-center">
                          {file.name}
                        </p>
                        <p className="text-[11px] text-[#8b90a3] truncate w-full text-center mt-0.5">
                          {file.tax.vendorName !== "-"
                            ? file.tax.vendorName
                            : file.tax.monthKey}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </section>
            )}

            {/* ALL FILES SECTION */}
            <section>
              <div className="flex items-center justify-between gap-3 mb-3 flex-wrap">
                <h2 className="text-[13.5px] font-semibold text-[#161822]">
                  ไฟล์และโฟลเดอร์ทั้งหมด
                </h2>
                <div className="flex items-center gap-2">
                  <select
                    aria-label="เรียงลำดับ"
                    value={`${sortField}:${sortDir}`}
                    onChange={(e) => {
                      const [f, d] = e.target.value.split(":") as [SortField, SortDir];
                      setSortField(f);
                      setSortDir(d);
                    }}
                    className="h-8 px-2.5 rounded-lg bg-[#f5f6fa] border border-[#e6e8f0] text-[12px] font-medium text-[#161822] outline-none focus:border-[#4f5bf8] cursor-pointer"
                  >
                    <option value="date:desc">วันที่: ใหม่ → เก่า</option>
                    <option value="date:asc">วันที่: เก่า → ใหม่</option>
                    <option value="name:asc">ชื่อไฟล์: ก-ฮ / A-Z</option>
                    <option value="name:desc">ชื่อไฟล์: ฮ-ก / Z-A</option>
                    <option value="vendor:asc">ประเภท/ผู้ขาย: ก-ฮ / A-Z</option>
                    <option value="vendor:desc">ประเภท/ผู้ขาย: ฮ-ก / Z-A</option>
                    <option value="total:desc">ยอดรวม: มาก → น้อย</option>
                    <option value="total:asc">ยอดรวม: น้อย → มาก</option>
                  </select>
                  <div className="flex items-center gap-1 bg-[#f5f6fa] p-1 rounded-lg">
                  <button
                    type="button"
                    onClick={() => setViewMode("list")}
                    aria-label="List view"
                    className={`p-1.5 rounded-md transition cursor-pointer ${
                      viewMode === "list"
                        ? "bg-white text-[#161822] shadow-xs"
                        : "text-[#8b90a3] hover:text-[#161822]"
                    }`}
                  >
                    <List className="w-3.5 h-3.5" />
                  </button>
                    <button
                      type="button"
                      onClick={() => setViewMode("grid")}
                      aria-label="Grid view"
                      className={`p-1.5 rounded-md transition cursor-pointer ${
                        viewMode === "grid"
                          ? "bg-white text-[#161822] shadow-xs"
                          : "text-[#8b90a3] hover:text-[#161822]"
                      }`}
                    >
                      <LayoutGrid className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>

              {activeTab === "vendors" && !selectedSenderKey ? (
                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5">
                  {senderGroups.length === 0 ? (
                    <div className="col-span-full rounded-2xl border border-dashed border-[#dde1ee] bg-[#fafbfe] py-12 text-center text-sm text-[#8b90a3]">
                      ยังไม่มีหมวดหมู่ผู้ส่ง
                    </div>
                  ) : (
                    senderGroups.map((group) => (
                      <button
                        key={group.key}
                        type="button"
                        onClick={() => setSelectedSenderKey(group.key)}
                        className="rounded-2xl bg-[#f7f8fc] hover:bg-[#eef0f8] border border-transparent hover:border-[#4f5bf8]/25 p-4 text-left transition cursor-pointer flex items-start gap-3.5"
                      >
                        <div className="w-10 h-10 rounded-xl bg-[#4f5bf8]/10 text-[#4f5bf8] flex items-center justify-center shrink-0">
                          <Building2 className="w-5 h-5" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="text-[13.5px] font-bold text-[#161822] truncate">
                            {group.label}
                          </p>
                          <p className="text-[11.5px] text-[#8b90a3] truncate mt-0.5">
                            {group.subLabel}
                          </p>
                          <div className="flex items-center justify-between gap-2 mt-2.5 text-[11.5px]">
                            <span className="font-semibold text-[#4f5bf8]">
                              {group.fileCount} ใบ
                            </span>
                            <span className="text-[#555a6e] font-medium">
                              VAT ฿{formatMoney(group.totalVat)}
                            </span>
                          </div>
                        </div>
                      </button>
                    ))
                  )}
                </div>
              ) : filteredFolders.length === 0 && filteredFiles.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-[#dde1ee] bg-[#fafbfe] py-14 px-6 text-center">
                  <div className="w-12 h-12 rounded-2xl bg-[#4f5bf8]/10 text-[#4f5bf8] mx-auto flex items-center justify-center mb-3">
                    <FileText className="w-6 h-6" />
                  </div>
                  <p className="text-sm font-semibold text-[#161822]">
                    ยังไม่มีไฟล์หรือโฟลเดอร์ในหน้านี้
                  </p>
                  <p className="text-xs text-[#8b90a3] mt-1 max-w-sm mx-auto">
                    เมื่อ n8n ตรวจพบใบกำกับภาษี (VAT) จาก Gmail ไฟล์จะถูกจัดเก็บเข้าโฟลเดอร์เดือนอัตโนมัติ หรือกด Upload เพื่อเพิ่มไฟล์เองได้ทันที
                  </p>
                  <button
                    type="button"
                    onClick={() => setShowUploadModal(true)}
                    className="mt-4 h-9 px-4 rounded-xl bg-[#4f5bf8] hover:bg-[#404ce6] text-white text-xs font-semibold inline-flex items-center gap-1.5 transition cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    อัปโหลดใบกำกับภาษี
                  </button>
                </div>
              ) : viewMode === "list" ? (
                <div className="w-full overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-[#eef0f6] text-[12px] font-medium text-[#8b90a3]">
                        <th className="py-2.5 pr-2 w-8">
                          <input
                            type="checkbox"
                            checked={allVisibleChecked}
                            onChange={toggleCheckAllVisible}
                            disabled={filteredFiles.length === 0}
                            aria-label="เลือกทั้งหมด"
                            className="w-4 h-4 rounded accent-[#4f5bf8] cursor-pointer"
                          />
                        </th>
                        <th className="py-2.5 pr-4 font-medium whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => handleSort("name")}
                            className={`inline-flex items-center hover:text-[#161822] transition cursor-pointer ${
                              sortField === "name" ? "text-[#4f5bf8] font-semibold" : ""
                            }`}
                          >
                            ชื่อไฟล์ / โฟลเดอร์
                            {renderSortIcon("name")}
                          </button>
                        </th>
                        <th className="py-2.5 px-3 font-medium whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => handleSort("vendor")}
                            className={`inline-flex items-center hover:text-[#161822] transition cursor-pointer ${
                              sortField === "vendor" ? "text-[#4f5bf8] font-semibold" : ""
                            }`}
                          >
                            ประเภท / ผู้ขาย
                            {renderSortIcon("vendor")}
                          </button>
                        </th>
                        <th className="py-2.5 px-3 font-medium whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => handleSort("total")}
                            className={`inline-flex items-center hover:text-[#161822] transition cursor-pointer ${
                              sortField === "total" ? "text-[#4f5bf8] font-semibold" : ""
                            }`}
                          >
                            ยอดรวม / VAT
                            {renderSortIcon("total")}
                          </button>
                        </th>
                        <th className="py-2.5 px-3 font-medium whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => handleSort("date")}
                            className={`inline-flex items-center hover:text-[#161822] transition cursor-pointer ${
                              sortField === "date" ? "text-[#4f5bf8] font-semibold" : ""
                            }`}
                          >
                            วันที่เอกสาร
                            {renderSortIcon("date")}
                          </button>
                        </th>
                        <th className="py-2.5 pl-2 w-10" />
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#f2f3f8] text-[13px]">
                      {/* Folders */}
                      {filteredFolders.map((folder) => {
                        const meta = stats?.folderMeta[folder.id];
                        return (
                          <tr
                            key={folder.id}
                            onClick={() => setCurrentFolderId(folder.id)}
                            className="hover:bg-[#f7f8fc] transition cursor-pointer group"
                          >
                            <td className="py-3 pr-2 w-8" />
                            <td className="py-3 pr-4">
                              <div className="flex items-center gap-3">
                                <FolderIcon className="w-6 h-6 shrink-0" />
                                <span className="font-semibold text-[#161822]">
                                  {folder.name}
                                </span>
                              </div>
                            </td>
                            <td className="py-3 px-3 text-[#767b8e]">
                              โฟลเดอร์ ({meta?.fileCount ?? 0} ไฟล์)
                            </td>
                            <td className="py-3 px-3 text-[#767b8e]">
                              {meta && meta.totalVat > 0
                                ? `VAT ฿${formatMoney(meta.totalVat)}`
                                : formatBytes(meta?.sizeBytes ?? 0)}
                            </td>
                            <td className="py-3 px-3 text-[#8b90a3] text-[12px]">
                              {formatDateTime(folder.updatedAt)}
                            </td>
                            <td className="py-3 pl-2 text-right">
                              <ChevronRight className="w-4 h-4 text-[#b4bad0] group-hover:text-[#4f5bf8] inline" />
                            </td>
                          </tr>
                        );
                      })}

                      {/* Files */}
                      {filteredFiles.map((file) => {
                        const isSelected = selectedFileId === file.id && previewOpen;
                        return (
                          <tr
                            key={file.id}
                            onClick={() => openFilePreview(file)}
                            className={`transition cursor-pointer ${
                              checkedIds.includes(file.id)
                                ? "bg-[#4f5bf8]/8"
                                : isSelected
                                  ? "bg-[#4f5bf8]/6"
                                  : "hover:bg-[#f7f8fc]"
                            }`}
                          >
                            <td
                              className="py-3 pr-2 w-8"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <input
                                type="checkbox"
                                checked={checkedIds.includes(file.id)}
                                onChange={() => toggleCheck(file.id)}
                                aria-label={`เลือก ${file.name}`}
                                className="w-4 h-4 rounded accent-[#4f5bf8] cursor-pointer"
                              />
                            </td>
                            <td className="py-3 pr-4">
                              <div className="flex items-center gap-3 min-w-0">
                                <DocTypeIcon ext={file.extension} size="sm" />
                                <div className="min-w-0">
                                  <p className="font-semibold text-[#161822] truncate max-w-[260px]">
                                    {file.name}
                                  </p>
                                  <div className="mt-0.5 flex items-center gap-2">
                                    <StatusBadge status={file.tax.status} />
                                    {file.tax.invoiceNo !== "-" && (
                                      <span className="text-[11px] text-[#8b90a3]">
                                        #{file.tax.invoiceNo}
                                      </span>
                                    )}
                                  </div>
                                </div>
                              </div>
                            </td>
                            <td className="py-3 px-3 text-[#555a6e] max-w-[180px] truncate">
                              {file.tax.vendorName !== "-"
                                ? file.tax.vendorName
                                : "ใบกำกับภาษี"}
                            </td>
                            <td className="py-3 px-3">
                              <p className="font-medium text-[#161822]">
                                {file.tax.totalAmount !== null
                                  ? `฿${formatMoney(file.tax.totalAmount)}`
                                  : formatBytes(file.sizeBytes)}
                              </p>
                              {file.tax.vatAmount !== null && (
                                <p className="text-[11px] text-[#8b90a3]">
                                  VAT ฿{formatMoney(file.tax.vatAmount)}
                                </p>
                              )}
                            </td>
                            <td className="py-3 px-3 text-[#8b90a3] text-[12px] whitespace-nowrap">
                              {file.tax.docDate || formatDateTime(file.updatedAt)}
                            </td>
                            <td
                              className="py-3 pl-2 text-right relative"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <button
                                type="button"
                                onClick={() =>
                                  setOpenMenuId(openMenuId === file.id ? null : file.id)
                                }
                                className="w-7 h-7 rounded-lg hover:bg-[#ebedf5] text-[#8b90a3] inline-flex items-center justify-center cursor-pointer"
                              >
                                <MoreVertical className="w-4 h-4" />
                              </button>
                              {openMenuId === file.id && (
                                <div className="absolute right-2 top-10 z-20 w-44 bg-white rounded-xl shadow-lg border border-[#e6e8f0] py-1.5 text-left text-[12.5px]">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      toggleFavorite(file);
                                      setOpenMenuId(null);
                                    }}
                                    className="w-full px-3 py-2 hover:bg-[#f5f6fa] flex items-center gap-2 text-[#161822] cursor-pointer"
                                  >
                                    <Star
                                      className={`w-3.5 h-3.5 ${
                                        file.isFavorite
                                          ? "fill-amber-400 text-amber-400"
                                          : "text-[#8b90a3]"
                                      }`}
                                    />
                                    {file.isFavorite ? "เอาออกจากรายการโปรด" : "เพิ่มรายการโปรด"}
                                  </button>
                                  {file.blobFileName && (
                                    <a
                                      href={`/api/files/${file.id}/content?download=1`}
                                      className="w-full px-3 py-2 hover:bg-[#f5f6fa] flex items-center gap-2 text-[#161822]"
                                    >
                                      <Download className="w-3.5 h-3.5 text-[#8b90a3]" />
                                      ดาวน์โหลด PDF
                                    </a>
                                  )}
                                  {file.isTrashed ? (
                                    <>
                                      <button
                                        type="button"
                                        onClick={() => toggleTrash(file, false)}
                                        className="w-full px-3 py-2 hover:bg-[#f5f6fa] flex items-center gap-2 text-emerald-700 cursor-pointer"
                                      >
                                        <RotateCcw className="w-3.5 h-3.5" />
                                        กู้คืนไฟล์
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => deletePermanently(file)}
                                        className="w-full px-3 py-2 hover:bg-red-50 flex items-center gap-2 text-red-600 cursor-pointer"
                                      >
                                        <Trash2 className="w-3.5 h-3.5" />
                                        ลบถาวร
                                      </button>
                                    </>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={() => toggleTrash(file, true)}
                                      className="w-full px-3 py-2 hover:bg-red-50 flex items-center gap-2 text-red-600 cursor-pointer"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                      ย้ายไปถังขยะ
                                    </button>
                                  )}
                                </div>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-4 gap-3.5">
                  {filteredFolders.map((folder) => {
                    const meta = stats?.folderMeta[folder.id];
                    return (
                      <button
                        key={folder.id}
                        type="button"
                        onClick={() => setCurrentFolderId(folder.id)}
                        className="rounded-2xl bg-[#f7f8fc] hover:bg-[#eef0f8] p-4 text-left transition cursor-pointer"
                      >
                        <FolderIcon className="w-9 h-9 mb-3" />
                        <p className="text-[13.5px] font-semibold text-[#161822] truncate">
                          {folder.name}
                        </p>
                        <p className="text-[11.5px] text-[#8b90a3] mt-0.5">
                          {meta?.fileCount ?? 0} ไฟล์
                        </p>
                      </button>
                    );
                  })}
                  {filteredFiles.map((file) => {
                    const isSelected = selectedFileId === file.id && previewOpen;
                    return (
                      <button
                        key={file.id}
                        type="button"
                        onClick={() => openFilePreview(file)}
                        className={`rounded-2xl p-4 text-left transition cursor-pointer border ${
                          isSelected
                            ? "border-[#4f5bf8] bg-white ring-2 ring-[#4f5bf8]/15"
                            : "border-transparent bg-[#f7f8fc] hover:bg-[#eef0f8]"
                        }`}
                      >
                        <div className="flex items-start justify-between mb-3">
                          <DocTypeIcon ext={file.extension} size="md" />
                          <StatusBadge status={file.tax.status} />
                        </div>
                        <p className="text-[13px] font-semibold text-[#161822] truncate">
                          {file.name}
                        </p>
                        <p className="text-[11.5px] text-[#8b90a3] truncate mt-0.5">
                          {file.tax.vendorName}
                        </p>
                      </button>
                    );
                  })}
                </div>
              )}
            </section>
          </main>

          {/* RIGHT FILE PREVIEW DRAWER (Incloud Inspector) */}
          {previewOpen && selectedFile && (
            <aside className="w-[330px] xl:w-[350px] shrink-0 border-l border-[#eef0f6] bg-white flex flex-col overflow-y-auto p-5">
              <div className="flex items-center justify-between mb-4">
                <h2 className="text-[15px] font-bold text-[#161822]">
                  ตัวอย่างไฟล์
                </h2>
                <button
                  type="button"
                  onClick={() => setPreviewOpen(false)}
                  className="w-7 h-7 rounded-lg hover:bg-[#f5f6fa] text-[#8b90a3] flex items-center justify-center cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* PDF Preview Box */}
              <div className="w-full h-[210px] rounded-2xl border border-[#eef0f6] bg-[#f8f9fc] overflow-hidden mb-4 relative">
                {selectedFile.blobFileName && selectedFile.extension === "PDF" ? (
                  <iframe
                    src={`/api/files/${selectedFile.id}/content#toolbar=0&navpanes=0`}
                    title={selectedFile.name}
                    className="w-full h-full border-0"
                  />
                ) : (
                  <div className="w-full h-full flex flex-col items-center justify-center p-4 text-center">
                    <DocTypeIcon ext={selectedFile.extension} size="lg" />
                    <p className="text-xs text-[#8b90a3] mt-3">
                      {selectedFile.tax.driveWebViewLink
                        ? "เก็บไฟล์ไว้บน Google Drive"
                        : "ไม่พบไฟล์พรีวิวในเครื่อง"}
                    </p>
                  </div>
                )}
              </div>

              {/* File Title + Quick Actions */}
              <div className="flex items-start gap-2.5 mb-3">
                <DocTypeIcon ext={selectedFile.extension} size="sm" />
                <div className="min-w-0 flex-1">
                  <p className="text-[13.5px] font-bold text-[#161822] break-words leading-snug">
                    {selectedFile.name}
                  </p>
                  <div className="mt-1.5 flex items-center gap-2">
                    <StatusBadge status={selectedFile.tax.status} />
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => toggleFavorite(selectedFile)}
                  className="p-1.5 rounded-lg hover:bg-[#f5f6fa] cursor-pointer"
                >
                  <Star
                    className={`w-4 h-4 ${
                      selectedFile.isFavorite
                        ? "fill-amber-400 text-amber-400"
                        : "text-[#9aa0b4]"
                    }`}
                  />
                </button>
              </div>

              <div className="flex items-center gap-2 mb-5">
                {selectedFile.blobFileName && (
                  <a
                    href={`/api/files/${selectedFile.id}/content`}
                    target="_blank"
                    rel="noreferrer"
                    className="flex-1 h-8 rounded-lg bg-[#4f5bf8] hover:bg-[#404ce6] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    เปิดเต็มจอ
                  </a>
                )}
                {selectedFile.tax.driveWebViewLink && (
                  <a
                    href={selectedFile.tax.driveWebViewLink}
                    target="_blank"
                    rel="noreferrer"
                    className="flex-1 h-8 rounded-lg bg-[#f5f6fa] hover:bg-[#ebedf5] text-[#161822] text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition"
                  >
                    Google Drive
                  </a>
                )}
                <button
                  type="button"
                  onClick={() => startEditMetadata(selectedFile)}
                  title="แก้ไขข้อมูลภาษี"
                  className="h-8 px-2.5 rounded-lg bg-[#f5f6fa] hover:bg-[#ebedf5] text-[#555a6e] inline-flex items-center justify-center cursor-pointer"
                >
                  <Pencil className="w-3.5 h-3.5" />
                </button>
              </div>

              {/* Description */}
              <div className="mb-5">
                <h3 className="text-[12.5px] font-bold text-[#161822] mb-1.5">
                  รายละเอียด
                </h3>
                <p className="text-[12.5px] text-[#767b8e] leading-relaxed">
                  {selectedFile.description || "ใบกำกับภาษี (VAT)"}
                </p>
              </div>

              {/* Properties / Edit Form */}
              <div className="border-t border-[#eef0f6] pt-4">
                <div className="flex items-center justify-between mb-3">
                  <h3 className="text-[12.5px] font-bold text-[#161822]">
                    ข้อมูลใบกำกับภาษี (VAT)
                  </h3>
                  {editingMeta && (
                    <button
                      type="button"
                      onClick={() => setEditingMeta(false)}
                      className="text-xs text-[#8b90a3] hover:text-[#161822] cursor-pointer"
                    >
                      ยกเลิก
                    </button>
                  )}
                </div>

                {editingMeta ? (
                  <div className="space-y-2.5 text-xs">
                    <label className="block">
                      <span className="text-[#767b8e]">ผู้ขาย / บริษัท</span>
                      <input
                        value={editForm.vendorName}
                        onChange={(e) =>
                          setEditForm({ ...editForm, vendorName: e.target.value })
                        }
                        className="mt-1 w-full h-8 px-2.5 rounded-lg border border-[#dde1ee] outline-none focus:border-[#4f5bf8]"
                      />
                    </label>
                    <label className="block">
                      <span className="text-[#767b8e]">เลขผู้เสียภาษี (13 หลัก)</span>
                      <input
                        value={editForm.taxId}
                        onChange={(e) =>
                          setEditForm({ ...editForm, taxId: e.target.value })
                        }
                        className="mt-1 w-full h-8 px-2.5 rounded-lg border border-[#dde1ee] outline-none focus:border-[#4f5bf8]"
                      />
                    </label>
                    <div className="grid grid-cols-2 gap-2">
                      <label className="block">
                        <span className="text-[#767b8e]">เลขที่เอกสาร</span>
                        <input
                          value={editForm.invoiceNo}
                          onChange={(e) =>
                            setEditForm({ ...editForm, invoiceNo: e.target.value })
                          }
                          className="mt-1 w-full h-8 px-2.5 rounded-lg border border-[#dde1ee] outline-none focus:border-[#4f5bf8]"
                        />
                      </label>
                      <label className="block">
                        <span className="text-[#767b8e]">วันที่เอกสาร</span>
                        <input
                          type="date"
                          value={editForm.docDate}
                          onChange={(e) =>
                            setEditForm({ ...editForm, docDate: e.target.value })
                          }
                          className="mt-1 w-full h-8 px-2 rounded-lg border border-[#dde1ee] outline-none focus:border-[#4f5bf8]"
                        />
                      </label>
                    </div>
                    <div className="grid grid-cols-3 gap-2">
                      <label className="block">
                        <span className="text-[#767b8e]">ก่อน VAT</span>
                        <input
                          type="number"
                          step="0.01"
                          value={editForm.subtotal}
                          onChange={(e) =>
                            setEditForm({ ...editForm, subtotal: e.target.value })
                          }
                          className="mt-1 w-full h-8 px-2 rounded-lg border border-[#dde1ee] outline-none focus:border-[#4f5bf8]"
                        />
                      </label>
                      <label className="block">
                        <span className="text-[#767b8e]">VAT 7%</span>
                        <input
                          type="number"
                          step="0.01"
                          value={editForm.vatAmount}
                          onChange={(e) =>
                            setEditForm({ ...editForm, vatAmount: e.target.value })
                          }
                          className="mt-1 w-full h-8 px-2 rounded-lg border border-[#dde1ee] outline-none focus:border-[#4f5bf8]"
                        />
                      </label>
                      <label className="block">
                        <span className="text-[#767b8e]">ยอดรวม</span>
                        <input
                          type="number"
                          step="0.01"
                          value={editForm.totalAmount}
                          onChange={(e) =>
                            setEditForm({ ...editForm, totalAmount: e.target.value })
                          }
                          className="mt-1 w-full h-8 px-2 rounded-lg border border-[#dde1ee] outline-none focus:border-[#4f5bf8]"
                        />
                      </label>
                    </div>
                    <label className="block">
                      <span className="text-[#767b8e]">สถานะ</span>
                      <select
                        value={editForm.status}
                        onChange={(e) =>
                          setEditForm({
                            ...editForm,
                            status: e.target.value as TaxStatus,
                          })
                        }
                        className="mt-1 w-full h-8 px-2 rounded-lg border border-[#dde1ee] outline-none focus:border-[#4f5bf8]"
                      >
                        <option value="verified">VAT ตรวจแล้ว</option>
                        <option value="needs_review">ควรตรวจซ้ำ</option>
                        <option value="password_protected">ติดรหัสผ่าน</option>
                        <option value="manual">อัปโหลดเอง</option>
                      </select>
                    </label>
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={saveMetadata}
                      className="w-full h-9 mt-2 rounded-xl bg-[#4f5bf8] hover:bg-[#404ce6] text-white font-semibold cursor-pointer disabled:opacity-50"
                    >
                      บันทึกข้อมูล
                    </button>
                  </div>
                ) : (
                  <dl className="space-y-2.5 text-[12.5px]">
                    <div className="flex justify-between gap-3">
                      <dt className="text-[#8b90a3]">ผู้ขาย / บริษัท</dt>
                      <dd className="font-semibold text-[#161822] text-right truncate">
                        {selectedFile.tax.vendorName}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-3">
                      <dt className="text-[#8b90a3]">เลขผู้เสียภาษี</dt>
                      <dd className="font-semibold text-[#161822]">
                        {selectedFile.tax.taxId}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-3">
                      <dt className="text-[#8b90a3]">เลขที่ใบกำกับภาษี</dt>
                      <dd className="font-semibold text-[#161822]">
                        {selectedFile.tax.invoiceNo}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-3">
                      <dt className="text-[#8b90a3]">วันที่เอกสาร</dt>
                      <dd className="font-semibold text-[#161822]">
                        {selectedFile.tax.docDate}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-3">
                      <dt className="text-[#8b90a3]">ยอดก่อน VAT</dt>
                      <dd className="font-semibold text-[#161822]">
                        ฿{formatMoney(selectedFile.tax.subtotal)}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-3">
                      <dt className="text-[#8b90a3]">ภาษีมูลค่าเพิ่ม 7%</dt>
                      <dd className="font-semibold text-[#4f5bf8]">
                        ฿{formatMoney(selectedFile.tax.vatAmount)}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-3">
                      <dt className="text-[#8b90a3]">ยอดรวมสุทธิ</dt>
                      <dd className="font-bold text-[#161822]">
                        ฿{formatMoney(selectedFile.tax.totalAmount)}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-3 pt-2 border-t border-[#f2f3f8]">
                      <dt className="text-[#8b90a3]">ขนาดไฟล์</dt>
                      <dd className="font-medium text-[#555a6e]">
                        {formatBytes(selectedFile.sizeBytes)}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-3">
                      <dt className="text-[#8b90a3]">อัปเดตล่าสุด</dt>
                      <dd className="font-medium text-[#555a6e]">
                        {formatDateTime(selectedFile.updatedAt)}
                      </dd>
                    </div>
                  </dl>
                )}
              </div>
            </aside>
          )}
        </div>
      </div>

      {/* FLOATING BULK PRINT / MERGE BAR */}
      {checkedSummary.count > 0 && (
        <div className="fixed bottom-5 left-1/2 -translate-x-1/2 z-40 bg-[#14151a] text-white rounded-2xl shadow-2xl border border-[#2d303f] px-4 py-3 flex items-center gap-4">
          <div className="text-xs leading-tight">
            <p className="font-bold text-white">
              เลือกแล้ว {checkedSummary.count} ใบ
            </p>
            <p className="text-[#9aa0b4]">
              VAT ฿{formatMoney(checkedSummary.totalVat)} · รวม ฿{formatMoney(checkedSummary.totalAmount)}
            </p>
          </div>
          <div className="h-6 w-px bg-[#2d303f]" />
          <button
            type="button"
            disabled={batchPrinting}
            onClick={() => handleBatchPdf(false)}
            className="h-9 px-3.5 rounded-xl bg-[#4f5bf8] hover:bg-[#404ce6] text-white text-xs font-semibold inline-flex items-center gap-1.5 transition cursor-pointer disabled:opacity-50"
          >
            <Printer className="w-3.5 h-3.5" />
            {batchPrinting ? "กำลังรวมไฟล์..." : `ปริ้นที่เลือก (${checkedSummary.count})`}
          </button>
          <button
            type="button"
            disabled={batchPrinting}
            onClick={() => handleBatchPdf(true)}
            className="h-9 px-3.5 rounded-xl bg-[#252836] hover:bg-[#313548] text-white text-xs font-semibold inline-flex items-center gap-1.5 transition cursor-pointer disabled:opacity-50"
          >
            <Download className="w-3.5 h-3.5" />
            ดาวน์โหลดรวม PDF
          </button>
          <button
            type="button"
            onClick={() => setCheckedIds([])}
            className="h-9 px-2.5 rounded-xl hover:bg-white/10 text-[#9aa0b4] hover:text-white text-xs cursor-pointer"
          >
            ยกเลิก
          </button>
        </div>
      )}

      {/* CREATE FOLDER MODAL */}
      {showCreateFolder && (
        <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-[2px] flex items-center justify-center p-4">
          <form
            onSubmit={handleCreateFolder}
            className="w-full max-w-sm bg-white rounded-2xl shadow-2xl p-6"
          >
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-base font-bold text-[#161822]">
                สร้างโฟลเดอร์ใหม่
              </h3>
              <button
                type="button"
                onClick={() => setShowCreateFolder(false)}
                className="text-[#8b90a3] hover:text-[#161822] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <label className="block text-xs text-[#767b8e] mb-1.5">
              ชื่อโฟลเดอร์ (แนะนำรูปแบบเดือน เช่น 2026-12)
            </label>
            <input
              type="text"
              required
              autoFocus
              value={newFolderName}
              onChange={(e) => setNewFolderName(e.target.value)}
              placeholder="2026-12"
              className="w-full h-10 px-3.5 rounded-xl border border-[#dde1ee] text-sm outline-none focus:border-[#4f5bf8]"
            />
            <div className="flex justify-end gap-2 mt-5">
              <button
                type="button"
                onClick={() => setShowCreateFolder(false)}
                className="h-9 px-4 rounded-xl bg-[#f5f6fa] text-xs font-semibold text-[#555a6e] cursor-pointer"
              >
                ยกเลิก
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="h-9 px-4 rounded-xl bg-[#4f5bf8] hover:bg-[#404ce6] text-xs font-semibold text-white cursor-pointer disabled:opacity-50"
              >
                สร้างโฟลเดอร์
              </button>
            </div>
          </form>
        </div>
      )}

      {/* UPLOAD MODAL */}
      {showUploadModal && (
        <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-[2px] flex items-center justify-center p-4">
          <form
            onSubmit={handleUpload}
            className="w-full max-w-md bg-white rounded-2xl shadow-2xl p-6"
          >
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-base font-bold text-[#161822]">
                อัปโหลดใบกำกับภาษี (PDF)
              </h3>
              <button
                type="button"
                onClick={() => setShowUploadModal(false)}
                className="text-[#8b90a3] hover:text-[#161822] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <label className="block border-2 border-dashed border-[#dde1ee] hover:border-[#4f5bf8] rounded-2xl p-5 text-center cursor-pointer transition bg-[#fafbfe]">
                <input
                  type="file"
                  accept=".pdf,application/pdf"
                  required
                  className="hidden"
                  onChange={(e) => setUploadFile(e.target.files?.[0] || null)}
                />
                <Upload className="w-6 h-6 text-[#4f5bf8] mx-auto mb-2" />
                <p className="font-semibold text-[#161822] text-sm">
                  {uploadFile ? uploadFile.name : "คลิกเพื่อเลือกไฟล์ PDF"}
                </p>
                <p className="text-[#8b90a3] mt-0.5">
                  {currentFolder
                    ? `จะเก็บในโฟลเดอร์ ${currentFolder.name}`
                    : "จัดเก็บเข้าโฟลเดอร์เดือนตามวันที่เอกสารอัตโนมัติ"}
                </p>
              </label>

              <div className="grid grid-cols-2 gap-2.5">
                <label className="block">
                  <span className="text-[#767b8e]">ผู้ขาย / บริษัท</span>
                  <input
                    value={uploadVendor}
                    onChange={(e) => setUploadVendor(e.target.value)}
                    placeholder="เช่น บริษัท เอบีซี จำกัด"
                    className="mt-1 w-full h-9 px-3 rounded-xl border border-[#dde1ee] outline-none focus:border-[#4f5bf8]"
                  />
                </label>
                <label className="block">
                  <span className="text-[#767b8e]">วันที่เอกสาร</span>
                  <input
                    type="date"
                    value={uploadDocDate}
                    onChange={(e) => setUploadDocDate(e.target.value)}
                    className="mt-1 w-full h-9 px-3 rounded-xl border border-[#dde1ee] outline-none focus:border-[#4f5bf8]"
                  />
                </label>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <label className="block">
                  <span className="text-[#767b8e]">เลขผู้เสียภาษี</span>
                  <input
                    value={uploadTaxId}
                    onChange={(e) => setUploadTaxId(e.target.value)}
                    placeholder="13 หลัก"
                    className="mt-1 w-full h-9 px-3 rounded-xl border border-[#dde1ee] outline-none focus:border-[#4f5bf8]"
                  />
                </label>
                <label className="block">
                  <span className="text-[#767b8e]">เลขที่ใบกำกับภาษี</span>
                  <input
                    value={uploadInvoiceNo}
                    onChange={(e) => setUploadInvoiceNo(e.target.value)}
                    placeholder="INV-..."
                    className="mt-1 w-full h-9 px-3 rounded-xl border border-[#dde1ee] outline-none focus:border-[#4f5bf8]"
                  />
                </label>
              </div>

              <div className="grid grid-cols-3 gap-2">
                <label className="block">
                  <span className="text-[#767b8e]">ก่อน VAT</span>
                  <input
                    type="number"
                    step="0.01"
                    value={uploadSubtotal}
                    onChange={(e) => setUploadSubtotal(e.target.value)}
                    className="mt-1 w-full h-9 px-2.5 rounded-xl border border-[#dde1ee] outline-none focus:border-[#4f5bf8]"
                  />
                </label>
                <label className="block">
                  <span className="text-[#767b8e]">VAT 7%</span>
                  <input
                    type="number"
                    step="0.01"
                    value={uploadVat}
                    onChange={(e) => setUploadVat(e.target.value)}
                    className="mt-1 w-full h-9 px-2.5 rounded-xl border border-[#dde1ee] outline-none focus:border-[#4f5bf8]"
                  />
                </label>
                <label className="block">
                  <span className="text-[#767b8e]">ยอดรวม</span>
                  <input
                    type="number"
                    step="0.01"
                    value={uploadTotal}
                    onChange={(e) => setUploadTotal(e.target.value)}
                    className="mt-1 w-full h-9 px-2.5 rounded-xl border border-[#dde1ee] outline-none focus:border-[#4f5bf8]"
                  />
                </label>
              </div>
            </div>

            <div className="flex justify-end gap-2 mt-5">
              <button
                type="button"
                onClick={() => setShowUploadModal(false)}
                className="h-9 px-4 rounded-xl bg-[#f5f6fa] text-xs font-semibold text-[#555a6e] cursor-pointer"
              >
                ยกเลิก
              </button>
              <button
                type="submit"
                disabled={submitting || !uploadFile}
                className="h-9 px-4 rounded-xl bg-[#4f5bf8] hover:bg-[#404ce6] text-xs font-semibold text-white cursor-pointer disabled:opacity-50"
              >
                {submitting ? "กำลังอัปโหลด..." : "อัปโหลด"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
