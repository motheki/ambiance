import { declaredBot } from "@/lib/declared-bot";

/** Turn declared bots away before a page renders. robots.txt stays readable so
 * a crawler that asks first is told to stay out. A client that lies about what
 * it is passes this; stopping those is the zone's bot settings' job. */
export function proxy(request: Request): Response | undefined {
  if (!declaredBot(request.headers.get("user-agent"))) return;
  return new Response("Automated clients are not served. See /robots.txt.\n", {
    status: 403,
    headers: { "Cache-Control": "no-store", "Content-Type": "text/plain; charset=utf-8" },
  });
}

export const config = {
  matcher: ["/((?!robots\\.txt$|_next/static/).*)"],
};
