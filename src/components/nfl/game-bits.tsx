import type { NflGame, NflTeam } from "@/lib/nfl-types";
import { cn } from "@/lib/utils";

export type Outcome = "W" | "L" | "T";
export type TeamGame = {
  game: NflGame;
  home: boolean;
  opponent: string;
  for: number | null;
  against: number | null;
  /** Only completed games with both scores have an outcome. */
  outcome: Outcome | null;
};

export function teamGame(game: NflGame, teamId: string): TeamGame {
  const home = game.homeTeam === teamId;
  const own = home ? game.homeScore : game.awayScore;
  const other = home ? game.awayScore : game.homeScore;
  const outcome =
    game.completed && own !== null && other !== null
      ? own > other
        ? "W"
        : own < other
          ? "L"
          : "T"
      : null;
  return {
    game,
    home,
    opponent: home ? game.awayTeam : game.homeTeam,
    for: own,
    against: other,
    outcome,
  };
}

const OUTCOME_NAMES: Record<Outcome, string> = {
  W: "Win",
  L: "Loss",
  T: "Tie",
};

/** W, L or T: the letter carries the meaning; the fill only reinforces it. */
export function OutcomeChip({ outcome, className }: { outcome: Outcome; className?: string }) {
  return (
    <abbr
      title={OUTCOME_NAMES[outcome]}
      className={cn(
        "inline-flex size-5 shrink-0 items-center justify-center rounded-[5px] text-[0.6875rem] font-bold no-underline",
        outcome === "W" && "bg-primary text-primary-foreground",
        outcome === "L" && "border border-input text-muted-foreground",
        outcome === "T" && "bg-secondary text-foreground",
        className,
      )}
    >
      {outcome}
    </abbr>
  );
}

const PHASES: Record<string, string> = {
  PRE: "Preseason",
  REG: "Regular season",
  POST: "Playoffs",
};

/**
 * "W11" with its phase: REG is quiet, PRE and POST stand out so they are never
 * mixed up. A playoff game whose round is known shows the round instead of a
 * week number that only continues the regular season's count.
 */
export function WeekLabel({
  game,
  round,
  className,
}: {
  game: Pick<NflGame, "seasonType" | "week">;
  round?: { label: string; short: string };
  className?: string;
}) {
  const phase = game.seasonType;
  const chip =
    "rounded-[4px] px-1 text-[0.625rem] leading-4 font-semibold tracking-wide no-underline";
  if (round)
    return (
      <span className={cn("inline-flex items-center whitespace-nowrap", className)}>
        <abbr
          title={`Playoffs: ${round.label}`}
          className={cn(chip, "bg-secondary text-foreground ring-1 ring-input")}
        >
          {round.short}
        </abbr>
      </span>
    );
  return (
    <span
      className={cn("inline-flex items-center gap-1.5 whitespace-nowrap tabular-nums", className)}
    >
      <abbr
        title={PHASES[phase] ?? phase}
        className={cn(
          chip,
          phase === "REG"
            ? "text-muted-foreground"
            : "bg-secondary text-foreground ring-1 ring-input",
        )}
      >
        {phase}
      </abbr>
      <span>W{game.week}</span>
    </span>
  );
}

export function teamIndex(teams: NflTeam[]) {
  return new Map(teams.map((team) => [team.id, team]));
}
export function teamAbbr(id: string, teams: Map<string, NflTeam>) {
  const team = teams.get(id);
  return team?.abbreviation ?? team?.name ?? id;
}

export function shortDate(date: string, withYear = false) {
  const value = new Date(date);
  if (Number.isNaN(value.getTime())) return "—";
  return value.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    ...(withYear ? { year: "numeric" } : {}),
    timeZone: "UTC",
  });
}
export function kickoff(date: string) {
  const value = new Date(date);
  if (Number.isNaN(value.getTime()) || !/T\d{2}:\d{2}/.test(date)) return shortDate(date);
  return `${value.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" })} · ${value.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: "UTC" })} UTC`;
}

/**
 * A kickoff on two short lines, the day over the time, so a narrow row keeps
 * its room for the opponent's name.
 */
export function Kickoff({ date }: { date: string | null }) {
  const value = new Date(date ?? "");
  const known = date !== null && !Number.isNaN(value.getTime());
  const timed = known && /T\d{2}:\d{2}/.test(date);
  return (
    <span className="flex flex-col items-end text-xs leading-4 text-muted-foreground">
      <span>
        {known
          ? value.toLocaleDateString("en-US", {
              weekday: "short",
              month: "short",
              day: "numeric",
              timeZone: "UTC",
            })
          : "Date unavailable"}
      </span>
      {timed && <span>{kickoffTime(date)}</span>}
    </span>
  );
}

export function kickoffTime(date: string) {
  const value = new Date(date);
  if (Number.isNaN(value.getTime()) || !/T\d{2}:\d{2}/.test(date)) return "Time unavailable";
  return `${value.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: "UTC" })} UTC`;
}
