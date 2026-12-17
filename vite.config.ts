import { defineConfig } from "vite";
export default defineConfig({
  base: process.env.BASE_PATH || "/",
  build: { chunkSizeWarningLimit: 850 },
  server: { port: 3000 },
});
