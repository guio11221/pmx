import fs from "node:fs";
import path from "node:path";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";

/** Outro painel, se o seu não estiver na porta de sempre. */
const SERVER = process.env.PANEL_URL ?? "http://localhost:7690";
const from = (...parts: string[]) => path.join(import.meta.dirname, ...parts);

/** As fontes e os leitores de imagem que o PDF.js busca pelo nome, só quando um PDF precisa. */
function pdfFiles(): Plugin {
  const source = from("node_modules", "pdfjs-dist");
  const names = ["wasm/openjpeg_nowasm_fallback.js", "wasm/jbig2_nowasm_fallback.js", ...["cmaps", "standard_fonts", "iccs"].flatMap((folder) => fs.readdirSync(path.join(source, folder)).map((name) => `${folder}/${name}`))];
  return {
    name: "pdf-files",
    generateBundle() {
      for (const name of names) this.emitFile({ type: "asset", fileName: `pdf/${name}`, source: fs.readFileSync(path.join(source, name)) });
    },
    configureServer(server) {
      server.middlewares.use("/pdf/", (request, response, next) => {
        const name = names.find((known) => request.url === `/${known}`);
        if (!name) return next();
        if (name.endsWith(".js")) response.setHeader("Content-Type", "text/javascript");
        response.end(fs.readFileSync(path.join(source, name)));
      });
    },
  };
}

export default defineConfig({
  root: "client",
  // O leitor de PDF tem 720 kB, e só é baixado por quem abre um. O aviso fica para o que passar disso.
  build: { outDir: "../dist", emptyOutDir: true, chunkSizeWarningLimit: 750 },
  plugins: [react(), pdfFiles()],
  // Os mesmos atalhos de client/tsconfig.json.
  resolve: { alias: { "@": from("client", "src"), "@web": from("shared"), "@pmx": from("..", "src", "shared") } },
  server: {
    // O servidor confere a origem dos pedidos, e no "npm run dev" ela seria a do Vite.
    proxy: Object.fromEntries(["/api", "/live"].map((path) => [path, { target: SERVER, ws: path === "/live", headers: { origin: SERVER } }])),
  },
});
