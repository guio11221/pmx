import fs from "node:fs";
import path from "node:path";
import { EDITOR_APPS, EDITOR_VERSION } from "../src/shared/editorBase.ts";
import { installArchive } from "../src/system/installArchive.ts";
import { applyBrand } from "./brand.ts";
import { addLanguage } from "./languagePack.ts";
import { addThemes } from "./theme.ts";

/** A versão da IDE, que não é a da base. */
export const { version: VERSION } = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, "package.json"), "utf8")) as { version: string };

export interface PreparedApp {
  program: string;
  /** Onde fica o que faz parte da IDE, como as extensões que já vêm nela. */
  resources: string;
}

/** Baixa a base, se preciso, e põe nela a marca, a tradução, os temas e a extensão do PMX. `feed`: onde ela procura uma versão nova. */
export async function prepareApp(onProgress: (percent: number) => void, feed?: string): Promise<PreparedApp> {
  const system = `${process.platform}-${process.arch}`;
  const archive = EDITOR_APPS[system];
  if (!archive) throw new Error(`A PMX IDE ainda não funciona neste sistema (${system}).`);
  const folder = path.join(import.meta.dirname, ".base", EDITOR_VERSION);
  await installArchive(archive, folder, onProgress);
  const resources = path.join(folder, "resources", "app");
  try {
    const program = applyBrand(folder);
    await addLanguage(resources);
    const target = path.join(resources, "extensions", "pmx-ide");
    fs.rmSync(target, { recursive: true, force: true });
    fs.cpSync(path.join(import.meta.dirname, "extension"), target, { recursive: true });
    addThemes(target);
    const manifest = path.join(target, "package.json");
    fs.writeFileSync(manifest, JSON.stringify({ ...(JSON.parse(fs.readFileSync(manifest, "utf8")) as object), version: VERSION, pmxFeed: feed }, null, 2));
    return { program, resources };
  } catch (e) {
    if (["EBUSY", "EPERM", "EACCES"].includes((e as NodeJS.ErrnoException).code ?? "")) throw new Error("Feche a PMX IDE e tente de novo: há uma parte dela para atualizar.");
    throw e;
  }
}
