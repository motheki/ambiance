import { expect, test } from "bun:test";
import {
  connectionConfig,
  isConfigured,
  isWriteConflict,
} from "../../src/lib/motherduck";
import { environment } from "../fixtures/environment";

test("configuration requires an explicit MotherDuck destination and verified TLS", () => {
  expect(isConfigured({})).toBe(false);
  expect(
    connectionConfig({
      ...environment,
      PGHOST: "attacker.test",
      PGSSLMODE: "disable",
      PGPORT: "80",
      PGUSER: "attacker",
      PGDATABASE: "other",
    }),
  ).toMatchObject({
    host: environment.AMBIANCE_MOTHERDUCK_HOST,
    database: "my_db",
    password: environment.AMBIANCE_MOTHERDUCK_TOKEN,
    user: "postgres",
    port: 5432,
    ssl: { rejectUnauthorized: true },
    options: "--attach_mode=single",
    connectionTimeoutMillis: 10000,
    query_timeout: 30000,
  });
});

test.each([
  "",
  "attacker.test",
  "pg.us-east-1-aws.motherduck.com.attacker.test",
  "http://pg.us-east-1-aws.motherduck.com",
  "localhost",
])("rejects host %s", (host) => {
  expect(isConfigured({ ...environment, AMBIANCE_MOTHERDUCK_HOST: host })).toBe(
    false,
  );
});
test.each(["", 'x"; DROP TABLE x', "x.y", "x y", "1name", "a".repeat(129)])(
  "rejects database %s",
  (database) => {
    expect(() =>
      connectionConfig({
        ...environment,
        AMBIANCE_MOTHERDUCK_DATABASE: database,
      }),
    ).toThrow();
  },
);
test("empty token cannot fall back to inherited PG credentials", () => {
  expect(
    isConfigured({
      ...environment,
      AMBIANCE_MOTHERDUCK_TOKEN: "",
      PGPASSWORD: "other",
    }),
  ).toBe(false);
});
test("write conflicts are classified without treating transport failures as retryable", () => {
  for (const code of ["40001", "40P01", "23505"])
    expect(isWriteConflict({ code })).toBe(true);
  expect(isWriteConflict(new Error("Conflict on update!"))).toBe(true);
  for (const error of [
    null,
    "40001",
    new Error("socket reset"),
    { code: "08P01" },
  ])
    expect(isWriteConflict(error)).toBe(false);
});
