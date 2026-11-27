export type EntityImageKind = "logo" | "headshot";

export function safeImageUrl(src: string | null | undefined): string | undefined {
  if (!src) return undefined;
  try {
    const url = new URL(src);
    return url.protocol === "https:" && !url.username && !url.password ? url.href : undefined;
  } catch {
    return undefined;
  }
}
/** Team and conference marks are logos; everything else is a person. */
export function imageKind(src: string | null | undefined): EntityImageKind {
  return src && /\/(?:teamlogos|logos?)\//i.test(src) ? "logo" : "headshot";
}

/** The only image paths the site renders, per publisher host. */
const IMAGE_PATHS: Record<string, readonly string[]> = {
  "static.www.nfl.com": ["/image/private/", "/image/upload/"],
  "a.espncdn.com": [
    "/i/teamlogos/nfl/",
    "/i/headshots/nfl/",
    "/i/teamlogos/ncaa/",
    "/i/headshots/college-football/",
  ],
};
/** Rendered pixel densities: 1x, 2x and 3x cover every phone and desktop. */
const DENSITIES = [1, 2, 3] as const;

/**
 * The publisher's own rendition of an image, `width` pixels wide. Both hosts
 * resize on their CDN, so no image passes through a metered optimizer that
 * stops serving new images once its quota runs out.
 */
export function resizedImageUrl(src: string | null | undefined, width: number): string | undefined {
  const safe = safeImageUrl(src);
  if (!safe) return undefined;
  const url = new URL(safe);
  const prefix = url.port
    ? undefined
    : IMAGE_PATHS[url.hostname]?.find((path) => url.pathname.startsWith(path));
  if (!prefix) return undefined;
  const w = Math.round(width);
  return url.hostname === "a.espncdn.com"
    ? `${url.origin}/combiner/i?img=${encodeURIComponent(url.pathname)}&w=${w}`
    : `${url.origin}${prefix}w_${w}/${url.pathname.slice(prefix.length)}`;
}

/** `src` and `srcSet` for an image drawn in a square box of `px` CSS pixels. */
export function imageSources(
  src: string | null | undefined,
  px: number,
): { src: string; srcSet: string } | undefined {
  const base = resizedImageUrl(src, px);
  if (!base) return undefined;
  return {
    src: base,
    srcSet: DENSITIES.map((density) => `${resizedImageUrl(src, px * density)} ${density}x`).join(
      ", ",
    ),
  };
}
