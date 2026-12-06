import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./globals.css";

// The cafe's name lives in the database (ADR 0001), so pages that know the
// cafe set their own title. This is only the fallback.
export const metadata: Metadata = {
  title: "Catering",
  description: "Corporate catering and accounts.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en-AU" className="h-full antialiased">
      <body className="flex min-h-full flex-col bg-white text-neutral-900">
        {children}
      </body>
    </html>
  );
}
