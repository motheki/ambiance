import { DataReveal } from "@/components/page-transition";
import { NflGames } from "@/components/nfl-games";
import { NflDataBoundary, type NflPageProps } from "@/components/nfl-data-boundary";
import { NflLoading } from "@/components/nfl-shared";
import { PageHeader } from "@/components/layout/page-header";
import { SectionBar } from "@/components/layout/section-bar";
import { SeasonPicker } from "@/components/season-picker";
import { InfoTip } from "@/components/layout/info-tip";
import { IntentLink as Link } from "@/components/intent-link";
import { PlayoffSection } from "@/components/data/playoff-section";
import { splitGames } from "@/components/nfl-order";
import { NFL_ROUNDS, nflBracket } from "@/components/nfl/playoffs";
import { nflHref } from "@/components/nfl-ui";
export const metadata = { title: "NFL games" };

const WEEK = /^[A-Z]{3,4}-\d{1,2}$/;

async function Scoreboard({ searchParams }: NflPageProps) {
  const query = await searchParams;
  const week = (value: string | string[] | undefined) =>
    typeof value === "string" && WEEK.test(value) ? value : undefined;
  return (
    <NflDataBoundary searchParams={searchParams} title="Games" contentTestId="games-content">
      {(d, asOfDate) => {
        const { previous, upcoming, unresolved } = splitGames(d.games, asOfDate);
        // Only the newest season can still be waiting for its playoff games.
        const current = d.season === Math.max(...d.seasons);
        const bracket = nflBracket(d.games, d.teams, current);
        const earlier = d.seasons.includes(d.season - 1) ? d.season - 1 : null;
        const sections = [
          ...(upcoming.length ? [{ id: "upcoming", label: "Upcoming" }] : []),
          ...(previous.length + unresolved.length ? [{ id: "results", label: "Results" }] : []),
          ...(bracket || current ? [{ id: "playoffs", label: "Playoffs" }] : []),
        ];
        return (
          <div className="flex flex-col gap-4">
            <PageHeader
              title="Games"
              meta={
                <>
                  <span>{d.season} season</span>
                  <InfoTip label="About scores">
                    Scores are not live. Dates and kickoff times in UTC.
                  </InfoTip>
                </>
              }
              actions={
                <SeasonPicker pathname="/nfl/games" selected={d.season} seasons={d.seasons} />
              }
            />
            {sections.length > 1 && <SectionBar label="Games sections" sections={sections} />}
            <div className="flex flex-col gap-8">
              <NflGames
                key={d.season}
                games={d.games}
                teams={d.teams}
                asOfDate={asOfDate}
                initialWeek={week(query.week)}
                initialUpcoming={week(query.upcoming)}
              />
              {(bracket || current) && (
                <PlayoffSection
                  bracket={bracket}
                  rounds={NFL_ROUNDS.map(({ key, label }) => ({ key, label }))}
                  label={`${d.season} NFL playoff bracket`}
                  empty={
                    <>
                      The {d.season} bracket appears here once the playoff field is set.
                      {earlier !== null && (
                        <>
                          {" "}
                          <Link
                            href={`${nflHref("games", earlier)}#playoffs`}
                            transitionTypes={["nav-lateral"]}
                            className="font-medium text-foreground underline-offset-4 hover:underline"
                          >
                            See the {earlier} playoffs
                          </Link>
                        </>
                      )}
                    </>
                  }
                />
              )}
            </div>
          </div>
        );
      }}
    </NflDataBoundary>
  );
}

export default function GamesPage({ searchParams }: NflPageProps) {
  return (
    <div data-testid="games-shell">
      <DataReveal fallback={<NflLoading title="Games" />}>
        <Scoreboard searchParams={searchParams} />
      </DataReveal>
    </div>
  );
}
