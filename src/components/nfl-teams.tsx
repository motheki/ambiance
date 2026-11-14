"use client";
import { useState } from "react";
import { IntentLink as Link } from "@/components/intent-link";
import { ArrowUpRight } from "lucide-react";
import type { NflTeam } from "@/lib/nfl-types";
import {
  Card,
  CardHeader,
  CardTitle,
  CardContent,
  CardDescription,
  CardFooter,
} from "@/components/ui/card";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { EntityAvatar, NoData } from "@/components/nfl-shared";
import { teamStyle, teamHref } from "@/components/nfl-ui";
export function NflTeams({
  teams,
  season,
}: {
  teams: NflTeam[];
  season: number;
}) {
  const [query, setQuery] = useState("");
  const filtered = [...teams]
    .sort((a, b) => a.name.localeCompare(b.name))
    .filter((t) =>
      `${t.name} ${t.abbreviation ?? ""} ${t.conference ?? ""} ${t.division ?? ""}`
        .toLowerCase()
        .includes(query.toLowerCase()),
    );
  return (
    <div className="flex flex-col gap-6">
      <FieldGroup className="max-w-md">
        <Field>
          <FieldLabel htmlFor="team-search">Find a team</FieldLabel>
          <Input
            id="team-search"
            type="search"
            placeholder="Name, conference, or division…"
            value={query}
            onValueChange={(value) => setQuery(value)}
          />
        </Field>
      </FieldGroup>
      {filtered.length ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {filtered.map((t) => (
            <Card
              key={t.id}
              className="team-surface team-card"
              style={teamStyle(t)}
            >
              <CardHeader>
                <EntityAvatar name={t.name} src={t.logo} />
                <CardTitle>
                  <h2>
                    <Link
                      transitionTypes={["nav-forward"]}
                      className="inline-flex min-h-11 items-center hover:underline"
                      href={teamHref(t.id, season)}
                    >
                      {t.name}
                    </Link>
                  </h2>
                </CardTitle>
                <CardDescription>
                  {[t.conference, t.division].filter(Boolean).join(" · ") ||
                    "Division unavailable"}
                </CardDescription>
              </CardHeader>
              <CardContent>
                <span className="text-4xl font-semibold tracking-tight text-muted-foreground">
                  {t.abbreviation ?? "NFL"}
                </span>
              </CardContent>
              <CardFooter>
                <Link
                  href={teamHref(t.id, season)}
                  transitionTypes={["nav-forward"]}
                  className="flex min-h-11 w-full items-center justify-between text-sm"
                >
                  Roster & season{" "}
                  <ArrowUpRight aria-hidden="true" className="size-4" />
                </Link>
              </CardFooter>
            </Card>
          ))}
        </div>
      ) : (
        <NoData
          title="No teams found"
          detail="Try a different name or season."
        />
      )}
    </div>
  );
}
