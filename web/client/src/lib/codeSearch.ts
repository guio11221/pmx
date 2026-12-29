import type { FileMatch, GitFile } from "@pmx/link.ts";

const escape = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const isWord = "[\\p{L}\\p{N}_$]";
const before = `(?<!${isWord})`;
const after = `(?!${isWord})`;
const CALLS = /^\s*(if|for|while|switch|catch|return|await|throw|new|else|do|typeof)\b/;

/**
 * Se esta linha define o nome, em vez de só usá-lo. Vai pela forma da linha, sem entender o código:
 * serve para JavaScript, TypeScript, Python, PHP, Go, Rust, Java, C# e SQL.
 */
export function definesWord(line: string, word: string): boolean {
  const name = `${before}${escape(word)}${after}`;
  if (new RegExp(`${before}(function\\*?|class|interface|type|enum|namespace|def|func|fn|struct|trait|record|const|let|var|val)\\s+&?${name}`, "u").test(line)) return !/^\s*(import|from)\b/.test(line);
  // Go: func (r *Loja) Abrir(
  if (new RegExp(`^\\s*func\\s*\\([^)]*\\)\\s*${name}`, "u").test(line)) return true;
  if (new RegExp(`\\bcreate\\s+(or\\s+replace\\s+)?(table|view|function|index|type)\\s+(if\\s+not\\s+exists\\s+)?["\`]?(\\w+\\.)?${name}`, "iu").test(line)) return true;
  if (CALLS.test(line)) return false;
  // Um método, e uma função guardada em um campo.
  return new RegExp(`^\\s*([\\p{L}_][\\p{L}\\p{N}_<>\\[\\],.?]*\\s+)*[#*]?${name}\\s*(<[^>]*>)?\\([^;]*\\{\\s*$`, "u").test(line)
    || new RegExp(`^\\s*((public|private|protected|static|readonly|export)\\s+)*${name}\\s*[:=]\\s*(async\\s*)?(function\\b|(\\([^)]*\\)|[\\w$]+)(\\s*:[^=]+)?\\s*=>)`, "u").test(line);
}

export const definitionsIn = (matches: FileMatch[], word: string): FileMatch[] => matches.filter(({ text }) => definesWord(text, word));

/** Troca um texto do mesmo jeito que a busca do servidor o acha. */
export function replaceIn(text: string, { query, matchCase, wholeWord }: { query: string; matchCase: boolean; wholeWord: boolean }, value: string): { text: string; count: number } {
  const edge = "[\\p{L}\\p{N}_]";
  const pattern = wholeWord ? `(?<!${edge})${escape(query)}(?!${edge})` : escape(query);
  let count = 0;
  // Uma função, para um "$1" no texto novo continuar sendo só um texto.
  const done = text.replace(new RegExp(pattern, matchCase ? "gu" : "giu"), () => { count++; return value; });
  return { text: done, count };
}

/** O estado de cada arquivo e das pastas em volta dele, pelo caminho inteiro. */
export function marksOf(root: string, files: GitFile[]): Map<string, GitFile["state"]> {
  const separator = root.includes("\\") ? "\\" : "/";
  const base = root.endsWith(separator) ? root.slice(0, -1) : root;
  const marks = new Map<string, GitFile["state"]>();
  for (const { path, state } of files) {
    const parts = path.split("/");
    marks.set([base, ...parts].join(separator), state);
    for (let i = parts.length - 1; i > 0; i--) {
      const folder = [base, ...parts.slice(0, i)].join(separator);
      if (marks.get(folder) !== "conflict") marks.set(folder, state === "conflict" ? "conflict" : "changed");
    }
  }
  return marks;
}

export interface ScriptFolder {
  /** A partir da raiz do projeto. Vazio na própria raiz. */
  folder: string;
  manager: string;
  scripts: Array<{ name: string; command: string }>;
}

const LOCKS = { "pnpm-lock.yaml": "pnpm", "yarn.lock": "yarn", "bun.lock": "bun", "bun.lockb": "bun", "package-lock.json": "npm" };
const MAX_DEPTH = 3;
const MAX_PACKAGES = 12;

/** Os package.json perto da raiz, com o gerenciador que cada pasta usa. */
export function packagesIn(files: string[]): Array<Pick<ScriptFolder, "folder" | "manager"> & { file: string }> {
  const known = new Set(files.map((file) => file.replaceAll("\\", "/")));
  const managerOf = (folder: string): string => {
    const found = Object.entries(LOCKS).find(([name]) => known.has(folder ? `${folder}/${name}` : name));
    if (found || !folder) return found?.[1] ?? "npm";
    // Em um projeto com várias partes, só a raiz tem o arquivo.
    return managerOf(folder.split("/").slice(0, -1).join("/"));
  };
  return [...known].filter((file) => /(^|\/)package\.json$/.test(file) && file.split("/").length <= MAX_DEPTH + 1).slice(0, MAX_PACKAGES).map((file) => {
    const folder = file.slice(0, -"/package.json".length);
    return { file, folder, manager: managerOf(folder) };
  });
}

/** Só os nomes que não precisam de aspas em nenhum shell: o comando é digitado no terminal. */
export function scriptsIn(content: string): ScriptFolder["scripts"] {
  try {
    const { scripts } = JSON.parse(content) as { scripts?: Record<string, unknown> };
    return Object.entries(scripts ?? {}).flatMap(([name, command]) => (/^[\w:.-]+$/.test(name) && !name.startsWith("-") && typeof command === "string" ? [{ name, command }] : []));
  } catch {
    return [];
  }
}
