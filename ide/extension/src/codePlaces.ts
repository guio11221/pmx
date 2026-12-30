// O painel e a IDE usam este arquivo. Ele mora aqui porque a extensão vai para dentro da IDE sem o resto do projeto.

export interface Place {
  path: string;
  line: number;
  column?: number;
}
/** Um lugar do código citado em um texto, e onde ele está escrito. */
export interface FoundPlace extends Place {
  start: number;
  end: number;
}

const EXTENSION = "\\.(?:[cm]?[jt]sx?|vue|svelte|astro|py|php|rb|go|rs|java|kt|cs|ejs|hbs|pug|json|ya?ml|html?|s?css|less|sql|prisma|sh)";
const ABSOLUTE = "(?:\\/?[a-z]:[\\\\/]|\\/)";
const PLACES = new RegExp([
  // Python
  'File "([^"\\n]{1,400})", line (\\d+)',
  // PHP e .NET, que escreve no idioma do servidor
  `\\b(?:in|em) (${ABSOLUTE}[^\\n:()]{1,400}?\\.(?:php|cs|fs|vb))(?:\\(| on line |:(?:line |linha )?)(\\d+)`,
  // Entre parênteses, o caminho pode ter espaços: "at abrir (/minha loja/a.js:3:5)"
  `\\(((?:file:\\/\\/)?${ABSOLUTE}[^()\\n]{1,400}?${EXTENSION}):(\\d+)(?::(\\d+))?\\)`,
  // O que vem antes não pode ser um endereço da internet.
  `(?<![\\w/\\\\:.@-])((?:file:\\/\\/)?(?:${ABSOLUTE}|\\.{1,2}[\\\\/]|[\\w@.-]+[\\\\/])[^\\s:"'\`<>|*?]{0,400}?${EXTENSION})(?::(\\d+)(?::(\\d+))?|\\((\\d+)(?:,(\\d+))?\\))`,
].join("|"), "gi");

/** Os arquivos com linha citados em um log ou em uma pilha. */
export function placesIn(text: string): FoundPlace[] {
  return [...text.matchAll(PLACES)].flatMap((found) => {
    const [whole, python, pythonLine, php, phpLine, wrapped, wrappedLine, wrappedColumn, plain, line, column, line2, column2] = found;
    const path = python ?? php ?? wrapped ?? plain!;
    // Os parênteses ficam de fora do que é clicável.
    const edge = wrapped ? 1 : 0;
    const at = Number(pythonLine ?? phpLine ?? wrappedLine ?? line ?? line2);
    const col = wrappedColumn ?? column ?? column2;
    // "<string>" e "<stdin>" não são arquivos.
    if (!at || path.startsWith("<")) return [];
    return { path: fromUrl(path), line: at, ...(col && { column: Number(col) }), start: found.index + edge, end: found.index + whole.length - edge };
  });
}

