"use client";

import { useState } from "react";
import type { NflPlayer } from "@/lib/nfl-types";
import { Segmented } from "@/components/data/segmented";
import { PREVIEW_ROWS } from "@/components/data/group-filter";
import { orderPlayers } from "@/components/nfl-order";
import {
  PlayerStatsTable,
  ROSTER_GROUPS,
  rosterGroup,
  type RosterGroupId,
} from "@/components/nfl/player-table";

/** The roster as one table per position group, each with that group's stat line. */
export function TeamRoster({
  players,
  season,
  teamName,
}: {
  players: NflPlayer[];
  season: number;
  teamName: string;
}) {
  const [filter, setFilter] = useState<RosterGroupId | "ALL">("ALL");
  const groups = ROSTER_GROUPS.map((group) => ({
    ...group,
    players: orderPlayers(players.filter((player) => rosterGroup(player.position) === group.id)),
  })).filter((group) => group.players.length > 0);
  const shown = groups.filter((group) => filter === "ALL" || group.id === filter);
  return (
    <div className="flex min-w-0 flex-col gap-4">
      <div className="no-scrollbar -mx-1 overflow-x-auto px-1 py-0.5">
        <Segmented
          label="Position group"
          value={filter}
          onValueChange={setFilter}
          options={[
            { value: "ALL" as const, label: "All" },
            ...groups.map((group) => ({
              value: group.id,
              label: group.id === "OTHER" ? "Other" : group.id,
              title: `${group.label} (${group.players.length})`,
            })),
          ]}
        />
      </div>
      {shown.map((group) => {
        const preview = filter === "ALL" && group.players.length > PREVIEW_ROWS;
        return (
          <section
            key={group.id}
            aria-label={`${teamName} ${group.label}`}
            data-preview={preview || undefined}
            className="flex flex-col"
          >
            <h3 className="flex items-baseline gap-2 text-xs font-semibold">
              {group.label}
              <span className="font-normal text-muted-foreground tabular-nums">
                {group.players.length}
              </span>
            </h3>
            <PlayerStatsTable
              players={group.players}
              season={season}
              position={group.id === "OTHER" ? null : group.players[0].position}
              label={`${teamName} ${group.label}`}
              compact
            />
            {preview && (
              <button
                type="button"
                onClick={() => setFilter(group.id)}
                className="mt-1 inline-flex min-h-9 items-center self-start rounded-md px-2 text-xs font-medium text-muted-foreground hover:bg-accent hover:text-foreground"
              >
                All {group.players.length} · {group.label}
              </button>
            )}
          </section>
        );
      })}
    </div>
  );
}
