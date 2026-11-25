import { ArrowLeft } from "lucide-react";
import { IntentLink as Link } from "@/components/intent-link";
import { ProfileNavigation } from "@/components/profile-navigation";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { EntityAvatar, Metrics, NoData } from "@/components/nfl-shared";
import { SeasonPicker } from "@/components/season-picker";
import { gameDate } from "@/components/nfl-ui";
import { CfbLeaderTable } from "@/components/cfb-leaders";
import { CfbProvenance, CfbRank, CfbTeamLink } from "@/components/cfb-shared";
import {
  cfbHref,
  cfbPlayerHref,
  cfbTeamHref,
  cfbTeamStyle,
  recordOrDash,
  recordText,
} from "@/components/cfb-ui";
import { CFB_GROUPS, formatCfb, productionSummary, ratio } from "@/lib/cfb/metrics";
import type { CfbRosterPlayer, CfbScheduleGame, CfbTeamProfile } from "@/lib/cfb-types";

const metric = (key: string, label: string, displayValue: string | null) => ({
  category: "",
  key,
  label,
  value: null,
  displayValue: displayValue === "—" ? null : displayValue,
});

function recordMetrics({ team }: CfbTeamProfile) {
  return [
    metric("overall", "Overall record", recordOrDash(team.overall)),
    metric("conference", "Conference record", recordOrDash(team.conferenceRecord)),
    metric("home", "Home", recordOrDash(team.home)),
    metric("away", "Away", recordOrDash(team.away)),
    metric("neutral", "Neutral site", recordOrDash(team.neutral)),
    metric("rank", "AP rank", team.rank === null ? null : `#${team.rank}`),
    metric("pf", "Points for", team.games ? formatCfb(team.pointsFor) : null),
    metric("pa", "Points against", team.games ? formatCfb(team.pointsAgainst) : null),
    metric("ppg", "Points per game", formatCfb(ratio(team.pointsFor, team.games), "dec1")),
    metric(
      "papg",
      "Points allowed per game",
      formatCfb(ratio(team.pointsAgainst, team.games), "dec1"),
    ),
  ];
}

function totalMetrics(totals: NonNullable<CfbTeamProfile["team"]["totals"]>) {
  const perGame = (value: number | null) => formatCfb(ratio(value, totals.games), "dec1");
  return [
    metric("yards", "Total yards per game", perGame(totals.totalYards)),
    metric("pass", "Passing yards per game", perGame(totals.passYards)),
    metric("rush", "Rushing yards per game", perGame(totals.rushYards)),
    metric("allowed", "Yards allowed per game", perGame(totals.yardsAllowed)),
    metric("passAllowed", "Passing yards allowed per game", perGame(totals.passYardsAllowed)),
    metric("rushAllowed", "Rushing yards allowed per game", perGame(totals.rushYardsAllowed)),
    metric("firstDowns", "First downs per game", perGame(totals.firstDowns)),
    metric(
      "third",
      "Third-down conversions",
      formatCfb(ratio(totals.thirdDownConversions, totals.thirdDownAttempts, 100), "pct1"),
    ),
    metric("turnovers", "Turnovers", formatCfb(totals.turnovers)),
    metric("takeaways", "Takeaways", formatCfb(totals.takeaways)),
    metric("penalties", "Penalties per game", perGame(totals.penalties)),
    metric("penaltyYards", "Penalty yards per game", perGame(totals.penaltyYards)),
  ];
}

function gameResult(game: CfbScheduleGame) {
  if (game.result) return `${game.result} ${game.pointsFor}–${game.pointsAgainst}`;
  return game.completed ? "No result recorded" : "Not played";
}