/** `file:///C:/loja/a%20b.js` vira `C:/loja/a b.js`. */
function fromUrl(path: string): string {
  if (!/^file:\/\//i.test(path)) return path;
  const own = path.slice("file://".length).replace(/^\/(?=[a-z]:)/i, "");
  try {
    return decodeURIComponent(own);
  } catch {
    return own;
  }
}

const isAbsolute = (path: string) => /^(?:[/\\]|[a-z]:)/i.test(path);

/** O caminho inteiro. O relativo parte de onde o app roda; sem saber onde é, não dá para abrir. */
export function fullPath(path: string, cwd: string | undefined): string | undefined {
  if (isAbsolute(path)) return normalPath("", path);
  return cwd && normalPath(cwd, path);
}

/** Junta os dois e resolve os "..", com a barra que a máquina usa. */
function normalPath(folder: string, path: string): string {
  const whole = isAbsolute(path) ? path : `${folder}/${path}`;
  const windows = /^[a-z]:|^\\\\/i.test(whole);
  const parts: string[] = [];
  for (const part of whole.split(windows ? /[\\/]+/ : /\/+/)) {
    if (part === ".." && parts.length > 1) parts.pop();
    else if (part !== "." && part !== "..") parts.push(part);
  }
  return parts.join(windows ? "\\" : "/");
}

const folderOf = (path: string): string => path.slice(0, Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\")));
const isUnder = (path: string, top: string): boolean => /^[/\\]/.test(path.slice(top.replace(/[/\\]$/, "").length)) && path.startsWith(top);

const LIBRARY = /[\\/](?:node_modules|site-packages|dist-packages|vendor|\.venv|venv|pkg[\\/]mod|\.cargo)[\\/]|^\/usr\/(?:local\/)?(?:lib|go|share)\//;

/** O lugar em que vale a pena olhar primeiro: o do código do projeto, e não o de uma biblioteca. */
export function ownPlace(text: string, cwd: string | undefined): Place | undefined {
  const own = placesIn(text).flatMap(({ path, line, column }): Place[] => {
    const full = fullPath(path, cwd);
    return full && !LIBRARY.test(full) ? [{ path: full, line, column }] : [];
  });
  // No Python, o ponto da falha vem por último.
  if (text.includes("Traceback (most recent call last)")) own.reverse();
  return own.find(({ path }) => cwd && isUnder(path, cwd)) ?? own[0];
}

interface SourceMap {
  sources?: Array<string | null>;
  sourceRoot?: string;
  mappings?: string;
}
const DIGITS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

/** De onde veio uma linha de um arquivo compilado, pelo mapa que o compilador deixa ao lado. */
export function originalPlace(map: SourceMap, { path, line, column = 1 }: Place, cwd: string | undefined): Place | undefined {
  let source = 0, sourceLine = 0, sourceColumn = 0;
  let found: Place & { source: number } | undefined;
  const lines = (map.mappings ?? "").split(";");
  if (line > lines.length) return;
  // Cada trecho só diz a diferença para o anterior, então é preciso ler desde o começo.
  for (let row = 0; row < line; row++) {
    let own = 0;
    for (const segment of lines[row]!.split(",")) {
      const [shift = 0, ...rest] = decodeVlq(segment);
      own += shift;
      if (rest.length < 3) continue;
      source += rest[0]!;
      sourceLine += rest[1]!;
      sourceColumn += rest[2]!;
      if (row === line - 1 && (!found || own < column)) found = { path: "", source, line: sourceLine + 1, column: sourceColumn + 1 };
    }
  }
  const name = found && map.sources?.[found.source];
  if (!found || !name) return;
  const bundled = /^webpack:\/\/[^/]*\/(.+?)(?:\?\w*)?$/.exec(name)?.[1];
  // O que o empacotador criou sozinho não existe no disco.
  if (bundled ? !cwd || /^(?:webpack\/|external )/.test(bundled) : /^[a-z][\w+.-]+:\/\/(?!\/)/i.test(name)) return;
  const root = map.sourceRoot ? map.sourceRoot.replace(/[\\/]?$/, "/") : "";
  return { path: bundled ? normalPath(cwd!, bundled) : normalPath(folderOf(path), fromUrl(isAbsolute(name) || /^file:/i.test(name) ? name : root + name)), line: found.line, column: found.column };
}

function decodeVlq(text: string): number[] {
  const values: number[] = [];
  let value = 0, shift = 0;
  for (const letter of text) {
    const digit = DIGITS.indexOf(letter);
    value += (digit & 31) << shift;
    if (digit & 32) {
      shift += 5;
      continue;
    }
    values.push(value & 1 ? -(value >>> 1) : value >>> 1);
    value = shift = 0;
  }
  return values;
}

/** Os arquivos que um compilador costuma gerar. */
export const mayHaveMap = (path: string): boolean => /\.[cm]?js$/i.test(path);
export const mapPathOf = (path: string): string => `${path}.map`;
