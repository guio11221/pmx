/** Os editores que abrem os mesmos links: o começo do link, o nome e o comando no terminal. */
export const EDITORS = {
  vscode: { label: "VS Code", command: "code" },
  "vscode-insiders": { label: "VS Code Insiders", command: "code-insiders" },
  cursor: { label: "Cursor", command: "cursor" },
};
export type EditorId = keyof typeof EDITORS;
export const isEditor = (value: unknown): value is EditorId => typeof value === "string" && Object.hasOwn(EDITORS, value);

/** No lugar do endereço: os arquivos estão no próprio computador de quem usa o painel. */
export const LOCAL = "local";

export interface SshAddress {
  host: string;
  user?: string;
  port?: number;
}

/** Lê `usuario@servidor:porta`. Só o servidor é obrigatório, e pode ser um nome do ~/.ssh/config. */
export function parseSsh(text: string): SshAddress | undefined {
  // Um traço no começo viraria uma opção do ssh.
  const found = /^(?:([\w.][\w.\\$-]*)@)?([a-z\d_][\w.-]*)(?::(\d{1,5}))?$/i.exec(text.trim());
  const port = found?.[3] ? Number(found[3]) : undefined;
  if (!found || (port !== undefined && (port < 1 || port > 65535))) return;
  return { host: found[2]!, ...(found[1] && { user: found[1] }), ...(port && { port }) };
}

/** Como a extensão Remote SSH escreve o servidor. Igual a ela, o projeto fica um só na lista de recentes do VS Code. */
export function remoteOf({ host, user, port }: SshAddress): string {
  if (!user && !port && host === host.toLowerCase()) return `ssh-remote+${host}`;
  const json = JSON.stringify({ hostName: host, ...(user && { user }), ...(port && { port }) });
  return `ssh-remote+${[...new TextEncoder().encode(json)].map((byte) => byte.toString(16).padStart(2, "0")).join("")}`;
}

/** `C:\loja\a b` vira `/C:/loja/a%20b`. */
function toUrlPath(path: string): string {
  const slashed = /^[a-z]:/i.test(path) ? `/${path.replaceAll("\\", "/")}` : path;
  return slashed.split("/").map((part) => encodeURIComponent(part).replaceAll("%3A", ":")).join("/");
}

/** O link que abre o caminho no editor. Com `line`, é um arquivo; sem ela, uma pasta. */
export function editorLink(editor: EditorId, address: string, path: string, line?: number): string | undefined {
  const ssh = parseSsh(address);
  if (address !== LOCAL && !ssh) return;
  // Sem a linha, o VS Code tomaria um arquivo de outra máquina por uma pasta.
  return `${editor}://${address === LOCAL ? "file" : `vscode-remote/${remoteOf(ssh!)}`}${toUrlPath(path)}${line === undefined ? "" : `:${line}`}`;
}

/** O comando que abre a mesma pasta, para quando o navegador não abre o link. */
export function editorCommand(editor: EditorId, address: string, folder: string): string | undefined {
  const ssh = parseSsh(address);
  if (address !== LOCAL && !ssh) return;
  return `${EDITORS[editor].command} --folder-uri "${address === LOCAL ? "file://" : `vscode-remote://${remoteOf(ssh!)}`}${toUrlPath(folder)}"`;
}

/** O endereço que a pessoa confere antes de abrir. O nome da máquina não serve: fora dela, quase nunca é encontrado. */
export function guessSsh(user: string | undefined, ip: string | undefined, panelHost: string): string {
  // No Windows, o usuário vem como MAQUINA\nome.
  const name = user?.split("\\").at(-1);
  // Um servidor que se conecta por dentro está junto do painel, e quem abriu o painel sabe chegar nele.
  const found = !ip ? "" : isLoopback(ip) ? panelHost : ip;
  const host = isLoopback(found) || !parseSsh(found) ? "" : found;
  return `${name ? `${name}@` : ""}${host}`;
}
const isLoopback = (host: string): boolean => /^(localhost|127\.[\d.]+|::1|\[::1\])$/.test(host);

/** Se o projeto parece estar no computador de quem olha. Um Windows visto de um Windows quase sempre é ele mesmo, e raramente aceita SSH. */
export function seemsLocal(folder: string, windows: boolean, ip: string | undefined, panelHost: string): boolean {
  if (/^[a-z]:/i.test(folder)) return windows;
  return !windows && ip !== undefined && isLoopback(ip) && isLoopback(panelHost);
}
