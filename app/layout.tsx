import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "X Integrity Investigation",
  description: "Evidence-backed investigation of public X posts and profiles.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}

