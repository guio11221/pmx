import type { UserInfo } from "./api.ts";

/** O contrato entre o painel e a IDE instalada. */

/** O que o painel devolve ao trocar o código do link por um acesso. O cookie vem no cabeçalho, como em qualquer login. */
export interface IdeAccess {
  user: UserInfo;
  key: string;
  machineId: string;
  machineName: string;
  folder: string;
  place?: IdePlace;
}

/** Um ponto do código a mostrar ao abrir. */
export interface IdePlace {
  path: string;
  line: number;
  column?: number;
  /** O app de onde veio, como "loja/api". */
  key: string;
}

/** O endereço que chama a IDE instalada. O VS Code entrega o link à extensão que está no lugar do site: "pmx.ide". */
export const ideLink = (panel: string, code: string): string => `pmx://pmx.ide/abrir?${new URLSearchParams({ painel: panel, codigo: code })}`;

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
