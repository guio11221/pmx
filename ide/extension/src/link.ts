import { createHash } from "node:crypto";

export interface OpenLink {
  /** A origem do painel, como "https://pmx.exemplo.com". */
  panel: string;
  code: string;
}

/** Lê o caminho e a parte depois do "?" de um link do painel. Qualquer site pode chamar a IDE, então nada aqui é de confiança. */
export function parseLink(path: string, query: string): OpenLink | undefined {
  const search = new URLSearchParams(query);
  const [panel, code] = [search.get("painel") ?? "", search.get("codigo") ?? ""];
  if (path !== "/abrir" || !/^[\w-]{20,200}$/.test(code) || !URL.canParse(panel)) return;
  const url = new URL(panel);
  if ((url.protocol !== "https:" && url.protocol !== "http:") || url.username || url.password) return;
  return { panel: url.origin, code };
}

/** Sem https fora deste computador, o que passa pela rede pode ser lido. */
export function isUnsafe(panel: string): boolean {
  const { protocol, hostname } = new URL(panel);
  return protocol === "http:" && !["localhost", "127.0.0.1", "[::1]"].includes(hostname);
}

/** O nome de um servidor para o VS Code. É sempre o mesmo, para os projetos recentes continuarem valendo. */
export const authorityOf = (panel: string, machineId: string): string => `pmx+${createHash("sha256").update(`${panel} ${machineId}`).digest("hex").slice(0, 24)}`;

/** O VS Code escreve toda pasta com "/", e as do Windows começam por ela. */
export function toUriPath(folder: string): string {
  const path = folder.replaceAll(/^[a-z]:.*|^\\\\.*/gi, (found) => found.replaceAll("\\", "/"));
  return path.startsWith("/") ? path : `/${path}`;
}
