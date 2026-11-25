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
