// Run: node __tests__/e2e/run-ui.mjs
// Isolated PRODUCTION build. Test routes exist only in .tooling-verification/ui-*.
// No dotenv, credentials, DB adapter replacements, provider fetches, or ingestion.
// The real server facade and public API routes are copied byte-for-byte.
import {
  cp,
  mkdir,
  mkdtemp,
  symlink,
  writeFile,
  readFile,
} from "node:fs/promises";
import { createHash } from "node:crypto";
import { createServer } from "node:net";
import { spawn } from "node:child_process";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const parent = join(root, ".tooling-verification");
await mkdir(parent, { recursive: true });
const scratch = await mkdtemp(join(parent, "ui-"));
const env = Object.fromEntries(
  ["PATH", "HOME", "TMPDIR", "SYSTEMROOT", "NODE_EXTRA_CA_CERTS"]
    .filter((k) => process.env[k])
    .map((k) => [k, process.env[k]]),
);
Object.assign(env, {
  NEXT_TELEMETRY_DISABLED: "1",
  EXPOSE_TESTING_API: "1",
  FOOTBALL_IMPORT_ENABLED: "false",
  FOOTBALL_CONFIRM_DATABASE: "",
  CRON_SECRET: "",
  NEXT_DIST_DIR: ".next",
  UI_SCRATCH_DIR: scratch,
});
for (const path of [
  "src",
  "public",
  "package.json",
  "tsconfig.json",
  "next.config.ts",
  "postcss.config.mjs",
  "__tests__/fixtures/ui",
]) {
  await cp(join(root, path), join(scratch, path), { recursive: true });
}
await symlink(join(root, "node_modules"), join(scratch, "node_modules"), "dir");
// Turbopack must be allowed to resolve the shared node_modules outside scratch.
const config = await readFile(join(scratch, "next.config.ts"), "utf8");
await writeFile(
  join(scratch, "next.config.ts"),
  config.replace(
    "export default nextConfig;",
    `export default { ...nextConfig, turbopack: { root: ${JSON.stringify(root)} } };`,
  ),
);
const fixtureRoute = join(scratch, "src/app/ui-fixture/[view]");
await mkdir(fixtureRoute, { recursive: true });
await writeFile(
  join(fixtureRoute, "page.tsx"),
  'export { default } from "../../../../__tests__/fixtures/ui/page";\n',
);
const hash = async (path) =>
  createHash("sha256")
    .update(await readFile(path))
    .digest("hex");
const facade = "src/lib/nfl-server.ts";
if ((await hash(join(root, facade))) !== (await hash(join(scratch, facade))))
  throw new Error("Server facade must remain unchanged");
const socket = createServer();
await new Promise((resolve) => socket.listen(0, "127.0.0.1", resolve));
env.UI_PORT = String(socket.address().port);
await new Promise((resolve, reject) =>
  socket.close((error) => (error ? reject(error) : resolve())),
);
console.log(
  `TEST ONLY: ${scratch}\nPort: ${env.UI_PORT}; credentials stripped; ingestion disabled. Never deploy this fixture build.`,
);
async function run(command, args, cwd) {
  const child = spawn(command, args, { cwd, env, stdio: "inherit" });
  const code = await new Promise((resolve, reject) => {
    child.on("error", reject);
    child.on("exit", (code, signal) => resolve(code ?? (signal ? 1 : 0)));
  });
  if (code !== 0) process.exit(code);
}
await run(
  process.execPath,
  [join(root, "node_modules/next/dist/bin/next"), "build"],
  scratch,
);
await run(
  process.execPath,
  [
    join(root, "node_modules/@playwright/test/cli.js"),
    "test",
    "--config",
    join(root, "__tests__/e2e/ui-production.config.ts"),
  ],
  root,
);
console.log(
  `UI regression passed. Logs/traces: ${scratch}/artifacts. No main app routes or backend files were overlaid.`,
);
