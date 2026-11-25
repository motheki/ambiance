import { PageHeader } from "@/components/layout/page-header";
import { InfoTip } from "@/components/layout/info-tip";
import { SeasonPicker } from "@/components/season-picker";
import { LeaderTabs } from "@/components/nfl/leader-tabs";
import { CfbEmpty, CfbProvenance } from "@/components/cfb-shared";
import { BOARD_GRID, CfbLeaderBoard } from "@/components/college/leader-board";
import type { CfbLeaderCategory, CfbLeaders } from "@/lib/cfb-types";

/** The NFL leaders page's tabs, filled with the college categories. */
export const CFB_LEADER_GROUPS = [
  { id: "passing", label: "Passing", keys: ["passYds", "passTd", "rating"] },
  { id: "rushing", label: "Rushing", keys: ["rushYds", "rushTd", "ypc"] },
  { id: "receiving", label: "Receiving", keys: ["recYds", "rec", "recTd"] },
  { id: "defense", label: "Defense", keys: ["tackles", "sacks", "tfl", "defInt"] },
  { id: "special", label: "Special teams", keys: ["fgm", "puntAvg"] },
];
const BOARD_ROWS = 10;

export function leaderGroups(categories: CfbLeaderCategory[]) {
  const byKey = new Map(categories.map((category) => [category.key, category]));
  const listed = new Set(CFB_LEADER_GROUPS.flatMap((group) => group.keys));
  const groups = CFB_LEADER_GROUPS.map((group) => ({
    ...group,
    categories: group.keys.flatMap((key) => byKey.get(key) ?? []),
  }));
  const other = categories.filter((category) => !listed.has(category.key));
  if (other.length) groups.push({ id: "other", label: "Other", keys: [], categories: other });
  return groups.filter((group) => group.categories.length > 0);
}

export function CfbLeadersPage({ leaders }: { leaders: CfbLeaders }) {
  const { season } = leaders;
  const groups = leaderGroups(leaders.categories);
  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Leaders"
        meta={
          <>
            <span>{season} season · FBS</span>
            <InfoTip label="About the leaders">
              Every game with an ESPN box score, bowls and playoffs included. GP counts games in
              which the player has a box-score line. Rate statistics list qualified players only.
            </InfoTip>
          </>
        }
        actions={
          <SeasonPicker pathname="/college/leaders" selected={season} seasons={leaders.seasons} />
        }
      />
      {groups.length ? (
        <LeaderTabs
          groups={groups.map((group) => ({
            id: group.id,
            label: group.label,
            content: (
              <div className={BOARD_GRID}>
                {group.categories.map((category) => (
                  <CfbLeaderBoard
                    key={category.key}
                    category={category}
                    season={season}
                    limit={BOARD_ROWS}
                  />
                ))}
              </div>
            ),
          }))}
        />
      ) : (
        <CfbEmpty>No leaders yet. Leaders appear once box scores are recorded.</CfbEmpty>
      )}
      <CfbProvenance retrievedAt={leaders.retrievedAt} />
    </div>
  );
}
