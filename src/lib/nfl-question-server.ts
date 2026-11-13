import "server-only";
import { cache } from "react";
import { cacheLife, cacheTag } from "next/cache";
import { answerConvexQuestion } from "./convex-store";
import { normalizeQuestionInput } from "./football/question-input";
import {
  CROSS_SEASON_TAG,
  footballCachePolicy,
  footballCacheTags,
  seasonTag,
} from "./football/cache-policy";
import { missingAs, requireFootballResult } from "./football/cache-result";

async function cachedAnswer(input: ReturnType<typeof normalizeQuestionInput>) {
  "use cache";
  cacheTag(...footballCacheTags(input.season));
  if (input.crossSeason) cacheTag(CROSS_SEASON_TAG);
  const result = requireFootballResult(
    await answerConvexQuestion(input.question, input.season),
  );
  requireFootballResult(
    result.rows.length || result.matches?.length ? result : null,
  );
  cacheLife(
    footballCachePolicy(
      input.crossSeason || input.season === undefined
        ? undefined
        : result.season,
    ),
  );
  cacheTag(seasonTag(result.season));
  return result;
}
const requestAnswer = cache(cachedAnswer);
export async function answerNflQuestion(question: string, season?: number) {
  const input = normalizeQuestionInput(question, season);
  const result = await missingAs(requestAnswer(input), null);
  // Empty answers contain useful backend explanations. Re-read this rare negative
  // result outside the cache rather than persist it or synthesize a different DTO.
  return result ?? answerConvexQuestion(input.question, input.season);
}
