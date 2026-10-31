import { answerNflQuestion } from "../../../../lib/nfl-question-server";
import { NflQuestionError } from "../../../../lib/nfl-question";
import { nflErrorResponse } from "../../../../lib/nflread";

export async function GET(request: Request): Promise<Response> {
  try {
    const params = new URL(request.url).searchParams;
    if (
      [...params.keys()].some(
        (key) =>
          !["question", "season"].includes(key) ||
          params.getAll(key).length !== 1,
      )
    )
      throw new NflQuestionError();
    const value = params.get("season");
    if (value !== null && !/^\d{4}$/.test(value)) throw new NflQuestionError();
    return Response.json(
      await answerNflQuestion(
        params.get("question") ?? "",
        value === null ? undefined : Number(value),
      ),
      {
        headers: {
          "Cache-Control": "public, max-age=30, s-maxage=60",
          "X-Content-Type-Options": "nosniff",
        },
      },
    );
  } catch (error) {
    return nflErrorResponse(error);
  }
}
