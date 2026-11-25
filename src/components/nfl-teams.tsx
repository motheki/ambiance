"use client";
import { useState } from "react";
import { IntentLink as Link } from "@/components/intent-link";
import { ArrowUpRight } from "lucide-react";
import type { NflTeam } from "@/lib/nfl-types";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { EntityAvatar, NoData } from "@/components/nfl-shared";
import { teamStyle, teamHref } from "@/components/nfl-ui";
export function NflTeams({ teams, season }: { teams: NflTeam[]; season: number }) {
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
        <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {filtered.map((t) => (
            <li key={t.id} className="team-surface" style={teamStyle(t)}>
              <Link
                transitionTypes={["nav-forward"]}
                href={teamHref(t.id, season)}
                className="team-card flex min-h-16 items-center gap-3 rounded-xl bg-card px-3 py-2 shadow-elevation-1 hover:bg-accent/50"
              >
                <EntityAvatar decorative name={t.name} src={t.logo} />
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="font-medium">{t.name}</span>
                  <span className="text-xs text-muted-foreground">
                    {[t.conference, t.division].filter(Boolean).join(" · ") ||
                      "Division unavailable"}
                  </span>
                </span>
                <ArrowUpRight
                  aria-hidden="true"
                  className="size-4 shrink-0 text-muted-foreground"
                />
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <NoData title="No teams found" detail="Try a different name or season." />
      )}
    </div>
  );
}
