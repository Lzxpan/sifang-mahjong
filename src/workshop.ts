import { useEffect } from "react";

export function useWorkshopPresence(playing: boolean) {
  useEffect(() => {
    if (playing && location.origin === "https://lzxpan.github.io") return startPresence();
  }, [playing]);
}

// 僅限 GitHub Pages 網頁對局，統計失敗不影響遊戲。
function startPresence() {
  const key = "workshop.sifang-mahjong.v1";
  let stopped = false;
  function browserId() {
    let id = localStorage.getItem(key);
    if (!id) {
      id = crypto.randomUUID();
      localStorage.setItem(key, id);
    }
    return localStorage.getItem(key) === id ? id : null;
  }
  async function report() {
    if (document.hidden || !navigator.onLine) return;
    try {
      const id = navigator.locks ? await navigator.locks.request(key, browserId) : browserId();
      if (!id || stopped || document.hidden) return;
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 8000);
      try {
        await fetch("https://tools-creative-workshop.lzxpan.chatgpt.site/api/games/sifang-mahjong", {
          method: "POST", body: id, credentials: "omit", referrerPolicy: "no-referrer",
          redirect: "error", signal: controller.signal
        });
      } finally { clearTimeout(timeout); }
    } catch { /* 無法使用本機儲存或網路時略過。 */ }
  }
  report();
  const timer = setInterval(report, 25000);
  document.addEventListener("visibilitychange", report);
  window.addEventListener("online", report);
  return () => {
    stopped = true;
    clearInterval(timer);
    document.removeEventListener("visibilitychange", report);
    window.removeEventListener("online", report);
  };
}
