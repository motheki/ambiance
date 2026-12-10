/**
 * One line for each request that fails on the server, in a shape the Worker's
 * logs can be filtered by: the route, what was running, and the digest the
 * visitor's error page carries.
 */
export function onRequestError(
  error: unknown,
  request: Readonly<{ path: string; method: string }>,
  context: Readonly<{ routePath: string; routeType: string; renderSource?: string }>,
) {
  const { message, digest } = (error ?? {}) as { message?: unknown; digest?: unknown };
  console.error(
    JSON.stringify({
      event: "request-error",
      method: request.method,
      path: request.path,
      route: context.routePath,
      type: context.routeType,
      source: context.renderSource,
      digest: typeof digest === "string" ? digest : undefined,
      // Never the stack: it names files of the build, not of the request.
      message: typeof message === "string" ? message.slice(0, 300) : undefined,
    }),
  );
}
