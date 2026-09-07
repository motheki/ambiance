"use client";
import type { ReactNode } from "react";
import type { Board, BoardPlayer } from "@/lib/board-types";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ExternalLink, PositionTag, fmt, panelClass } from "./board-primitives";
import { useDialogFocus } from "./use-dialog-focus";

function DetailSection({
  title,
  children,
  wide = false,
}: {
  title: string;
  children: ReactNode;
  wide?: boolean;
}) {
  return (
    <section
      className={`${panelClass} min-w-0 p-5 ${wide ? "sm:col-span-2" : ""}`}
    >
      <h3 className="mb-3 text-sm font-semibold text-foreground">{title}</h3>
      <div className="space-y-3 text-xs leading-6 text-muted-foreground">
        {children}
      </div>
    </section>
  );
}
function timestamp(value: number | null) {
  if (value == null) return "Unknown";
  const date = new Date(value);
  return Number.isFinite(date.getTime())
    ? `${date.toISOString().slice(0, 16).replace("T", " ")} UTC`
    : "Unknown";
}
export function PlayerDetails({
  board,
  player: p,
  onClose,
}: {
  board: Board;
  player: BoardPlayer | null;
  onClose: () => void;
}) {
  const focus = useDialogFocus();
  const projection = p?.projection;
  const seasons = p
    ? Object.entries(p.history).sort(([a], [b]) => b.localeCompare(a))
    : [];
  const teamNote = p ? board.team_notes[p.team] : null;
  return (
    <Dialog
      open={p !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent
        {...focus}
        className="max-h-[90dvh] overflow-y-auto sm:max-w-4xl"
      >
        {p ? (
          <>
            <DialogHeader>
              <div className="mb-2 flex items-center gap-2">
                <PositionTag pos={p.pos} />
                <span className="text-xs uppercase tracking-widest text-primary">
                  {p.team} / Board #{p.rank}
                </span>
              </div>
              <DialogTitle className="text-2xl tracking-tight">
                {p.name}
              </DialogTitle>
              <DialogDescription>
                Age {p.age ?? "unknown"} · Bye {p.bye ?? "—"} · Consensus #
                {p.ecr} · Tier {p.ecr_tier ?? "—"}
                {p.rookie ? " · Rookie" : ""}
              </DialogDescription>
            </DialogHeader>
            <div className="grid gap-4 sm:grid-cols-2">
              <DetailSection title="PPR value">
                <div className="flex gap-8">
                  <div>
                    <p className="text-2xl font-semibold text-primary">
                      {fmt(p.plan_points)}
                    </p>
                    <p>Planning PPR</p>
                  </div>
                  <div>
                    <p className="text-2xl font-semibold text-foreground">
                      {fmt(p.vor)}
                    </p>
                    <p>Above replacement</p>
                  </div>
                </div>
                {projection ? (
                  <>
                    <p>
                      ESPN projects {fmt(projection.points)} points over{" "}
                      {projection.games} games. Planning allowance: up to{" "}
                      {p.pos === "RB" ? 14 : 15} games, not an injury forecast.
                    </p>
                    <p>
                      {fmt(projection.targets)} targets ·{" "}
                      {fmt(projection.receptions)} catches
                      <br />
                      {fmt(projection.carries)} carries ·{" "}
                      {fmt(projection.rush_yards)} rush yards
                      <br />
                      {fmt(projection.rec_yards)} receiving yards ·{" "}
                      {fmt(projection.rec_td)} receiving TDs
                      <br />
                      {fmt(projection.pass_yards)} passing yards ·{" "}
                      {fmt(projection.pass_td)} passing TDs
                    </p>
                  </>
                ) : (
                  <p>
                    Projection unavailable or conflicts with current
                    information. Ranking uses consensus; missing data is not
                    zero.
                  </p>
                )}
                <p>
                  Market order: {p.market_rank ?? "unavailable"} · Actual ADP:{" "}
                  {fmt(p.adp)}. Market order is not average draft position.
                </p>
                <p>
                  FantasyPros public PPR projection: {fmt(p.fp_points)}. Partial
                  coverage; a cross-check only.
                </p>
                <p>
                  Historical adjustment: {fmt(p.history_signal)} rank slots
                  (positive moves earlier). Expert rank SD: {fmt(p.rank_sd)}{" "}
                  measures disagreement, not outcome probability.
                </p>
              </DetailSection>
              <DetailSection title="Availability & developments">
                <p className="font-medium text-amber-200">
                  {p.status}
                  {p.injury ? ` · ${p.injury}` : ""}
                </p>
                {p.injury_note ? <p>{p.injury_note}</p> : null}
                <p>
                  Sleeper news timestamp: {timestamp(p.status_updated)}. This is
                  not an official injury-report timestamp.
                </p>
                <p>
                  Roster status: {p.roster_status ?? "unknown"} · Depth:{" "}
                  {p.depth ?? "unknown"}
                </p>
                {p.context.note ? (
                  <div className="rounded border border-amber-200/15 bg-amber-200/5 p-3">
                    <p className="text-foreground">{p.context.note}</p>
                    <p>
                      <ExternalLink href={p.context.url}>
                        Editorial source
                      </ExternalLink>{" "}
                      · {p.context.date ?? "Date not supplied"} · Reviewed{" "}
                      {board.editorial_date ?? "unknown"}
                    </p>
                  </div>
                ) : null}
                {p.context.min_round ? (
                  <p>
                    Recommendation stash preference: round {p.context.min_round}{" "}
                    or later. Not a return date.
                  </p>
                ) : null}
                {p.warnings.map((warning, i) => (
                  <p key={i} className="text-amber-200">
                    {warning}
                  </p>
                ))}
                {p.news?.status === "ok" && p.news.headline ? (
                  <>
                    <ExternalLink href={p.news.article_url ?? p.news.url}>
                      {p.news.headline}
                    </ExternalLink>
                    <p>
                      {p.news.reported_age ?? "Age unknown"} at retrieval (
                      {p.news.retrieved_at}). Headline only; read the report.
                    </p>
                  </>
                ) : (
                  <p>
                    No headline fetched for this player.{" "}
                    <ExternalLink href={p.news_url}>
                      Check current news
                    </ExternalLink>
                  </p>
                )}
              </DetailSection>
              <DetailSection
                title="Historical production · regular season"
                wide
              >
                {seasons.length ? (
                  <>
                    <div
                      className="overflow-x-auto"
                      tabIndex={0}
                      role="region"
                      aria-label="Historical production table"
                    >
                      <table className="w-full min-w-[640px] text-left tabular-nums">
                        <thead>
                          <tr className="border-b text-[10px] uppercase tracking-wider">
                            <th className="py-2">Season</th>
                            <th>Team</th>
                            <th>Stat games*</th>
                            <th>PPR</th>
                            <th>PPR/G</th>
                            <th>Targets</th>
                            <th>Catches</th>
                            <th>Carries</th>
                            <th>Target share</th>
                          </tr>
                        </thead>
                        <tbody>
                          {seasons.map(([year, h]) => (
                            <tr key={year} className="border-b last:border-0">
                              <th scope="row" className="py-2 text-foreground">
                                {year}
                              </th>
                              <td>{h.team}</td>
                              <td>{h.games}</td>
                              <td>{fmt(h.points)}</td>
                              <td className="text-primary">{fmt(h.ppg)}</td>
                              <td>{h.targets}</td>
                              <td>{h.receptions}</td>
                              <td>{h.carries}</td>
                              <td>
                                {h.target_share == null
                                  ? "—"
                                  : `${fmt(h.target_share * 100)}%`}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    <p>
                      *Games with a recorded stat line. Missing games do not
                      establish injury absences. Target share is the mean of
                      recorded games.
                    </p>
                  </>
                ) : (
                  <p>
                    No matched NFL history. Rookies retain projections and
                    consensus; missing history is not scored as zero.
                  </p>
                )}
                <p>
                  Weighted historical PPR/game: {fmt(p.weighted_ppg)} ·
                  Last-season second-half PPR/game change:{" "}
                  {fmt(p.history[String(board.season - 1)]?.late_ppg_change)} ·
                  Opportunity-based PPR/game: {fmt(p.opportunity?.expected_ppg)}
                  {p.opportunity ? ` across ${p.opportunity.games} games` : ""}
                </p>
              </DetailSection>
              <DetailSection title="Injury history">
                {p.injury_history.length ? (
                  p.injury_history.map((h) => (
                    <div key={h.season}>
                      <p className="text-foreground">
                        {h.season} · {h.injuries.join(", ")}
                      </p>
                      <p>
                        {h.out_weeks} weeks listed Out; {h.report_weeks} report
                        weeks. Repeated reports are not separate injuries.
                      </p>
                    </div>
                  ))
                ) : (
                  <p>
                    No matched historical reports. This does not mean
                    injury-free.
                  </p>
                )}
                <p>
                  Coverage is incomplete. 2025 records lack modification
                  timestamps. No medical recurrence probability is inferred.
                </p>
              </DetailSection>
              <DetailSection title="Offensive context">
                <dl className="grid grid-cols-[auto_1fr] gap-x-5">
                  <dt>Head coach</dt>
                  <dd className="text-foreground">
                    {p.coaches.head_coach ?? "Unknown"}
                  </dd>
                  <dt>Coordinator</dt>
                  <dd className="text-foreground">
                    {p.coaches.coordinator ?? "Unknown"}
                  </dd>
                  <dt>Play caller</dt>
                  <dd className="text-foreground">
                    {p.coaches.playcaller ?? "Unknown"}
                  </dd>
                </dl>
                <p>
                  {p.coach_changed
                    ? `Staff differs from the ${board.season - 1} guide.`
                    : `No staff change identified against the ${board.season - 1} guide; missing data may limit comparison.`}{" "}
                  {p.team_changed
                    ? "Player changed teams since last season."
                    : ""}
                </p>
                {teamNote?.note ? (
                  <>
                    <p className="text-foreground">{teamNote.note}</p>
                    <ExternalLink href={teamNote.url}>
                      Team context source
                    </ExternalLink>
                  </>
                ) : (
                  <p>
                    Use projected targets and carries as the offensive-scheme
                    scenario. A coaching change alone does not earn bonus
                    points.
                  </p>
                )}
                <p>
                  <ExternalLink
                    href={board.sources[`clay_${board.season}`]?.url}
                  >
                    ESPN projection and coaching guide
                  </ExternalLink>{" "}
                  · {board.projection_date}
                </p>
              </DetailSection>
            </div>
          </>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
