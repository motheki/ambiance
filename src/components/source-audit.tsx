"use client";

import { AlertCircleIcon, DatabaseIcon, UsersIcon } from "lucide-react";
import type { Board } from "@/lib/board-types";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
} from "@/components/ui/empty";
import { Separator } from "@/components/ui/separator";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { ExternalLink } from "./board-primitives";
import { Freshness } from "./freshness";

export function SourceAudit({ initialBoard }: { initialBoard: Board }) {
  const board = initialBoard;
  return (
    <div data-testid="source-content" className="flex min-w-0 flex-col gap-8">
      <div
        data-testid="sources-content"
        className="flex min-w-0 flex-col gap-8"
      >
        <Freshness board={board} />
        <Card>
          <CardHeader className="gap-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <Badge variant="secondary">
                Published snapshot / {board.season}
              </Badge>
              <Badge variant="outline">Public sources only</Badge>
            </div>
            <CardTitle>
              <h2>The data behind the decisions</h2>
            </CardTitle>
            <CardDescription className="flex flex-col gap-2">
              <p>
                Built {board.built_at} · Model {board.model}
              </p>
              <p>
                Snapshot{" "}
                <span className="break-all font-mono">
                  {board.snapshotId ?? "Not supplied"}
                </span>
              </p>
            </CardDescription>
          </CardHeader>
          <CardContent>
            <dl className="grid grid-cols-2 gap-6 sm:grid-cols-4">
              {Object.entries(board.coverage).map(([key, value]) => (
                <div key={key} className="flex flex-col gap-2 py-2">
                  <dt className="text-sm text-muted-foreground">
                    {key.replaceAll("_", " ")}
                  </dt>
                  <dd className="order-first text-3xl font-semibold tracking-tight tabular-nums">
                    {value}
                  </dd>
                </div>
              ))}
            </dl>
          </CardContent>
          <Separator />
          <CardFooter>
            <p className="max-w-4xl text-sm leading-7 text-muted-foreground">
              Coverage counts are matches, not completeness claims. Team
              coverage does not mean every NFL website was reviewed.
              Market-order matches and actual ADP values are different datasets.
              Draft changes are checked by polling; source retrieval only
              happens when a board is rebuilt and published. This audit shows
              the snapshot loaded with this page; reload to check for a newer
              publication.
            </p>
          </CardFooter>
        </Card>
        <Card aria-labelledby="manifest-title" className="min-w-0">
          <CardHeader className="gap-3">
            <CardTitle>
              <h2 id="manifest-title">Source manifest</h2>
            </CardTitle>
            <CardDescription>
              Retrieval time is not publication time.
            </CardDescription>
          </CardHeader>
          <CardContent
            className="min-w-0"
            role="region"
            aria-label="Source manifest table"
          >
            <Table
              className="min-w-[760px]"
              tabIndex={0}
              aria-label="Source manifest table"
            >
              <TableHeader>
                <TableRow>
                  <TableHead className="px-4 py-3">Source</TableHead>
                  <TableHead className="px-4 py-3">Result</TableHead>
                  <TableHead className="px-4 py-3">Retrieved (UTC)</TableHead>
                  <TableHead className="px-4 py-3">Source date</TableHead>
                  <TableHead className="px-4 py-3">Rows / usable</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {Object.entries(board.sources).map(([key, s]) => (
                  <TableRow key={key}>
                    <TableHead
                      scope="row"
                      className="max-w-80 px-4 py-5 align-top whitespace-normal"
                    >
                      <div className="flex flex-col gap-3">
                        <ExternalLink href={s.url}>{key}</ExternalLink>
                        {s.error ? (
                          <Alert variant="destructive">
                            <AlertCircleIcon aria-hidden="true" />
                            <AlertDescription>
                              <p className="break-words">{s.error}</p>
                            </AlertDescription>
                          </Alert>
                        ) : null}
                        {s.seasons?.length ? (
                          <p className="text-sm font-normal text-muted-foreground">
                            Seasons: {s.seasons.join(", ")}
                          </p>
                        ) : null}
                      </div>
                    </TableHead>
                    <TableCell className="px-4 py-5 align-top">
                      <Badge
                        variant={s.status === "ok" ? "secondary" : "outline"}
                      >
                        {s.status}
                      </Badge>
                    </TableCell>
                    <TableCell className="px-4 py-5 align-top">
                      {s.retrieved_at || "Not supplied"}
                    </TableCell>
                    <TableCell className="px-4 py-5 align-top">
                      {s.published_at ?? "Not supplied"}
                    </TableCell>
                    <TableCell className="px-4 py-5 align-top">
                      <span className="tabular-nums">
                        {s.rows ?? "—"} / {s.usable_rows ?? "—"}
                      </span>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            {Object.keys(board.sources).length === 0 ? (
              <Empty>
                <EmptyHeader>
                  <EmptyMedia variant="icon">
                    <DatabaseIcon aria-hidden="true" />
                  </EmptyMedia>
                  <EmptyDescription>
                    No source entries were supplied with this board.
                  </EmptyDescription>
                </EmptyHeader>
              </Empty>
            ) : null}
          </CardContent>
          <Separator />
          <CardFooter>
            <p className="text-sm text-muted-foreground">
              Missing dates stay missing.
            </p>
          </CardFooter>
        </Card>
        <Card>
          <CardHeader className="gap-3">
            <CardTitle>
              <h2>Coverage limits & warnings</h2>
            </CardTitle>
            <CardDescription>
              Historical stat games do not establish injury absences.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Alert>
              <AlertCircleIcon aria-hidden="true" />
              <AlertDescription>
                {board.warnings.length ? (
                  <ul className="flex list-disc flex-col gap-3 pl-5 leading-7">
                    {board.warnings.map((w, i) => (
                      <li key={i}>{w}</li>
                    ))}
                  </ul>
                ) : (
                  <p>
                    No build warnings were supplied. That is not a guarantee of
                    completeness or freshness.
                  </p>
                )}
              </AlertDescription>
            </Alert>
          </CardContent>
          <Separator />
          <CardFooter>
            <p className="max-w-4xl text-sm leading-7 text-muted-foreground">
              Injury report coverage is incomplete; repeated reports are not
              separate injuries. Sleeper timestamps are news timestamps, not
              official injury-report timestamps. Headlines are not full reports.
              No paid or private source access is claimed.
            </p>
          </CardFooter>
        </Card>
        <Card className="min-w-0">
          <CardHeader className="gap-3">
            <CardTitle>
              <h2>All teams · coaching & offensive context</h2>
            </CardTitle>
            <CardDescription>
              Comparison against the {board.season - 1} guide.
            </CardDescription>
          </CardHeader>
          <CardContent
            className="min-w-0"
            role="region"
            aria-label="Team coaching audit"
          >
            <Table
              className="min-w-[800px]"
              tabIndex={0}
              aria-label="Team coaching audit"
            >
              <TableHeader>
                <TableRow>
                  {[
                    "Team",
                    "Head coach",
                    "Coordinator",
                    "Play caller",
                    "Changes / context",
                  ].map((label) => (
                    <TableHead key={label} className="px-4 py-3">
                      {label}
                    </TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {Object.entries(board.teams)
                  .sort(([a], [b]) => a.localeCompare(b))
                  .map(([team, c]) => {
                    const changed = (
                      ["head_coach", "coordinator", "playcaller"] as const
                    ).filter((k) => c[k] !== board.prior_teams[team]?.[k]);
                    const note = board.team_notes[team];
                    return (
                      <TableRow key={team}>
                        <TableHead scope="row" className="px-4 py-5 align-top">
                          <Badge variant="outline">{team}</Badge>
                        </TableHead>
                        <TableCell className="px-4 py-5 align-top">
                          {c.head_coach ?? "Unknown"}
                        </TableCell>
                        <TableCell className="px-4 py-5 align-top">
                          {c.coordinator ?? "Unknown"}
                        </TableCell>
                        <TableCell className="px-4 py-5 align-top">
                          {c.playcaller ?? "Unknown"}
                        </TableCell>
                        <TableCell className="min-w-64 max-w-80 px-4 py-5 align-top whitespace-normal">
                          <div className="flex flex-col gap-3">
                            <p>
                              {changed.length
                                ? changed
                                    .map((k) => k.replaceAll("_", " "))
                                    .join(", ")
                                : "No change identified"}
                            </p>
                            {note?.note ? (
                              <p className="text-sm leading-6 text-muted-foreground">
                                {note.note}{" "}
                                <ExternalLink href={note.url}>
                                  Context source
                                </ExternalLink>
                              </p>
                            ) : null}
                          </div>
                        </TableCell>
                      </TableRow>
                    );
                  })}
              </TableBody>
            </Table>
            {Object.keys(board.teams).length === 0 ? (
              <Empty>
                <EmptyHeader>
                  <EmptyMedia variant="icon">
                    <UsersIcon aria-hidden="true" />
                  </EmptyMedia>
                  <EmptyDescription>
                    No coaching data was supplied.
                  </EmptyDescription>
                </EmptyHeader>
              </Empty>
            ) : null}
          </CardContent>
          <Separator />
          <CardFooter>
            <p className="text-sm text-muted-foreground">
              Unknown values remain unknown.
            </p>
          </CardFooter>
        </Card>
      </div>
    </div>
  );
}
