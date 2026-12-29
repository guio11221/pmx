import { drafts, joinPath } from "./files.ts";

const STORAGE_KEY = "pmx-open-files";

/** As abas do editor em cada máquina, na ordem em que foram abertas. Os caminhos ficam nesta aba do navegador, para recarregar a página não fechá-las. */
const tabs = readTabs();

function readTabs(): Map<string, string[]> {
  try {
    const saved = JSON.parse(globalThis.sessionStorage?.getItem(STORAGE_KEY) ?? "[]") as Array<[string, string[]]>;
    return new Map(saved.filter(([id, paths]) => typeof id === "string" && Array.isArray(paths) && paths.every((path) => typeof path === "string")));
  } catch {
    return new Map();
  }
}

function setTabs(machineId: string, paths: string[]): void {
  tabs.set(machineId, paths);
  globalThis.sessionStorage?.setItem(STORAGE_KEY, JSON.stringify([...tabs]));
}

/** O histórico de desfazer, o cursor e a rolagem de cada arquivo, para voltar a uma aba como ela estava. */
export const editorStates = new Map<string, { state: unknown; scrollTop: number }>();

export const fileId = (machineId: string, path: string): string => `${machineId} ${path}`;
/** `project`: só os arquivos desta pasta. */
export const openTabs = (machineId: string, project?: string): string[] => (tabs.get(machineId) ?? []).filter((path) => project === undefined || isUnder(path, project));

export function openTab(machineId: string, path: string): void {
  const open = openTabs(machineId);
  if (!open.includes(path)) setTabs(machineId, [...open, path]);
}

/** Se o arquivo deste `fileId` tem uma aba. */
export function hasTab(id: string): boolean {
  const at = id.indexOf(" ");
  return openTabs(id.slice(0, at)).includes(id.slice(at + 1));
}

/** Fecha a aba e esquece o que não foi salvo. Devolve a que fica no lugar dela, se houver, no mesmo `project`. */
export function closeTab(machineId: string, path: string, project?: string): string | undefined {
  const at = openTabs(machineId, project).indexOf(path);
  setTabs(machineId, openTabs(machineId).filter((p) => p !== path));
  const rest = openTabs(machineId, project);
  forget(fileId(machineId, path));
  return at < 0 ? undefined : rest[Math.min(at, rest.length - 1)];
}

function forget(id: string): void {
  drafts.delete(id);
  editorStates.delete(id);
}

/** Se `path` é `top` ou está dentro dela. */
export const isUnder = (path: string, top: string): boolean => path === top || path.startsWith(joinPath(top, ""));

/** Depois de renomear um arquivo ou uma pasta: as abas e o que não foi salvo vão junto. */
export function moveTabs(machineId: string, from: string, to: string): void {
  const rename = (path: string) => (isUnder(path, from) ? to + path.slice(from.length) : path);
  setTabs(machineId, openTabs(machineId).map(rename));
  for (const store of [drafts, editorStates] as Array<Map<string, unknown>>) {
    for (const [id, value] of [...store]) {
      const path = id.slice(machineId.length + 1);
      if (!id.startsWith(`${machineId} `) || !isUnder(path, from)) continue;
      store.delete(id);
      store.set(fileId(machineId, rename(path)), value);
    }
  }
}

/** Depois de apagar um arquivo ou uma pasta. */
export function dropTabs(machineId: string, path: string): void {
  for (const open of openTabs(machineId)) if (isUnder(open, path)) closeTab(machineId, open);
  forget(fileId(machineId, path));
}

/** Ao sair da conta. */
export function clearFiles(): void {
  tabs.clear();
  globalThis.sessionStorage?.removeItem(STORAGE_KEY);
  drafts.clear();
  editorStates.clear();
}
