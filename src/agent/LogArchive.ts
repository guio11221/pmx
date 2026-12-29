import fs from "node:fs";
import path from "node:path";
import { plain } from "../cli/ui/text.ts";
import type { LogChunk, LogFileInfo, LogMatch, LogSearch } from "../shared/link.ts";
import { paths } from "../storage/paths.ts";

/** Resultados por vez, e quantas linhas em volta de cada um. */
const PAGE = 100;
const BEFORE = 3;
const AFTER = 6;
const MAX_LINE = 4000;
/** Um pedaço por mensagem, bem abaixo do limite da conexão. */
const CHUNK_BYTES = 3 * 1024 * 1024;
const NEWLINE = 10;

/** Todos os arquivos de log de um app em disco, com as cópias antigas. Só lê. */
export class LogArchive {
  private readonly key: string;

  constructor(key: string) {
    this.key = key;
  }

  /** Do mais novo para o mais antigo. Procura na pasta, então nunca sai dos arquivos deste app. */
  files(): LogFileInfo[] {
    const files = paths.appLogs(this.key);
    return (["out", "error"] as const).flatMap((source) => {
      const folder = path.dirname(files[source]);
      const base = path.basename(files[source]);
      return listFolder(folder).filter((name) => name === base || (name.startsWith(`${base}.`) && /^\d+$/.test(name.slice(base.length + 1)))).flatMap((name) => {
        const stat = fs.statSync(path.join(folder, name), { throwIfNoEntry: false });
        return stat?.size ? [{ name, source, sizeBytes: stat.size, modifiedAt: Math.round(stat.mtimeMs) }] : [];
      });
    }).sort((a, b) => b.modifiedAt - a.modifiedAt);
  }

  /** As linhas com todas as palavras, das mais novas para as mais antigas. */
  async search(query: string, onlyErrors: boolean, skip: number): Promise<LogSearch> {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    const matches: LogMatch[] = [];
    let found = 0;
    for (const { name, source } of this.files()) {
      if (onlyErrors && source !== "error") continue;
      const lines = (await fs.promises.readFile(this.pathOf(name), "utf8").catch(() => "")).split("\n");
      for (let i = lines.length - 1; i >= 0; i--) {
        const text = lines[i]!.toLowerCase();
        if (!text.trim() || !words.every((word) => text.includes(word)) || found++ < skip) continue;
        if (matches.length === PAGE) return { matches, more: true };
        matches.push({ file: name, source, line: i + 1, text: clean(lines[i]!), before: lines.slice(Math.max(0, i - BEFORE), i).map(clean), after: lines.slice(i + 1, i + 1 + AFTER).map(clean) });
      }
    }
    return { matches, more: false };
  }

  /** Um pedaço de um arquivo, cortado no fim de uma linha para não partir um caractere ao meio. */
  async read(name: string, offset: number): Promise<LogChunk> {
    if (!this.files().some((file) => file.name === name)) throw new Error("Este arquivo de log não existe mais.");
    const handle = await fs.promises.open(this.pathOf(name), "r");
    try {
      const { buffer, bytesRead } = await handle.read(Buffer.alloc(CHUNK_BYTES), 0, CHUNK_BYTES, offset);
      const isLast = offset + bytesRead >= (await handle.stat()).size;
      const cut = isLast ? bytesRead : buffer.lastIndexOf(NEWLINE, bytesRead - 1) + 1 || bytesRead;
      return { text: buffer.toString("utf8", 0, cut).split("\n").map(plain).join("\n"), next: isLast ? undefined : offset + cut };
    } finally {
      await handle.close();
    }
  }

  /** Apaga uma cópia. O arquivo em uso é só esvaziado, porque o app continua escrevendo nele. */
  delete(name: string): void {
    if (!this.files().some((file) => file.name === name)) throw new Error("Este arquivo de log não existe mais.");
    if (/\.\d+$/.test(name)) fs.rmSync(this.pathOf(name));
    else fs.truncateSync(this.pathOf(name), 0);
  }

  private pathOf(name: string): string {
    return path.join(path.dirname(paths.appLogs(this.key).out), name);
  }
}

const clean = (line: string): string => plain(line).trimEnd().slice(0, MAX_LINE);

function listFolder(folder: string): string[] {
  try {
    return fs.readdirSync(folder);
  } catch {
    return []; // O app nunca rodou.
  }
}
