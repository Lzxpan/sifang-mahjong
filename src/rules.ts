// 0–26 萬筒條，27–33 風牌三元，34–41 花。槓在組牌時視為一組面子。
export const winds = "東南西北";
export const honors = winds + "中發白春夏秋冬梅蘭竹菊";
export const nums = "一二三四五六七八九";
export const tileName = (t: number) =>
  t < 0
    ? "暗牌"
    : t < 27
      ? nums[t % 9] + "萬筒條"[Math.floor(t / 9)]
      : honors[t - 27];
export type Meld = {
  type: "吃" | "碰" | "明槓" | "暗槓" | "加槓";
  tiles: number[];
  from: number;
};
export interface Player {
  hand: number[];
  river: number[];
  flowers: number[];
  sets: Meld[];
  pass: boolean;
  ready: number;
  score: number;
  char: number;
}
const distributions = (h: number[]) => {
  const counts = new Uint8Array(34);
  for (const t of h) counts[t]++;
  return counts;
};
interface Form {
  pair: number;
  pungs: number[];
  runs: number[];
}
function forms(hand: number[], first = false) {
  const out: Form[] = [];
  const c = distributions(hand);
  const pungs: number[] = [],
    runs: number[] = [];
  function visit(t: number, pair: number): boolean {
    while (t < 34 && !c[t]) t++;
    if (t === 34) {
      if (pair < 0) return false;
      out.push({ pair, pungs: pungs.slice(), runs: runs.slice() });
      return first;
    }
    if (pair < 0 && c[t] >= 2) {
      c[t] -= 2;
      if (visit(t, t)) return true;
      c[t] += 2;
    }
    if (c[t] >= 3) {
      c[t] -= 3;
      pungs.push(t);
      if (visit(t, pair)) return true;
      pungs.pop();
      c[t] += 3;
    }
    if (t < 27 && t % 9 <= 6 && c[t + 1] && c[t + 2]) {
      c[t]--;
      c[t + 1]--;
      c[t + 2]--;
      runs.push(t);
      if (visit(t, pair)) return true;
      runs.pop();
      c[t]++;
      c[t + 1]++;
      c[t + 2]++;
    }
    return false;
  }
  visit(0, -1);
  return out;
}
export function wins(h: number[]) {
  return h.length % 3 === 2 && h.length <= 17 && forms(h, true).length > 0;
}
export function waits(hand: number[], sets: Meld[] = []) {
  const c = distributions([...hand, ...sets.flatMap((m) => m.tiles)]);
  const res: number[] = [];
  for (let i = 0; i < 34; i++) if (c[i] < 4 && wins([...hand, i])) res.push(i);
  return res;
}
export const tai = {
  天胡: 24,
  地胡: 16,
  天聽: 8,
  地聽: 4,
  聽牌: 1,
  莊家: 1,
  連莊: 2,
  自摸: 1,
  門清: 1,
  門清自摸: 1,
  獨聽: 1,
  平胡: 2,
  碰碰胡: 4,
  混一色: 4,
  清一色: 8,
  字一色: 16,
  中刻: 1,
  發刻: 1,
  白刻: 1,
  小三元: 4,
  大三元: 8,
  圈風刻: 1,
  門風刻: 1,
  小四喜: 8,
  大四喜: 16,
  三暗刻: 2,
  四暗刻: 5,
  五暗刻: 8,
  正花: 1,
  春夏秋冬: 2,
  梅蘭竹菊: 2,
  全求人: 2,
  海底撈月: 1,
  河底撈魚: 1,
  槓上開花: 1,
  搶槓: 1,
  屁胡: 0,
  七搶一: 8,
  八仙過海: 8,
};
export type Lines = Partial<Record<keyof typeof tai, number>>;
export const total = (a: Lines) => Object.values(a).reduce((s, n) => s + n, 0);
export interface Context {
  self: boolean;
  wind: number;
  first: boolean;
  last: boolean;
  kong: boolean;
  tile: number;
}
export function score(p: Player, ctx: Context) {
  const { self, wind, first, last, kong, tile } = ctx;
  const h = self ? p.hand : [...p.hand, tile];
  const before = h.slice();
  before.splice(before.indexOf(tile), 1);
  const single = waits(before, p.sets).length === 1;
  const all = [...h, ...p.sets.flatMap((m) => m.tiles)];
  const suits = new Set(all.filter((t) => t < 27).map((t) => Math.trunc(t / 9)))
    .size;
  const honor = all.some((t) => t >= 27);
  const closed = p.sets.every((m) => m.type === "暗槓");
  let best: Lines = {};
  for (const f of forms(h)) {
    const a: Lines = {};
    function add(k: keyof typeof tai, n = 1) {
      a[k] = tai[k] * n;
    }
    if (self && first) add(wind === 0 ? "天胡" : "地胡");
    if (p.ready) add(p.ready === 8 ? "天聽" : p.ready === 4 ? "地聽" : "聽牌");
    if (self) add("自摸");
    if (closed) add("門清");
    if (self && closed) add("門清自摸");
    const full =
      p.sets.length === 5 && !self && !p.sets.some((m) => m.type === "暗槓");
    if (full) add("全求人");
    else if (single) add("獨聽");
    const trips = [
      ...f.pungs,
      ...p.sets.filter((m) => m.type !== "吃").map((m) => m.tiles[0]),
    ];
    if (
      !trips.length &&
      !honor &&
      !p.flowers.length &&
      !self &&
      !single &&
      f.runs.some((r) => r === tile || r + 2 === tile)
    )
      add("平胡");
    if (trips.length === 5) add("碰碰胡");
    if (!suits) add("字一色");
    if (suits === 1) add(honor ? "混一色" : "清一色");
    const dragons = trips.filter((t) => t >= 31).length;
    if (dragons === 3) add("大三元");
    else if (dragons === 2 && f.pair >= 31) add("小三元");
    else {
      if (trips.includes(31)) add("中刻");
      if (trips.includes(32)) add("發刻");
      if (trips.includes(33)) add("白刻");
    }
    const dir = trips.filter((t) => t >= 27 && t <= 30).length;
    if (dir === 4) add("大四喜");
    else if (dir === 3 && f.pair >= 27 && f.pair <= 30) add("小四喜");
    else {
      if (trips.includes(27 + wind)) add("門風刻");
      if (trips.includes(27)) add("圈風刻");
    }
    const openFinish =
      !self &&
      f.pungs.includes(tile) &&
      !f.runs.some((r) => r <= tile && r + 2 >= tile);
    const hidden =
      f.pungs.length +
      p.sets.filter((m) => m.type === "暗槓").length -
      Number(openFinish);
    if (hidden >= 3)
      add(hidden === 5 ? "五暗刻" : hidden === 4 ? "四暗刻" : "三暗刻");
    let flowers = 0;
    for (const start of [34, 38]) {
      if ([0, 1, 2, 3].every((i) => p.flowers.includes(start + i)))
        add(start === 34 ? "春夏秋冬" : "梅蘭竹菊");
      else if (p.flowers.includes(start + wind)) flowers++;
    }
    if (flowers) add("正花", flowers);
    if (last) add(self ? "海底撈月" : "河底撈魚");
    if (kong) add(self ? "槓上開花" : "搶槓");
    if (total(a) > total(best)) best = a;
  }
  if (!total(best)) best.屁胡 = 0;
  return best;
}
