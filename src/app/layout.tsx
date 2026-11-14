import type { Metadata, Viewport } from "next";
import Link from "next/link";
import { UiAgent } from "@/components/ui-agent";
import { SiteHeader } from "@/components/site-header";
import { Separator } from "@/components/ui/separator";
import { Geist } from "next/font/google";
import { cn } from "@/lib/utils";
import "./globals.css";
const geist = Geist({ subsets: ["latin"], variable: "--font-geist-sans" });
export const metadata: Metadata = {
  title: { default: "Ambiance · Football in focus", template: "%s · Ambiance" },
  description:
    "Explore NFL players, teams, and games. Season statistics, game details, and career trends from available public records.",
};
export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#eadfcf" },
    { media: "(prefers-color-scheme: dark)", color: "#211c17" },
  ],
};
export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={cn("font-sans", geist.variable)}>
      <body className="min-h-screen font-sans">
        <UiAgent />
        <SiteHeader />
        <main
          id="main-content"
          className="mx-auto min-h-[calc(100vh-200px)] max-w-[1480px] px-4 py-5 sm:px-8 sm:py-6 lg:px-10"
        >
          {children}
        </main>
        <Separator />
        <footer
          style={{ viewTransitionName: "site-footer" }}
          className="mx-auto flex max-w-[1480px] flex-wrap justify-between gap-3 px-4 py-8 text-xs text-muted-foreground sm:px-8 lg:px-10"
        >
          <span>
            <span className="mr-2 font-medium text-foreground">ambiance.</span>
            Football, in focus.
          </span>
          <nav aria-label="Data information" className="flex flex-wrap gap-5">
            <Link
              href="/sources"
              transitionTypes={["nav-lateral"]}
              className="inline-flex min-h-11 items-center px-2 hover:underline"
            >
              Data sources
            </Link>
          </nav>
        </footer>
      </body>
    </html>
  );
}
