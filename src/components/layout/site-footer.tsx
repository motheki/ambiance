import Link from "next/link";
import { GLOBAL_LINKS, LEAGUES } from "@/components/layout/nav-config";

type FooterColumn = {
  id: string;
  title: string;
  links: { label: string; href: string }[];
};

const COLUMNS: FooterColumn[] = [
  ...LEAGUES.map((league) => ({
    id: league.id,
    title: league.label,
    links: league.sections,
  })),
  { id: "data", title: "Data", links: GLOBAL_LINKS },
];

/**
 * The same on every page: the brand, then one column per league and one for
 * the data sources. Three columns sit under the brand on phones and beside it
 * from tablets up.
 */
export function SiteFooter() {
  return (
    <footer data-site-footer className="site-footer">
      <div className="mx-auto grid max-w-[1480px] gap-x-8 gap-y-6 px-4 sm:px-8 md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] lg:px-10">
        <div className="flex flex-col gap-1.5 text-sm">
          <Link href="/" transitionTypes={["nav-back"]} className="self-start font-semibold">
            Counter Culture<span className="text-primary">.</span>
          </Link>
          <p className="max-w-xs text-muted-foreground">
            NFL and college football statistics from published public records.
          </p>
        </div>
        <div className="grid grid-cols-3 gap-x-4 gap-y-6">
          {COLUMNS.map((column) => (
            <nav
              key={column.id}
              aria-labelledby={`footer-${column.id}`}
              className="flex min-w-0 flex-col gap-1"
            >
              <h2
                id={`footer-${column.id}`}
                className="text-xs font-semibold tracking-wide text-foreground uppercase"
              >
                {column.title}
              </h2>
              <ul className="flex flex-col text-sm">
                {column.links.map((link) => (
                  <li key={link.href}>
                    <Link
                      href={link.href}
                      transitionTypes={["nav-lateral"]}
                      className="inline-flex min-h-8 items-center text-muted-foreground hover:text-foreground hover:underline"
                    >
                      {link.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </nav>
          ))}
        </div>
      </div>
    </footer>
  );
}
