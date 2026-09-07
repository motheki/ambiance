import type { Metadata } from "next";
import Link from "next/link";
import { SiteHeader } from "@/components/site-header";
import { Separator } from "@/components/ui/separator";
import "./globals.css";
import { Geist } from "next/font/google";
import { cn } from "@/lib/utils";

const geist = Geist({ subsets: ["latin"], variable: "--font-geist-sans" });

export const metadata: Metadata = {
  title: { default: "Draft room · Ambiance", template: "%s · Ambiance" },
  description:
    "An auditable full-PPR fantasy football draft room. Live draft state, transparent rankings, and roster-aware recommendations.",
};
export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={cn("dark", "font-sans", geist.variable)}>
      <body className="min-h-screen font-sans">
        <SiteHeader />
        <main
          id="main-content"
          className="mx-auto min-h-[calc(100vh-200px)] max-w-[1480px] px-4 py-8 sm:px-8 lg:px-10"
        >
          {children}
        </main>
        <Separator />
        <footer className="mx-auto flex max-w-[1480px] flex-wrap justify-between gap-3 px-4 py-8 text-xs text-muted-foreground sm:px-8 lg:px-10">
          <span>
            Built for the pick, not the noise.{" "}
            <span className="ml-2 text-foreground">ambiance.</span>
          </span>
          <span>
            Research, not a guarantee.{" "}
            <Link
              href="/sources"
              className="ml-2 text-primary underline underline-offset-4"
            >
              Know your sources →
            </Link>
          </span>
        </footer>
      </body>
    </html>
  );
}
