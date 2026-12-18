import { useEffect, useRef, useState } from "react";
import { GripVertical, Share } from "lucide-react";

type Choice = { outcome: "accepted" | "dismissed" };
interface InstallPrompt extends Event {
  prompt(): Promise<Choice | void>;
  userChoice: Promise<Choice>;
}

export function useShortcut(showHelp: () => void) {
  const prompt = useRef<InstallPrompt | null>(null);
  const [installed, setInstalled] = useState(false);
  useEffect(() => {
    const display = matchMedia("(display-mode: standalone)");
    const sync = () =>
      setInstalled(
        display.matches ||
          !!(navigator as Navigator & { standalone?: boolean }).standalone,
      );
    const ready = (event: Event) => {
      event.preventDefault();
      prompt.current = event as InstallPrompt;
    };
    const done = () => {
      prompt.current = null;
      setInstalled(true);
    };
    sync();
    display.addEventListener("change", sync);
    window.addEventListener("beforeinstallprompt", ready);
    window.addEventListener("appinstalled", done);
    return () => {
      display.removeEventListener("change", sync);
      window.removeEventListener("beforeinstallprompt", ready);
      window.removeEventListener("appinstalled", done);
    };
  }, []);

  async function install() {
    const event = prompt.current;
    if (!event) {
      // Manual shortcuts should also open the lobby, even after an invitation.
      if (location.search || location.hash)
        history.replaceState(history.state, "", import.meta.env.BASE_URL);
      showHelp();
      return;
    }
    // The browser permits one prompt per event, directly in the click handler.
    prompt.current = null;
    try {
      const choice = (await event.prompt()) ?? (await event.userChoice);
      if (choice.outcome === "accepted") setInstalled(true);
    } catch {
      showHelp();
    }
  }
  return { visible: !window.localFiles && !installed, install };
}

export function ShortcutHelp() {
  const ios =
    /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  return (
    <div className="shortcut-help">
      {ios ? (
        <>
          <p>
            用 Safari 開啟《四方好局》，點選 <Share aria-hidden="true" />
            「分享」。
          </p>
          <p>選「加入主畫面」，再點「加入」。</p>
        </>
      ) : /Android/i.test(navigator.userAgent) ? (
        <>
          <p>用 Chrome 開啟《四方好局》，點右上角「⋮」。</p>
          <p>選「加到主畫面」或「安裝應用程式」，再確認新增。</p>
        </>
      ) : (
        <>
          <p>縮小瀏覽器視窗，把下方連結拖曳到桌面。</p>
          <a href={import.meta.env.BASE_URL} draggable="true">
            <GripVertical aria-hidden="true" />
            四方好局
          </a>
          <p>也可以在 Chrome 或 Edge 選單中安裝這個網站。</p>
        </>
      )}
    </div>
  );
}
