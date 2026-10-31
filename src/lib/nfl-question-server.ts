import "server-only";
import { cache } from "react";
import { cacheLife, cacheTag } from "next/cache";
import { createNflQuestionStore, parseNflQuestion } from "./nfl-question";

const answer = createNflQuestionStore();
async function cachedAnswer(question: string, season?: number) {
  "use cache";
  cacheLife({ stale: 30, revalidate: 60, expire: 300 });
  cacheTag("football");
  return answer(question, season);
}
export const answerNflQuestion = cache(
  async (question: string, season?: number) => {
    parseNflQuestion(question, season);
    return cachedAnswer(
      question.normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase(),
      season,
    );
  },
);
