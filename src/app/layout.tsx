import type { Metadata, Viewport } from "next";
import { Geist_Mono } from "next/font/google";
import { UiAgent } from "@/components/ui-agent";
import { SiteHeader } from "@/components/site-header";
import { SiteFooter } from "@/components/layout/site-footer";
import { RouteTransition } from "@/components/page-transition";
import { cn } from "@/lib/utils";
import "./globals.css";
const geistMono = Geist_Mono({
  subsets: ["latin"],
  variable: "--font-geist-mono",
});
export const metadata: Metadata = {
  title: {
    default: "Counter Culture · NFL and college football statistics",
    template: "%s · Counter Culture",
  },
  description:
    "NFL and college football players, teams, games and stat leaders, from published public records.",
};
export const viewport: Viewport = {
  // Content may run under the notch and home indicator; the shell pads by the safe-area insets.
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#eadfcf" },
    { media: "(prefers-color-scheme: dark)", color: "#211c17" },
  ],
};
export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={cn("font-sans", geistMono.variable)}>
      <body className="flex min-h-dvh flex-col font-sans">
        <UiAgent />
        <SiteHeader />
        <main id="main-content" className="site-main">
          <RouteTransition>{children}</RouteTransition>
        </main>
        <SiteFooter />
      </body>
    </html>
  );
}
