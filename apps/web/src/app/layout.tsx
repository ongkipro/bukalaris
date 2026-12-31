import type { Metadata } from "next";
import appleIcon from "@/components/brand/apple-icon.png";
import icon from "@/components/brand/icon.svg";
import "./globals.css";

export const metadata: Metadata = {
  title: "Bukalaris",
  description: "bukalaris.com | Buka toko langsung laris",
  // Served from /_next/static, the one path every host answers alike; a store with a logo replaces them (`storeIcon`).
  icons: { icon: [{ url: "/favicon.ico", sizes: "32x32" }, { url: icon.src, type: "image/svg+xml" }], apple: appleIcon.src },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="id" className="h-full antialiased">
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
