import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { FileBackup } from "../../shared/link.ts";
import { paths } from "../../storage/paths.ts";

const MAX_BACKUPS = 10;

/** O que cada arquivo tinha antes de ser mudado pelo painel. Só o dono lê: um .env tem senhas. */
export class BackupStore {
  /** Da mais nova para a mais antiga. */
  list(file: string): FileBackup[] {
    const folder = folderOf(file);
    if (!fs.existsSync(folder)) return [];
    return fs.readdirSync(folder).filter((name) => /^\d+$/.test(name)).map((name) => ({ at: Number(name), bytes: fs.statSync(path.join(folder, name)).size })).sort((a, b) => b.at - a.at);
  }

  read(file: string, at: number): Buffer {
    return fs.readFileSync(path.join(folderOf(file), String(at)));
  }

  add(file: string, content: Buffer): void {
    const folder = folderOf(file);
    fs.mkdirSync(folder, { recursive: true, mode: 0o700 });
    const [newest] = this.list(file);
    // Duas gravações no mesmo milissegundo não podem usar o mesmo nome.
    fs.writeFileSync(path.join(folder, String(Math.max(Date.now(), (newest?.at ?? 0) + 1))), content, { mode: 0o600 });
    for (const { at } of this.list(file).slice(MAX_BACKUPS)) fs.rmSync(path.join(folder, String(at)));
  }
}

const folderOf = (file: string): string => path.join(paths.backups, createHash("sha256").update(file).digest("hex").slice(0, 24));
