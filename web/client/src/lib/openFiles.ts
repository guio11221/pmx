import { drafts, joinPath } from "./files.ts";

/** As abas do editor em cada máquina, na ordem em que foram abertas. Vivem até a página recarregar. */
const tabs = new Map<string, string[]>();
/** O histórico de desfazer, o cursor e a rolagem de cada arquivo, para voltar a uma aba como ela estava. */
export const editorStates = new Map<string, { state: unknown; scrollTop: number }>();

export const fileId = (machineId: string, path: string): string => `${machineId} ${path}`;
export const openTabs = (machineId: string): string[] => tabs.get(machineId) ?? [];

export function openTab(machineId: string, path: string): void {
  const open = openTabs(machineId);
  if (!open.includes(path)) tabs.set(machineId, [...open, path]);
}

/** Se o arquivo deste `fileId` tem uma aba. */
export function hasTab(id: string): boolean {
  const at = id.indexOf(" ");
  return openTabs(id.slice(0, at)).includes(id.slice(at + 1));
}

/** Fecha a aba e esquece o que não foi salvo. Devolve a que fica no lugar dela, se houver. */
export function closeTab(machineId: string, path: string): string | undefined {
  const open = openTabs(machineId);
  const at = open.indexOf(path);
  const rest = open.filter((p) => p !== path);
  tabs.set(machineId, rest);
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
  tabs.set(machineId, openTabs(machineId).map(rename));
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
  drafts.clear();
  editorStates.clear();
}
