import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { Data, NtExecutable, NtExecutableResource, Resource } from "resedit";
import { DATA_FOLDER, EXTENSION, NAME, PROGRAM } from "./extension/src/names.ts";

/** Aumente quando algo daqui ou de "brand" mudar, para as bases já prontas serem vestidas de novo. */
const BRAND = 2;
const BRAND_DIR = path.join(import.meta.dirname, "brand");
const ENGLISH = 1033;
const UNICODE = 1200;
const LOGO = '<path d="M7.5 11h6l6 9-6 9h-6l6-9z"/><path d="M32.5 11h-6l-6 9 6 9h6l-6-9z"/>';
/** A marca-d'água da área vazia, em cada tipo de tema. */
const WATERMARKS: Record<string, [color: string, opacity: number]> = { dark: ["#fff", 0.08], light: ["#000", 0.08], hcDark: ["#fff", 0.3], hcLight: ["#000", 0.3] };

/** A página de cada janela, a partir da pasta "out" da base. */
const WINDOW_PAGE = "vs/code/electron-browser/workbench/workbench.html";

type Product = Record<string, unknown> & { checksums?: Record<string, string>; extensionEnabledApiProposals?: Record<string, string[]> };

/** O nome, as pastas e os links. O "pmx" faz os links do painel serem desta IDE. */
export function brandProduct(product: Product): Product {
  const { updateUrl: _, ...rest } = product; // Uma atualização do VSCodium apagaria o que é nosso.
  return {
    ...rest,
    nameShort: NAME,
    nameLong: NAME,
    applicationName: "pmx-ide",
    dataFolderName: DATA_FOLDER,
    sharedDataFolderName: `${DATA_FOLDER}-shared`,
    urlProtocol: "pmx",
    win32MutexName: "pmxide",
    win32AppUserModelId: "PMX.IDE",
    win32ShellNameShort: NAME,
    win32DirName: NAME,
    win32NameVersion: NAME,
    // Quem pergunta antes de conectar é a extensão, que mostra o endereço do painel.
    trustedExtensionProtocolHandlers: [EXTENSION],
    extensionEnabledApiProposals: { ...product.extensionEnabledApiProposals, [EXTENSION]: ["resolvers"] },
  };
}

/** Troca o nome e os ícones da base. Devolve o programa a abrir. */
export function applyBrand(folder: string): string {
  const resources = path.join(folder, "resources", "app");
  const stamp = path.join(folder, ".pmx-brand");
  const isWindows = process.platform === "win32";
  const program = path.join(folder, isWindows ? `${PROGRAM}.exe` : PROGRAM);
  const isDone = fs.existsSync(stamp) && fs.readFileSync(stamp, "utf8") === String(BRAND) && fs.existsSync(program);
  if (isDone) return program;

  const product = path.join(resources, "product.json");
  const original = `${product}.original`;
  if (!fs.existsSync(original)) fs.copyFileSync(product, original);
  const branded = brandProduct(JSON.parse(fs.readFileSync(original, "utf8")) as Product);
  // Com a soma antiga, a IDE avisaria que a instalação está corrompida.
  branded.checksums = { ...branded.checksums, [WINDOW_PAGE]: brandLoading(resources) };
  fs.writeFileSync(product, JSON.stringify(branded, null, 2));
  brandPictures(resources);
  if (isWindows) brandWindows(folder, resources, program);
  else brandLinux(folder, resources, program);
  fs.writeFileSync(stamp, String(BRAND));
  return program;
}

/** Põe a tela de abertura na página da janela, onde aparece antes de a IDE carregar. */
export function addLoading(page: string, screen: string): string {
  const branded = page.replace(/<body[^>]*>/, (body) => `${body}\n${screen}`);
  if (branded === page) throw new Error("A base mudou a página da janela, e a tela de abertura não tem onde ficar.");
  return branded;
}

/** Devolve a soma da página pronta, do jeito que a base a confere. */
function brandLoading(resources: string): string {
  const file = path.join(resources, "out", WINDOW_PAGE);
  const original = `${file}.original`;
  if (!fs.existsSync(original)) fs.copyFileSync(file, original);
  const page = addLoading(fs.readFileSync(original, "utf8"), fs.readFileSync(path.join(BRAND_DIR, "loading.html"), "utf8"));
  fs.writeFileSync(file, page);
  return createHash("sha256").update(page).digest("base64").replace(/=+$/, "");
}

