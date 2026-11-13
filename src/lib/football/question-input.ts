import { parseNflQuestion } from "../nfl-question-parser";

/** Validate the original bounded input before normalization can shrink it. */
export function normalizeQuestionInput(question: string, season?: number) {
  const parsed = parseNflQuestion(question, season);
  return {
    question: question
      .normalize("NFKD")
      .replace(/\p{M}/gu, "")
      .toLowerCase()
      .replace(/[’‘]/g, "'")
      .replace(/\s+/g, " ")
      .trim(),
    // An explicit year wins over the picker; career scope has no selected season.
    season: parsed.career ? undefined : parsed.season,
    crossSeason:
      !!parsed.career ||
      !!parsed.discovery ||
      (!parsed.explicitSeason &&
        (!!parsed.playerName || !!parsed.playerNames?.length)),
  };
}
