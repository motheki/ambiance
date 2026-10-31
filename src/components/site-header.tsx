"use client";

import { Suspense } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import Image from "next/image";
import { CalendarDays, Search, Users } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import {
  NavigationMenu,
  NavigationMenuItem,
  NavigationMenuLink,
  NavigationMenuList,
} from "@/components/ui/navigation-menu";

const links = [
  { href: "/", label: "Players", icon: Search },
  { href: "/teams", label: "Teams", icon: Users },
  { href: "/games", label: "Games", icon: CalendarDays },
];

function HeaderNavigation({ pathname }: { pathname: string | null }) {
  return (
    <NavigationMenu
      aria-label="Main navigation"
      className="order-last max-w-full basis-full justify-start sm:order-none sm:max-w-max sm:basis-auto"
    >
      <NavigationMenuList className="flex-wrap justify-start gap-1 sm:gap-2">
        {links.map(({ href, label, icon: Icon }) => (
          <NavigationMenuItem key={href}>
            <NavigationMenuLink
              render={<Link href={href} transitionTypes={["nav-lateral"]} />}
              active={
                pathname === href ||
                (href === "/"
                  ? !!pathname?.startsWith("/players/")
                  : !!pathname?.startsWith(`${href}/`))
              }
              aria-current={pathname === href ? "page" : undefined}
              className="min-h-11 flex-row items-center gap-2 px-3 py-2.5"
            >
              <Icon aria-hidden="true" className="hidden sm:block" />
              {label}
            </NavigationMenuLink>
          </NavigationMenuItem>
        ))}
      </NavigationMenuList>
    </NavigationMenu>
  );
}

function ActiveNavigation() {
  return <HeaderNavigation pathname={usePathname()} />;
}

export function SiteHeader() {
  return (
    <header
      style={{ viewTransitionName: "site-header" }}
      className="border-b bg-background/80"
    >
      <a
        href="#main-content"
        className="sr-only z-50 rounded bg-primary p-3 text-primary-foreground focus:not-sr-only focus:absolute"
      >
        Skip to content
      </a>
      <div className="mx-auto flex max-w-[1480px] flex-wrap items-center justify-between gap-4 px-4 py-4 sm:px-8 lg:px-10">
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
          <Badge variant="outline">NFL statistics</Badge>
        </div>
      </div>
    </header>
  );
}
