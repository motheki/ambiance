import { expect, test } from "bun:test";
import * as board from "../../src/app/api/board/route";
import * as draft from "../../src/app/api/draft/route";

for (const [name, handlers] of [
  ["board", board],
  ["draft", draft],
] as const) {
  for (const method of [
    "GET",
    "POST",
    "PUT",
    "PATCH",
    "DELETE",
    "HEAD",
    "OPTIONS",
  ] as const) {
    test(`${method} /api/${name} is permanently retired without reading a body or opening a connection`, async () => {
      const response = handlers[method]();
      expect(response.status).toBe(410);
      expect(response.headers.get("cache-control")).toBe("no-store");
      expect(response.headers.get("x-content-type-options")).toBe("nosniff");
      expect(await response.json()).toMatchObject({ code: "GONE" });
    });
  }
}