function Schedule({ games, season }: { games: CfbScheduleGame[]; season: number }) {
  return (
    <Card id="schedule">
      <CardHeader>
        <CardTitle>
          <h2>Schedule & results</h2>
        </CardTitle>
        <CardDescription>
          Dates in UTC · Rankings are the team&apos;s rank at kickoff as recorded by ESPN
        </CardDescription>
      </CardHeader>
      <CardContent>
        {games.length ? (
          <Table>
            <TableCaption>Regular season and postseason, in order played</TableCaption>
            <TableHeader>
              <TableRow>
                <TableHead>Date</TableHead>
                <TableHead>Opponent</TableHead>
                <TableHead>Result</TableHead>
                <TableHead>Game</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {games.map((game) => (
                <TableRow key={game.gameId}>
                  <TableCell className="whitespace-nowrap">
                    {game.date ? gameDate(game.date) : "—"}
                  </TableCell>
                  <TableCell>
                    <span className="flex items-center gap-2">
                      <span className="w-6 shrink-0 text-xs text-muted-foreground">
                        {game.site === "away" ? "at" : "vs"}
                      </span>
                      <CfbTeamLink
                        season={season}
                        linked={game.opponentLinked}
                        team={{
                          teamId: game.opponentId,
                          name: game.opponent,
                          rank: game.opponentRank,
                          logo: game.opponentLinked
                            ? `https://a.espncdn.com/i/teamlogos/ncaa/500/${game.opponentId}.png`
                            : null,
                        }}
                      />
                    </span>
                  </TableCell>
                  <TableCell className="whitespace-nowrap tabular-nums">
                    {gameResult(game)}
                  </TableCell>
                  <TableCell>
                    <span className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                      {game.conferenceGame && <Badge variant="secondary">Conference</Badge>}
                      {game.seasonType === "postseason" && (
                        <Badge variant="outline">Postseason</Badge>
                      )}
                      {game.site === "neutral" && <span>Neutral site</span>}
                      {game.notes && <span>{game.notes}</span>}
                    </span>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        ) : (
          <NoData title="No games available" />
        )}
      </CardContent>
    </Card>
  );
}

const groupOrder = (group: string | null) => {
  const index = (CFB_GROUPS as readonly string[]).indexOf(group ?? "");
  return index < 0 ? CFB_GROUPS.length : index;
};
export function orderRoster(roster: CfbRosterPlayer[]): CfbRosterPlayer[] {
  return [...roster].sort(
    (a, b) =>
      groupOrder(a.group) - groupOrder(b.group) ||
      b.games - a.games ||
      a.name.localeCompare(b.name),
  );
}

function Roster({ roster, season }: { roster: CfbRosterPlayer[]; season: number }) {
  return (
    <Table>
      <TableCaption>
        Season roster · Totals from games with an ESPN box score · GP counts games with a box-score
        line
      </TableCaption>
      <TableHeader>
        <TableRow>
          <TableHead>Player</TableHead>
          <TableHead>Pos</TableHead>
          <TableHead className="text-right">No.</TableHead>
          <TableHead>Class</TableHead>
          <TableHead className="text-right">GP</TableHead>
          <TableHead>Season production</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {orderRoster(roster).map((player) => {
          const production = productionSummary(player.stats);
          return (
            <TableRow key={player.playerId}>
              <TableCell>
                <Link
                  href={cfbPlayerHref(player.playerId, season)}
                  transitionTypes={["nav-forward"]}
                  className="flex min-h-11 w-fit items-center gap-3 font-medium hover:underline"
                >
                  <EntityAvatar decorative name={player.name} src={player.headshot} />
                  {player.name}
                </Link>
              </TableCell>
              <TableCell>
                <Badge variant="secondary">{player.position ?? player.group ?? "—"}</Badge>
              </TableCell>
              <TableCell className="text-right tabular-nums">{player.jersey ?? "—"}</TableCell>
              <TableCell>{player.classYear ?? "—"}</TableCell>
              <TableCell className="text-right tabular-nums">
                {player.games ? player.games : "—"}
              </TableCell>
              <TableCell>
                {production.length ? (
                  <dl className="flex flex-wrap gap-x-5 gap-y-1">
                    {production.map((line) => (
                      <div className="flex gap-2" key={line.label}>
                        <dt className="text-muted-foreground">{line.label}</dt>
                        <dd className="tabular-nums">{line.value}</dd>
                      </div>
                    ))}
                  </dl>
                ) : (
                  <span className="text-muted-foreground">—</span>
                )}
              </TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}

export function CfbTeamProfile({ profile }: { profile: CfbTeamProfile }) {
  const { team, season } = profile;
  const fbs = team.subdivision === "fbs";
  const history = [...profile.history].sort((a, b) => b.season - a.season);
  return (
    <div className="team-surface flex flex-col gap-7" style={cfbTeamStyle(team)}>
      <Link
        href={cfbHref(season)}
        transitionTypes={["nav-back"]}
        className="inline-flex min-h-11 w-fit items-center gap-2 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft aria-hidden="true" className="size-4" /> College football
      </Link>
      <ProfileNavigation
        sections={[
          { id: "overview", label: "Overview" },
          { id: "schedule", label: "Schedule" },
          { id: "leaders", label: "Leaders" },
          { id: "roster", label: "Roster" },
          { id: "history", label: "History" },
        ]}
      />
      <Card id="overview" className="profile-card">
        <CardHeader>
          <CardDescription>COLLEGE TEAM PROFILE / {season}</CardDescription>
          <CardTitle>
            <div className="flex flex-wrap items-center gap-6 py-6">
              <EntityAvatar large name={team.name} src={team.logo} />
              <div className="flex min-w-0 flex-col gap-3">
                <h1 className="text-4xl font-semibold tracking-tight sm:text-6xl">{team.name}</h1>
                <div className="flex flex-wrap items-center gap-3 text-base font-normal">
                  {team.mascot && <span>{team.mascot}</span>}
                  <Badge variant="secondary">{team.conference}</Badge>
                  <Badge variant="outline">{team.subdivision.toUpperCase()}</Badge>
                  <CfbRank rank={team.rank} />
                </div>
              </div>
            </div>
          </CardTitle>
        </CardHeader>
        <CardContent>
          <p className="text-muted-foreground">
            {[team.venue, team.location].filter(Boolean).join(" · ") || "Venue unavailable"}
          </p>
        </CardContent>
      </Card>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <SeasonPicker
          pathname={`/college/teams/${team.teamId}`}
          selected={season}
          seasons={profile.seasons}
        />
      </div>
      <Metrics
        metrics={recordMetrics(profile)}
        title={`${season} season`}
        description={`${team.games} completed games with a recorded score, bowls and playoffs included · Conference record excludes championship games`}
      />
      {team.totals ? (
        <Metrics
          metrics={totalMetrics(team.totals)}
          title="Team statistics"
          description={`From ${team.totals.games} of ${team.games} games with an ESPN team box score`}
        />
      ) : (
        <Card>
          <CardHeader>
            <CardTitle>
              <h2>Team statistics</h2>
            </CardTitle>
          </CardHeader>
          <CardContent>
            <NoData
              title="Team statistics unavailable"
              detail="No ESPN team box scores were recorded for this team's games."
            />
          </CardContent>
        </Card>
      )}
      <Schedule games={team.schedule} season={season} />
      <section id="leaders" aria-labelledby="leaders-heading" className="flex flex-col gap-4">
        <h2 id="leaders-heading" className="text-2xl font-semibold tracking-tight">
          Team leaders
        </h2>
        {team.leaders.length ? (
          <div className="grid gap-6 lg:grid-cols-2 xl:grid-cols-3">
            {team.leaders.map((category) => (
              <CfbLeaderTable
                key={category.key}
                category={{ ...category, minimum: null }}
                season={season}
                showTeam={false}
                headingLevel={3}
              />
            ))}
          </div>
        ) : (
          <NoData
            title="Leaders unavailable"
            detail={
              fbs
                ? "No player box scores were recorded for this team."
                : "Player statistics are imported for FBS programs only."
            }
          />
        )}
      </section>
      <Card id="roster">
        <CardHeader>
          <CardTitle>
            <h2>Roster</h2>
          </CardTitle>
          <CardDescription>
            {profile.roster.length
              ? `${profile.roster.length} players · Ordered by position group and games played`
              : "Players and season statistics"}
          </CardDescription>
        </CardHeader>
        <CardContent>
          {profile.roster.length ? (
            <Roster roster={profile.roster} season={season} />
          ) : (
            <NoData
              title="Roster unavailable"
              detail={
                fbs
                  ? "No roster was published by the source for this season."
                  : "Rosters and player statistics are imported for FBS programs only."
              }
            />
          )}
        </CardContent>
      </Card>
      <Card id="history">
        <CardHeader>
          <CardTitle>
            <h2>Season by season</h2>
          </CardTitle>
          <CardDescription>Imported seasons only</CardDescription>
        </CardHeader>
        <CardContent>
          <Table>
            <TableCaption>Overall records include bowls and playoffs</TableCaption>
            <TableHeader>
              <TableRow>
                <TableHead>Season</TableHead>
                <TableHead>Conference</TableHead>
                <TableHead className="text-right">Overall</TableHead>
                <TableHead className="text-right">Conf</TableHead>
                <TableHead className="text-right">PF</TableHead>
                <TableHead className="text-right">PA</TableHead>
                <TableHead className="text-right">AP rank</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {history.map((entry) => (
                <TableRow key={entry.season}>
                  <TableCell>
                    <Link
                      href={cfbTeamHref(team.teamId, entry.season)}
                      transitionTypes={["nav-lateral"]}
                      aria-current={entry.season === season ? "page" : undefined}
                      className="inline-flex min-h-11 items-center font-medium hover:underline aria-[current=page]:underline"
                    >
                      {entry.season}
                    </Link>
                  </TableCell>
                  <TableCell>
                    {entry.conference}
                    <span className="ml-2 text-xs text-muted-foreground">
                      {entry.subdivision.toUpperCase()}
                    </span>
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {entry.games ? recordText(entry.overall) : "—"}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {recordOrDash(entry.conferenceRecord)}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {entry.games ? formatCfb(entry.pointsFor) : "—"}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {entry.games ? formatCfb(entry.pointsAgainst) : "—"}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {entry.rank === null ? "—" : `#${entry.rank}`}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
      <CfbProvenance retrievedAt={profile.retrievedAt}>
        Player box scores cover {team.boxScoreGames} of {team.games} completed games.
      </CfbProvenance>
    </div>
  );
}
