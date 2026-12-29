import { FILE_PART_BYTES, type FileEntry, type FileRequest } from "@pmx/link.ts";
import type { MachineInfo } from "@web/api.ts";
import { canDo, NO_SERVER_ACCESS } from "./access.ts";

/** Faz um pedido à máquina. Se faltar confirmar a senha, ela é pedida, e o pedido segue depois. */
export type AskFile = <T = void>(machineId: string, request: FileRequest) => Promise<T>;

/** O navegador guarda tudo na memória antes de salvar. */
const MAX_DOWNLOAD = 1024 ** 3;

/** O que foi digitado e ainda não foi salvo, para não se perder ao trocar de tela. */
export interface Draft {
  text: string;
  version: string;
}
export const drafts = new Map<string, Draft>();

/** O campo do navegador só trabalha com \n. Ao salvar, as quebras de linha do arquivo voltam. */
export const toEditor = (text: string): string => text.replaceAll("\r\n", "\n");
export const fromEditor = (text: string, original: string): string => (original.includes("\r\n") ? toEditor(text).replaceAll("\n", "\r\n") : text);

const separatorOf = (path: string): string => (/^([A-Za-z]:|\\\\)/.test(path) ? "\\" : "/");
export const joinPath = (folder: string, name: string): string => (/[/\\]$/.test(folder) ? folder : folder + separatorOf(folder)) + name;

export function splitPath(path: string): { folder: string; name: string } {
  const at = path.lastIndexOf(separatorOf(path));
  const folder = path.slice(0, at);
  // A raiz precisa da barra: "/" ou "C:\".
  return { folder: folder === "" || folder.endsWith(":") ? path.slice(0, at + 1) : folder, name: path.slice(at + 1) };
}

/** Cada pasta do caminho, da raiz até ela. */
export function crumbsOf(path: string): Array<{ name: string; path: string }> {
  const separator = separatorOf(path);
  const [first = "", ...names] = path.split(separator).filter((name, i) => name || i === 0);
  const crumbs = [{ name: first || "/", path: first + separator }];
  for (const name of names) crumbs.push({ name, path: joinPath(crumbs.at(-1)!.path, name) });
  return crumbs;
}

const ORDER = { folder: 0, file: 1, other: 2 };
export type SortBy = "name" | "bytes" | "changedAt";
/** As pastas vêm sempre antes. O tamanho delas não é medido, então por tamanho elas ficam pelo nome. */
export function sortEntries(entries: FileEntry[], by: SortBy = "name", down = false): FileEntry[] {
  const byName = (a: FileEntry, b: FileEntry) => a.name.localeCompare(b.name, "pt-BR", { numeric: true, sensitivity: "base" });
  const compare = (a: FileEntry, b: FileEntry) => (by === "name" ? byName(a, b) : by === "bytes" && a.kind === "folder" ? 0 : a[by] - b[by]);
  return [...entries].sort((a, b) => ORDER[a.kind] - ORDER[b.kind] || compare(a, b) * (down ? -1 : 1) || byName(a, b));
}

export function bytes(value: number): string {
  if (value < 1024) return `${value} B`;
  const units = ["KB", "MB", "GB", "TB"];
  const step = Math.min(units.length, Math.floor(Math.log2(value) / 10));
  return `${(value / 1024 ** step).toLocaleString("pt-BR", { maximumFractionDigits: value / 1024 ** step < 10 ? 1 : 0 })} ${units[step - 1]}`;
}

/** Onde os apps da máquina rodam, sem repetir, com o nome de cada projeto. */
export function appFolders({ apps }: MachineInfo): Array<{ path: string; apps: string[] }> {
  const folders = new Map<string, string[]>();
  for (const { cwd, key } of apps) if (cwd) folders.set(cwd, [...(folders.get(cwd) ?? []), key]);
  return [...folders].map(([path, keys]) => ({ path, apps: keys }));
}

/** Por que não dá para ver os arquivos desta máquina. */
export function whyNoFiles(machine: MachineInfo): { text: string; command?: string } | undefined {
  const { online, terminal } = machine;
  if (!canDo(machine, "full")) return { text: NO_SERVER_ACCESS };
  if (!online) return { text: "Este servidor está desconectado." };
  if (!terminal?.files) return { text: "O PMX deste servidor é de uma versão anterior. Na pasta dele, rode npm run build e depois o comando abaixo. Os apps não param.", command: "pmx link --terminal" };
  if (!terminal.enabled) return { text: "O acesso aos arquivos ainda não foi liberado. Por segurança, isso só se faz no próprio servidor, uma vez:", command: "pmx link --terminal" };
  return undefined;
}

/** Um pedaço do arquivo, a partir de `offset`, e o tamanho dele inteiro. */
export async function readPart(ask: AskFile, machineId: string, path: string, offset: number): Promise<{ data: Uint8Array<ArrayBuffer>; bytes: number }> {
  const part = await ask<{ data: string; bytes: number }>(machineId, { type: "download", path, offset });
  return { data: Uint8Array.from(atob(part.data), (c) => c.charCodeAt(0)), bytes: part.bytes };
}

/** Traz o arquivo inteiro, em partes. `onProgress` vai de 0 a 1. */
export async function readWhole(ask: AskFile, machineId: string, path: string, onProgress: (share: number) => void, max = MAX_DOWNLOAD): Promise<BlobPart[]> {
  const parts: BlobPart[] = [];
  let offset = 0;
  while (true) {
    const { data, bytes: size } = await readPart(ask, machineId, path, offset);
    if (size > max) throw new Error(max < MAX_DOWNLOAD ? `O arquivo tem mais de ${bytes(max)}. Baixe-o para ver.` : "O arquivo tem mais de 1 GB. Copie-o por fora do painel.");
    parts.push(data);
    offset += data.length;
    onProgress(size ? Math.min(1, offset / size) : 1);
    if (!data.length || offset >= size) return parts;
  }
}

/** Baixa e entrega ao navegador. */
export async function downloadFile(ask: AskFile, machineId: string, path: string, onProgress: (share: number) => void, name = splitPath(path).name): Promise<void> {
  const parts = await readWhole(ask, machineId, path, onProgress);
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob(parts));
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
}

export async function uploadFile(ask: AskFile, machineId: string, path: string, file: File, replace: boolean, onProgress: (share: number) => void): Promise<void> {
  let offset = 0;
  do {
    const part = file.slice(offset, offset + FILE_PART_BYTES);
    const last = offset + part.size >= file.size;
    await ask(machineId, { type: "upload", path, offset, data: await toBase64(part), last, replace });
    offset += part.size;
    onProgress(file.size ? offset / file.size : 1);
  } while (offset < file.size);
}

const toBase64 = async (part: Blob): Promise<string> => (await readDataUrl(part)).split(",")[1] ?? "";

export function readDataUrl(part: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("O navegador não conseguiu ler o arquivo. Ele pode ter mudado de lugar."));
    reader.readAsDataURL(part);
  });
}
