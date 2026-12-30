import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { ideDownload, IDE_FEED, IDE_RELEASES } from "../web/shared/ide.ts";
import { prepareApp, VERSION } from "./prepareApp.ts";

// Monta o instalador deste sistema em ".dist", com a notícia da versão que as IDEs instaladas leem.
// Para testar sem publicar: node dist.ts <endereço de onde os arquivos serão servidos>

const HERE = import.meta.dirname;
const OUT = path.join(HERE, ".dist");
const system = `${process.platform}-${process.arch}`;
const name = ideDownload(system);
if (!name) throw new Error(`Ainda não há instalador para este sistema (${system}).`);
const from = process.argv[2];
const feed = from ? `${from}/${IDE_FEED}` : `${IDE_RELEASES}/latest/download/${IDE_FEED}`;

const { program } = await prepareApp(() => {}, feed);
const folder = path.dirname(program);
fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT);
if (process.platform === "win32") await buildWindows();
else buildDebian();

const sha256 = createHash("sha256").update(fs.readFileSync(path.join(OUT, name))).digest("hex");
const url = `${from ?? `${IDE_RELEASES}/download/ide-v${VERSION}`}/${name}`;
// Cada sistema é montado em uma máquina, e a publicação junta as duas notícias.
fs.writeFileSync(path.join(OUT, `${system}.json`), JSON.stringify({ version: VERSION, files: { [system]: { name, url, sha256 } } }, null, 2));
console.log(`Pronto: ${path.join(OUT, name)}`);

async function buildWindows(): Promise<void> {
  const { build, Platform } = await import("electron-builder");
  await build({
    projectDir: HERE,
    prepackaged: folder,
    targets: Platform.WINDOWS.createTarget("nsis"),
    publish: "never",
    config: {
      appId: "PMX.IDE",
      productName: "PMX IDE",
      copyright: "PMX, com a base do VSCodium (MIT)",
      // O programa já vem pronto, e isto só evita que o electron-builder procure o Electron no projeto.
      electronVersion: "43.7.7",
      directories: { output: OUT, buildResources: path.join(HERE, "brand") },
      win: { icon: path.join(HERE, "brand", "icon.ico"), signAndEditExecutable: false },
      nsis: { oneClick: true, perMachine: false, artifactName: name!, include: path.join(HERE, "windows", "installer.nsh"), installerLanguages: ["pt_BR"], language: "1046", differentialPackage: false, shortcutName: "PMX IDE" },
    },
  });
}

function buildDebian(): void {
  const root = path.join(OUT, "deb");
  const put = (file: string, target: string, mode: number, fill: (text: string) => string = (text) => text) => {
    const to = path.join(root, target);
    fs.mkdirSync(path.dirname(to), { recursive: true });
    // Um Git do Windows pode ter trocado o fim das linhas, e o Linux não aceitaria o script.
    fs.writeFileSync(to, fill(fs.readFileSync(path.join(HERE, "linux", file), "utf8").replaceAll("\r\n", "\n")));
    fs.chmodSync(to, mode);
  };
  const app = path.join(root, "usr", "share", "pmx-ide");
  fs.mkdirSync(path.dirname(app), { recursive: true });
  execFileSync("cp", ["-a", folder, app]);
  execFileSync("chmod", ["-R", "u=rwX,go=rX", app]);
  // Sem isto, o Chromium não consegue isolar as páginas e a IDE não abre.
  fs.chmodSync(path.join(app, "chrome-sandbox"), 0o4755);
  const size = execFileSync("du", ["-sk", root], { encoding: "utf8" }).split("\t")[0]!;
  put("pmx-ide.sh", "usr/bin/pmx-ide", 0o755);
  for (const file of ["pmx-ide.desktop", "pmx-ide-url-handler.desktop"]) put(file, `usr/share/applications/${file}`, 0o644);
  fs.mkdirSync(path.join(root, "usr/share/pixmaps"));
  fs.copyFileSync(path.join(HERE, "brand", "icon-512.png"), path.join(root, "usr/share/pixmaps/pmx-ide.png"));
  put("control", "DEBIAN/control", 0o644, (text) => text.replace("@VERSION@", VERSION).replace("@SIZE@", size));
  execFileSync("dpkg-deb", ["--root-owner-group", "-Zxz", "--build", root, path.join(OUT, name!)], { stdio: "inherit" });
  fs.rmSync(root, { recursive: true });
}
