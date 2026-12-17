import cast from "./cast.json";
export { cast };
export const themes = [
  [
    "大唐盛世",
    "龍鳳白玉",
    "長安花信",
    "古箏・琵琶",
    "#aa1926",
    "#ffd480",
    "龍",
    "#fff5d6",
  ],
  [
    "平安月夜",
    "櫻花漆金",
    "月映花筏",
    "日本箏・尺八",
    "#761454",
    "#ffbecb",
    "櫻",
    "#ffeff6",
  ],
  [
    "蒙兀兒花園",
    "孔雀琉璃",
    "晨露花園",
    "西塔琴・塔布拉鼓",
    "#11664b",
    "#6af7c7",
    "羽",
    "#e1fff2",
  ],
  [
    "尼羅河星夜",
    "青金石黃金",
    "星河之舟",
    "豎琴・手鼓",
    "#007482",
    "#ffdc81",
    "♆",
    "#fff6e5",
  ],
  [
    "撒哈拉金路",
    "沙漠琥珀",
    "遠方的鼓聲",
    "科拉琴・非洲鼓",
    "#97470e",
    "#ffbd4a",
    "日",
    "#ffe5b0",
  ],
  [
    "文藝復興",
    "佛羅倫斯琺瑯",
    "翡冷翠小夜曲",
    "魯特琴・弦樂",
    "#225032",
    "#d1ec96",
    "✥",
    "#effae5",
  ],
  [
    "維也納金廳",
    "黑檀琴鍵",
    "冬日圓舞曲",
    "鋼琴・弦樂",
    "#292231",
    "#f6cc84",
    "♫",
    "#fffef9",
  ],
  [
    "紐約電氣時代",
    "銅金電光",
    "午夜列車",
    "爵士鋼琴・低音提琴",
    "#144462",
    "#63edff",
    "ϟ",
    "#e1f6ff",
  ],
  [
    "里約星港",
    "熱帶翡翠",
    "南風漫步",
    "古典吉他・打擊樂",
    "#00794e",
    "#ffe764",
    "✿",
    "#d6ffe5",
  ],
  [
    "夏威夷王國",
    "海洋珍珠",
    "潮間的約定",
    "烏克麗麗・吉他",
    "#1868aa",
    "#9df2ff",
    "❋",
    "#eef4ff",
  ],
];
export const defaults = {
  char: 9,
  opponents: [0, 15, 12],
  desk: 3,
  skin: 3,
  track: 3,
  music: 0.32,
  voice: 0.85,
  effect: 0.64,
  muted: false,
  big: false,
};
export type Prefs = typeof defaults;
declare global {
  interface Window {
    localFiles?: Record<string, string>;
  }
}
export const asset = (path: string) =>
  window.localFiles?.[path] ?? import.meta.env.BASE_URL + path;
export const portrait = (i: number) => asset("art/face" + i + ".webp");
export const scene = (i: number) => asset("art/" + i + ".webp");
export const quote = (i: number, j: number) =>
  [...cast[i].slice(2), "吃！", "碰！", "槓！"][j];
let ctx: AudioContext | undefined;
const music = new Audio(),
  voice = new Audio();
music.loop = true;
let track = -1,
  enabled = false,
  options = defaults;
function volume() {
  music.volume = options.muted ? 0 : options.music * (voice.paused ? 1 : 0.3);
  voice.volume = options.muted ? 0 : options.voice;
}
voice.onplaying = voice.onended = voice.onpause = volume;
export function updateAudio(p: Prefs) {
  options = p;
  volume();
  if (!enabled) return;
  if (p.track !== track) {
    music.src = asset("music/" + p.track + ".mp3");
    track = p.track;
  }
  if (p.muted || p.music === 0) music.pause();
  else if (music.paused) void music.play().catch(() => {});
}
export function unlock() {
  if (!ctx && window.AudioContext) ctx = new AudioContext();
  if (ctx?.state === "suspended") void ctx.resume();
  enabled = true;
  updateAudio(options);
}
export function say(i: number, line: number) {
  if (options.muted || !options.voice) return;
  voice.src = asset("voices/" + i + "-" + line + ".mp3");
  void voice.play().catch(() => {});
}
export function clickSound(win = false) {
  if (!ctx || options.muted || !options.effect) return;
  const ac = ctx;
  for (const [i, f] of (win
    ? [523, 659, 784, 1046]
    : [1160, 880, 2070]
  ).entries()) {
    const osc = ac.createOscillator(),
      vol = ac.createGain();
    const when = ac.currentTime + i * (win ? 0.105 : 0.011);
    osc.type = win ? "sine" : "triangle";
    osc.frequency.value = f;
    vol.gain.setValueAtTime(0.13 * options.effect, when);
    vol.gain.exponentialRampToValueAtTime(0.0001, when + (win ? 1.1 : 0.076));
    osc.connect(vol);
    vol.connect(ac.destination);
    osc.start(when);
    osc.stop(when + (win ? 1.2 : 0.09));
  }
}
