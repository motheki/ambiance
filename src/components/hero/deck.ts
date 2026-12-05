import type { LeagueId } from "@/components/layout/nav-config";
import type { Chapter } from "@/components/hero/orbit";
import { formatCfbStat, type CfbFormatName } from "@/lib/format";

/** What a card on the ring shows: a player with one statistic, or a small chart of a leaderboard. */
export type OrbitItem =
  | {
      kind: "player";
      key: string;
      league: LeagueId;
      href: string;
      name: string;
      image: string | null;
      imageKind: "headshot" | "logo";
      /** Position and team. */
      detail: string;
      stat: string;
      value: string;
    }
  | {
      kind: "chart";
      key: string;
      league: LeagueId;
      href: string;
      title: string;
      bars: { name: string; value: string; share: number }[];
    };
export type OrbitDecks = Record<Chapter, OrbitItem[]>;

export type LeaderInput = {
  league: LeagueId;
  categories: {
    key: string;
    label: string;
    format: CfbFormatName;
    rows: {
      playerId: string;
      name: string;
      position: string | null;
      team: string | null;
      teamId: string | null;
      value: number;
    }[];
  }[];
  playerHref(playerId: string): string;
  leadersHref: string;
  logo(teamId: string | null): string | null;
  /** Portraits by player id, where one was found. */
  headshots?: ReadonlyMap<string, string | null>;
};

/** "Amon-Ra St. Brown" is "St. Brown" on a chart's axis; a single name stays whole. */
export function shortName(name: string): string {
  const [, ...rest] = name.trim().split(/\s+/);
  return rest.length ? rest.join(" ") : name.trim();
}

/**
 * A league's cards: for each headline statistic, its leader as a player card
 * and its top rows as a chart. Players and charts alternate, and a statistic's
 * two cards are kept apart, so a few seats show a mix.
 */
export function leaderItems(input: LeaderInput): OrbitItem[] {
  const categories = input.categories.filter((category) => category.rows.length > 0);
  const players = categories.map((category): OrbitItem => {
    const [row] = category.rows;
    const headshot = input.headshots?.get(row.playerId) ?? null;
    return {
      kind: "player",
      key: `${input.league}:player:${category.key}`,
      league: input.league,
      href: input.playerHref(row.playerId),
      name: row.name,
      image: headshot ?? input.logo(row.teamId),
      imageKind: headshot ? "headshot" : "logo",
      detail: [row.position, row.team].filter(Boolean).join(" · "),
      stat: category.label,
      value: formatCfbStat(row.value, category.format),
    };
  });
  const charts = categories.map((category): OrbitItem => {
    const top = Math.max(...category.rows.map((row) => row.value));
    return {
      kind: "chart",
      key: `${input.league}:chart:${category.key}`,
      league: input.league,
      href: input.leadersHref,
      title: category.label,
      bars: category.rows.slice(0, 3).map((row) => ({
        name: shortName(row.name),
        value: formatCfbStat(row.value, category.format),
        share: top > 0 ? Math.max(0, row.value) / top : 0,
      })),
    };
  });
  const offset = Math.ceil(categories.length / 2);
  return categories.flatMap((_, index) => [
    players[index],
    charts[(index + offset) % categories.length],
  ]);
}

/** The opening mixes both leagues; a league with nothing to show borrows the mix. */
export function buildDecks(nfl: OrbitItem[], college: OrbitItem[]): OrbitDecks {
  const all = Array.from({ length: Math.max(nfl.length, college.length) }, (_, index) => [
    nfl[index],
    college[index],
  ])
    .flat()
    .filter((item) => item !== undefined);
  return { all, nfl: nfl.length ? nfl : all, college: college.length ? college : all };
}
