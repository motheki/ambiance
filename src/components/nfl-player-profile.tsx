"use client";

import { useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { ArrowLeft, ArrowRight, Info } from "lucide-react";
import type { NflDataset, NflPlayer } from "@/lib/nfl-types";
import { cn } from "@/lib/utils";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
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
  EmptyTitle,
} from "@/components/ui/empty";
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

const number = (value: number | null) =>
  value === null
    ? "—"
    : value.toLocaleString("en-US", { maximumFractionDigits: 1 });

/** Source-provided images only; initials remain readable if an upstream image fails. */
export function NflEntityImage({
  src,
  name,
  className,
}: {
  src: string | null;
  name: string;
  className?: string;
}) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const safeSrc = src && /^https?:\/\//i.test(src) ? src : null;
  return (
    <div
      className={cn(
        "relative flex size-20 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-muted text-xl font-semibold text-muted-foreground",
        className,
      )}
    >
      {safeSrc && failedSrc !== safeSrc ? (
        <Image
          src={safeSrc}
          alt={name}
          width={160}
          height={160}
          unoptimized
          className="size-full object-contain"
          onError={() => setFailedSrc(safeSrc)}
        />
      ) : (
        <span aria-label={name}>
          {name
            .split(/\s+/)
            .filter(Boolean)
            .map((part) => part[0])
            .slice(0, 2)
            .join("")}
        </span>
      )}
    </div>
  );
}

