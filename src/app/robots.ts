import type { MetadataRoute } from "next";

/** No crawling. Nearly every request to the site came from crawlers walking
 * player and game pages one unique URL at a time; no cache answers those, so
 * each was a page render and a database read nobody looked at. This also
 * takes the site out of search results: allow a crawler by name here to bring
 * it back. Clients that ignore this file are stopped at the firewall. */
export default function robots(): MetadataRoute.Robots {
  return { rules: [{ userAgent: "*", disallow: "/" }] };
}
