"use client";

import { Suspense } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import Image from "next/image";
import { CalendarDays, GraduationCap, Search, Users } from "lucide-react";
import { Badge } from "@/components/ui/badge";

const links = [
  { href: "/", label: "Players", icon: Search },
  { href: "/teams", label: "Teams", icon: Users },
  { href: "/games", label: "Games", icon: CalendarDays },
  { href: "/college", label: "College", icon: GraduationCap },
];

function HeaderNavigation({ pathname }: { pathname: string | null }) {
  return (
    <nav aria-label="Main navigation" className="order-last w-full sm:order-none sm:w-auto">
      <ul className="flex gap-1 rounded-xl border border-border bg-secondary/60 p-1">
        {links.map(({ href, label, icon: Icon }) => {
          const active =
            pathname === href ||
            (href === "/"
              ? !!pathname?.startsWith("/players/")
              : !!pathname?.startsWith(`${href}/`));
          return (
            <li key={href} className="flex-1">
              <Link
                href={href}
                prefetch={true}
                transitionTypes={["nav-lateral"]}
                aria-current={active ? "page" : undefined}
                className="flex min-h-11 items-center justify-center gap-2 rounded-lg px-1 py-2 text-sm font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground aria-[current=page]:bg-primary aria-[current=page]:text-primary-foreground min-[480px]:px-4"
              >
                {/* Four labels fit a phone only without their icons. */}
                <Icon aria-hidden="true" className="hidden size-4 min-[480px]:block" />
                {label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

function ActiveNavigation() {
  return <HeaderNavigation pathname={usePathname()} />;
}

export function SiteHeader() {
  return (
    <header
      style={{ viewTransitionName: "site-header" }}
      className="sticky top-0 z-30 border-b border-border bg-card"
    >
      <a
        href="#main-content"
        className="sr-only z-50 rounded bg-primary p-3 text-primary-foreground focus:not-sr-only focus:absolute"
      >
        Skip to content
      </a>
      <div className="mx-auto flex max-w-[1480px] flex-wrap items-center justify-between gap-2 px-4 py-2 sm:gap-4 sm:px-8 lg:px-10">
        <Link
          href="/"
          transitionTypes={["nav-back"]}
          className="flex min-h-11 items-center gap-3"
          aria-label="Ambiance home"
        >
          <span className="brand-mark relative block size-12 overflow-hidden rounded-full">
            <Image
              src="/brand/ambiance-mark.svg"
              alt=""
              width={48}
              height={48}
              preload
              unoptimized
            />
          </span>
          <span className="text-xl font-semibold tracking-tight">
            ambiance<span className="text-primary">.</span>
          </span>
        </Link>
        <Suspense fallback={<HeaderNavigation pathname={null} />}>
          <ActiveNavigation />
        </Suspense>
        <div className="hidden lg:block">
          <Badge variant="outline">NFL &amp; college statistics</Badge>
        </div>
      </div>
    </header>
  );
}