/** As figuras de dentro da janela. */
function brandPictures(resources: string): void {
  const out = path.join(resources, "out");
  const watermark = ([color, opacity]: [string, number]) => `<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40" viewBox="0 0 40 40"><g fill="${color}" fill-opacity="${opacity}">${LOGO}</g></svg>`;
  for (const [theme, look] of Object.entries(WATERMARKS)) {
    for (const place of ["media", "vs/workbench/browser/parts/editor/media"]) replace(path.join(out, place, `letterpress-${theme}.svg`), watermark(look));
  }
  const icon = fs.readFileSync(path.join(BRAND_DIR, "icon.svg"));
  for (const place of ["media", "vs/workbench/browser/media"]) replace(path.join(out, place, "code-icon.svg"), icon);
}

function brandWindows(folder: string, resources: string, program: string): void {
  const from = path.join(folder, "VSCodium.exe");
  fs.writeFileSync(program, withIdentity(fs.readFileSync(fs.existsSync(from) ? from : program)));
  fs.rmSync(from, { force: true });
  const pictures = path.join(resources, "resources", "win32");
  for (const [name, picture] of [["code.ico", "icon.ico"], ["code_150x150.png", "tile-150.png"], ["code_70x70.png", "tile-70.png"]] as const) fs.copyFileSync(path.join(BRAND_DIR, picture), path.join(pictures, name));
  const manifest = path.join(folder, "VSCodium.VisualElementsManifest.xml");
  if (fs.existsSync(manifest)) {
    // O Windows procura este arquivo pelo nome do programa.
    fs.writeFileSync(path.join(folder, `${PROGRAM}.VisualElementsManifest.xml`), fs.readFileSync(manifest, "utf8").replace("VSCodium", NAME).replace("#2D2D30", "#0f161d"));
    fs.rmSync(manifest);
  }
  const command = path.join(folder, "bin", "codium.cmd");
  if (fs.existsSync(command)) {
    fs.writeFileSync(path.join(folder, "bin", "pmx-ide.cmd"), fs.readFileSync(command, "utf8").replace("VSCodium.exe", `${PROGRAM}.exe`));
    fs.rmSync(command);
  }
}

function brandLinux(folder: string, resources: string, program: string): void {
  const from = path.join(folder, "codium");
  if (fs.existsSync(from)) fs.renameSync(from, program);
  replace(path.join(resources, "resources", "linux", "code.png"), fs.readFileSync(path.join(BRAND_DIR, "icon-512.png")));
}

/** O ícone e o nome que o Windows mostra na barra de tarefas, no gerenciador e nas propriedades do arquivo. */
function withIdentity(file: Buffer): Buffer {
  // A assinatura do VSCodium, se houver, não vale para um programa alterado.
  const program = NtExecutable.from(file, { ignoreCert: true });
  const resource = NtExecutableResource.from(program);
  const icons = Data.IconFile.from(fs.readFileSync(path.join(BRAND_DIR, "icon.ico"))).icons.map(({ data }) => data);
  const [group] = Resource.IconGroupEntry.fromEntries(resource.entries);
  Resource.IconGroupEntry.replaceIconsForResource(resource.entries, group?.id ?? 1, group?.lang ?? ENGLISH, icons);
  const [version] = Resource.VersionInfo.fromEntries(resource.entries);
  if (version) {
    const language = version.getAllLanguagesForStringValues()[0] ?? { lang: ENGLISH, codepage: UNICODE };
    version.setStringValues(language, { FileDescription: NAME, ProductName: NAME, InternalName: PROGRAM, OriginalFilename: `${PROGRAM}.exe` });
    version.outputToResourceEntries(resource.entries);
  }
  resource.outputResource(program);
  return Buffer.from(program.generate());
}

/** Só o que a base já tem: uma versão nova pode mudar as figuras de lugar. */
function replace(file: string, content: string | Buffer): void {
  if (fs.existsSync(file)) fs.writeFileSync(file, content);
}
