/** The lazy module map that convex-test expects, from the files of convex/
 * and keyed from the project root. */
const found = import.meta.glob(["../../convex/**/*.ts", "../../convex/_generated/*.js"]);
const prefix = "../../convex/";
const paths = Object.keys(found)
  .map((key) => key.slice(prefix.length))
  .sort();

/** Every backend module, less the convex/-relative paths in `except`. */
export function convexModules(except: string[] = []): Record<string, () => Promise<unknown>> {
  return Object.fromEntries(
    paths
      .filter((path) => !except.includes(path))
      .map((path) => [`/convex/${path}`, found[prefix + path]]),
  );
}

/** Authored source paths (what the backend bundles), relative to convex/. */
export const sourcePaths = paths.filter(
  (path) => !path.startsWith("_generated/") && !/\.d\.ts$/.test(path),
);
