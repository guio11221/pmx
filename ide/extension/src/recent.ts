import { fromUriPath, panelFolder } from "./projects.ts";
import type { SavedAccess } from "./PanelAccess.ts";

/** Um item da lista de abertos há pouco do VS Code. */
export interface RecentEntry {
  /** O endereço da pasta ou do arquivo .code-workspace, como texto. */
  uri: string;
  authority: string;
  /** O caminho, sempre com "/". */
  path: string;
}

export interface Recent {
  uri: string;
  name: string;
  folder: string;
  /** Ausente em uma pasta deste computador. */
  server?: string;
  /** O acesso terminou: só dá para abrir pelo painel, neste endereço. */
  panel?: string;
}

const MAX = 12;

/** Os projetos abertos há pouco. `ended` diz de quais servidores o acesso terminou. */
export function readRecent(entries: RecentEntry[], saved: ReadonlyMap<string, Pick<SavedAccess, "panel" | "machineId" | "machineName">>, ended: ReadonlySet<string>): Recent[] {
  return entries.slice(0, MAX).map(({ uri, authority, path }) => {
    const folder = fromUriPath(path);
    const name = path.split("/").filter(Boolean).at(-1)?.replace(/\.code-workspace$/, "") ?? folder;
    if (!authority) return { uri, name, folder };
    const access = saved.get(authority);
    return { uri, name, folder, server: access?.machineName ?? "servidor desconhecido", ...(access && ended.has(authority) && { panel: panelFolder(access.panel, access.machineId, folder) }) };
  });
}
