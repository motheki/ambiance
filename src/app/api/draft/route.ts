import { motherduck } from "../../../lib/motherduck-server";
import {
  errorResponse,
  jsonResponse,
  readJson,
} from "../../../lib/motherduck-http";

/** Capability only in the JSON body, never URLs, cookies, headers, or logs. */
export async function POST(request: Request): Promise<Response> {
  try {
    const { secret } = await readJson(request);
    return jsonResponse(await motherduck.getDraft(secret));
  } catch (error) {
    return errorResponse(error);
  }
}
export async function PUT(request: Request): Promise<Response> {
  try {
    const { secret, state, expectedRevision } = await readJson(request);
    return jsonResponse(
      await motherduck.saveDraft(secret, state, expectedRevision),
    );
  } catch (error) {
    return errorResponse(error);
  }
}
