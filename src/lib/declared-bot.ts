/** Clients that say they are a crawler, a script or an automated browser.
 * Nearly every request the site received came from such clients walking one
 * unique page at a time, each a render and a database read nobody looked at. */
const DECLARED =
  /bot|crawl|spider|slurp|scrap|python|curl|wget|httpclient|go-http|okhttp|axios|node-fetch|headless/i;

export const declaredBot = (userAgent: string | null): boolean =>
  userAgent !== null && DECLARED.test(userAgent);
