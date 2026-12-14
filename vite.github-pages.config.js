import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";

const proxy = { "/api": { target: "https://margen.hola-011.workers.dev", changeOrigin: true } };

export default defineConfig(({ command }) => ({
  define: { "import.meta.env.VITE_API_BASE": JSON.stringify(command === "build" ? "https://cumz-public-chat.hola-011.workers.dev" : "") },
  root: fileURLToPath(new URL("./github-pages", import.meta.url)),
  plugins: [react()],
  base: "/cumz/",
  build: {
    outDir: "../dist-github-pages",
    emptyOutDir: true,
  },
  server: {
    proxy,
    host: "127.0.0.1",
    port: 5174,
    strictPort: true,
    fs: { allow: [fileURLToPath(new URL(".", import.meta.url))] },
  },
}));
