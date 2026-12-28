import { registerHooks } from "node:module";

/** O Vite resolve o "@/" da página. Aqui, quem faz isso é o Node: importe este arquivo antes. */
const source = new URL("../src/", import.meta.url);
registerHooks({ resolve: (name, context, next) => next(name.startsWith("@/") ? new URL(name.slice(2), source).href : name, context) });
