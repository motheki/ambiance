"use client";

import { useState } from "react";
import type { NflPlayer } from "@/lib/nfl-types";
import { Segmented } from "@/components/data/segmented";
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
      {shown.map((group) => (
        <section key={group.id} aria-label={`${teamName} ${group.label}`} className="flex flex-col">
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
        </section>
      ))}
    </div>
  );
}
