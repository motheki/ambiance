/** Hashes come from the platform: `node:crypto` in a "use node" module,
 * `crypto.subtle` elsewhere. A module that needs a digest it cannot compute
 * synchronously takes it from the acquisition layer, which can; it does not
 * carry its own SHA implementation. */
import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../", import.meta.url));
// A declaration named for a SHA variant, or SHA-256's first constants.
const handWritten =
  /\b(?:function|const|let|var)\s+\w*sha_?(?:1|224|256|384|512)\w*|0x6a09e667|0x428a2f98/i;

test("no module implements its own SHA", () => {
  const found: string[] = [];
  for (const path of new Bun.Glob("{convex,src,scripts}/**/*.{ts,tsx}").scanSync({
    cwd: root,
    onlyFiles: true,
  })) {
    if (/sha_?(?:1|224|256|384|512)/i.test(path.split("/").at(-1)!)) found.push(path);
    readFileSync(root + path, "utf8")
      .split("\n")
      .forEach((line, index) => {
        if (handWritten.test(line)) found.push(`${path}:${index + 1}`);
      });
  }
  expect(found).toEqual([]);
});
