import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

/** Outro painel, se o seu não estiver na porta de sempre. */
const SERVER = process.env.PANEL_URL ?? "http://localhost:7690";

export default defineConfig({
  root: "client",
  build: { outDir: "../dist", emptyOutDir: true },
  plugins: [react()],
  server: {
    // O servidor confere a origem dos pedidos, e no "npm run dev" ela seria a do Vite.
    proxy: Object.fromEntries(["/api", "/live"].map((path) => [path, { target: SERVER, ws: path === "/live", headers: { origin: SERVER } }])),
  },
});
