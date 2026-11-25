import { DataReveal } from "@/components/page-transition";
import { SearchTypeahead } from "@/components/search/typeahead";
import { CollegePanel, NflPanel, PanelSkeleton } from "@/components/home-panels";

export default function HomePage() {
  return (
    <div data-testid="home" className="flex flex-col gap-8 pt-2 sm:pt-6">
      <section
        aria-labelledby="home-title"
        className="mx-auto flex w-full max-w-2xl flex-col gap-4"
      >
        <h1
          id="home-title"
          className="text-center text-2xl leading-tight font-semibold tracking-tight text-balance sm:text-4xl"
        >
          Every player, team and game.
        </h1>
        <SearchTypeahead
          league="all"
          label="Search NFL and college players and teams"
          placeholder="Search players and teams…"
        />
      </section>
      <div className="grid gap-4 lg:grid-cols-2">
        <DataReveal fallback={<PanelSkeleton />}>
          <NflPanel />
        </DataReveal>
        <DataReveal fallback={<PanelSkeleton />}>
          <CollegePanel />
        </DataReveal>
      </div>
    </div>
  );
}
