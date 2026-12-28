"use client";

import { useState, useRef, useEffect } from "react";
import { ShieldCheck, Delete, Loader2, Lock } from "lucide-react";

interface PinLoginProps {
  onSuccess: () => void;
}

export function PinLogin({ onSuccess }: PinLoginProps) {
  const [digits, setDigits] = useState<string[]>(["", "", "", "", "", ""]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const inputRefs = useRef<Array<HTMLInputElement | null>>([]);

  useEffect(() => {
    inputRefs.current[0]?.focus();
  }, []);

  async function submitPin(pin: string) {
    if (loading) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pin }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.message || "รหัส PIN ไม่ถูกต้อง");
        setDigits(["", "", "", "", "", ""]);
        setTimeout(() => inputRefs.current[0]?.focus(), 50);
        return;
      }
      onSuccess();
    } catch {
      setError("ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์ได้ กรุณาลองใหม่");
      setDigits(["", "", "", "", "", ""]);
    } finally {
      setLoading(false);
    }
  }

  function handleChange(index: number, raw: string) {
    const cleaned = raw.replace(/\D/g, "");
    if (!cleaned) {
      const next = [...digits];
      next[index] = "";
      setDigits(next);
      return;
    }

    if (cleaned.length > 1) {
      const next = [...digits];
      for (let i = 0; i < 6; i++) {
        next[i] = cleaned[i] || "";
      }
      setDigits(next);
      const joined = next.join("");
      if (joined.length === 6) {
        submitPin(joined);
      } else {
        inputRefs.current[Math.min(cleaned.length, 5)]?.focus();
      }
      return;
    }

    const next = [...digits];
    next[index] = cleaned;
    setDigits(next);
    setError(null);

    if (index < 5) {
      inputRefs.current[index + 1]?.focus();
    } else {
      const joined = next.join("");
      if (joined.length === 6) {
        submitPin(joined);
      }
    }
  }

  function handleKeyDown(index: number, e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Backspace" && !digits[index] && index > 0) {
      const next = [...digits];
      next[index - 1] = "";
      setDigits(next);
      inputRefs.current[index - 1]?.focus();
    }
  }

  function handleKeypad(val: string) {
    if (loading) return;
    setError(null);
    if (val === "del") {
      const lastFilled = digits.findLastIndex((d) => d !== "");
      if (lastFilled >= 0) {
        const next = [...digits];
        next[lastFilled] = "";
        setDigits(next);
        inputRefs.current[lastFilled]?.focus();
      }
      return;
    }
    const firstEmpty = digits.findIndex((d) => d === "");
    if (firstEmpty === -1) return;
    const next = [...digits];
    next[firstEmpty] = val;
    setDigits(next);
    if (firstEmpty === 5) {
      submitPin(next.join(""));
    } else {
      inputRefs.current[firstEmpty + 1]?.focus();
    }
  }

  return (
    <div className="min-h-screen bg-[#14151a] flex items-center justify-center p-4">
      <div className="w-full max-w-[400px] bg-white rounded-3xl shadow-2xl p-8">
        <div className="flex flex-col items-center text-center mb-7">
          <div className="w-12 h-12 rounded-2xl bg-[#4f5bf8] text-white flex items-center justify-center shadow-lg shadow-[#4f5bf8]/25 mb-4">
            <ShieldCheck className="w-6 h-6" />
          </div>
          <h1 className="text-xl font-bold text-[#161822] tracking-tight">
            E-TAX AWAKE
          </h1>
          <p className="text-sm text-[#767b8e] mt-1">
            เข้าสู่ระบบด้วยรหัส PIN 6 หลักของ AWAKE (Root / Owner)
          </p>
        </div>

        <div className="flex items-center justify-center gap-2.5 mb-5">
          {digits.map((digit, i) => (
            <input
              key={i}
              ref={(el) => {
                inputRefs.current[i] = el;
              }}
              type="password"
              inputMode="numeric"
              maxLength={6}
              value={digit}
              disabled={loading}
              onChange={(e) => handleChange(i, e.target.value)}
              onKeyDown={(e) => handleKeyDown(i, e)}
              aria-label={`PIN digit ${i + 1}`}
              className={`w-11 h-13 text-center text-xl font-bold rounded-xl border-2 transition-all outline-none ${
                digit
                  ? "border-[#4f5bf8] bg-[#4f5bf8]/5 text-[#161822]"
                  : "border-[#e6e8f0] bg-[#f8f9fc] text-[#161822]"
              } focus:border-[#4f5bf8] focus:ring-4 focus:ring-[#4f5bf8]/15`}
            />
          ))}
        </div>

        {error && (
          <div className="mb-5 px-3.5 py-2.5 rounded-xl bg-red-50 border border-red-200/80 text-xs font-medium text-red-600 text-center">
            {error}
          </div>
        )}

        {loading && (
          <div className="mb-5 flex items-center justify-center gap-2 text-sm text-[#4f5bf8] font-medium">
            <Loader2 className="w-4 h-4 animate-spin" />
            กำลังตรวจสอบรหัสผ่าน...
          </div>
        )}

        <div className="grid grid-cols-3 gap-2.5 mt-2">
          {["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((num) => (
            <button
              key={num}
              type="button"
              disabled={loading}
              onClick={() => handleKeypad(num)}
              className="h-12 rounded-xl bg-[#f5f6fa] hover:bg-[#ebedf5] active:scale-[0.98] text-[#161822] font-semibold text-lg transition cursor-pointer disabled:opacity-50"
            >
              {num}
            </button>
          ))}
          <div className="h-12 flex items-center justify-center text-[#9aa0b4]">
            <Lock className="w-4 h-4" />
          </div>
          <button
            type="button"
            disabled={loading}
            onClick={() => handleKeypad("0")}
            className="h-12 rounded-xl bg-[#f5f6fa] hover:bg-[#ebedf5] active:scale-[0.98] text-[#161822] font-semibold text-lg transition cursor-pointer disabled:opacity-50"
          >
            0
          </button>
          <button
            type="button"
            disabled={loading}
            onClick={() => handleKeypad("del")}
            aria-label="ลบตัวเลข"
            className="h-12 rounded-xl bg-[#f5f6fa] hover:bg-red-50 hover:text-red-600 active:scale-[0.98] text-[#555a6e] flex items-center justify-center transition cursor-pointer disabled:opacity-50"
          >
            <Delete className="w-5 h-5" />
          </button>
        </div>

        <p className="text-[11px] text-[#9aa0b4] text-center mt-6">
          เชื่อมระบบบัญชีเดียวกับ awake-bakery.com
        </p>
      </div>
    </div>
  );
}
