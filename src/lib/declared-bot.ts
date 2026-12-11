/** Clients that say they are a crawler, a script or an automated browser.
 * Nearly every request the site received came from such clients walking one
 * unique page at a time, each a render and a database read nobody looked at.
 * Link previews are refused with the rest: they name themselves as bots.
 * The zone's firewall holds the same words in a rule of its own and turns
 * these clients away before the Worker starts: change one, change the other. */
const DECLARED =
  /bot|crawl|spider|slurp|scrap|python|curl|wget|httpclient|go-http|okhttp|axios|node-fetch|headless/i;

/** A phone brand whose name a browser on its handsets reports. */
const DEVICE = /\bcubot\b/gi;

export const declaredBot = (userAgent: string | null): boolean =>
  userAgent !== null && DECLARED.test(userAgent.replace(DEVICE, ""));
