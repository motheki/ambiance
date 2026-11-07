/** Operator-only credentials. Never imported by the app or printed. */
import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { ConvexHttpClient } from "convex/browser";
import type {
  FunctionReference,
  FunctionArgs,
  FunctionReturnType,
} from "convex/server";
// Convex's CLI uses these admin methods; they are omitted from browser declarations.
interface AdminClient {
  setAdminAuth(token: string): void;
  query<F extends FunctionReference<"query", "internal" | "public">>(
    fn: F,
    args: FunctionArgs<F>,
  ): Promise<FunctionReturnType<F>>;
  mutation<F extends FunctionReference<"mutation", "internal" | "public">>(
    fn: F,
    args: FunctionArgs<F>,
    options?: { skipQueue: boolean },
  ): Promise<FunctionReturnType<F>>;
}
export async function adminClient(deployment: string) {
  if (!/^[a-z]+-[a-z]+-\d+$/.test(deployment))
    throw new Error("Explicit deployment name required");
  const url = `https://${deployment}.convex.cloud`;
  let key = process.env.CONVEX_DEPLOY_KEY;
  let type: string;
  if (key) {
    const prefix = key.split("|")[0];
    if (prefix !== `prod:${deployment}` && prefix !== `dev:${deployment}`)
      throw new Error("Deploy key does not match explicit deployment");
    type = prefix.split(":")[0];
  } else {
    const { accessToken } = JSON.parse(
      await readFile(`${homedir()}/.convex/config.json`, "utf8"),
    );
    const response = await fetch(
      "https://api.convex.dev/api/deployment/authorize_within_current_project",
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          selectedDeploymentName: deployment,
          projectSelection: {
            kind: "teamAndProjectSlugs",
            teamSlug: "trevoropiyo-s-projects",
            projectSlug: "convex-amber-pocket",
          },
        }),
      },
    );
    if (!response.ok)
      throw new Error(`Convex authorization failed (${response.status})`);
    const config = await response.json();
    if (config.deploymentName !== deployment || config.url !== url)
      throw new Error("Deployment mismatch");
    key = config.adminKey;
    type = config.deploymentType;
  }
  const client = new ConvexHttpClient(url) as unknown as AdminClient;
  client.setAdminAuth(key!);
  return { client, type, url };
}
