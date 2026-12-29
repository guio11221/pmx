import type { Options } from "prettier";
import type { FileContent } from "@pmx/link.ts";
import { joinPath, type AskFile } from "@/lib/files.ts";

/** Só o que é um dado: um prettier.config.js precisaria rodar o código do projeto. */
const NAMES = [".prettierrc", ".prettierrc.json"];

/** O que o projeto escolheu para o Prettier, da pasta do arquivo ou da raiz. */
export async function readFormatConfig(askFile: AskFile, machineId: string, root: string, folder: string): Promise<Options | undefined> {
  const read = (path: string) => askFile<FileContent>(machineId, { type: "read", path }).then(({ content }) => content, () => undefined);
  for (const place of new Set([folder, root])) {
    const [own, json, manifest] = await Promise.all([...NAMES, "package.json"].map((name) => read(joinPath(place, name))));
    const chosen = own ?? json;
    if (chosen !== undefined) return clean(parse(chosen) ?? (await fromYaml(chosen)));
    const { prettier } = (manifest === undefined ? {} : parse(manifest) ?? {}) as { prettier?: unknown };
    if (typeof prettier === "object" && prettier !== null) return clean(prettier);
  }
  return undefined;
}

function parse(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/** Um .prettierrc em YAML quase sempre é só uma lista de "nome: valor". */
async function fromYaml(text: string): Promise<unknown> {
  const pairs = text.split("\n").map((line) => line.replace(/(^|\s)#.*$/, "").trimEnd()).filter((line) => line && line !== "---").map((line) => /^(\w+):\s*(.+)$/.exec(line));
  if (pairs.some((pair) => !pair)) throw new Error("Não entendi o .prettierrc deste projeto. O painel lê JSON ou uma lista simples de opções.");
  return Object.fromEntries(pairs.map((pair) => [pair![1]!, parse(pair![2]!) ?? pair![2]!.replace(/^'(.*)'$/, "$1")]));
}

/** Os plugins não existem aqui, e as exceções por pasta pediriam o caminho inteiro. */
function clean(value: unknown): Options {
  const { plugins: _, overrides: __, parser: ___, ...options } = (value ?? {}) as Options & { overrides?: unknown };
  return options;
}
