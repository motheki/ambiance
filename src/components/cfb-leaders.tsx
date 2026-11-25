import { formatCfbStat } from "@/lib/format";
import { IntentLink as Link } from "@/components/intent-link";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { NoData } from "@/components/nfl-shared";
import { SeasonPicker } from "@/components/season-picker";
import { CfbHeading, CfbNavigation, CfbProvenance, CfbSearchForm } from "@/components/cfb-shared";
import { cfbPlayerHref, cfbTeamHref } from "@/components/cfb-ui";

import type { CfbLeaderCategory, CfbLeaders } from "@/lib/cfb-types";

export function CfbLeaderTable({
  category,
  season,
  showTeam = true,
  headingLevel = 2,
}: {
  category: CfbLeaderCategory;
  season: number;
  showTeam?: boolean;
  headingLevel?: 2 | 3;
}) {
  const Heading = `h${headingLevel}` as "h2" | "h3";
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <Heading>{category.label}</Heading>
        </CardTitle>
        {category.minimum && <CardDescription>{category.minimum}</CardDescription>}
      </CardHeader>
      <CardContent>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="text-right">#</TableHead>
              <TableHead>Player</TableHead>
              {showTeam && <TableHead>Team</TableHead>}
              <TableHead className="text-right">
                <abbr title="Games with a box-score line">GP</abbr>
              </TableHead>
              <TableHead className="text-right">{category.label}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {category.rows.map((row, index) => (
              <TableRow key={row.playerId}>
                <TableCell className="text-right tabular-nums">{index + 1}</TableCell>
                <TableCell>
                  <Link
                    href={cfbPlayerHref(row.playerId, season)}
                    transitionTypes={["nav-forward"]}
                    className="inline-flex min-h-11 items-center font-medium hover:underline"
                  >
                    {row.name}
                  </Link>
                  {row.position && (
                    <span className="ml-2 text-xs text-muted-foreground">{row.position}</span>
                  )}
                </TableCell>
                {showTeam && (
                  <TableCell>
                    <Link
                      href={cfbTeamHref(row.teamId, season)}
                      transitionTypes={["nav-forward"]}
                      className="inline-flex min-h-11 items-center hover:underline"
                    >
                      {row.team}
                    </Link>
                  </TableCell>
                )}
                <TableCell className="text-right tabular-nums">{row.games}</TableCell>
                <TableCell className="text-right font-semibold tabular-nums">
                  {formatCfbStat(row.value, category.format)}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  );
}

export function CfbLeadersPage({ leaders }: { leaders: CfbLeaders }) {
  const { season } = leaders;
  return (
    <div className="flex flex-col gap-7">
      <CfbHeading title="Stat leaders.">
        <SeasonPicker pathname="/college/leaders" selected={season} seasons={leaders.seasons} />
      </CfbHeading>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <CfbNavigation season={season} />
        <CfbSearchForm season={season} />
      </div>
      {leaders.categories.length ? (
        <div className="grid gap-6 lg:grid-cols-2">
          {leaders.categories.map((category) => (
            <CfbLeaderTable key={category.key} category={category} season={season} />
          ))}
        </div>
      ) : (
        <NoData
          title="No leaders available"
          detail="No box-score statistics have been recorded for this season yet."
        />
      )}
      <CfbProvenance retrievedAt={leaders.retrievedAt}>
        FBS players, {season} season, all games with an ESPN box score including bowls and playoffs.
        GP counts games in which the player has a box-score line.
      </CfbProvenance>
    </div>
  );
}
