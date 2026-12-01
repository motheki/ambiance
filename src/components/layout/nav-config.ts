/**
 * The site map as data. The header, footer, home hub and breadcrumbs all read
 * it, so a new section is one entry here. Only list pages that exist.
 */
export type LeagueId = "nfl" | "college";
export type NavSection = { id: string; label: string; href: string };
export type League = {
  id: LeagueId;
  label: string;
  name: string;
  href: string;
  sections: NavSection[];
};

export const LEAGUES: League[] = [
  {
    id: "nfl",
    label: "NFL",
    name: "NFL",
    href: "/nfl",
    sections: [
      { id: "overview", label: "Overview", href: "/nfl" },
      { id: "players", label: "Players", href: "/nfl/players" },
      { id: "teams", label: "Teams", href: "/nfl/teams" },
      { id: "games", label: "Games", href: "/nfl/games" },
      { id: "leaders", label: "Leaders", href: "/nfl/leaders" },
    ],
  },
  {
    id: "college",
    label: "College",
    name: "College football",
    href: "/college",
    sections: [
      { id: "overview", label: "Overview", href: "/college" },
      { id: "players", label: "Players", href: "/college/players" },
      { id: "teams", label: "Teams", href: "/college/teams" },
      { id: "games", label: "Games", href: "/college/games" },
      { id: "leaders", label: "Leaders", href: "/college/leaders" },
      { id: "recruiting", label: "Recruiting", href: "/college/recruiting" },
    ],
  },
];

export const GLOBAL_LINKS = [{ label: "Data sources", href: "/sources" }];

export function leagueById(id: LeagueId): League {
  return LEAGUES.find((league) => league.id === id)!;
}

export function activeLeague(pathname: string | null): League | undefined {
  if (!pathname) return undefined;
  return LEAGUES.find(
    (league) => pathname === league.href || pathname.startsWith(`${league.href}/`),
  );
}

/** Overview matches only itself; other sections match their whole subtree. */
export function activeSection(pathname: string | null): NavSection | undefined {
  const league = activeLeague(pathname);
  if (!league || !pathname) return undefined;
  return league.sections
    .filter((section) =>
      section.href === league.href
        ? pathname === section.href
        : pathname === section.href || pathname.startsWith(`${section.href}/`),
    )
    .sort((a, b) => b.href.length - a.href.length)[0];
}

/** Sections of one league share seasons, so a section link keeps `?season=`. */
export function sectionHref(href: string, season?: string | null): string {
  return season && /^\d{4}$/.test(season) ? `${href}?season=${season}` : href;
}

/** Breadcrumb trail to a section, e.g. NFL › Teams. */
export function sectionCrumbs(league: LeagueId, sectionId?: string, season?: number) {
  const entry = leagueById(league);
  const crumbs = [
    {
      label: entry.label,
      href: sectionHref(entry.href, season ? String(season) : null),
    },
  ];
  const section = entry.sections.find((item) => item.id === sectionId && item.href !== entry.href);
  if (section)
    crumbs.push({
      label: section.label,
      href: sectionHref(section.href, season ? String(season) : null),
    });
  return crumbs;
}
