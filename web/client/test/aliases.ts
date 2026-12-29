import { registerHooks } from "node:module";

/** O Vite resolve os atalhos da página. Aqui, quem faz isso é o Node: importe este arquivo antes. */
const ALIASES = { "@/": "../src/", "@web/": "../../shared/", "@pmx/": "../../../src/shared/" };
registerHooks({
  resolve: (name, context, next) => {
    const alias = Object.entries(ALIASES).find(([prefix]) => name.startsWith(prefix));
    return next(alias ? new URL(alias[1] + name.slice(alias[0].length), import.meta.url).href : name, context);
  },
});
