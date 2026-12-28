import fs from "node:fs";
import type { AppEvent } from "../shared/protocol.ts";
import { LogFile } from "./LogFile.ts";

const LIMITS = { maxBytes: 2 * 1024 * 1024, backups: 1 };

/**
 * O histórico do que aconteceu com os apps, com um evento em JSON por linha.
 * Só acrescenta no fim, então uma queda no meio da gravação perde no máximo a última linha.
 */
export class EventLog {
  private readonly file: LogFile;

  constructor(eventsPath: string) {
    this.file = new LogFile(eventsPath, LIMITS);
  }

  append(event: AppEvent): void {
    this.file.rotateIfNeeded();
    this.file.append(JSON.stringify(event) + "\n");
  }

  /** Os últimos `count` eventos dos apps pedidos, do mais antigo para o mais novo. */
  recent(keys: string[], count: number): AppEvent[] {
    if (!count) return [];
    const wanted = new Set(keys);
    return [`${this.file.path}.1`, this.file.path]
      .filter((path) => fs.existsSync(path))
      .flatMap((path) => fs.readFileSync(path, "utf8").split("\n"))
      .flatMap(parseEvent)
      .filter((event) => wanted.has(event.app))
      .slice(-count);
  }
}

/** Ignora linhas que não puderem ser lidas. */
export function parseEvent(line: string): AppEvent[] {
  try {
    return line ? [JSON.parse(line) as AppEvent] : [];
  } catch {
    return [];
  }
}
