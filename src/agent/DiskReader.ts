import fs from "node:fs/promises";
import path from "node:path";
import type { LinkDisk } from "../shared/link.ts";

/** O espaço em disco muda devagar. */
const REFRESH_MS = 60_000;

/**
 * Lê os discos onde estão os apps e os dados do PMX. A leitura corre por fora, porque uma unidade
 * de rede que não responde não pode atrasar o resto: o resultado aparece no envio seguinte.
 */
export class DiskReader {
  private disks: LinkDisk[] = [];
  private readAt = -Infinity;
  private folders = "";
  private reading = false;

  read(folders: string[]): LinkDisk[] {
    const wanted = [...new Set(folders)].sort();
    const id = wanted.join("\n");
    if (!this.reading && (id !== this.folders || performance.now() - this.readAt > REFRESH_MS)) {
      this.reading = true;
      this.folders = id;
      void readDisks(wanted).then((disks) => {
        this.disks = disks;
        this.readAt = performance.now();
        this.reading = false;
      });
    }
    return this.disks;
  }
}

/** Um item para cada disco, mesmo que várias pastas estejam nele. Uma pasta que não existe mais fica de fora. */
export async function readDisks(folders: string[]): Promise<LinkDisk[]> {
  const found = await Promise.all(folders.map((folder) => readDisk(folder).catch(() => undefined)));
  const byName = new Map(found.filter((disk) => disk !== undefined).map((disk) => [disk.name, disk]));
  return [...byName.values()].sort((a, b) => a.name.localeCompare(b.name));
}

async function readDisk(folder: string): Promise<LinkDisk> {
  const name = await mountOf(folder);
  const { bsize, blocks, bfree, bavail } = await fs.statfs(name);
  const usedBytes = (blocks - bfree) * bsize;
  // Como no "df": o que o sistema reserva para si não conta como livre.
  return { name, usedBytes, totalBytes: usedBytes + bavail * bsize };
}

/** Sobe até a pasta em que o disco está montado: "C:\" no Windows, "/" ou "/home" no Linux. */
async function mountOf(folder: string): Promise<string> {
  let current = await fs.realpath(folder);
  const { dev } = await fs.stat(current);
  for (;;) {
    const parent = path.dirname(current);
    if (parent === current || (await fs.stat(parent)).dev !== dev) return current;
    current = parent;
  }
}
