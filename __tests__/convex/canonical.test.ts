import { expect, test } from "vite-plus/test";
import { canonical, canonicalJSON } from "../../convex/compact";

test("canonical serialization caches repeated frozen scalar facts without changing hash bytes", () => {
  const cache = new WeakMap<object, string>();
  const facts = [null, 0, -1, 0.5].map((v) => Object.freeze({ v, k: 3, c: 1 }));
  const data = [facts, facts, { metrics: facts, retrievedAt: "ignored" }];
  expect(canonicalJSON(data, cache)).toBe(JSON.stringify(canonical(data)));
  for (const fact of facts) expect(cache.get(fact)).toBe(JSON.stringify(canonical(fact)));
  expect(canonicalJSON(data, cache)).toBe(JSON.stringify(canonical(data)));
});

test("canonical cache never retains mutable leaves or shallow-frozen mutable containers", () => {
  const cache = new WeakMap<object, string>();
  const leaf = { v: 1 };
  const container = Object.freeze({ nested: leaf });
  canonicalJSON(container, cache);
  expect(cache.has(leaf)).toBe(false);
  expect(cache.has(container)).toBe(false);
  leaf.v = 2;
  expect(canonicalJSON(container, cache)).toBe(JSON.stringify(canonical(container)));
});

test("frozen accessors are not immutable scalar records", () => {
  const cache = new WeakMap<object, string>();
  let value = 1;
  const accessor = Object.freeze({
    get value() {
      return value;
    },
  });
  expect(canonicalJSON(accessor, cache)).toBe('{"value":1}');
  expect(cache.has(accessor)).toBe(false);
  value = 2;
  expect(canonicalJSON(accessor, cache)).toBe('{"value":2}');
});
