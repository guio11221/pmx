import { JsonFile } from "../storage/JsonFile.ts";
import { isObject } from "./parseApps.ts";

interface SavedIds {
  next: number;
  ids: Record<string, number>;
}

/**
 * O id numérico de cada app, com a mesma regra do pm2: começa em 0, aumenta de um em um e
 * não é reaproveitado quando um app é removido. Assim um id anotado nunca passa a valer
 * para outro app. Diferente do pm2, o id continua o mesmo depois de reiniciar o daemon.
 *
 * Só o daemon atribui e remove; a CLI apenas consulta.
 */
export class IdRegistry {
  private readonly file: JsonFile;

  constructor(idsPath: string) {
    this.file = new JsonFile(idsPath);
  }

  /** Ids já atribuídos, por chave de app. */
  all(): Map<string, number> {
    return new Map(Object.entries(this.load().ids));
  }

  /** Dá um id a quem ainda não tem e devolve todos. */
  assign(keys: string[]): Map<string, number> {
    const saved = this.load();
    const missing = keys.filter((key) => !Object.hasOwn(saved.ids, key));
    for (const key of missing) saved.ids[key] = saved.next++;
    if (missing.length) this.file.write(saved);
    return new Map(Object.entries(saved.ids));
  }

  /** Esquece apps removidos do cadastro. */
  release(keys: string[]): void {
    const saved = this.load();
    for (const key of keys) delete saved.ids[key];
    this.file.write(saved);
  }

  private load(): SavedIds {
    const raw = this.file.read();
    if (raw === undefined) return { next: 0, ids: {} };
    if (!isObject(raw) || typeof raw.next !== "number" || !isObject(raw.ids)) {
      throw new Error(`${this.file.path}: conteúdo inválido. Apague o arquivo para gerar novos ids.`);
    }
    return raw as unknown as SavedIds;
  }
}
