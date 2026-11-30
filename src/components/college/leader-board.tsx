import { RankedList } from "@/components/data/ranked-list";
import { InfoTip } from "@/components/layout/info-tip";
import { formatCfbStat } from "@/lib/format";
import { cfbLogo, cfbPlayerHref } from "@/components/cfb-ui";
import type { CfbLeaderCategory } from "@/lib/cfb-types";

/** Rank by value; ties share a rank, as in the NFL boards. */
function ranks(values: number[]) {
  return values.map((value) => values.indexOf(value) + 1);
}

/** One statistic's top players as a short ranked list; the team logo carries identity. */
export function CfbLeaderBoard({
  category,
  season,
  limit = 5,
  showTeam = true,
  headshots,
  headingLevel = 3,
}: {
  category: CfbLeaderCategory;
  season: number;
  limit?: number;
  /** Off on a team page, where every row is the same team. */
  showTeam?: boolean;
  /** Player photos by id, used in place of team logos when known. */
  headshots?: Map<string, string | null>;
  headingLevel?: 2 | 3;
}) {
  const Heading = `h${headingLevel}` as "h2" | "h3";
  const rows = category.rows.slice(0, limit);
  const rank = ranks(rows.map((row) => row.value));
  return (
    <section
      aria-label={`${category.label} leaders`}
      data-slot="card"
      className="flex min-w-0 flex-col gap-1 rounded-xl bg-card px-3 pt-2.5 pb-1 dotted-card"
    >
      <div className="flex min-h-7 items-center justify-between gap-2">
        <Heading className="text-sm font-semibold">{category.label}</Heading>
        {category.minimum && (
          <InfoTip label={`${category.label} qualification`}>{category.minimum}</InfoTip>
        )}
      </div>
      {rows.length ? (
        <RankedList
          label={`${category.label} leaders, ${season}`}
          rows={rows.map((row, index) => ({
            key: row.playerId,
            rank: rank[index],
            name: row.name,
            href: cfbPlayerHref(row.playerId, season),
            image: headshots ? (headshots.get(row.playerId) ?? null) : cfbLogo(row.teamId),
            imageKind: headshots ? ("headshot" as const) : ("logo" as const),
            detail: [showTeam ? row.team : null, row.position].filter(Boolean).join(" · "),
            value: formatCfbStat(row.value, category.format),
          }))}
        />
      ) : (
        <p className="py-6 text-center text-sm text-muted-foreground">No qualifying players</p>
      )}
    </section>
  );
}

/**
 * Boards share the row: auto-fit collapses unused tracks, so a tab with three
 * boards spreads them across the page instead of leaving empty columns.
 */
export const BOARD_GRID = "grid grid-cols-[repeat(auto-fit,minmax(min(16rem,100%),1fr))] gap-3";
