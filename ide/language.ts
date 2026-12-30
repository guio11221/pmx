import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { LANGUAGE_PACK } from "../src/shared/editorBase.ts";
import { downloadFile } from "../src/system/installArchive.ts";
import { DATA_FOLDER, NAME } from "./names.ts";
import { unzip } from "./unzip.ts";

const LANGUAGE = "pt-br";
const FOLDER = "pmx-language-pt-br";

interface PackManifest {
  version: string;
  engines: { vscode: string };
  contributes: { localizations: Array<{ translations: Array<{ id: string; path: string }> }> };
}

/** Põe a tradução oficial dentro da base. Ela é de uma versão mais nova: um texto que só exista na nossa aparece em inglês. */
export async function addLanguage(resources: string): Promise<void> {
  const target = path.join(resources, "extensions", FOLDER);
  if (fs.existsSync(target)) return;
  const archive = path.join(resources, `${FOLDER}.zip`);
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

/** Onde a IDE guarda as configurações de quem usa. */
export function userFolder(): string {
  const base = process.platform === "win32" ? process.env.APPDATA ?? path.join(os.homedir(), "AppData", "Roaming") : process.env.XDG_CONFIG_HOME ?? path.join(os.homedir(), ".config");
  return path.join(base, NAME);
}

/** Diz à IDE onde está a tradução. Sem isto ela só a acharia depois de abrir uma vez em inglês. */
export function registerLanguage(resources: string, folder = userFolder()): void {
  const pack = path.join(resources, "extensions", FOLDER);
  const { version, contributes } = JSON.parse(fs.readFileSync(path.join(pack, "package.json"), "utf8")) as PackManifest;
  const translations = Object.fromEntries(contributes.localizations[0]!.translations.map((t) => [t.id, path.join(pack, t.path)]));
  const file = path.join(folder, "languagepacks.json");
  const known = fs.existsSync(file) ? (JSON.parse(fs.readFileSync(file, "utf8")) as object) : {};
  const entry = { hash: `pmx-${version}`, extensions: [{ extensionIdentifier: { id: "ms-ceintl.vscode-language-pack-pt-br" }, version }], translations, label: "Português (Brasil)" };
  fs.mkdirSync(folder, { recursive: true });
  fs.writeFileSync(file, JSON.stringify({ ...known, [LANGUAGE]: entry }));
}

/** Começa em português. Quem escolher outra língua na IDE fica com ela. */
export function chooseLanguage(file = path.join(os.homedir(), DATA_FOLDER, "argv.json")): void {
  const current = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "{\n}\n";
  // O arquivo tem comentários, então não dá para ler e gravar como JSON.
  if (/^\s*"locale"\s*:/m.test(current)) return;
  const start = current.search(/^\s*\{/m);
  if (start < 0) return;
  const at = current.indexOf("{", start) + 1;
  const isEmpty = /^\s*\}/.test(current.slice(at).replaceAll(/^\s*\/\/.*$/gm, ""));
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${current.slice(0, at)}\n\t"locale": "${LANGUAGE}"${isEmpty ? "" : ","}${current.slice(at)}`);
}
