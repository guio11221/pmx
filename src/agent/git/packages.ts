import fs from "node:fs";
import path from "node:path";

/** Mudou um destes, mudaram as dependências. */
export const DEPENDENCY_FILES = new Set(["package.json", "package-lock.json", "npm-shrinkwrap.json", "pnpm-lock.yaml", "yarn.lock", "bun.lock", "bun.lockb"]);

/** As pastas com o package.json de cada app: a dele, ou a mais próxima acima. */
export function packagesOf(folders: string[], root: string): string[] {
  const found = folders.flatMap((cwd) => {
    for (let folder = path.resolve(cwd); isInside(folder, root); folder = path.dirname(folder)) {
      if (fs.existsSync(path.join(folder, "package.json"))) return [folder];
    }
    return [];
  });
  return [...new Set(found)];
}

export function isInside(folder: string, root: string): boolean {
  const relative = path.relative(root, folder);
  return relative === "" || (relative !== ".." && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative));
}

export function scriptsOf(folder: string): Record<string, unknown> {
  try {
    return JSON.parse(fs.readFileSync(path.join(folder, "package.json"), "utf8")).scripts ?? {};
  } catch {
    return {};
  }
}

/** Pelo arquivo que cada um deixa, na pasta do app ou acima dela. */
export function managerOf(folder: string, root: string): "npm" | "pnpm" | "yarn" | "bun" {
  for (let current = folder; isInside(current, root); current = path.dirname(current)) {
    const has = (name: string) => fs.existsSync(path.join(current, name));
    if (has("package-lock.json")) return "npm";
    if (has("pnpm-lock.yaml")) return "pnpm";
    if (has("yarn.lock")) return "yarn";
    if (has("bun.lock") || has("bun.lockb")) return "bun";
  }
  return "npm";
}
