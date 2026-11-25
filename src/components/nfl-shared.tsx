import type { FootballMetric } from "@/lib/nfl-types";
import { Card, CardHeader, CardTitle, CardContent, CardDescription } from "@/components/ui/card";
import { Empty, EmptyHeader, EmptyTitle, EmptyDescription } from "@/components/ui/empty";
import { EntityImage, type EntityImageSize } from "@/components/data/entity-image";
import { StatGrid } from "@/components/data/stat-grid";
import { PageHeader } from "@/components/layout/page-header";
import type { Crumb } from "@/components/layout/breadcrumbs";
import { PageSkeleton } from "@/components/layout/page-skeleton";
import { formatMetric, formatYear } from "@/lib/format";
import { metricLabel, metricCategoryLabel } from "@/lib/football/position-metrics";

/** Avatar or logo at the shared size scale; `large` is the profile size. */
export function EntityAvatar({
  src,
  name,
  large = false,
  decorative = false,
  size,
}: {
  src?: string | null;
  name: string;
  large?: boolean;
  decorative?: boolean;
  size?: EntityImageSize;
}) {
  return (
    <EntityImage
      src={src}
      name={name}
      decorative={decorative}
      size={size ?? (large ? "xl" : "md")}
      priority={large}
    />
  );
}
export function NoData({
  title = "No data available",
  detail = "This information has not been imported yet.",
}: {
  title?: string;
  detail?: string;
}) {
  return (
    <Empty>
      <EmptyHeader>
        <EmptyTitle>{title}</EmptyTitle>
        <EmptyDescription>{detail}</EmptyDescription>
      </EmptyHeader>
    </Empty>
  );
}
export function PageHeading({
  title,
  breadcrumbs,
  children,
}: {
  title: string;
  breadcrumbs?: Crumb[];
  children?: React.ReactNode;
}) {
  return <PageHeader title={title} breadcrumbs={breadcrumbs} actions={children} />;
}
/** Text-free loading state; the title is announced, not shown. */
export function NflLoading({
  title = "NFL statistics",
  embedded = false,
}: {
  title?: string;
  embedded?: boolean;
}) {
  return (
    <div data-testid="nfl-loading">
      <PageSkeleton label={`Loading ${title}`} header={!embedded} />
    </div>
  );
}
export function Metrics({
  metrics,
  title = "Season metrics",
  description,
  compact = false,
  headingLevel = 2,
}: {
  metrics: FootballMetric[];
  title?: string;
  description?: string;
  compact?: boolean;
  headingLevel?: 2 | 3 | 4 | 5;
}) {
  const Heading = `h${headingLevel}` as "h2" | "h3" | "h4" | "h5";
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <Heading>{title}</Heading>
        </CardTitle>
        {description && <CardDescription>{description}</CardDescription>}
      </CardHeader>
      <CardContent>
        {metrics.length ? (
          <StatGrid
            columns={compact ? 2 : "auto"}
            items={metrics.map((m, i) => ({
              key: `${m.category}-${m.key}-${i}`,
              // "regular" restates the card's scope; other categories disambiguate labels.
              label:
                m.category && m.category !== "regular"
                  ? `${metricLabel(m)} · ${metricCategoryLabel(m.category)}`
                  : metricLabel(m),
              value:
                m.key === "draftYear" && m.value !== null ? formatYear(m.value) : formatMetric(m),
            }))}
          />
        ) : (
          <NoData title="Metrics unavailable" />
        )}
      </CardContent>
    </Card>
  );
}
