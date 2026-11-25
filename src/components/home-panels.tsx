import "server-only";
import type { ReactNode } from "react";
import { IntentLink as Link } from "@/components/intent-link";
import { ArrowRight } from "lucide-react";
import { getFootballToday, getNflDirectory } from "@/lib/nfl-server";
import { getCfbLeaders, getCfbOverview } from "@/lib/cfb-server";
import { leagueById, type LeagueId } from "@/components/layout/nav-config";
import { RankedList } from "@/components/data/ranked-list";
import { getNflLeaders, latestResults, nextGames, ScoreTiles } from "@/components/nfl-snapshot";
import { playerHref } from "@/components/nfl-ui";
import { cfbPlayerHref, cfbTeamHref } from "@/components/cfb-ui";
import { formatCfbStat, formatCount } from "@/lib/format";
import { Skeleton } from "@/components/ui/skeleton";

const CFB_HEADLINES = ["passYds", "rushYds", "recYds"];

/** The same frame for both leagues: name and season, a snapshot, leaders, sections. */
function LeaguePanel({
  league,
  season,
  snapshotTitle,
  snapshot,
  leaders,
}: {
  league: LeagueId;
  season?: number;
  snapshotTitle: ReactNode;
  snapshot: ReactNode;
  leaders: ReactNode;
}) {
  const entry = leagueById(league);
  const sections = entry.sections.filter((section) => section.href !== entry.href);
  return (
    <section
      aria-labelledby={`${league}-panel`}
      className="flex min-w-0 flex-col gap-5 rounded-2xl border border-border bg-card p-4 shadow-elevation-1 sm:p-5"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 id={`${league}-panel`} className="text-xl font-semibold tracking-tight">
          <Link
            href={entry.href}
            transitionTypes={["nav-forward"]}
            className="inline-flex min-h-11 items-center gap-2 hover:underline"
          >
            {entry.name}
            <ArrowRight aria-hidden="true" className="size-4 text-muted-foreground" />
          </Link>
        </h2>
        {season && <p className="text-sm text-muted-foreground">{season} season</p>}
      </div>
      <div className="grid min-w-0 gap-5 xl:grid-cols-2">
        <div className="flex min-w-0 flex-col gap-2">
          <h3 className="text-sm font-medium text-muted-foreground">{snapshotTitle}</h3>
          {snapshot}
        </div>
        <div className="flex min-w-0 flex-col gap-2">
          <h3 className="text-sm font-medium text-muted-foreground">Leaders</h3>
          {leaders}
        </div>
      </div>
      <nav aria-label={`${entry.label} sections`} className="mt-auto">
        <ul className="flex flex-wrap gap-2">
          {sections.map((section) => (
            <li key={section.id}>
              <Link
                href={section.href}
                transitionTypes={["nav-forward"]}
                className="inline-flex min-h-9 items-center rounded-full border border-border px-3 text-sm font-medium hover:bg-accent"
              >
                {section.label}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
    </section>
  );
}

function Unavailable() {
  return <p className="py-6 text-sm text-muted-foreground">Data is temporarily unavailable.</p>;
}

export async function NflPanel() {
  let directory;
  let leaders;
  let today;
  try {
    [directory, leaders, today] = await Promise.all([
      getNflDirectory(undefined, "games"),
      getNflLeaders(undefined, 1),
      getFootballToday(),
    ]);
  } catch {
    return (
      <LeaguePanel league="nfl" snapshotTitle="Latest" snapshot={<Unavailable />} leaders={null} />
    );
  }
  const results = directory ? latestResults(directory.games, today) : null;
  const shown = results?.games.length
    ? results
    : directory
      ? nextGames(directory.games, today)
      : null;
  const season = directory?.season;
  const abbreviation = new Map(
    (directory?.teams ?? []).map((team) => [team.id, team.abbreviation ?? team.name]),
  );
  return (
    <LeaguePanel
      league="nfl"
      season={season}
      snapshotTitle={shown?.label ?? "Latest"}
      snapshot={
        shown?.games.length && directory ? (
          <ScoreTiles
            games={shown.games.slice(0, 6)}
            teams={directory.teams}
            className="grid-cols-2 sm:grid-cols-3 xl:grid-cols-2"
          />
        ) : (
          <Unavailable />
        )
      }
      leaders={
        <RankedList
          ranked={false}
          label="NFL leaders"
          rows={leaders.flatMap((category) =>
            category.rows.slice(0, 1).map((player) => ({
              key: category.key,
              name: player.name,
              href: playerHref(player.id, season),
              image: player.headshot,
              imageKind: "headshot" as const,
              detail: [category.label, player.team && abbreviation.get(player.team)]
                .filter(Boolean)
                .join(" · "),
              value: formatCount(player[category.key]),
            })),
          )}
        />
      }
    />
  );
}

export async function CollegePanel() {
  let overview;
  let leaders;
  try {
    [overview, leaders] = await Promise.all([getCfbOverview(), getCfbLeaders()]);
  } catch {
    return (
      <LeaguePanel
        league="college"
        snapshotTitle="AP Top 25"
        snapshot={<Unavailable />}
        leaders={null}
      />
    );
  }
  const season = overview?.season ?? leaders?.season;
  const categories = (leaders?.categories ?? []).filter((category) =>
    CFB_HEADLINES.includes(category.key),
  );
  return (
    <LeaguePanel
      league="college"
      season={season}
      snapshotTitle={overview?.poll ? `AP Top 25 · ${overview.poll.label}` : "AP Top 25"}
      snapshot={
        overview?.poll && season ? (
          <RankedList
            label="AP Top 25, top five"
            rows={overview.poll.ranks.slice(0, 5).map((entry) => ({
              key: `${entry.rank}-${entry.name}`,
              rank: entry.rank,
              name: entry.name,
              href: entry.teamId ? cfbTeamHref(entry.teamId, season) : undefined,
              image: entry.teamId
                ? `https://a.espncdn.com/i/teamlogos/ncaa/500/${entry.teamId}.png`
                : null,
              imageKind: "logo" as const,
              detail: entry.record,
              value: formatCount(entry.points),
            }))}
          />
        ) : (
          <Unavailable />
        )
      }
      leaders={
        season ? (
          <RankedList
            ranked={false}
            label="College leaders"
            rows={categories.flatMap((category) =>
              category.rows.slice(0, 1).map((row) => ({
                key: category.key,
                name: row.name,
                href: cfbPlayerHref(row.playerId, season),
                imageKind: "headshot" as const,
                detail: `${category.label} · ${row.team}`,
                value: formatCfbStat(row.value, category.format),
              })),
            )}
          />
        ) : null
      }
    />
  );
}

export function PanelSkeleton() {
  return (
    <div
      aria-hidden="true"
      className="flex h-[26rem] flex-col gap-4 rounded-2xl border border-border bg-card p-5"
    >
      <Skeleton className="h-6 w-40" />
      <div className="grid flex-1 gap-4 xl:grid-cols-2">
        <Skeleton className="h-full" />
        <Skeleton className="h-full" />
      </div>
    </div>
  );
}
