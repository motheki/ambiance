import { notFound } from "next/navigation";
import { DataReveal } from "@/components/page-transition";
import { PageHeader } from "@/components/layout/page-header";
import { SectionBar } from "@/components/layout/section-bar";
import { SeasonPicker } from "@/components/season-picker";
import { Panel } from "@/components/nfl/panel";
import { CfbEmpty, CfbLoading, CfbUnavailable, type CfbPageProps } from "@/components/cfb-shared";
import {
  ProspectTable,
  RecruitingAttribution,
  RecruitingClassTable,
} from "@/components/college/recruiting";
import { getCfbRecruiting, getCfbSeasons } from "@/lib/cfb-server";

export const metadata = {
  title: "College recruiting",
  description: "Team recruiting class rankings and the top high school prospects by class.",
};
const title = "Recruiting";

async function Content({ searchParams }: CfbPageProps) {
  const raw = (await searchParams).year;
  let year: number | undefined;
  if (raw !== undefined) {
    if (typeof raw !== "string" || !/^\d{4}$/.test(raw)) notFound();
    year = Number(raw);
  }
  let recruiting;
  let season: number | null = null;
  try {
    [recruiting, season] = await Promise.all([
      getCfbRecruiting(year),
      getCfbSeasons().then((seasons) => seasons[0] ?? null),
    ]);
  } catch {
    return <CfbUnavailable title={title} />;
  }
  if (!recruiting) {
    if (year !== undefined) notFound();
    return (
      <div className="flex flex-col gap-4">
        <PageHeader title={title} />
        <CfbEmpty>No recruiting classes published yet</CfbEmpty>
      </div>
    );
  }
  return (
    <div data-testid="cfb-recruiting-content" className="flex flex-col gap-4">
      <PageHeader
        title={title}
        meta={<span>Class of {recruiting.year}</span>}
        actions={
          <SeasonPicker
            pathname="/college/recruiting"
            seasons={recruiting.years}
            selected={recruiting.year}
            label="Class"
            param="year"
          />
        }
      />
      <SectionBar
        label="Recruiting sections"
        sections={[
          { id: "team-rankings", label: "Team rankings" },
          { id: "prospects", label: "Top prospects" },
        ]}
      />
      <Panel
        id="team-rankings"
        title="Team rankings"
        meta={`Class of ${recruiting.year}`}
        info="On3 team recruiting rankings. Score weighs every commit's rating; Avg is the average prospect rating."
        infoLabel="About team rankings"
      >
        <RecruitingClassTable teams={recruiting.teams} year={recruiting.year} season={season} />
      </Panel>
      <Panel
        id="prospects"
        title="Top prospects"
        meta={`Class of ${recruiting.year}`}
        info="On3 Consensus rankings, which combine the major recruiting services."
        infoLabel="About prospect rankings"
      >
        <ProspectTable prospects={recruiting.prospects} year={recruiting.year} season={season} />
      </Panel>
      <RecruitingAttribution retrievedAt={recruiting.retrievedAt} />
    </div>
  );
}

export default function CollegeRecruitingPage(props: CfbPageProps) {
  return (
    <div data-testid="cfb-recruiting-shell">
      <DataReveal fallback={<CfbLoading title="College recruiting" />}>
        <Content {...props} />
      </DataReveal>
    </div>
  );
}
