import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { createNflQuestionStore, parseNflQuestion } from "./nfl-question";

const answer = createNflQuestionStore();
async function cachedAnswer(question: string, season?: number) {
  "use cache";
  cacheLife({ stale: 30, revalidate: 60, expire: 300 });
  cacheTag("football");
  return answer(question, season);
}
export async function answerNflQuestion(question: string, season?: number) {
  parseNflQuestion(question, season);
  return cachedAnswer(question.trim(), season);
}
