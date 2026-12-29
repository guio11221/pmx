import fs from "node:fs";
import path from "node:path";
import type { BackupKind, DatabaseBackup } from "../../shared/link.ts";

const NAME = /^(\d{13})-(auto|manual|before)\.dump$/;
const PART = ".parte";
/** Os que são feitos antes de restaurar. */
const KEEP_BEFORE = 3;

/** Os backups de um banco. Só o dono da pasta lê: eles têm todos os dados. */
export class BackupFiles {
  readonly folder: string;

  constructor(folder: string) {
    this.folder = folder;
  }

  /** Do mais novo para o mais antigo. */
  list(): DatabaseBackup[] {
    if (!fs.existsSync(this.folder)) return [];
    return fs.readdirSync(this.folder).flatMap((file) => {
      const [, at, kind] = NAME.exec(file) ?? [];
      const stat = at && fs.statSync(path.join(this.folder, file), { throwIfNoEntry: false });
      return stat ? [{ file, at: Number(at), kind: kind as BackupKind, bytes: stat.size }] : [];
    }).sort((a, b) => b.at - a.at);
  }

  /** O caminho de um que existe. O nome vem da página, então precisa ser exatamente um da lista. */
  find(file: string): string {
    if (!this.list().some((b) => b.file === file)) throw new Error("Este backup não está mais no servidor.");
    return path.join(this.folder, file);
  }

  /** Só ganha o nome definitivo quando está inteiro. `make` recebe onde gravar. */
  async add(kind: BackupKind, make: (file: string) => Promise<void>): Promise<string> {
    fs.mkdirSync(this.folder, { recursive: true, mode: 0o700 });
    const file = path.join(this.folder, `${Date.now()}-${kind}.dump`);
    const part = file + PART;
    try {
      fs.writeFileSync(part, "", { mode: 0o600, flag: "wx" });
      await make(part);
      fs.renameSync(part, file);
    } finally {
      fs.rmSync(part, { force: true });
    }
    return file;
  }

  /** Apaga os automáticos que passaram da conta. Os que alguém pediu ficam até alguém apagar. `except`: está em uso. */
  rotate(keep: number | undefined, except?: string): void {
    const all = this.list();
    const extra = [...(keep === undefined ? [] : all.filter((b) => b.kind === "auto").slice(keep)), ...all.filter((b) => b.kind === "before").slice(KEEP_BEFORE)];
    for (const { file } of extra) if (path.join(this.folder, file) !== except) fs.rmSync(path.join(this.folder, file), { force: true });
  }

  remove(file: string): void {
    fs.rmSync(this.find(file));
  }

  /** Restos de um backup interrompido pelo desligamento. */
  clean(): void {
    if (!fs.existsSync(this.folder)) return;
    for (const file of fs.readdirSync(this.folder)) if (/\.(parte|lista)$/.test(file)) fs.rmSync(path.join(this.folder, file), { force: true });
  }

  /** Quanto o que está sendo feito já ocupa. */
  get partBytes(): number {
    const part = fs.existsSync(this.folder) && fs.readdirSync(this.folder).find((file) => file.endsWith(PART));
    return (part && fs.statSync(path.join(this.folder, part), { throwIfNoEntry: false })?.size) || 0;
  }
}
