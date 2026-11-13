import { expect, mock, test } from "bun:test";
import { adminClient } from "../../scripts/convex/client";

const deployment = "synthetic-pelican-449";
const url = `https://${deployment}.convex.cloud`;
const accessToken = "synthetic-access-token";
const adminKey = "synthetic-admin-key";
const credentials = {
  deploymentName: deployment,
  url,
  adminKey,
  deploymentType: "prod",
};

// All auth inputs are synthetic and per-test: no env changes or process-global module mocks.
function offlineAuth(response = Response.json(credentials)) {
  return {
    readAccessToken: mock(async () => accessToken),
    fetch: mock<(url: string, init: RequestInit) => Promise<Response>>(
      async () => response,
    ),
  };
}

test.each([
  [deployment, "prod"],
  ["synthetic-otter-123", "dev"],
])(
  "saved login selects only the explicit deployment %s (%s)",
  async (name, type) => {
    const targetUrl = `https://${name}.convex.cloud`;
    const auth = offlineAuth(
      Response.json({
        ...credentials,
        deploymentName: name,
        url: targetUrl,
        deploymentType: type,
      }),
    );
    const result = await adminClient(name, auth);

    expect(auth.readAccessToken).toHaveBeenCalledTimes(1);
    expect(auth.fetch).toHaveBeenCalledTimes(1);
    expect(auth.fetch).toHaveBeenCalledWith(
      "https://api.convex.dev/api/deployment/authorize_within_current_project",
      {
        method: "POST",
        redirect: "error",
        signal: expect.any(AbortSignal),
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          selectedDeploymentName: name,
          projectSelection: { kind: "deploymentName", deploymentName: name },
        }),
      },
    );
    expect(result.type).toBe(type);
    expect(result.url).toBe(targetUrl);
    // Construction and setAdminAuth are local; never call a query/action on this client.
    expect(result.client).toHaveProperty("url", targetUrl);
    expect(result.client).toHaveProperty("adminAuth", adminKey);
  },
);

test.each(["prod", "dev"])(
  "matching %s deploy key skips saved config and authorization",
  async (type) => {
    const auth = {
      ...offlineAuth(),
      deployKey: `${type}:${deployment}|synthetic-deploy-key`,
    };
    const result = await adminClient(deployment, auth);

    expect(result.type).toBe(type);
    expect(result.url).toBe(url);
    expect(result.client).toHaveProperty("url", url);
    expect(result.client).toHaveProperty("adminAuth", auth.deployKey);
    expect(auth.readAccessToken).not.toHaveBeenCalled();
    expect(auth.fetch).not.toHaveBeenCalled();
  },
);

test.each([
  "prod:synthetic-otter-123|synthetic-deploy-key",
  `dev:${deployment}0|synthetic-deploy-key`,
  `preview:${deployment}|synthetic-deploy-key`,
  `${deployment}|synthetic-deploy-key`,
  "synthetic-deploy-key",
])(
  "nonmatching deploy key is rejected without falling back to saved login: %s",
  async (deployKey) => {
    const auth = { ...offlineAuth(), deployKey };
    await expect(adminClient(deployment, auth)).rejects.toThrow(
      /^Deploy key does not match explicit deployment$/,
    );
    expect(auth.readAccessToken).not.toHaveBeenCalled();
    expect(auth.fetch).not.toHaveBeenCalled();
  },
);

test.each([
  "",
  `prod:${deployment}`,
  url,
  "Synthetic-pelican-449",
  `${deployment}/other`,
  ` ${deployment}`,
])(
  "invalid explicit deployment is rejected before auth I/O: %s",
  async (name) => {
    const auth = offlineAuth();
    await expect(adminClient(name, auth)).rejects.toThrow(
      /^Explicit deployment name required$/,
    );
    expect(auth.readAccessToken).not.toHaveBeenCalled();
    expect(auth.fetch).not.toHaveBeenCalled();
  },
);

test.each([
  { deploymentName: "synthetic-otter-123" },
  { deploymentName: undefined },
  { url: "https://synthetic-otter-123.convex.cloud" },
  { url: `http://${deployment}.convex.cloud` },
  { url: `${url}/` },
  { url: `${url}.example.test` },
  { url: undefined },
])(
  "authorization response must match the exact deployment name and URL: %j",
  async (mismatch) => {
    const auth = offlineAuth(Response.json({ ...credentials, ...mismatch }));
    await expect(adminClient(deployment, auth)).rejects.toThrow(
      /^Deployment mismatch$/,
    );
    expect(auth.fetch).toHaveBeenCalledTimes(1);
  },
);

test.each([401, 403, 500])(
  "authorization HTTP %s reports only status, not response credentials",
  async (status) => {
    const auth = offlineAuth(
      Response.json({ ...credentials, accessToken }, { status }),
    );
    await expect(adminClient(deployment, auth)).rejects.toThrow(
      new RegExp(`^Convex authorization failed \\(${status}\\)$`),
    );
    expect(auth.fetch).toHaveBeenCalledTimes(1);
  },
);

