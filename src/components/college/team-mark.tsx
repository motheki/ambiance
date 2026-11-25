import { IntentLink as Link } from "@/components/intent-link";
import { EntityImage, type EntityImageSize } from "@/components/data/entity-image";
import { cfbLogo, cfbTeamHref } from "@/components/cfb-ui";
import { cn } from "@/lib/utils";

export type CfbMarkTeam = {
  teamId: string;
  name: string;
  abbreviation?: string | null;
  logo?: string | null;
  rank?: number | null;
};

/** The AP rank set in the text's own size, so "9 Texas Tech" reads as one line. */
export function RankNumber({ rank, className }: { rank?: number | null; className?: string }) {
  if (typeof rank !== "number") return null;
  return (
    <span className={cn("text-[0.8em] font-medium text-muted-foreground tabular-nums", className)}>
      <span className="sr-only">Ranked </span>
      {rank}
    </span>
  );
}

/** A college team's logo, rank and name (or abbreviation), linking to its season page. */
export function CfbTeamMark({
  team,
  season,
  linked = true,
  name = "full",
  size = "xs",
  wrap = false,
  className,
}: {
  team: CfbMarkTeam;
  season: number;
  linked?: boolean;
  /** "abbr" on narrow cells; the full name is its title. */
  name?: "full" | "abbr" | "responsive";
  size?: EntityImageSize;
  /** Let a long full name wrap instead of truncating, where rows can grow. */
  wrap?: boolean;
  className?: string;
}) {
  const abbreviation = team.abbreviation || team.name;
  const label =
    name === "abbr" ? (
      <abbr title={team.name} className="no-underline">
        {abbreviation}
      </abbr>
    ) : name === "responsive" ? (
      <>
        <abbr title={team.name} className="no-underline sm:hidden">
          {abbreviation}
        </abbr>
        <span className="hidden truncate sm:inline">{team.name}</span>
      </>
    ) : (
      <span className={wrap ? "text-pretty" : "truncate"} title={team.name}>
        {team.name}
      </span>
    );
  const body = (
    <>
      <EntityImage
        decorative
        src={team.logo ?? cfbLogo(team.teamId)}
        name={team.name}
        size={size}
        kind="logo"
      />
      <span className="flex min-w-0 items-baseline gap-1">
        <RankNumber rank={team.rank} />
        {label}
      </span>
    </>
  );
  const classes = cn("inline-flex min-w-0 items-center gap-1.5", className);
  return linked ? (
    <Link
      href={cfbTeamHref(team.teamId, season)}
      transitionTypes={["nav-forward"]}
      className={cn(classes, "min-h-8 hover:underline")}
    >
      {body}
    </Link>
  ) : (
    <span className={classes}>{body}</span>
  );
}
