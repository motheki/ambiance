/** Read-only publication receipt and physical table-count verification. */
import { createConnection } from "../src/lib/motherduck";
import { identifier } from "./nflverse/database";
import { SCHEMAS } from "./nflverse/refresh";

await createConnection()(async (client) => {
  const { rows } = await client.query(
    "SELECT publication,validation FROM my_db.nflverse_meta.publications",
  );
  if (rows.length !== 1) throw new Error("Expected one published snapshot");
  const receipt =
    typeof rows[0].validation === "string"
      ? JSON.parse(rows[0].validation)
      : rows[0].validation;
  if (
    receipt.status !== "passed" ||
    receipt.publication !== rows[0].publication ||
    !Array.isArray(receipt.tables)
  )
    throw new Error("Invalid publication receipt");
  for (const table of receipt.tables) {
    if (
      !SCHEMAS.includes(table.schema_name) ||
      !/^[a-z0-9_]+$/.test(table.table_name)
    )
      throw new Error("Unexpected table in receipt");
    const result = await client.query(
      `SELECT count(*) AS n FROM my_db.${identifier(table.schema_name)}.${identifier(table.table_name)}`,
    );
    if (Number(result.rows[0].n) !== Number(table.rows))
      throw new Error(
        `Published count mismatch: ${table.schema_name}.${table.table_name}`,
      );
  }
  console.log(
    JSON.stringify({
      publication: receipt.publication,
      tables: receipt.tables.length,
      status: "verified",
    }),
  );
});
