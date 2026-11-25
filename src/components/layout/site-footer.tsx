import Link from "next/link";
import { GLOBAL_LINKS, LEAGUES } from "@/components/layout/nav-config";

/** Compact and the same on every page: both leagues' sections and the data sources. */
export function SiteFooter() {
  return (
    <footer data-site-footer className="site-footer">
      <div className="mx-auto flex max-w-[1480px] flex-wrap items-start justify-between gap-x-10 gap-y-4 px-4 sm:px-8 lg:px-10">
        <p className="text-sm">
          <span className="font-semibold">
            ambiance<span className="text-primary">.</span>
          </span>{" "}
          <span className="text-muted-foreground">NFL and college football statistics</span>
        </p>
        <div className="flex flex-wrap gap-x-10 gap-y-3">
          {LEAGUES.map((league) => (
            <nav key={league.id} aria-label={`${league.label} footer`}>
              <ul className="flex flex-wrap items-center gap-x-1 text-sm">
                <li className="pr-1 font-medium">{league.label}</li>
                {league.sections.map((section) => (
                  <li key={section.id}>
                    <Link
                      href={section.href}
                      transitionTypes={["nav-lateral"]}
                      className="inline-flex min-h-9 items-center px-1.5 text-muted-foreground hover:text-foreground hover:underline"
                    >
                      {section.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </nav>
          ))}
          <nav aria-label="About the data">
            <ul className="flex items-center text-sm">
              {GLOBAL_LINKS.map((link) => (
                <li key={link.href}>
                  <Link
                    href={link.href}
                    transitionTypes={["nav-lateral"]}
                    className="inline-flex min-h-9 items-center px-1.5 text-muted-foreground hover:text-foreground hover:underline"
                  >
                    {link.label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        </div>
      </div>
    </footer>
  );
}
