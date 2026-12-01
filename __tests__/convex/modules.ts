/** Bun has no `import.meta.glob`. This builds the lazy module map that
 * convex-test expects from the files of convex/, keyed from the project root. */
import { Glob } from "bun";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../convex/", import.meta.url));
const paths = [...new Glob("**/*.ts").scanSync({ cwd: root })]
  .concat([...new Glob("_generated/*.js").scanSync({ cwd: root })])
  .sort();

/** Every backend module, less the convex/-relative paths in `except`. */
export function convexModules(except: string[] = []): Record<string, () => Promise<unknown>> {
  return Object.fromEntries(
    paths
      .filter((path) => !except.includes(path))
      .map((path) => [`/convex/${path}`, () => import(`${root}${path}`)]),
  );
}

/** Authored source paths (what the backend bundles), relative to convex/. */
export const sourcePaths = paths.filter(
  (path) => !path.startsWith("_generated/") && !/\.d\.ts$/.test(path),
);
