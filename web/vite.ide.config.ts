import path from "node:path";
import { defineConfig, mergeConfig } from "vite";
import panel from "./vite.config.ts";

/** A página que vai dentro da IDE instalada. Usa as mesmas peças do painel, e fica pronta em desktop/dist. */
export default mergeConfig(panel, defineConfig({
  build: { outDir: path.join(import.meta.dirname, "..", "desktop", "dist"), rolldownOptions: { input: path.join(import.meta.dirname, "client", "ide.html") } },
}));
