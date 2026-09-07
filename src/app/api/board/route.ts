import { connection } from "next/server";
import { motherduck } from "../../../lib/motherduck-server";
import { errorResponse, jsonResponse } from "../../../lib/motherduck-http";

export async function GET(): Promise<Response> {
  await connection();
  try {
    return jsonResponse(await motherduck.getBoard());
  } catch (error) {
    return errorResponse(error);
  }
}