export function NflPlayerProfile({
  player,
  dataset,
}: {
  player: NflPlayer;
  dataset: NflDataset;
}) {
  const team = dataset.teams.find((item) => item.id === player.team);
  const teamName = team?.name ?? player.team ?? "No team listed";
  const games = dataset.games
    .filter(
      (game) =>
        game.season === dataset.season &&
        player.team !== null &&
        (game.homeTeam === player.team || game.awayTeam === player.team) &&
        game.homeScore !== null &&
        game.awayScore !== null,
    )
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, 5);
  const statGroups = [
    {
      title: "Passing",
      description: "Through the air",
      stats: [
        ["Passing yards", player.passingYards],
        ["Touchdowns", player.passingTds],
        ["Interceptions", player.interceptions],
      ],
    },
    {
      title: "Rushing",
      description: "On the ground",
      stats: [
        ["Rushing yards", player.rushingYards],
        ["Touchdowns", player.rushingTds],
      ],
    },
    {
      title: "Receiving",
      description: "On the receiving end",
      stats: [
        ["Receiving yards", player.receivingYards],
        ["Touchdowns", player.receivingTds],
        ["Receptions", player.receptions],
        ["Targets", player.targets],
      ],
    },
  ] as const;
  const bio = [
    ["Team", teamName],
    ["Position", player.position],
    ["Jersey", player.jersey === null ? "—" : `#${player.jersey}`],
    ["Height", player.height ?? "—"],
    ["Weight", player.weight === null ? "—" : `${number(player.weight)} lb`],
    ["College", player.college ?? "—"],
    ["Roster status", player.status ?? "—"],
  ];

  return (
    <div className="flex min-w-0 flex-col gap-8">
      <div>
        <Link
          href={`/?season=${dataset.season}`}
          className={buttonVariants({ variant: "ghost", size: "sm" })}
        >
          <ArrowLeft data-icon="inline-start" aria-hidden="true" />
          Player explorer
        </Link>
      </div>
      <section
        aria-labelledby="player-name"
        className="flex flex-col gap-6 sm:flex-row sm:items-center sm:justify-between"
      >
        <div className="flex min-w-0 items-center gap-5">
          <NflEntityImage
            src={player.headshot}
            name={player.name}
            className="size-24 sm:size-32"
          />
          <div className="flex min-w-0 flex-col gap-3">
            <div className="flex flex-wrap gap-2">
              <Badge>{player.position}</Badge>
              <Badge variant="outline">{player.season} season</Badge>
              {player.jersey !== null && (
                <Badge variant="secondary">#{player.jersey}</Badge>
              )}
            </div>
            <h1
              id="player-name"
              className="text-3xl font-semibold tracking-tight text-balance sm:text-5xl"
            >
              {player.name}
            </h1>
            <p className="text-muted-foreground">{teamName}</p>
          </div>
        </div>
        <div className="flex items-baseline gap-3 sm:flex-col sm:items-end">
          <span className="text-5xl font-semibold tracking-tight tabular-nums">
            {number(player.rating)}
          </span>
          <span className="text-sm text-muted-foreground">
            Position-percentile rating
          </span>
        </div>
      </section>
      <Alert>
        <Info aria-hidden="true" />
        <AlertTitle>A snapshot, not a prediction</AlertTitle>
        <AlertDescription>
          Rating compares players at the same position in this dataset. It is
          not an official NFL rating or expert forecast. Missing stats are shown
          as —.{" "}
          <Link href="/methodology" className="underline underline-offset-4">
            Read the methodology.
          </Link>
        </AlertDescription>
      </Alert>

      <section
        aria-labelledby="season-stats-title"
        className="flex flex-col gap-4"
      >
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <h2
            id="season-stats-title"
            className="text-xl font-semibold tracking-tight"
          >
            {player.season} season statistics
          </h2>
          <p className="text-sm text-muted-foreground">
            {number(player.games)} games recorded
          </p>
        </div>
        <div className="grid items-start gap-4 md:grid-cols-3">
          {statGroups.map((group) => (
            <Card key={group.title} className="h-full">
              <CardHeader>
                <CardTitle>
                  <h3>{group.title}</h3>
                </CardTitle>
                <CardDescription>{group.description}</CardDescription>
              </CardHeader>
              <CardContent>
                <dl className="flex flex-col gap-4">
                  {group.stats.map(([label, value], index) => (
                    <div
                      key={label}
                      className={cn(
                        "flex items-baseline justify-between gap-3",
                        index === 0 && "mb-3 flex-col gap-1",
                      )}
                    >
                      <dt className="text-sm text-muted-foreground">{label}</dt>
                      <dd
                        className={cn(
                          "font-medium tabular-nums",
                          index === 0 &&
                            "text-4xl font-semibold tracking-tight",
                        )}
                      >
                        {number(value)}
                      </dd>
                    </div>
                  ))}
                </dl>
              </CardContent>
            </Card>
          ))}
        </div>
      </section>

      <div className="grid items-start gap-6 lg:grid-cols-[1fr_2fr]">
        <Card>
          <CardHeader>
            <CardTitle>
              <h2>Player details</h2>
            </CardTitle>
            <CardDescription>
              Biographical and roster data from the source snapshot.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <dl className="flex flex-col gap-4">
              {bio.map(([label, value]) => (
                <div key={label} className="flex justify-between gap-4">
                  <dt className="text-muted-foreground">{label}</dt>
                  <dd className="max-w-[65%] text-right font-medium text-pretty">
                    {value}
                  </dd>
                </div>
              ))}
            </dl>
          </CardContent>
          <CardFooter>
            <Link
              href={`/teams?season=${dataset.season}`}
              className="inline-flex items-center gap-2 underline-offset-4 hover:underline"
            >
              Explore NFL teams
              <ArrowRight className="size-4" aria-hidden="true" />
            </Link>
          </CardFooter>
        </Card>
        <div className="flex min-w-0 flex-col gap-6">
          <Card>
            <CardHeader>
              <CardTitle>
                <h2>Latest team results</h2>
              </CardTitle>
              <CardDescription>
                {teamName} · latest five games with reported scores in{" "}
                {dataset.season}. These are team results, not individual game
                logs.
              </CardDescription>
            </CardHeader>
            <CardContent className="min-w-0">
              {games.length === 0 ? (
                <Empty>
                  <EmptyHeader>
                    <EmptyTitle>No team results available</EmptyTitle>
                    <EmptyDescription>
                      No scored games match this player’s listed team in the
                      selected season.
                    </EmptyDescription>
                  </EmptyHeader>
                </Empty>
              ) : (
                <Table>
                  <TableCaption className="sr-only">
                    Latest recorded scores for {teamName}
                  </TableCaption>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Week / type</TableHead>
                      <TableHead>Date</TableHead>
                      <TableHead>Matchup</TableHead>
                      <TableHead className="text-right">Away – home</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {games.map((game) => (
                      <TableRow key={game.id}>
                        <TableCell>
                          {game.week} · {game.seasonType}
                        </TableCell>
                        <TableCell>
                          {game.date ? (
                            <time dateTime={game.date}>
                              {game.date.slice(0, 10)}
                            </time>
                          ) : (
                            "—"
                          )}
                        </TableCell>
                        <TableCell>
                          {game.awayTeam} at {game.homeTeam}
                        </TableCell>
                        <TableCell className="text-right font-medium tabular-nums">
                          {number(game.awayScore)} – {number(game.homeScore)}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
            <CardFooter>
              <Link
                href={`/games?season=${dataset.season}`}
                className="inline-flex items-center gap-2 underline-offset-4 hover:underline"
              >
                All games
                <ArrowRight className="size-4" aria-hidden="true" />
              </Link>
            </CardFooter>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>Fantasy points</CardTitle>
              <CardDescription>
                A source-provided season total, not a recommendation.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <p className="text-3xl font-semibold tabular-nums">
                {number(player.fantasyPoints)}
              </p>
            </CardContent>
            <CardFooter>
              <Link
                href="/sources"
                className="text-sm underline underline-offset-4"
              >
                Check source coverage and scoring definitions
              </Link>
            </CardFooter>
          </Card>
        </div>
      </div>
    </div>
  );
}
