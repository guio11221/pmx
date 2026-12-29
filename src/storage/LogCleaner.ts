import fs from "node:fs";
import path from "node:path";
import { LogFile, type RotationLimits } from "./LogFile.ts";

const HOUR_MS = 60 * 60 * 1000;
const LIVE_LOG = /-(out|error)\.log$/;
const COPY = /\.\d+$/;

export interface CleanerPaths {
  /** Pasta com os logs de todos os apps. */
  folder: string;
  /** Os logs do próprio PMX, que só crescem. */
  own: string[];
  /** Quanto guardar de um app, pela chave dele. */
  limitsOf?: (key: string) => RotationLimits;
}

/**
 * Apaga os logs antigos de tempos em tempos. Procura na pasta em vez de olhar o cadastro,
 * para alcançar também os apps parados e os que já foram removidos.
 */
export class LogCleaner {
  private readonly paths: CleanerPaths;

  constructor(paths: CleanerPaths) {
    this.paths = paths;
  }

  /** Limpa agora e depois a cada hora. */
  start(): void {
    this.run();
    setInterval(() => this.run(), HOUR_MS).unref();
  }

  run(now = Date.now()): void {
    const { own, limitsOf } = this.paths;
    for (const file of [...this.appLogs(), ...own]) {
      try {
        const log = new LogFile(file, limitsOf && !own.includes(file) ? limitsOf(this.keyOf(file)) : {});
        log.rotateIfNeeded();
        log.expire(now);
      } catch (e) {
        console.error(e); // Um arquivo preso por outro programa não impede a limpeza dos outros.
      }
    }
  }

  /** "logs/loja/api-out.log" é do app "loja/api". */
  private keyOf(file: string): string {
    return path.relative(this.paths.folder, file).replace(LIVE_LOG, "").replaceAll(path.sep, "/");
  }

  private appLogs(): string[] {
    if (!fs.existsSync(this.paths.folder)) return [];
    const files = fs.readdirSync(this.paths.folder, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => path.join(entry.parentPath, entry.name.replace(COPY, "")))
      .filter((file) => LIVE_LOG.test(file));
    return [...new Set(files)];
  }
}
