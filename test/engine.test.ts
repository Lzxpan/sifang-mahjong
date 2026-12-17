import { test } from "node:test";
import assert from "node:assert/strict";
import {
  legal,
  play,
  seats,
  start,
  view,
  finished,
  shuffle,
  left,
  bot,
} from "../src/game";
import {
  score,
  tai,
  total,
  waits,
  wins,
  type Player,
  type Context,
} from "../src/rules";
const make = () =>
  start(
    seats,
    undefined,
    shuffle(() => 0.6),
  );
const straight = [0, 1, 2, 3, 4, 5, 9, 10, 11, 12, 13, 14, 21, 21, 24, 25, 26];
const claim = [0, 1, 2, 3, 4, 5, 9, 10, 11, 12, 13, 14, 21, 21, 24, 25];
function state() {
  const g = make();
  for (const p of g.players) {
    p.hand = [0, 1, 2, 4, 5, 6, 9, 9, 12, 13, 14, 18, 20, 22, 27, 31];
    p.flowers = [];
  }
  g.players[0].hand.push(26);
  g.drawn = 26;
  g.stage = "turn";
  g.result = undefined;
  return g;
}
test("144 張分布、合法胡牌、邊界、聽張", () => {
  const tiles = shuffle();
  assert.equal(tiles.length, 144);
  for (let t = 0; t < 42; t++)
    assert.equal(tiles.filter((x) => x === t).length, t < 34 ? 4 : 1);
  assert.ok(wins(straight));
  assert.ok(!wins([8, 9, 10, 15, 15]));
  assert.ok(!wins([27, 28, 29, 15, 15]));
  assert.deepEqual(waits(claim), [23, 26]);
});
test("拒絕越權、重送、洩漏牌牆及暗牌", () => {
  const g = state(),
    v = view(g, 2);
  assert.ok(!("wall" in v) && !("replies" in v));
  assert.equal(v.drawn, -1);
  assert.ok(v.players.every((p, i) => i === 2 || p.hand.length === 0));
  assert.equal(play(g, 2, { kind: "打", tile: 0 }), false);
  assert.equal(play(g, 0, { kind: "自摸" }), false);
  assert.ok(play(g, 0, { kind: "打", tile: 26 }));
  assert.equal(play(g, 0, { kind: "打", tile: 26 }, v.version), false);
});
test("兩家喊胡時，依座序截胡，不依回應先後", () => {
  const g = state();
  g.players[2].hand = claim.slice();
  g.players[1].hand = claim.slice();
  assert.ok(play(g, 0, { kind: "打", tile: 26 }));
  const v = g.version;
  assert.ok(play(g, 2, { kind: "胡" }));
  assert.equal(g.version, v);
  assert.ok(play(g, 1, { kind: "胡" }));
  assert.equal(Number(g.result?.win), 1);
  assert.equal(g.result?.from, 0);
  assert.equal(g.result?.delta[3], 0);
});
test("碰牌優先於下家吃牌，副露後不額外摸牌", () => {
  const g = state();
  g.players[1].hand.splice(0, 2, 24, 25);
  g.players[3].hand.splice(0, 2, 26, 26);
  play(g, 0, { kind: "打", tile: 26 });
  assert.ok(play(g, 1, { kind: "吃", tile: 24 }));
  assert.ok(play(g, 3, { kind: "碰" }));
  assert.equal(g.turn, 3);
  assert.equal(g.players[3].hand.length, 14);
  assert.equal(g.players[0].river.length, 0);
});
test("搶加槓、過水限制", () => {
  const g = state();
  g.players[0].sets.push({ tiles: [26, 26, 26], type: "碰", from: 3 });
  g.players[0].hand.splice(0, 3);
  g.players[1].hand = claim.slice();
  g.players[2].hand = claim.slice();
  assert.ok(play(g, 0, { kind: "加槓", tile: 26 }));
  assert.ok(play(g, 1, { kind: "過" }));
  assert.ok(g.players[1].pass);
  assert.ok(play(g, 2, { kind: "胡" }));
  assert.equal(g.result?.lines.搶槓, 1);
  assert.equal(g.players[0].sets[0].type, "碰");
});
test("暗槓隱藏牌面、尾補與加留海底", () => {
  const g = state(),
    n = left(g);
  g.players[0].hand.splice(0, 4, 28, 28, 28, 28);
  g.wall[g.wall.length - 1] = 5;
  assert.ok(play(g, 0, { kind: "暗槓", tile: 28 }));
  assert.equal(left(g), n - 2);
  assert.equal(g.drawn, 5);
  assert.deepEqual(view(g, 1).players[0].sets[0].tiles, [-1, -1, -1, -1]);
});
test("宣告天聽鎖定出牌，機器人使用相同視野", () => {
  const g = state();
  g.players[0].hand = [...claim, 31];
  const v = view(g, 0);
  assert.ok(legal(g, 0).some((m) => m.kind === "聽" && m.tile === 31));
  assert.ok(v.actions.includes(bot(v, 2)));
  assert.ok(play(g, 0, { kind: "聽", tile: 31 }));
  assert.equal(g.players[0].ready, 8);
  g.stage = "turn";
  g.turn = 0;
  g.drawn = 6;
  g.players[0].hand.push(6);
  assert.deepEqual(legal(g, 0), [{ kind: "打", tile: 6 }]);
});
test("莊家連莊、流局、換莊與四局結束", () => {
  const g = state();
  g.players[0].hand = straight.slice();
  g.streak = 2;
  assert.ok(play(g, 0, { kind: "自摸" }));
  assert.equal(g.result?.dealerTai, 5);
  assert.equal(g.result?.delta[1], -(30 + 10 * (total(g.result!.lines) + 5)));
  const h = start(seats, g);
  assert.equal(h.streak, 3);
  assert.equal(h.round, 1);
  assert.equal(h.dealer, 0);
  const end = state();
  end.round = 4;
  end.players[1].hand = claim.slice();
  play(end, 0, { kind: "打", tile: 26 });
  play(end, 1, { kind: "胡" });
  assert.ok(finished(end));
  const d = state();
  d.wall = d.wall.slice(0, 16);
  play(d, 0, { kind: "打", tile: 26 });
  assert.equal(d.result?.win, -1);
  assert.equal(start(seats, d).streak, 1);
});
test("八仙過海、七搶一與補花", () => {
  for (const all of [false, true]) {
    const g = state();
    g.players[2].flowers = [34, 35, 36, 37, 38, 39, 40];
    if (all) g.players[2].flowers.push(41);
    else g.players[1].flowers.push(41);
    play(g, 0, { kind: "打", tile: 26 });
    assert.equal(g.result?.win, 2);
    assert.equal(g.result?.lines[all ? "八仙過海" : "七搶一"], 8);
    assert.equal(g.result?.from, all ? 2 : 1);
  }
  const g = state();
  g.wall[0] = 35;
  g.wall[g.wall.length - 1] = 14;
  play(g, 0, { kind: "打", tile: 26 });
  assert.equal(g.drawn, 14);
  assert.deepEqual(g.players[1].flowers, [35]);
});
test("全部計台項目、複合牌型及互斥計台", () => {
  const hits = new Set(["七搶一", "八仙過海", "莊家", "連莊"]);
  function check(
    hand: number[],
    extra: Partial<Player> = {},
    context: Partial<Context> = {},
  ) {
    assert.ok(wins(hand));
    const p = { ...make().players[0], flowers: [], hand, ...extra };
    if (context.self === false) {
      p.hand = hand.slice();
      p.hand.splice(p.hand.lastIndexOf(context.tile ?? hand.at(-1)!), 1);
    }
    const a = score(p, {
      tile: hand.at(-1)!,
      wind: 0,
      self: true,
      first: false,
      last: false,
      kong: false,
      ...context,
    });
    Object.keys(a).forEach((k) => hits.add(k));
    return a;
  }
  const trip = (...a: number[]) => a.flatMap((t) => [t, t, t]);
  assert.equal(check(straight, {}, { self: false }).平胡, 2);
  assert.equal(check(straight, { ready: 8 }, { first: true }).天胡, 24);
  assert.equal(
    check(straight, { ready: 4 }, { wind: 1, first: true }).地胡,
    16,
  );
  assert.equal(
    check(straight, { ready: 1, flowers: [34, 38] }, { last: true, kong: true })
      .正花,
    2,
  );
  check(
    straight,
    { flowers: [34, 35, 36, 37, 38, 39, 40, 41] },
    { self: false, last: true, kong: true },
  );
  assert.equal(check([...trip(27, 28, 29, 30, 31), 32, 32]).大四喜, 16);
  check([...trip(27, 28, 29, 33), 0, 1, 2, 30, 30]);
  check([...trip(27, 31, 32), 0, 1, 2, 3, 4, 5, 33, 33]);
  check([...trip(31, 32, 33), 0, 1, 2, 3, 4, 5, 9, 9]);
  check([...trip(0, 1, 2, 3, 4), 5, 5]);
  for (const d of [31, 32, 33])
    check([...trip(d, 27, 0), 9, 10, 11, 13, 14, 15, 8, 8]);
  const sets = Array.from({ length: 5 }, (_, i) => ({
    type: "吃" as const,
    from: 2,
    tiles: [i, i + 1, i + 2],
  }));
  check([9, 9], { sets }, { self: false });
  check(
    [11, 12, 13, 27, 27],
    { sets: sets.slice(0, 4) },
    { self: false, tile: 13 },
  );
  assert.deepEqual(
    Object.keys(tai).filter((k) => !hits.has(k)),
    [],
  );
});
