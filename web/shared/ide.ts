import type { FileRequest } from "../../src/shared/link.ts";
import type { MachineInfo, UserInfo } from "./api.ts";

/** O contrato entre o painel, a IDE instalada e a página que vem dentro dela. */

/** O que o painel devolve ao trocar o código do link por um acesso. O cookie vem no cabeçalho, como em qualquer login. */
export interface IdeAccess {
  user: UserInfo;
  key: string;
  machineId: string;
  machineName: string;
  folder: string;
}

/** O endereço que chama a IDE instalada. O VS Code entrega o link à extensão que está no lugar do site: "pmx.ide". */
export const ideLink = (panel: string, code: string): string => `pmx://pmx.ide/abrir?${new URLSearchParams({ painel: panel, codigo: code })}`;

/** Um projeto que já foi aberto neste computador. */
export interface IdeRecent {
  panel: string;
  machineId: string;
  machineName: string;
  folder: string;
}

/** O que a janela da IDE mostra. */
export type IdeState =
  | { kind: "start"; recent: IdeRecent[]; problem?: string }
  | {
      kind: "project";
      panel: string;
      user: UserInfo;
      machine: MachineInfo;
      folder: string;
      /** "ended": o acesso acabou, e só um link novo o traz de volta. */
      connection: "on" | "retrying" | "ended";
    };

/** O que a janela pode pedir ao programa. Nada além disto passa. */
export interface IdeBridge {
  state: () => Promise<IdeState>;
  onState: (listener: (state: IdeState) => void) => void;
  files: (request: FileRequest) => Promise<{ errors: string[]; output?: string }>;
  /** Devolve o que deu errado, se deu. */
  unlock: (fields: { password: string; code?: string }) => Promise<string | undefined>;
  /** Abre no navegador a página do projeto, de onde sai um link novo. */
  openInPanel: (recent: IdeRecent) => void;
}

/** As versões publicadas da IDE. */
export const IDE_RELEASES = "https://github.com/guio11221/pmx/releases";
/** Diz qual é a versão mais nova e onde ela está. */
export const IDE_FEED = "pmx-ide.json";

/** O instalador de cada sistema. O nome não muda com a versão, para o endereço da mais nova ser sempre o mesmo. */
export function ideDownload(system: string): string | undefined {
  if (system === "win32-x64") return "PMX-IDE-windows-x64.exe";
  if (system === "linux-x64") return "PMX-IDE-linux-x64.deb";
  return undefined;
}
