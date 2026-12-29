import fs from "node:fs/promises";
import path from "node:path";
import type { FileFind, FileMatch, FileSearch, FileSearchRequest } from "../../shared/link.ts";

/** O que se baixa ou se gera de novo: ninguém procura ali, e são quase todos os arquivos de um projeto. */
const SKIPPED = new Set(["node_modules", ".git", ".hg", ".svn", ".venv", "venv", "__pycache__", ".next", ".nuxt", ".turbo", ".cache", "bower_components", "vendor"]);
/** O que o build gera repete o código em linhas enormes. Dá para achar pelo nome, mas não pelo conteúdo. */
const BUILT = new Set(["dist", "build", "coverage", ".output"]);
/** Do Linux, que não são arquivos de verdade. */
const VIRTUAL = new Set(["/proc", "/sys", "/dev", "/run"]);
const MAX_FILES = 20_000;
const MAX_MATCHES = 1000;
const MAX_PER_FILE = 100;
const MAX_FILE_BYTES = 1024 * 1024;
const MAX_LINE = 240;
const DEADLINE_MS = 10_000;

/** Os arquivos de uma pasta e das de dentro, das mais próximas às mais fundas. Não segue atalhos, que podem dar voltas. */
async function* walk(root: string, skipped: (name: string) => boolean): AsyncGenerator<string> {
  let level = [root];
  while (level.length) {
    const next: string[] = [];
    for (const folder of level) {
      // Sem permissão, ou apagada no meio do caminho: segue com as outras. A primeira precisa existir.
      const items = await fs.readdir(folder, { withFileTypes: true }).catch((e) => { if (folder === root) throw e; return []; });
      for (const item of items) {
        const full = path.join(folder, item.name);
        if (item.isFile()) yield full;
        else if (item.isDirectory() && !skipped(item.name) && !VIRTUAL.has(full)) next.push(full);
      }
    }
    level = next;
  }
}

/** Os nomes de todos os arquivos, para a página escolher um enquanto a pessoa digita. */
export async function findFiles(root: string): Promise<FileFind> {
  const until = Date.now() + DEADLINE_MS;
  const files: string[] = [];
  for await (const file of walk(root, (name) => SKIPPED.has(name))) {
    if (files.length >= MAX_FILES || Date.now() > until) return { files, cut: true };
    files.push(path.relative(root, file));
  }
  return { files, cut: false };
}

/** As linhas que têm um texto. Sem expressões regulares: uma mal escrita travaria o agente. */
export async function searchFiles(root: string, { query, matchCase, wholeWord }: FileSearchRequest, isStale: () => boolean): Promise<FileSearch> {
  const until = Date.now() + DEADLINE_MS;
  const matches: FileMatch[] = [];
  const wanted = matchCase ? query : query.toLowerCase();
  for await (const file of walk(root, (name) => SKIPPED.has(name) || BUILT.has(name))) {
    if (isStale() || Date.now() > until) return { matches, cut: true };
    const text = await readText(file);
    if (text === undefined || !(matchCase ? text : text.toLowerCase()).includes(wanted)) continue;
    let inFile = 0;
    for (const [i, line] of text.split("\n").entries()) {
      const column = findIn(matchCase ? line : line.toLowerCase(), wanted, wholeWord);
      if (column < 0) continue;
      // Em uma linha comprida, o trecho em volta do que foi achado.
      const start = column > MAX_LINE / 2 ? column - 40 : 0;
      matches.push({ file: path.relative(root, file), line: i + 1, column: column + 1, text: line.slice(start, start + MAX_LINE).trimEnd(), at: column - start });
      if (matches.length >= MAX_MATCHES) return { matches, cut: true };
      if (++inFile >= MAX_PER_FILE) break;
    }
  }
  return { matches, cut: false };
}

async function readText(file: string): Promise<string | undefined> {
  try {
    if ((await fs.stat(file)).size > MAX_FILE_BYTES) return undefined;
    const data = await fs.readFile(file);
    return data.includes(0) ? undefined : data.toString();
  } catch {
    return undefined;
  }
}

function findIn(line: string, wanted: string, wholeWord: boolean): number {
  const isWord = (char: string | undefined) => char !== undefined && /[\p{L}\p{N}_]/u.test(char);
  let at = line.indexOf(wanted);
  while (wholeWord && at >= 0 && (isWord(line[at - 1]) || isWord(line[at + wanted.length]))) at = line.indexOf(wanted, at + 1);
  return at;
}
