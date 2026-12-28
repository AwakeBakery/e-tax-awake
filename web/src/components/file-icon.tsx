"use client";

import React from "react";

export function FolderIcon({ className = "w-6 h-6" }: { className?: string }) {
  return (
    <svg viewBox="0 0 28 24" fill="none" className={className} aria-hidden="true">
      <path
        d="M2.5 5.5C2.5 3.84315 3.84315 2.5 5.5 2.5H10.4C11.1 2.5 11.75 2.83 12.15 3.4L13.3 5H22.5C24.1569 5 25.5 6.34315 25.5 8V18.5C25.5 20.1569 24.1569 21.5 22.5 21.5H5.5C3.84315 21.5 2.5 20.1569 2.5 18.5V5.5Z"
        fill="#FACC15"
      />
      <path
        d="M2.5 8.5C2.5 7.39543 3.39543 6.5 4.5 6.5H23.5C24.6046 6.5 25.5 7.39543 25.5 8.5V18.5C25.5 20.1569 24.1569 21.5 22.5 21.5H5.5C3.84315 21.5 2.5 20.1569 2.5 18.5V8.5Z"
        fill="#FDE047"
      />
    </svg>
  );
}

export function DocTypeIcon({
  ext = "PDF",
  size = "md",
}: {
  ext?: string;
  size?: "sm" | "md" | "lg";
}) {
  const normalized = (ext || "PDF").toUpperCase().replace(".", "");
  const palette =
    normalized === "XLS" || normalized === "XLSX" || normalized === "CSV"
      ? { bg: "#E7F7EE", fold: "#BCE8CF", badge: "#22A06B", lines: "#86D5B0" }
      : normalized === "DOC" || normalized === "DOCX"
        ? { bg: "#E8F0FE", fold: "#C2D7FC", badge: "#3B66F5", lines: "#94B5FA" }
        : normalized === "PNG" || normalized === "JPG" || normalized === "SVG"
          ? { bg: "#F3E8FF", fold: "#DEC2FC", badge: "#9333EA", lines: "#C294FA" }
          : { bg: "#FDECEC", fold: "#F9CACA", badge: "#E14343", lines: "#F3A3A3" };

  const dims =
    size === "sm"
      ? "w-7 h-8"
      : size === "lg"
        ? "w-14 h-16"
        : "w-10 h-12";

  return (
    <div className={`relative inline-flex items-center justify-center shrink-0 ${dims}`}>
      <svg viewBox="0 0 44 52" fill="none" className="w-full h-full">
        <path
          d="M6 2C3.79086 2 2 3.79086 2 6V46C2 48.2091 3.79086 50 6 50H38C40.2091 50 42 48.2091 42 46V15L29 2H6Z"
          fill={palette.bg}
        />
        <path d="M29 2V11C29 13.2091 30.7909 15 33 15H42L29 2Z" fill={palette.fold} />
        <rect x="9" y="14" width="14" height="2.6" rx="1.3" fill={palette.lines} />
        <rect x="9" y="20" width="22" height="2.6" rx="1.3" fill={palette.lines} />
        <rect x="9" y="26" width="18" height="2.6" rx="1.3" fill={palette.lines} />
      </svg>
      <span
        style={{ backgroundColor: palette.badge }}
        className={`absolute bottom-1.5 right-0 text-white font-bold rounded-md tracking-tight shadow-xs ${
          size === "sm"
            ? "text-[7px] px-1 py-0.5"
            : size === "lg"
              ? "text-[10px] px-2 py-0.5"
              : "text-[8px] px-1.5 py-0.5"
        }`}
      >
        .{normalized.slice(0, 4)}
      </span>
    </div>
  );
}
