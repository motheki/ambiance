import "server-only";
import { getNflSnapshot, getPlayerProfile } from "@/lib/nfl-server";
import { getNflTeams } from "@/lib/nfl-teams-server";
import { getCfbPlayer, getCfbSnapshot } from "@/lib/cfb-server";
import { playerHref } from "@/components/nfl-ui";
import { cfbLogo, cfbPlayerHref } from "@/components/cfb-ui";
import { leagueById, type LeagueId } from "@/components/layout/nav-config";
import { buildDecks, leaderItems, type LeaderInput, type OrbitItem } from "@/components/hero/deck";
import { OrbitCards } from "@/components/hero/orbit-cards";

/**
 * Each statistic's leader gets a portrait when their profile has one. The
 * profile is the one their own page reads, so it is cached once for both. A
 * profile that cannot be read leaves the card with the team's logo.
 */
async function portraits(
  categories: LeaderInput["categories"],
  portrait: (playerId: string) => Promise<string | null | undefined>,
) {
  const leaders = categories.flatMap((category) => category.rows.slice(0, 1));
  return new Map(
    await Promise.all(
      leaders.map(
        async (row) =>
          [row.playerId, (await portrait(row.playerId).catch(() => null)) ?? null] as const,
      ),
    ),
  );
}

/** The leaders page as the panel below links to it, so the ring adds no page to prefetch. */
const leadersHref = (league: LeagueId) =>
  leagueById(league).sections.find((section) => section.id === "leaders")?.href ??
  leagueById(league).href;

async function nflItems(): Promise<OrbitItem[]> {
  const snapshot = await getNflSnapshot();
  if (!snapshot) return [];
  const { season, leaders: categories } = snapshot;
  const [teams, headshots] = await Promise.all([
    getNflTeams(season).catch(() => []),
    portraits(categories, async (id) => (await getPlayerProfile(id, season))?.player.headshot),
  ]);
  const logos = new Map(teams.map((team) => [team.id, team.logo ?? null]));
  return leaderItems({
    league: "nfl",
    categories,
    playerHref: (id) => playerHref(id, season),
    leadersHref: leadersHref("nfl"),
    logo: (teamId) => (teamId ? (logos.get(teamId) ?? null) : null),
    headshots,
  });
}

async function collegeItems(): Promise<OrbitItem[]> {
  const snapshot = await getCfbSnapshot();
  if (!snapshot) return [];
  const { season, leaders: categories } = snapshot;
  return leaderItems({
    league: "college",
    categories,
    playerHref: (id) => cfbPlayerHref(id, season),
    leadersHref: leadersHref("college"),
    logo: cfbLogo,
    headshots: await portraits(
      categories,
      async (id) => (await getCfbPlayer(id, season))?.player.headshot,
    ),
  });
}

/** The cards for the ring, from the same snapshots the panels below read. No data, no cards. */
export async function HeroDeck() {
  const [nfl, college] = await Promise.all([
    nflItems().catch(() => []),
    collegeItems().catch(() => []),
  ]);
  const decks = buildDecks(nfl, college);
  return decks.all.length ? <OrbitCards decks={decks} /> : null;
}
