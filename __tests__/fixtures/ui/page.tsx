// This module is copied to an ignored scratch app by run-ui.mjs, NEVER src/app.
import { Suspense } from "react";
import Link from "next/link";
import { NflPlayerProfile } from "@/components/nfl-player-profile";
import { NflTeamProfile } from "@/components/nfl-team-profile";
import { NflGameProfile } from "@/components/nfl-game-profile";
import { NflExplorer } from "@/components/nfl-explorer";
import { NflTrends } from "@/components/nfl-trends";
import { GameComparison } from "@/components/nfl-game-comparison";
import {
  fixtureLabel,
  home,
  player,
  playerProfile,
  teamProfile,
  gameProfile,
} from "./football";

async function FixtureContent({
  params,
}: {
  params: Promise<{ view: string }>;
}) {
  const { view } = await params;
  if (view === "search")
    return (
      <NflExplorer
        initial={{ players: [player], total: 26, hasMore: true }}
        seasons={[2026, 2025]}
        season={2026}
        teams={[home]}
      />
    );
  if (view === "empty")
    return (
      <>
        <NflTrends
          title="Missing observations"
          description="Test-only missing series"
          series={[
            {
              key: "missing",
              label: "Missing",
              points: [{ label: "2026", value: null }],
            },
          ]}
        />
        <GameComparison profile={{ ...gameProfile, teamStats: [] }} />
      </>
    );
  return (
    <>
      <section aria-label="Test player profile">
        <NflPlayerProfile profile={playerProfile} team={home} />
      </section>
      <section aria-label="Test team profile">
        <NflTeamProfile profile={teamProfile} seasons={[2026, 2025, 2024]} />
      </section>
      <section aria-label="Test game profile">
        <NflGameProfile profile={gameProfile} />
      </section>
    </>
  );
}
export default function FixturePage(props: {
  params: Promise<{ view: string }>;
}) {
  return (
    <div className="flex flex-col gap-8">
      <p role="note">{fixtureLabel}</p>
      <nav aria-label="Test fixture navigation">
        <Link href="/ui-fixture/profiles">Profiles</Link>
        {" · "}
        <Link href="/ui-fixture/empty">Missing observations</Link>
        {" · "}
        <Link href="/ui-fixture/search">Search</Link>
      </nav>
      <Suspense fallback={<p>Loading test fixture…</p>}>
        <FixtureContent {...props} />
      </Suspense>
    </div>
  );
}
