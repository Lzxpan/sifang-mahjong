// Build a downloadable standalone copy with the same game and assets. No runtime CDN requests.
import { build } from "esbuild";
import { readdirSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
const inline = (f, type) =>
  "data:" + type + ";base64," + readFileSync("public/" + f).toString("base64");
const media = {};
for (const dir of ["voices", "music", "art"])
  for (const f of readdirSync("public/" + dir)) {
    media[dir + "/" + f] = inline(
      dir + "/" + f,
      dir === "art" ? "image/webp" : "audio/mpeg",
    );
  }
const { outputFiles } = await build({
  entryPoints: ["src/main.tsx"],
  bundle: true,
  minify: true,
  write: false,
  format: "iife",
  target: "es2022",
  outfile: "offline/app.js",
  external: ["/song.woff2"],
  loader: { ".jpg": "dataurl" },
  define: {
    "import.meta.env.BASE_URL": '""',
    "import.meta.env.PROD": "false",
    "import.meta.env.VITE_WS_URL": JSON.stringify(
      process.env.VITE_WS_URL || "",
    ),
    "process.env.NODE_ENV": '"production"',
  },
});
const css = outputFiles
  .find((f) => f.path.endsWith(".css"))
  .text.replace("/song.woff2", inline("song.woff2", "font/woff2"));
const js = outputFiles
  .find((f) => f.path.endsWith(".js"))
  .text.replace(/<\/script/gi, "<\\/script");
const html = readFileSync("index.html", "utf8")
  .replace(/\s*<link rel="(?:manifest|apple-touch-icon)"[^>]*>/g, "")
  .replace("/icon.svg", inline("icon.svg", "image/svg+xml"))
  .replace("</head>", () => "<style>" + css + "</style></head>")
  .replace(
    /<script.*?<\/script>/,
    () =>
      "<script>window.localFiles=" +
      JSON.stringify(media) +
      ";" +
      js +
      "</script>",
  );
mkdirSync("offline", { recursive: true });
writeFileSync("offline/Sifang-Mahjong.html", html);
