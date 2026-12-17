import { type Player, type Lines, score, total, waits, wins } from "./rules";
export interface Move {
  kind:
    "打" | "聽" | "暗槓" | "加槓" | "自摸" | "過" | "吃" | "碰" | "明槓" | "胡";
  tile?: number;
}
interface Result {
  win: number;
  from: number;
  lines: Lines;
  delta: number[];
  hand: number[];
  dealerTai: number;
}
export interface Game {
  players: Player[];
  wall: number[];
  dealer: number;
  turn: number;
  round: number;
  streak: number;
  version: number;
  stage: "turn" | "claim" | "rob" | "end";
  tile: number;
  drawn: number;
  usedKong: boolean;
  throws: number;
  interrupted: boolean;
  reserve: number;
  replies: Record<number, Move>;
  result?: Result;
  last?: { who: number; kind: Move["kind"]; tile?: number };
}
export const seats = [0, 1, 2, 3];
export const distance = (a: number, b: number) => (a - b + 4) % 4;
export const left = (g: Game) => g.wall.length - g.reserve;
const sort = (h: number[]) => h.sort((a, b) => a - b);
export const without = (h: number[], t: number) => {
  const copy = h.slice();
  const i = h.indexOf(t);
  if (i < 0) throw Error("缺牌");
  copy.splice(i, 1);
  return copy;
};
export function shuffle(
  rand = () => crypto.getRandomValues(new Uint32Array(1))[0] / 4294967296,
) {
  const wall = Array.from({ length: 144 }, (_, i) =>
    i < 136 ? i % 34 : i - 102,
  );
  for (let i = 143; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [wall[i], wall[j]] = [wall[j], wall[i]];
  }
  return wall;
}
export function start(
  chars: number[],
  prev?: Game,
  wall = shuffle(),
  dealer = 0,
) {
  const keep =
    prev && (prev.result?.win === prev.dealer || prev.result?.win === -1);
  if (prev) dealer = (prev.dealer + (keep ? 0 : 1)) % 4;
  const g: Game = {
    players: chars.map((char, i) => ({
      char,
      hand: [],
      flowers: [],
      river: [],
      sets: [],
      score: prev?.players[i].score ?? 0,
      ready: 0,
      pass: false,
    })),
    wall,
    dealer,
    turn: dealer,
    round: prev ? prev.round + Number(!keep) : 1,
    streak: keep ? prev.streak + 1 : 0,
    version: (prev?.version ?? 0) + 1,
    stage: "turn",
    tile: -1,
    drawn: -1,
    throws: 0,
    interrupted: false,
    usedKong: false,
    reserve: 16,
    replies: {},
  };
  for (let n = 0; n < 4; n++)
    for (const i of seats)
      g.players[(dealer + i) % 4].hand.push(...wall.splice(0, 4));
  for (const i of seats) {
    const p = g.players[(dealer + i) % 4];
    for (const t of p.hand.filter((t) => t >= 34)) {
      p.hand = without(p.hand, t);
      p.flowers.push(t);
    }
    while (p.hand.length < 16) {
      const t = g.wall.pop()!;
      if (t >= 34) p.flowers.push(t);
      else p.hand.push(t);
    }
    sort(p.hand);
  }
  draw(g, dealer);
  return g;
}
function flowers(g: Game) {
  const who = g.players.findIndex((p) => p.flowers.length >= 7);
  if (who < 0) return false;
  if (g.players[who].flowers.length === 8) {
    settle(g, who, who, { 八仙過海: 8 });
    return true;
  }
  const victim = g.players.findIndex(
    (p, i) => i !== who && p.flowers.length > 0,
  );
  if (victim < 0) return false;
  settle(g, who, victim, { 七搶一: 8 });
  return true;
}
function draw(g: Game, who: number, kong = false) {
  g.stage = "turn";
  g.turn = who;
  g.usedKong = kong;
  let tail = kong;
  if (flowers(g)) return;
  while (left(g) > 0) {
    const t = tail ? g.wall.pop()! : g.wall.shift()!;
    const p = g.players[who];
    if (t < 34) {
      sort(p.hand);
      p.hand.push(t);
      g.drawn = t;
      return;
    }
    p.flowers.push(t);
    if (flowers(g)) return;
    tail = true;
  }
  settle(g, -1, -1);
}
function settle(g: Game, win: number, from: number, special?: Lines) {
  const delta = [0, 0, 0, 0],
    self = win === from;
  const dealerTai = 1 + 2 * g.streak;
  let hand: number[] = [],
    lines: Lines = {};
  if (win >= 0) {
    const p = g.players[win];
    hand = special
      ? p.flowers.slice()
      : self
        ? p.hand.slice()
        : [...p.hand, g.tile];
    lines =
      special ??
      score(p, {
        self,
        wind: distance(win, g.dealer),
        first: !g.interrupted && g.throws === distance(win, g.dealer),
        last: left(g) === 0,
        kong: g.stage === "rob" || (self && g.usedKong),
        tile: self ? g.drawn : g.tile,
      });
    for (const i of seats)
      if (i !== win && (self || i === from)) {
        const amount =
          30 +
          10 *
            (total(lines) +
              (i === g.dealer || win === g.dealer ? dealerTai : 0));
        delta[i] -= amount;
        delta[win] += amount;
      }
    g.players.forEach((p, i) => (p.score += delta[i]));
  }
  g.result = { win, from, lines, delta, hand, dealerTai };
  g.stage = "end";
}
export function finished(g: Game) {
  return (
    g.round === 4 &&
    !!g.result &&
    g.result.win >= 0 &&
    g.result.win !== g.dealer
  );
}
export function legal(g: Game, i: number, allowReady = true): Move[] {
  if (g.stage === "end" || g.replies[i]) return [];
  const p = g.players[i],
    h = p.hand,
    t = g.tile;
  const options: Move[] = [];
  if (g.stage === "turn") {
    if (i !== g.turn) return [];
    if (g.drawn >= 0 && !p.pass && wins(h)) options.push({ kind: "自摸" });
    const canReady = allowReady && !p.ready && g.drawn >= 0 && left(g) > 0;
    for (const tile of new Set(h)) {
      if (!p.ready || tile === g.drawn) options.push({ kind: "打", tile });
      if (canReady && waits(without(h, tile), p.sets).length)
        options.push({ kind: "聽", tile });
      if (left(g) > 1 && g.drawn >= 0) {
        if (
          !p.ready &&
          p.sets.some((m) => m.type === "碰" && m.tiles[0] === tile)
        )
          options.push({ kind: "加槓", tile });
        if (h.filter((x) => x === tile).length === 4) {
          const after = h.filter((x) => x !== tile);
          if (
            !p.ready ||
            (tile === g.drawn &&
              waits(without(h, tile), p.sets).join() ===
                waits(after, [
                  ...p.sets,
                  { type: "暗槓", tiles: [tile, tile, tile, tile], from: i },
                ]).join())
          )
            options.push({ kind: "暗槓", tile });
        }
      }
    }
    return options;
  }
  if (i === g.turn) return [];
  if (!p.pass && wins([...h, t])) options.push({ kind: "胡" });
  if (!p.ready && g.stage !== "rob" && left(g) > 0) {
    const count = h.filter((x) => x === t).length;
    if (count >= 3 && left(g) > 1) options.push({ kind: "明槓" });
    if (count >= 2) options.push({ kind: "碰" });
    if (t < 27 && distance(i, g.turn) === 1) {
      for (let tile = t - 2; tile <= t; tile++)
        if (
          tile >= 0 &&
          tile % 9 <= 6 &&
          [tile, tile + 1, tile + 2].every((v) => t === v || h.includes(v))
        )
          options.push({ kind: "吃", tile });
    }
  }
  if (options.length) options.push({ kind: "過" });
  return options;
}
function resolve(g: Game) {
  const from = g.turn,
    t = g.tile;
  const order = [1, 2, 3].map((n) => (from + n) % 4);
  if (order.some((i) => legal(g, i, false).length)) return;
  const entries = order.map((i) => [i, g.replies[i]] as const);
  g.replies = {};
  for (const kind of ["胡", "明槓", "碰", "吃"] as const) {
    const match = entries.find(([, m]) => m?.kind === kind);
    if (!match) continue;
    const [i, m] = match;
    if (kind === "胡") {
      settle(g, i, from);
      return;
    }
    const p = g.players[i],
      a = m.tile ?? t;
    const tiles =
      kind === "吃" ? [a, a + 1, a + 2] : Array(kind === "碰" ? 3 : 4).fill(t);
    for (const x of without(tiles, t)) p.hand = without(p.hand, x);
    p.sets.push({ type: kind, tiles, from });
    g.players[from].river.pop();
    g.interrupted = true;
    g.turn = i;
    g.stage = "turn";
    g.drawn = -1;
    g.usedKong = false;
    g.last = { who: i, kind, tile: t };
    if (kind === "明槓") {
      g.reserve++;
      draw(g, i, true);
    }
    return;
  }
  if (g.stage === "rob") {
    const p = g.players[from],
      set = p.sets.find((m) => m.type === "碰" && m.tiles[0] === t)!;
    set.tiles.push(t);
    set.type = "加槓";
    p.hand = without(p.hand, t);
    g.reserve++;
    draw(g, from, true);
  } else draw(g, (from + 1) % 4);
}
// A claim window shares a revision. Acknowledging one player's intent must not invalidate another's.
export function play(g: Game, i: number, input: Move, version = g.version) {
  if (!seats.includes(i) || !input || version !== g.version) return false;
  const choices = legal(g, i, input.kind === "聽");
  const move = choices.find(
    (m) => m.kind === input.kind && m.tile === input.tile,
  );
  if (!move) return false;
  const p = g.players[i],
    t = move.tile!;
  if (g.stage !== "turn") {
    if (move.kind !== "胡" && choices.some((m) => m.kind === "胡"))
      p.pass = true;
    g.replies[i] = move;
    resolve(g);
    if (Object.keys(g.replies).length === 0) g.version++;
    return true;
  }
  g.version++;
  if (move.kind === "自摸") {
    settle(g, i, i);
    return true;
  }
  g.last = {
    kind: move.kind,
    who: i,
    tile: move.kind === "暗槓" ? undefined : t,
  };
  if (move.kind === "暗槓") {
    p.hand = p.hand.filter((x) => x !== t);
    p.sets.push({ type: "暗槓", tiles: [t, t, t, t], from: i });
    g.interrupted = true;
    g.reserve++;
    draw(g, i, true);
    return true;
  }
  g.tile = t;
  if (move.kind === "加槓") {
    g.stage = "rob";
    g.interrupted = true;
    resolve(g);
    return true;
  }
  if (move.kind === "聽")
    p.ready =
      !g.interrupted && g.throws === 0
        ? 8
        : !g.interrupted && i !== g.dealer && g.throws < 8
          ? 4
          : 1;
  p.river.push(t);
  p.hand = sort(without(p.hand, t));
  g.drawn = -1;
  p.pass = false;
  g.stage = "claim";
  g.throws++;
  resolve(g);
  return true;
}
export function view(g: Game, i: number, allowReady = true) {
  const { wall, replies, players, drawn, ...pub } = g;
  return {
    ...pub,
    you: i,
    remaining: left(g),
    done: finished(g),
    drawn: g.turn === i ? drawn : -1,
    actions: legal(g, i, allowReady),
    players: players.map(({ hand, sets, pass, ...p }, j) => ({
      ...p,
      count: hand.length,
      hand: i === j ? hand : [],
      sets: sets.map((m) =>
        i !== j && m.type === "暗槓" ? { ...m, tiles: [-1, -1, -1, -1] } : m,
      ),
    })),
  };
}
export type View = ReturnType<typeof view>;
export function visible(v: View) {
  const seen = Array(34).fill(0);
  for (const p of v.players)
    for (const t of [...p.hand, ...p.river, ...p.sets.flatMap((m) => m.tiles)])
      if (t >= 0) seen[t]++;
  return seen;
}
export function bot(v: View, level = 1, random = Math.random): Move {
  const actions = v.actions,
    me = v.players[v.you];
  const win = actions.find((m) => m.kind === "胡" || m.kind === "自摸");
  if (win) return win;
  const kong = actions.find((m) => m.kind.endsWith("槓"));
  if (kong) return kong;
  const seen = visible(v);
  if (v.stage !== "turn") {
    const claims = actions.filter((m) => m.kind !== "過");
    if (level === 2 && v.players.some((p) => p.ready) && me.sets.length === 0)
      return { kind: "過" };
    return claims.length && random() < (level ? 0.86 : 0.6)
      ? claims[0]
      : { kind: "過" };
  }
  const throws = actions.filter((m) => m.kind === "打");
  if (!level && random() < 0.38)
    return throws[Math.floor(random() * throws.length)];
  const count = Array(34).fill(0);
  me.hand.forEach((x) => count[x]++);
  const danger = v.players.filter(
    (p, i) => i !== v.you && (p.ready || p.sets.length >= 3),
  );
  function value(t: number) {
    let keep = (count[t] - 1) * 5 + Math.max(0, 4 - seen[t]) * 0.24;
    if (t < 27)
      for (const d of [-2, -1, 1, 2]) {
        if (Math.floor(t / 9) === Math.floor((t + d) / 9) && count[t + d])
          keep += Math.abs(d) === 1 ? 3.4 : 2.1;
      }
    if (level === 2)
      for (const p of danger)
        if (!p.river.includes(t)) keep += (4 - seen[t]) * 1.35;
    return keep + random() * 0.9;
  }
  let min = Infinity,
    best = throws[0];
  for (const m of throws) {
    const n = value(m.tile!);
    if (n < min) {
      min = n;
      best = m;
    }
  }
  const ready = actions.filter((m) => m.kind === "聽");
  if (level && ready.length) {
    let high = 0;
    for (const m of ready) {
      const score = waits(without(me.hand, m.tile!), me.sets).reduce(
        (a, t) => a + 4 - seen[t],
        0,
      );
      if (score > high) {
        best = m;
        high = score;
      }
    }
  }
  return best;
}
