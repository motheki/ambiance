import { IntentLink as Link } from "@/components/intent-link";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { EntityAvatar, NoData } from "@/components/nfl-shared";
import {
  CfbHeading,
  CfbNavigation,
  CfbProvenance,
  CfbSearchForm,
  CfbTeamLink,
} from "@/components/cfb-shared";
import { cfbPlayerHref } from "@/components/cfb-ui";
import type { CfbSearch } from "@/lib/cfb-types";

export function CfbSearchResults({ result, query }: { result: CfbSearch; query: string }) {
  const { season } = result;
  const searched = query.length >= 2;
  return (
    <div className="flex flex-col gap-7">
      <CfbHeading title="Find a player or team.">
        <p className="flex min-h-11 items-center gap-2 text-sm">
          <span className="text-muted-foreground">Season</span>
          <span className="font-medium">{season}</span>
        </p>
      </CfbHeading>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <CfbNavigation season={season} />
        <CfbSearchForm season={season} query={query} />
      </div>
      {!searched ? (
        <NoData
          title="Search by name"
          detail="Enter at least two characters of a player or team name."
        />
      ) : (
        <div className="grid gap-6 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle>
                <h2>Teams</h2>
              </CardTitle>
              <CardDescription>
                {result.teams.length} matching FBS and FCS teams in {season}
              </CardDescription>
            </CardHeader>
            <CardContent>
              {result.teams.length ? (
                <ul className="flex flex-col divide-y divide-border">
                  {result.teams.map((team) => (
                    <li
                      key={team.teamId}
                      className="flex flex-wrap items-center justify-between gap-3 py-1"
                    >
                      <CfbTeamLink team={team} season={season} />
                      <span className="text-xs text-muted-foreground">
                        {team.conference} · {team.subdivision.toUpperCase()}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <NoData title="No teams found" detail="Try a different name or season." />
              )}
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>
                <h2>Players</h2>
              </CardTitle>
              <CardDescription>
                {result.players.length} best-matching FBS players in {season}
              </CardDescription>
            </CardHeader>
            <CardContent>
              {result.players.length ? (
                <ul className="flex flex-col divide-y divide-border">
                  {result.players.map((player) => (
                    <li
                      key={player.playerId}
                      className="flex flex-wrap items-center justify-between gap-3 py-1"
                    >
                      <Link
                        href={cfbPlayerHref(player.playerId, season)}
                        transitionTypes={["nav-forward"]}
                        className="flex min-h-11 w-fit items-center gap-3 font-medium hover:underline"
                      >
                        <EntityAvatar decorative name={player.name} src={player.headshot} />
                        {player.name}
                      </Link>
                      <span className="flex items-center gap-2 text-xs text-muted-foreground">
                        {player.position && <Badge variant="secondary">{player.position}</Badge>}
                        {player.team}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <NoData title="No players found" detail="Try a different name or season." />
              )}
            </CardContent>
          </Card>
        </div>
      )}
      <CfbProvenance retrievedAt={result.retrievedAt} />
    </div>
  );
}
