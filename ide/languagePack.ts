import fs from "node:fs";
import path from "node:path";
import { LANGUAGE_PACK } from "../src/shared/editorBase.ts";
import { downloadFile } from "../src/system/installArchive.ts";
import { LANGUAGE_FOLDER, type PackManifest } from "./extension/src/language.ts";
import { unzip } from "./unzip.ts";

/** Põe a tradução oficial dentro da base. Ela é de uma versão mais nova: um texto que só exista na nossa aparece em inglês. */
export async function addLanguage(resources: string): Promise<void> {
  const target = path.join(resources, "extensions", LANGUAGE_FOLDER);
  if (fs.existsSync(target)) return;
  const archive = path.join(resources, `${LANGUAGE_FOLDER}.zip`);
  const work = `${target}.tmp`;
  fs.rmSync(work, { recursive: true, force: true });
  try {
    await downloadFile(LANGUAGE_PACK, archive);
    unzip(fs.readFileSync(archive), "extension", work);
    const manifest = path.join(work, "package.json");
    const pack = JSON.parse(fs.readFileSync(manifest, "utf8")) as PackManifest;
    fs.writeFileSync(manifest, JSON.stringify({ ...pack, engines: { vscode: "*" } }, null, 2));
    fs.renameSync(work, target);
  } finally {
    fs.rmSync(archive, { force: true });
    fs.rmSync(work, { recursive: true, force: true });
  }
}
