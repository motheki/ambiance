import { parseArgs } from "node:util";
import { discover } from "./nflverse/catalog";
import { connect } from "./nflverse/database";
import { refresh } from "./nflverse/refresh";

const { values } = parseArgs({
  options: {
    publish: { type: "boolean", default: false },
    validate: { type: "boolean", default: false },
    "confirm-database": { type: "string" },
    help: { type: "boolean" },
  },
});
if (values.help) {
  console.log(
    "data:refresh [--validate | --publish --confirm-database my_db]\nDefault: inventory only; no database connection. --validate builds and checks a temporary MotherDuck database without replacing serving tables.",
  );
} else {
  try {
    if (values.publish && values["confirm-database"] !== "my_db")
      throw new Error("--publish requires --confirm-database my_db");
    if (values.publish && values.validate)
      throw new Error("Choose --validate or --publish");
    if (
      process.env.AMBIANCE_MOTHERDUCK_DATABASE &&
      process.env.AMBIANCE_MOTHERDUCK_DATABASE !== "my_db"
    )
      throw new Error("This pipeline owns only my_db");
    const inventory = await discover();
    if (!values.publish && !values.validate)
      console.log(JSON.stringify(inventory, null, 2));
    else {
      const db = await connect();
      try {
        console.log(
          JSON.stringify(await refresh(db, inventory, values.publish), null, 2),
        );
      } finally {
        db.close();
      }
    }
  } catch (error) {
    let message = error instanceof Error ? error.message : "Refresh failed";
    for (const token of [
      process.env.AMBIANCE_MOTHERDUCK_TOKEN,
      process.env.motherduck_token,
      process.env.GH_TOKEN,
    ])
      if (token) message = message.replaceAll(token, "[redacted]");
    console.error(message);
    process.exitCode = 1;
  }
}
