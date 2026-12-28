import type { Metadata } from "next";
import { Plus_Jakarta_Sans, Noto_Sans_Thai } from "next/font/google";
import "./globals.css";

const plusJakarta = Plus_Jakarta_Sans({
  subsets: ["latin"],
  variable: "--font-plus-jakarta",
  weight: ["400", "500", "600", "700"],
});

const notoThai = Noto_Sans_Thai({
  subsets: ["thai", "latin"],
  variable: "--font-noto-thai",
  weight: ["400", "500", "600", "700"],
});

export const metadata: Metadata = {
  title: "E-TAX AWAKE — คลังใบกำกับภาษี (VAT)",
  description: "ระบบจัดเก็บและจัดการใบกำกับภาษี (VAT) อัตโนมัติสำหรับ AWAKE",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="th" className={`${plusJakarta.variable} ${notoThai.variable}`}>
      <body className="antialiased selection:bg-[#4f5bf8]/15 selection:text-[#4f5bf8]">
        {children}
      </body>
    </html>
  );
}
