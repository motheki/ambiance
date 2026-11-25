import { NoData } from "@/components/nfl-shared";
import { SeasonPicker } from "@/components/season-picker";
import { CfbHeading } from "@/components/cfb-shared";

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
    <div className="flex flex-col gap-6" data-testid="cfb-no-season">
      <CfbHeading title={title}>
        {seasons.length > 0 && <SeasonPicker pathname={pathname} seasons={seasons} />}
      </CfbHeading>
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
