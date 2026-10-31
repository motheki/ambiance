import type { Metadata } from "next";
import Link from "next/link";
import { SiteHeader } from "@/components/site-header";
import { Separator } from "@/components/ui/separator";
import "./globals.css";
import { Geist } from "next/font/google";
import { cn } from "@/lib/utils";

const geist = Geist({ subsets: ["latin"], variable: "--font-geist-sans" });

export const metadata: Metadata = {
  title: { default: "NFL Explorer · Ambiance", template: "%s · Ambiance" },
  description:
    "Explore public NFL player statistics, season leaders, teams, and game results. Search locally in your browser with transparent sources and position-percentile ratings.",
};
export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={cn("font-sans", geist.variable)}>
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
            <span className="mr-2 text-foreground">ambiance.</span>
            Public NFL statistics. Independent, not affiliated with the NFL.
          </span>
          <span>
            Statistics via nflverse and credited public sources.{" "}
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
