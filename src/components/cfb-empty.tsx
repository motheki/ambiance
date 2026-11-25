import { NoData } from "@/components/nfl-shared";
import { PageHeader } from "@/components/layout/page-header";
import { SeasonPicker } from "@/components/season-picker";

/** A valid season that has not been imported (or nothing imported yet). */
export function CfbNoSeason({
  title,
  pathname,
  seasons,
  requested,
}: {
  title: string;
  pathname: string;
  seasons: number[];
  requested?: number;
}) {
  return (
    <div className="flex flex-col gap-4" data-testid="cfb-no-season">
      <PageHeader
        title={title}
        actions={
          seasons.length > 0 ? <SeasonPicker pathname={pathname} seasons={seasons} /> : undefined
        }
      />
      <NoData
        title={requested ? `No ${requested} season data` : "No seasons available yet"}
        detail={
          seasons.length
            ? "Choose one of the imported seasons."
            : "College football records will appear here once a season has been imported."
        }
      />
    </div>
  );
}
