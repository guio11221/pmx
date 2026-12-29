import type { Options, Plugin } from "prettier";
import { indentOf } from "@/lib/fileKinds.ts";

type Load = () => Promise<Plugin>;
const babel: Load = () => import("prettier/plugins/babel").then((m) => m.default);
const estree: Load = () => import("prettier/plugins/estree").then((m) => m.default as Plugin);
const postcss: Load = () => import("prettier/plugins/postcss").then((m) => m.default);
const html: Load = () => import("prettier/plugins/html").then((m) => m.default);
const markdown: Load = () => import("prettier/plugins/markdown").then((m) => m.default);
const yaml: Load = () => import("prettier/plugins/yaml").then((m) => m.default);
const web = [html, babel, estree, postcss];

/** O leitor de cada tipo. O "babel-ts" lê TypeScript sem baixar o compilador inteiro. */
const FORMATS: Array<[RegExp, string, Load[]]> = [
  [/\.([cm]?ts|tsx)$/i, "babel-ts", [babel, estree]],
  [/\.([cm]?js|jsx)$/i, "babel", [babel, estree]],
  [/^package(-lock)?\.json$/i, "json-stringify", [babel, estree]],
  [/\.(json|webmanifest)$|^\.prettierrc$/i, "json", [babel, estree]],
  [/\.json5$/i, "json5", [babel, estree]],
  [/\.jsonc$/i, "jsonc", [babel, estree]],
  [/\.css$/i, "css", [postcss]],
  [/\.scss$/i, "scss", [postcss]],
  [/\.less$/i, "less", [postcss]],
  [/\.vue$/i, "vue", web],
  [/\.html?$/i, "html", web],
  [/\.md$/i, "markdown", [markdown]],
  [/\.ya?ml$/i, "yaml", [yaml]],
];
const formatOf = (name: string) => FORMATS.find(([pattern]) => pattern.test(name));
export const canFormat = (name: string): boolean => formatOf(name) !== undefined;

/** O jeito do próprio arquivo, para um projeto que não diz o dele. */
function habitsOf(text: string): Options {
  const indent = indentOf(text);
  const count = (pattern: RegExp) => text.match(pattern)?.length ?? 0;
  return {
    useTabs: indent === "\t", tabWidth: indent === "\t" ? 4 : indent.length, printWidth: 100,
    singleQuote: count(/(?<=[\s(=,:[])'[^'"\n]*'/g) > count(/(?<=[\s(=,:[])"[^'"\n]*"/g),
    semi: count(/;$/gm) >= count(/[)\w'"`]$/gm) / 4,
  };
}

/** Arruma o texto como o Prettier. `config`: o que o projeto escolheu, se escolheu. */
export async function format(name: string, text: string, cursorOffset: number, config: Options | undefined): Promise<{ text: string; cursor: number }> {
  const [, parser, loads] = formatOf(name)!;
  const [{ formatWithCursor }, plugins] = await Promise.all([import("prettier/standalone"), Promise.all(loads.map((load) => load()))]);
  const done = await formatWithCursor(text, { ...(config ?? habitsOf(text)), parser, plugins, cursorOffset, endOfLine: "lf" }).catch((e: Error) => {
    const line = /\((\d+):\d+\)/.exec(e.message)?.[1];
    throw new Error(`Não deu para formatar: há um erro no código${line ? ` na linha ${line}` : ""}.`);
  });
  return { text: done.formatted, cursor: Math.max(0, done.cursorOffset) };
}