test("saved token read failure stops before authorization", async () => {
  const auth = offlineAuth();
  auth.readAccessToken.mockRejectedValueOnce(
    new Error("Synthetic config unavailable"),
  );
  await expect(adminClient(deployment, auth)).rejects.toThrow(
    "Saved access token unavailable",
  );
  expect(auth.fetch).not.toHaveBeenCalled();
});

test.each(["transport", "json", "empty-token"])(
  "authorization %s errors never echo credentials",
  async (kind) => {
    const auth = offlineAuth();
    if (kind === "transport")
      auth.fetch.mockRejectedValueOnce(new Error(`Bearer ${accessToken}`));
    else if (kind === "json")
      auth.fetch.mockResolvedValueOnce(new Response(`secret: ${adminKey}`));
    else auth.readAccessToken.mockResolvedValueOnce("");
    await expect(adminClient(deployment, auth)).rejects.toThrow(
      kind === "transport"
        ? /^Convex authorization unavailable$/
        : kind === "json"
          ? /^Invalid deployment authorization$/
          : /^Saved access token unavailable$/,
    );
    if (kind === "empty-token") expect(auth.fetch).not.toHaveBeenCalled();
  },
);

test.each([
  { adminKey: "" },
  { adminKey: null },
  { deploymentType: "preview" },
  { deploymentType: undefined },
])(
  "invalid authorization cannot construct a usable client: %j",
  async (change) => {
    await expect(
      adminClient(
        deployment,
        offlineAuth(Response.json({ ...credentials, ...change })),
      ),
    ).rejects.toThrow("Invalid deployment authorization");
  },
);

test.each([`prod:${deployment}|`, `prod:${deployment}|secret|extra`])(
  "malformed matching deploy key is rejected",
  async (deployKey) => {
    const auth = { ...offlineAuth(), deployKey };
    await expect(adminClient(deployment, auth)).rejects.toThrow(
      "Deploy key does not match explicit deployment",
    );
    expect(auth.fetch).not.toHaveBeenCalled();
    expect(auth.readAccessToken).not.toHaveBeenCalled();
  },
);

test.each(["saved-login", "deploy-key"])(
  "usage reads use the verified target and %s credential, never a subprocess",
  async (kind) => {
    const now = Date.UTC(2026, 10, 13);
    const payload = {
      seedStatus: "complete",
      metrics: {
        databaseIoGb: {
          unit: "GB",
          usage: { current_day: 0.01, current_month: 0.318 },
        },
      },
    };
    const limits = { usageLimits: [] };
    const auth = {
      ...offlineAuth(),
      now: () => now,
      ...(kind === "deploy-key"
        ? { deployKey: `prod:${deployment}|synthetic-key` }
        : {}),
    };
    auth.fetch.mockImplementation(async (address) => {
      if (address.endsWith("authorize_within_current_project"))
        return Response.json(credentials);
      if (address === `${url}/api/v1/get_current_usage`)
        return Response.json(payload);
      if (address === `${url}/api/v1/list_usage_limits`)
        return Response.json(limits);
      throw new Error("Unexpected endpoint");
    });
    const target = await adminClient(deployment, auth);
    expect(target.deployment).toBe(deployment);
    expect(await target.readUsage()).toEqual({
      deployment,
      url,
      requestedAt: now,
      fetchedAt: now,
      payload,
      limits,
    });
    const calls = auth.fetch.mock.calls.filter(([address]) =>
      address.startsWith(url),
    );
    expect(calls).toHaveLength(2);
    for (const [, init] of calls) {
      expect(init).toEqual({
        method: "GET",
        redirect: "error",
        cache: "no-store",
        signal: expect.any(AbortSignal),
        headers: {
          Authorization: `Convex ${auth.deployKey ?? adminKey}`,
          "Content-Type": "application/json",
        },
      });
    }
  },
);

test.each([401, 403, 404, 500])(
  "usage HTTP %s fails without leaking response credentials",
  async (status) => {
    const auth = {
      ...offlineAuth(),
      deployKey: `prod:${deployment}|synthetic-key`,
    };
    auth.fetch.mockResolvedValueOnce(
      Response.json({ adminKey, accessToken }, { status }),
    );
    const target = await adminClient(deployment, auth);
    await expect(target.readUsage()).rejects.toThrow(
      `Convex usage read failed (${status})`,
    );
    expect(auth.fetch).toHaveBeenCalledTimes(1);
  },
);

test.each(["network", "json"])(
  "usage %s errors are sanitized",
  async (kind) => {
    const auth = {
      ...offlineAuth(),
      deployKey: `prod:${deployment}|synthetic-key`,
    };
    if (kind === "network")
      auth.fetch.mockRejectedValueOnce(new Error(`Bearer ${accessToken}`));
    else auth.fetch.mockResolvedValueOnce(new Response(`secret: ${adminKey}`));
    const target = await adminClient(deployment, auth);
    await expect(target.readUsage()).rejects.toThrow(
      /^Convex usage read unavailable$/,
    );
  },
);
