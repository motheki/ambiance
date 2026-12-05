/**
 * A single-elimination bracket built from published games. Nothing is
 * projected: a game is linked to the earlier game one of its teams came from,
 * and a round nobody has scheduled yet is only a count of open slots.
 */
export type BracketSide = {
  id: string;
  name: string;
  /** Abbreviation, or the name when there is none. */
  short: string;
  logo: string | null;
  seed: number | null;
  score: number | null;
};
export type BracketGame = {
  id: string;
  /** Index into the rounds the bracket was built with. */
  round: number;
  date: string | null;
  completed: boolean;
  href: string;
  /** A short caption beside the date: a conference or a bowl. */
  label: string | null;
  /** Keeps a region's games together (a conference) and orders the regions. */
  group: string | null;
  /** Away or lower-seeded team first, as on a score card. */
  sides: [BracketSide, BracketSide];
};
export type BracketRound = { key: string; label: string };
export type BracketNode = { game: BracketGame; feeders: BracketNode[] };
export type Bracket = {
  /** The rounds shown, first to last. */
  rounds: BracketRound[];
  /** Games nothing later was played from yet. `trail` is how many shown
   * rounds lie between the game and the last round that has games. */
  roots: { node: BracketNode; trail: number }[];
  /** Later rounds with no published game, while the bracket is being played. */
  open: { round: BracketRound; slots: number }[];
  champion: BracketSide | null;
};

/** The winning side's index; null for a tie, a missing score or an unplayed game. */
export function bracketWinner(game: BracketGame): 0 | 1 | null {
  const [a, b] = game.sides;
  if (!game.completed || a.score === null || b.score === null || a.score === b.score) return null;
  return a.score > b.score ? 0 : 1;
}

/** Seeds in bracket order, so neighbours meet: 1, 4, 2, 3 for four. */
function seedSlots(size: number): number[] {
  let slots = [1];
  while (slots.length < size) slots = slots.flatMap((seed) => [seed, slots.length * 2 + 1 - seed]);
  return slots;
}

const byDate = (a: BracketGame, b: BracketGame) =>
  (a.date ?? "").localeCompare(b.date ?? "") || a.id.localeCompare(b.id);

export function buildBracket(input: {
  rounds: BracketRound[];
  games: BracketGame[];
  /** Games per round. Given only while the bracket is still being played:
   * rounds after the last published one are then shown as open slots. */
  expected?: number[];
}): Bracket | null {
  const { rounds, expected } = input;
  const games = input.games.filter((game) => game.round >= 0 && game.round < rounds.length);
  if (!games.length) return null;
  const first = Math.min(...games.map((game) => game.round));
  const last = Math.max(...games.map((game) => game.round));
  const nodes = new Map<string, BracketNode>(games.map((game) => [game.id, { game, feeders: [] }]));
  const fed = new Set<string>();
  for (let round = last; round > first; round--) {
    const earlier = games.filter((game) => game.round === round - 1).sort(byDate);
    for (const game of games.filter((entry) => entry.round === round).sort(byDate)) {
      const node = nodes.get(game.id)!;
      for (const side of game.sides) {
        const from = earlier.find(
          (entry) => !fed.has(entry.id) && entry.sides.some((other) => other.id === side.id),
        );
        if (!from) continue;
        fed.add(from.id);
        node.feeders.push(nodes.get(from.id)!);
      }
      // Regions stay in one order all the way up; otherwise the card's own order.
      if (node.feeders.length === 2) {
        const [a, b] = node.feeders;
        if (a.game.group && b.game.group && a.game.group.localeCompare(b.game.group) > 0)
          node.feeders.reverse();
      }
    }
  }
  const roots = games
    .filter((game) => !fed.has(game.id))
    .sort(
      (a, b) => (a.group ?? "").localeCompare(b.group ?? "") || a.round - b.round || byDate(a, b),
    );
  // Seeded roots of one round are laid out so the next round's pairs are neighbours.
  const seeds = roots.map((game) =>
    Math.min(...game.sides.map((side) => side.seed ?? Number.POSITIVE_INFINITY)),
  );
  const size = roots.length;
  if (
    size > 1 &&
    (size & (size - 1)) === 0 &&
    roots.every((game) => game.round === last && !game.group) &&
    [...seeds].sort((a, b) => a - b).every((seed, index) => seed === index + 1)
  ) {
    const order = seedSlots(size);
    const position = new Map(roots.map((game, index) => [game.id, order.indexOf(seeds[index])]));
    roots.sort((a, b) => position.get(a.id)! - position.get(b.id)!);
  }
  const final = games.filter((game) => game.round === rounds.length - 1);
  const winner = final.length === 1 ? bracketWinner(final[0]) : null;
  const end = expected ? rounds.length - 1 : last;
  return {
    rounds: rounds.slice(first, end + 1),
    roots: roots.map((game) => ({ node: nodes.get(game.id)!, trail: last - game.round })),
    open: expected
      ? rounds
          .map((round, index) => ({ round, slots: expected[index] ?? 0, index }))
          .filter(({ index, slots }) => index > last && slots > 0)
          .map(({ round, slots }) => ({ round, slots }))
      : [],
    champion: winner === null ? null : final[0].sides[winner],
  };
}
