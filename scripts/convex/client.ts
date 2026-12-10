/** Operator-only credentials. Never imported by the app or printed. */
import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { ConvexHttpClient } from "convex/browser";
import { OperatorError, type UsageSnapshot } from "./usage";
import type { FunctionReference, FunctionArgs, FunctionReturnType } from "convex/server";
// Convex's CLI uses these admin methods; they are omitted from browser declarations.
interface AdminClient {
  setAdminAuth(token: string): void;
  query<F extends FunctionReference<"query", "internal" | "public">>(
    fn: F,
    args: FunctionArgs<F>,
  ): Promise<FunctionReturnType<F>>;
  action<F extends FunctionReference<"action", "internal" | "public">>(
    fn: F,
    args: FunctionArgs<F>,
  ): Promise<FunctionReturnType<F>>;
}
export interface AuthDependencies {
  deployKey?: string;
  readAccessToken(): Promise<string>;
  fetch(url: string, init: RequestInit): Promise<Response>;
  now?: () => number;
}

async function readSavedAccessToken(): Promise<string> {
  const { accessToken } = JSON.parse(await readFile(`${homedir()}/.convex/config.json`, "utf8"));
  return accessToken;
}

export async function adminClient(
  deployment: string,
  // Supply all auth I/O together so offline tests never fall back to real credentials.
  auth: AuthDependencies = {
    deployKey: process.env.CONVEX_DEPLOY_KEY,
    readAccessToken: readSavedAccessToken,
    fetch,
  },
) {
  if (!/^[a-z]+-[a-z]+-\d+$/.test(deployment)) throw new Error("Explicit deployment name required");
  const url = `https://${deployment}.convex.cloud`;
  let key = auth.deployKey;
  let type: string;
  if (key) {
    const [prefix, secret, ...extra] = key.split("|");
    if (
      !secret ||
      extra.length ||
      (prefix !== `prod:${deployment}` && prefix !== `dev:${deployment}`)
    )
      throw new Error("Deploy key does not match explicit deployment");
    type = prefix.split(":")[0];
  } else {
    const accessToken = await auth.readAccessToken().catch(() => {
      throw new Error("Saved access token unavailable");
    });
    if (typeof accessToken !== "string" || !accessToken.trim())
      throw new Error("Saved access token unavailable");
    const response = await auth
      .fetch("https://api.convex.dev/api/deployment/authorize_within_current_project", {
        method: "POST",
        redirect: "error",
        signal: AbortSignal.timeout(15_000),
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          selectedDeploymentName: deployment,
          projectSelection: {
            kind: "deploymentName",
            deploymentName: deployment,
          },
        }),
      })
      .catch(() => {
        throw new Error("Convex authorization unavailable");
      });
    if (!response.ok || response.redirected)
      throw new Error(`Convex authorization failed (${response.status})`);
    const config = (await response.json().catch(() => {
      throw new Error("Invalid deployment authorization");
    })) as {
      deploymentName?: unknown;
      url?: unknown;
      adminKey?: unknown;
      deploymentType?: unknown;
    } | null;
    if (!config || config.deploymentName !== deployment || config.url !== url)
      throw new Error("Deployment mismatch");
    if (
      typeof config.adminKey !== "string" ||
      !config.adminKey.trim() ||
      (config.deploymentType !== "prod" && config.deploymentType !== "dev")
    )
      throw new Error("Invalid deployment authorization");
    key = config.adminKey;
    type = config.deploymentType;
  }
  const client = new ConvexHttpClient(url) as unknown as AdminClient;
  client.setAdminAuth(key!);
  // Same exact deployment and credential as queries/actions. Never spawn a CLI
  // with secrets in argv, follow redirects, log response bodies, or change limits.
  const readUsage = async (): Promise<UsageSnapshot> => {
    const now = auth.now ?? Date.now;
    const requestedAt = now();
    async function get(path: "/get_current_usage" | "/list_usage_limits") {
      try {
        const response = await auth.fetch(`${url}/api/v1${path}`, {
          method: "GET",
          redirect: "error",
          cache: "no-store",
          signal: AbortSignal.timeout(15_000),
          headers: {
            Authorization: `Convex ${key}`,
            "Content-Type": "application/json",
          },
        });
        if (!response.ok || response.redirected)
          throw new OperatorError(`Convex usage read failed (${response.status})`);
        return (await response.json()) as unknown;
      } catch (error) {
        // Network/JSON errors can contain URLs, request headers or response text.
        throw error instanceof OperatorError
          ? error
          : new OperatorError("Convex usage read unavailable");
      }
    }
    const payload = await get("/get_current_usage");
    const limits = await get("/list_usage_limits");
    return { deployment, url, requestedAt, fetchedAt: now(), payload, limits };
  };
  return { client, deployment, type, url, readUsage };
}
