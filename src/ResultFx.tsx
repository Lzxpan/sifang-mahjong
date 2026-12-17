import { useEffect, useRef } from "react";
import { Application, Graphics } from "pixi.js";
export default function ResultFx({ color }: { color: string }) {
  const host = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const node = host.current!;
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const app = new Application();
    let gone = false,
      ready = false;
    void app
      .init({
        preference: "webgl",
        backgroundAlpha: 0,
        resizeTo: node,
        antialias: true,
      })
      .then(() => {
        if (gone) {
          app.destroy(true);
          return;
        }
        ready = true;
        node.appendChild(app.canvas);
        const bits = Array.from({ length: 94 }, (_, i) => {
          const g = new Graphics()
            .star(0, 0, 4, 2 + Math.random() * 7, 1.5)
            .fill(i % 2 ? color : "#ffdb79");
          app.stage.addChild(g);
          return {
            g,
            a: Math.random() * Math.PI * 2,
            v: Math.random() * 0.5 + 0.25,
          };
        });
        let t = 0;
        app.ticker.add((tick) => {
          t += tick.deltaMS / 1000;
          for (const b of bits) {
            const r = b.v * (1 - Math.exp(-2.7 * t));
            b.g.x = app.screen.width * (0.5 + Math.cos(b.a) * r);
            b.g.y =
              app.screen.height * (0.4 + Math.sin(b.a) * r + 0.07 * t * t);
            b.g.rotation += 0.03;
            b.g.alpha = Math.max(0, 1 - t / 2.2);
          }
          if (t > 2.3) app.stop();
        });
      })
      .catch(() => {
        node.classList.add("glow");
      });
    return () => {
      gone = true;
      if (ready) app.destroy(true, { children: true });
    };
  }, [color]);
  return <div className="fx" ref={host} />;
}
