import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL(".", import.meta.url));
const target = "http://localhost:8787";
const paths = ["/emails", "/api-keys", "/webhooks", "/domains", "/stats", "/health", "/t"];

export default defineConfig({
  root,
  plugins: [react(), tailwindcss()],
  build: { outDir: "dist", emptyOutDir: true },
  server: {
    proxy: Object.fromEntries(paths.map((p) => [p, { target, changeOrigin: true }])),
  },
});
