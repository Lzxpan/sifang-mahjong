import { bot, play, seats, shuffle, start, view, legal } from "../src/game";
import assert from "node:assert/strict";
let seed = 924866;
const rng = () =>
  (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296;
const quantity = Number(process.argv[2] || 10000);
let draws = 0,
  actions = 0;
for (let k = 0; k < quantity; k++) {
  const g = start(seats, undefined, shuffle(rng), k % 4);
  for (let step = 0; ; step++) {
    const counts = new Uint8Array(42);
    for (const x of g.wall) counts[x]++;
    let sum = 0;
    for (const [i, p] of g.players.entries()) {
      sum += p.score;
      for (const t of p.hand) counts[t]++;
      for (const t of p.river) counts[t]++;
      for (const t of p.flowers) counts[t]++;
      for (const m of p.sets) for (const t of m.tiles) counts[t]++;
      if (g.stage !== "end")
        assert.equal(
          p.hand.length + p.sets.length * 3,
          16 +
            Number(g.turn === i && (g.stage === "turn" || g.stage === "rob")),
        );
    }
    assert.equal(sum, 0);
    for (let i = 0; i < 42; i++) assert.equal(counts[i], i < 34 ? 4 : 1);
    if (g.result) {
      if (g.result.win < 0) draws++;
      break;
    }
    assert.ok(step < 400);
    const user = seats.find((i) => legal(g, i, false).length)!;
    const v = view(g, user, k % 100 === 0);
    assert.ok(play(g, user, bot(v, k % 3, rng), v.version));
    actions++;
  }
  if ((k + 1) % 1000 === 0) console.log({ hands: k + 1, draws, actions });
}
