import { formatCfbStat } from "@/lib/format";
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
import { NoData } from "@/components/nfl-shared";
import { SeasonPicker } from "@/components/season-picker";
import {
  CfbHeading,
  CfbNavigation,
  CfbProvenance,
  CfbSearchForm,
  CfbTeamLink,
} from "@/components/cfb-shared";
import { cfbTeamStyle, recordOrDash } from "@/components/cfb-ui";

import type { CfbConference, CfbOverview, CfbPoll } from "@/lib/cfb-types";

function Poll({ poll, season }: { poll: CfbPoll | null; season: number }) {
  return (
    <Card id="rankings">
      <CardHeader>
        <CardTitle>
          <h2>AP Top 25</h2>
        </CardTitle>
        <CardDescription>
          {poll
            ? `${season} · ${poll.label}${poll.final ? "" : " · Latest available poll"}`
            : `${season} season`}
        </CardDescription>
      </CardHeader>
      <CardContent>
        {poll ? (
          <Table>
            <TableCaption>
              {poll.name} · {poll.label} · Records as published with the poll
            </TableCaption>
            <TableHeader>
              <TableRow>
                <TableHead className="text-right">Rank</TableHead>
                <TableHead>Team</TableHead>
                <TableHead>Record</TableHead>
                <TableHead className="text-right">Points</TableHead>
                <TableHead className="text-right">1st</TableHead>
                <TableHead className="text-right">Previous</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {poll.ranks.map((entry) => (
                <TableRow key={entry.rank + entry.name}>
                  <TableCell className="text-right font-semibold tabular-nums">
                    {entry.rank}
                  </TableCell>
                  <TableCell>
                    <CfbTeamLink
                      season={season}
                      linked={entry.teamId !== null}
                      team={{
                        teamId: entry.teamId ?? "",
                        name: entry.name,
                        logo: entry.teamId
                          ? `https://a.espncdn.com/i/teamlogos/ncaa/500/${entry.teamId}.png`
                          : null,
                      }}
                    />
                  </TableCell>
                  <TableCell className="tabular-nums">{entry.record ?? "—"}</TableCell>
                  <TableCell className="text-right tabular-nums">
                    {formatCfbStat(entry.points)}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {entry.firstPlaceVotes ? formatCfbStat(entry.firstPlaceVotes) : "—"}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {entry.previousRank ?? "NR"}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        ) : (
          <NoData
            title="AP poll unavailable"
            detail="No AP Top 25 was published by the source for this season."
          />
        )}
      </CardContent>
    </Card>
  );
}

function Conference({ conference, season }: { conference: CfbConference; season: number }) {
  return (
    <Card className="team-surface team-card" style={cfbTeamStyle(conference.teams[0])}>
      <CardHeader>
        <CardTitle>
          <h3>{conference.name}</h3>
        </CardTitle>
        <CardDescription>
          {conference.teams.length} teams · Ordered by conference record
        </CardDescription>
      </CardHeader>
      <CardContent>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Team</TableHead>
              <TableHead className="text-right">Conf</TableHead>
              <TableHead className="text-right">Overall</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {conference.teams.map((team) => (
              <TableRow key={team.teamId}>
                <TableCell>
                  <CfbTeamLink team={team} season={season} />
                </TableCell>
                <TableCell className="text-right tabular-nums">
                  {recordOrDash(team.conferenceRecord)}
                </TableCell>
                <TableCell className="text-right tabular-nums">
                  {recordOrDash(team.overall)}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  );
}

function Subdivision({
  id,
  title,
  description,
  conferences,
  season,
}: {
  id: string;
  title: string;
  description: string;
  conferences: CfbConference[];
  season: number;
}) {
  return (
    <section id={id} aria-labelledby={`${id}-heading`} className="flex flex-col gap-4">
      <div className="flex flex-col gap-1 border-b border-border pb-3">
        <h2 id={`${id}-heading`} className="text-2xl font-semibold tracking-tight">
          {title}
        </h2>
        <p className="text-sm text-muted-foreground">{description}</p>
      </div>
      {conferences.length ? (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {conferences.map((conference) => (
            <Conference key={conference.name} conference={conference} season={season} />
          ))}
        </div>
      ) : (
        <NoData title="No conferences available" />
      )}
    </section>
  );
}

export function CfbLanding({ overview }: { overview: CfbOverview }) {
  const { season } = overview;
  const teams = (conferences: CfbConference[]) =>
    conferences.reduce((total, conference) => total + conference.teams.length, 0);
  return (
    <div className="flex flex-col gap-7">
      <CfbHeading title="College football.">
        <SeasonPicker pathname="/college" selected={season} seasons={overview.seasons} />
      </CfbHeading>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <CfbNavigation season={season} />
        <CfbSearchForm season={season} />
      </div>
      <Poll poll={overview.poll} season={season} />
      <Subdivision
        id="fbs"
        title="FBS conferences"
        description={`Football Bowl Subdivision · ${teams(overview.fbs)} teams · Conference records exclude championship games`}
        conferences={overview.fbs}
        season={season}
      />
      <Subdivision
        id="fcs"
        title="FCS conferences"
        description={`Football Championship Subdivision · ${teams(overview.fcs)} teams · Records and schedules only: rosters and player statistics are imported for FBS programs`}
        conferences={overview.fcs}
        season={season}
      />
      <CfbProvenance retrievedAt={overview.retrievedAt}>
        ESPN box scores cover {overview.fbsBoxScoreGames} of {overview.fbsGames} completed FBS games
        in {season}. Divisions II and III appear only as opponents.
      </CfbProvenance>
    </div>
  );
}
