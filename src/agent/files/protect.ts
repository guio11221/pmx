import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { paths } from "../../storage/paths.ts";

/** Onde este PMX está instalado. */
const INSTALLED = path.resolve(import.meta.dirname, "..", "..", "..");

/** Um clique errado não pode levar embora o sistema, o PMX ou um app. `inUse`: as pastas onde os apps rodam. */
export function assertRemovable(target: string, inUse: string[]): void {
  const real = fs.lstatSync(target).isSymbolicLink() ? target : realOf(target);
  const holds = (folder: string) => {
    const inside = path.relative(real, realOf(folder));
    return inside === "" || (!inside.startsWith("..") && !path.isAbsolute(inside));
  };
  if (path.dirname(real) === real || [os.homedir(), paths.home, INSTALLED].some(holds)) throw new Error("Esta pasta é do sistema ou do PMX, e não pode ser apagada nem renomeada por aqui.");
  if (inUse.some(holds)) throw new Error("Um app cadastrado roda nesta pasta. Remova o projeto antes.");
}

/** O caminho de verdade, sem links. Um arquivo que ainda não existe fica como está. */
export function realOf(target: string): string {
  return fs.existsSync(target) ? fs.realpathSync(target) : target;
}
