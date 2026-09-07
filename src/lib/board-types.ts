import type {
  Baselines,
  Coaches,
  EditorialNote,
  LeagueSettings,
  Player,
  Ranked,
} from "./model";
import type { Manifest } from "./sources";

export type BoardPlayer = Ranked<Player>;
export type BoardLeague = LeagueSettings & { rounds: number };

/** The complete build artifact, not a reduced UI projection. */
export interface Board {
  season: number;
  built_at: string;
  ranking_date: string;
  projection_date: string;
  editorial_date: string | null;
  offline: boolean;
  model: string;
  league: BoardLeague;
  players: BoardPlayer[];
  teams: Record<string, Coaches>;
  prior_teams: Record<string, Coaches>;
  team_notes: Record<string, EditorialNote>;
  baselines: Baselines;
  sources: Manifest;
  warnings: string[];
  coverage: {
    players: number;
    teams: number;
    projections: number;
    history: number;
    injury_history: number;
    headlines: number;
    adp: number;
    market_order: number;
  };
  /** Set by MotherDuck publication; absent from original JSON build artifacts. */
  snapshotId?: string;
}

export type BoardMetadata = Omit<Board, "players" | "snapshotId">;
export type PickOwner = "mine" | "taken";
export interface DraftPick {
  id: string;
  owner: PickOwner;
}

/** Version-1 backups require validation; mismatched Convex snapshot IDs need reviewed migration. */
export interface DraftState {
  version: 1;
  season: number;
  league: BoardLeague;
  seat: number | null;
  picks: DraftPick[];
  /** Legacy backups omit this; validation binds them to the current snapshot. */
  boardId?: string;
}

export interface SavedDraft {
  state: DraftState;
  revision: number;
}
