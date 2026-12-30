import * as vscode from "vscode";
import { fullPath, mapPathOf, mayHaveMap, originalPlace, placesIn, type Place } from "./codePlaces.ts";
import { toUriPath } from "./link.ts";

/** Como começa o nome do log de um app no painel Saída. */
export const LOG_NAME = "PMX: ";
/** O endereço da página com os detalhes de um erro. O app vai depois do "?". */
export const ISSUE_SCHEME = "pmx-erro";
/** O VS Code pede os links do log inteiro a cada linha nova. Os do fim são os que interessam. */
const MAX_LINES = 2000;
const MAX_MAP = 20 * 1024 * 1024;

class CodeLink extends vscode.DocumentLink {
  readonly place: Place;
  readonly cwd: string | undefined;

  constructor(range: vscode.Range, place: Place, cwd: string | undefined) {
    super(range);
    this.place = place;
    this.cwd = cwd;
    this.tooltip = "Abrir no editor";
  }
}

/** Nos logs dos apps e nos detalhes de um erro, cada arquivo com linha abre no editor. */
export class CodeLinks implements vscode.DocumentLinkProvider<CodeLink>, vscode.Disposable {
  private readonly authority: string;
  private readonly cwdOf: (key: string) => string | undefined;
  private readonly registered: vscode.Disposable;

  constructor(authority: string, cwdOf: (key: string) => string | undefined) {
    this.authority = authority;
    this.cwdOf = cwdOf;
    this.registered = vscode.languages.registerDocumentLinkProvider([{ scheme: "output" }, { scheme: ISSUE_SCHEME }], this);
  }

  provideDocumentLinks(document: vscode.TextDocument): CodeLink[] {
    const key = keyOf(document.uri);
    if (!key) return [];
    const cwd = this.cwdOf(key);
    const links: CodeLink[] = [];
    for (let row = Math.max(0, document.lineCount - MAX_LINES); row < document.lineCount; row++)
      for (const { path, line, column, start, end } of placesIn(document.lineAt(row).text)) {
        const full = fullPath(path, cwd);
        if (full) links.push(new CodeLink(new vscode.Range(row, start, row, end), { path: full, line, column }, cwd));
      }
    return links;
  }

  async resolveDocumentLink(link: CodeLink): Promise<CodeLink> {
    const { path, line, column = 1 } = await sourceOf(this.authority, link.place, link.cwd);
    link.target = uriOf(this.authority, path).with({ fragment: `L${line},${column}` });
    return link;
  }

  dispose(): void {
    this.registered.dispose();
  }
}

function keyOf({ scheme, path, query }: vscode.Uri): string | undefined {
  if (scheme === ISSUE_SCHEME) return new URLSearchParams(query).get("app") ?? undefined;
  const at = path.indexOf(LOG_NAME);
  return at < 0 ? undefined : path.slice(at + LOG_NAME.length);
}

/** Abre o arquivo na linha. */
export async function showPlace(authority: string, place: Place, cwd: string | undefined): Promise<void> {
  const { path, line, column = 1 } = await sourceOf(authority, place, cwd);
  const position = new vscode.Position(line - 1, column - 1);
  await vscode.window.showTextDocument(uriOf(authority, path), { selection: new vscode.Range(position, position) }).then(undefined, () => vscode.window.showErrorMessage(`Não foi possível abrir ${path}.`));
}

export const uriOf = (authority: string, path: string): vscode.Uri => vscode.Uri.from({ scheme: "vscode-remote", authority, path: toUriPath(path) });

/** O arquivo de antes de compilar, se o compilador deixou o mapa e o original está no servidor. */
async function sourceOf(authority: string, place: Place, cwd: string | undefined): Promise<Place> {
  if (!mayHaveMap(place.path)) return place;
  try {
    const map = uriOf(authority, mapPathOf(place.path));
    if ((await vscode.workspace.fs.stat(map)).size > MAX_MAP) return place;
    const source = originalPlace(JSON.parse(new TextDecoder().decode(await vscode.workspace.fs.readFile(map))) as object, place, cwd);
    if (!source) return place;
    await vscode.workspace.fs.stat(uriOf(authority, source.path));
    return source;
  } catch {
    return place; // Sem mapa, o que foi citado é o que há para abrir.
  }
}
