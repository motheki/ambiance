import type { MetadataRoute } from "next";

/** Crawlers that index the site for search-marketing tools, not for readers.
 * Each walks every player and game page, and every one of those pages is a
 * database read nobody looks at. Search engines are not listed here. */
const MARKETING_CRAWLERS = [
  "SemrushBot",
  "SemrushBot-SA",
  "SemrushBot-BA",
  "SiteAuditBot",
  "AhrefsBot",
  "AhrefsSiteAudit",
  "MJ12bot",
  "DotBot",
  "BLEXBot",
  "DataForSeoBot",
  "serpstatbot",
  "SeekportBot",
  "Barkrowler",
  "MegaIndex",
  "ZoominfoBot",
];

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      { userAgent: "*", allow: "/" },
      { userAgent: MARKETING_CRAWLERS, disallow: "/" },
    ],
  };
}
