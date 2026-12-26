import type { Metadata } from "next";
import { SITE_METADATA } from "@/lib/traderCopy";
import "./globals.css";

export const metadata: Metadata = {
  title: SITE_METADATA.title,
  description: SITE_METADATA.description,
  manifest: "/manifest.json",
  icons: {
    icon: [
      { url: "/brand/cropped-dcp-icon-192x192.png", sizes: "192x192", type: "image/png" },
      { url: "/brand/cropped-dcp-icon.png", sizes: "512x512", type: "image/png" },
    ],
    apple: "/brand/cropped-dcp-icon-192x192.png",
    shortcut: "/brand/cropped-dcp-icon-192x192.png",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="h-full antialiased">
      <body className="min-h-full dcp-page text-zinc-200 flex flex-col font-sans">
        {children}
      </body>
    </html>
  );
}
