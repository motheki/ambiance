import { IntentLink as Link } from "@/components/intent-link";
import { EntityImage, type EntityImageSize } from "@/components/data/entity-image";
import type { NflTeam } from "@/lib/nfl-types";
import { teamHref } from "@/components/nfl-ui";
import { cn } from "@/lib/utils";

/** A club's logo and abbreviation (or name), linking to its page for the season. */
export function TeamMark({
  id,
  team,
  season,
  name = "abbr",
  size = "xs",
  link = true,
  className,
}: {
  id: string;
  team?: NflTeam;
  season?: number;
  name?: "abbr" | "full";
  size?: EntityImageSize;
  link?: boolean;
  className?: string;
}) {
  const text = name === "full" ? (team?.name ?? id) : (team?.abbreviation ?? team?.name ?? id);
  const body = (
    <>
      <EntityImage decorative src={team?.logo} name={team?.name ?? id} size={size} kind="logo" />
      {name === "abbr" && team?.name ? (
        <abbr title={team.name} className="no-underline">
          {text}
        </abbr>
      ) : (
        <span className="truncate">{text}</span>
      )}
    </>
  );
  const classes = cn("inline-flex min-w-0 items-center gap-1.5", className);
  return link && team ? (
    <Link
      href={teamHref(id, season)}
      transitionTypes={["nav-forward"]}
      className={cn(classes, "min-h-8 hover:underline")}
    >
      {body}
    </Link>
  ) : (
    <span className={classes}>{body}</span>
  );
}
