import { getFootballToday } from "@/lib/nfl-server";
import { DataReveal } from "@/components/page-transition";
import { CfbNoSeason } from "@/components/cfb-empty";
import { BROWSE_PAGE_SIZE, CfbPlayersTable, CfbSearchResults } from "@/components/cfb-search";
import { CfbPlayerFilters } from "@/components/college/player-filters";
import {
  CfbLoading,
  CfbNote,
  CfbUnavailable,
  param,
  readCfbSeason,
  type CfbPageProps,
} from "@/components/cfb-shared";
import { isCfbId } from "@/components/cfb-ui";
import { PageHeader } from "@/components/layout/page-header";
import { getCfbPlayers, getCfbSeasons, getCfbTeams, searchCfb } from "@/lib/cfb-server";
import { CFB_GROUPS, type CfbGroup } from "@/lib/cfb/metrics";

export const metadata = {
  title: "College players",
  description: "Search and browse FBS players by position group, team and season.",
};
const title = "Players";
/** Pages walk the backend cursor; deep pages are a search away. */
const MAX_PAGE = 40;
/** Groups that only exist for seasons without roster positions are offered when used. */
const LISTED: CfbGroup[] = ["QB", "RB", "WR", "TE", "DL", "LB", "DB", "K", "P"];

async function browse(input: { season?: number; group?: string; teamId?: string }, page: number) {
  let cursor: string | undefined;
  for (let n = 1; ; n++) {
    const result = await getCfbPlayers({
      ...input,
      cursor,
      limit: BROWSE_PAGE_SIZE,
    });
    if (!result || n === page || !result.cursor) return { result, page: n };
    cursor = result.cursor;
  }
}

async function Content({ searchParams }: CfbPageProps) {
  const [requested, query] = await Promise.all([
    readCfbSeason(searchParams, getFootballToday()),
    searchParams,
  ]);
  const q = param(query.q, 64);
  const group = (CFB_GROUPS as readonly string[]).includes(param(query.group, 4))
    ? param(query.group, 4)
    : "";
  const team = isCfbId(param(query.team, 12)) ? param(query.team, 12) : "";
  const page = Math.min(MAX_PAGE, Math.max(1, Number(param(query.page, 3)) || 1));
  let directory;
  let listing;
  let search;
  let seasons: number[] = [];
  try {
    [directory, listing, search] = await Promise.all([
      getCfbTeams(requested),
      q
        ? null
        : browse(
            {
              season: requested,
              group: group || undefined,
              teamId: team || undefined,
            },
            page,
          ),
      q ? searchCfb(q, requested) : null,
    ]);
    if (!directory) seasons = await getCfbSeasons();
  } catch {
    return <CfbUnavailable title={title} />;
  }
  if (!directory)
    return (
      <CfbNoSeason
        title={title}
        pathname="/college/players"
        seasons={seasons}
        requested={requested}
      />
    );
  const season = directory.season;
  const fbs = directory.fbs.flatMap((conference) => conference.teams);
  const teams = new Map(
    fbs.map((entry) => [entry.teamId, { abbreviation: entry.abbreviation, logo: entry.logo }]),
  );
  const groups = [...LISTED, ...(group && !LISTED.includes(group as CfbGroup) ? [group] : [])];
  return (
    <div data-testid="cfb-players-content" className="flex flex-col gap-4">
      <PageHeader title={title} meta={<span>{season} season · FBS</span>} />
      <CfbPlayerFilters
        season={season}
        seasons={directory.seasons}
        group={group}
        team={teams.has(team) ? team : ""}
        groups={groups.map((value) => ({ value, label: value }))}
        teams={[...fbs]
          .sort((a, b) => a.name.localeCompare(b.name))
          .map((entry) => ({ value: entry.teamId, label: entry.name }))}
      />
      {search ? (
        <CfbSearchResults result={search} query={q} />
      ) : listing?.result ? (
        <CfbPlayersTable
          players={listing.result.players}
          season={season}
          group={group}
          page={listing.page}
          hasMore={Boolean(listing.result.cursor) && listing.page < MAX_PAGE}
          teams={teams}
          params={{ group, team }}
        />
      ) : null}
      <CfbNote>
        Player statistics cover FBS programs. GP counts games in which the player has a box-score
        line.
      </CfbNote>
    </div>
  );
}

export default function CollegePlayersPage(props: CfbPageProps) {
  return (
    <div data-testid="cfb-players-shell" className="flex flex-col gap-4">
      <DataReveal fallback={<CfbLoading title="College players" />}>
        <Content {...props} />
      </DataReveal>
    </div>
  );
}
