import { strFromU8, unzipSync } from "fflate";

/** Um arquivo pequeno pode abrir em gigabytes, de propósito ou não. */
const MAX_UNZIPPED = 300 * 1024 * 1024;

export interface ZipEntry {
  name: string;
  bytes: number;
}

/** O que há dentro de um .zip, sem abrir nada. */
export function listZip(data: Uint8Array): ZipEntry[] {
  const entries: ZipEntry[] = [];
  read(data, ({ name, originalSize }) => { entries.push({ name, bytes: originalSize }); return false; });
  return entries.filter(({ name }) => !name.endsWith("/")).sort((a, b) => a.name.localeCompare(b.name, "pt-BR", { numeric: true }));
}

/** As partes de um documento do Office, que é um .zip com arquivos XML. */
export class Parts {
  private readonly files: Record<string, Uint8Array>;

  constructor(data: Uint8Array, wanted: RegExp) {
    let total = 0;
    this.files = read(data, ({ name, originalSize }) => {
      if (!wanted.test(name)) return false;
      total += originalSize;
      if (total > MAX_UNZIPPED) throw new Error("O documento é grande demais para abrir aqui. Baixe-o para ver.");
      return true;
    });
  }

  text(name: string): string {
    const file = this.files[name];
    return file ? strFromU8(file) : "";
  }

  data(name: string): Uint8Array | undefined {
    return this.files[name];
  }

  /** Para onde cada id aponta. O caminho do alvo parte da pasta de quem o cita. */
  links(name: string): Map<string, string> {
    const folder = name.slice(0, name.lastIndexOf("/") + 1);
    const links = new Map<string, string>();
    for (const { attributes } of elements(this.text(`${folder}_rels/${name.slice(folder.length)}.rels`), "Relationship")) {
      if (attributes.TargetMode !== "External") links.set(attributes.Id ?? "", new URL(attributes.Target ?? "", `http://x/${folder}`).pathname.slice(1));
    }
    return links;
  }
}

function read(data: Uint8Array, filter: NonNullable<Parameters<typeof unzipSync>[1]>["filter"]): Record<string, Uint8Array> {
  // Todo .zip começa com PK. Um Word ou Excel com senha não é um .zip.
  if (data[0] !== 0x50 || data[1] !== 0x4b) throw new Error("Este arquivo está protegido com senha, é de um formato antigo ou está danificado. Baixe-o para ver.");
  try {
    return unzipSync(data, { filter });
  } catch (e) {
    // Os erros da biblioteca têm um código, e os daqui, não.
    throw typeof (e as { code?: unknown }).code === "number" ? new Error("O arquivo está danificado e não pôde ser aberto.") : e;
  }
}

export interface XmlElement {
  attributes: Record<string, string>;
  inner: string;
}

const patterns = new Map<string, RegExp>();
/**
 * Os elementos com este nome, que não podem ter outro igual dentro. Um leitor de verdade não existe em segundo plano no
 * navegador, e os documentos do Office são regulares o bastante para isto.
 */
export function* elements(xml: string, name: string): Generator<XmlElement> {
  let pattern = patterns.get(name);
  if (!pattern) patterns.set(name, pattern = new RegExp(`<(?:\\w+:)?${name}(\\s[^>]*?)?(?:/>|>([\\s\\S]*?)</(?:\\w+:)?${name}>)`, "g"));
  for (const [, attributes = "", inner = ""] of xml.matchAll(pattern)) yield { attributes: readAttributes(attributes), inner };
}

export const first = (xml: string, name: string): XmlElement | undefined => elements(xml, name).next().value ?? undefined;

function readAttributes(text: string): Record<string, string> {
  const attributes: Record<string, string> = {};
  for (const [, name, double, single] of text.matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) attributes[name!] = unescapeXml(double ?? single ?? "");
  return attributes;
}

const NAMED: Record<string, string> = { lt: "<", gt: ">", amp: "&", quot: '"', apos: "'" };
export function unescapeXml(text: string): string {
  if (!text.includes("&")) return text;
  return text.replace(/&(?:#x([\da-f]{1,6})|#(\d{1,7})|(\w+));/gi, (all, hex?: string, decimal?: string, name?: string) => {
    if (name) return NAMED[name] ?? all;
    const code = hex ? parseInt(hex, 16) : Number(decimal);
    return code <= 0x10ffff ? String.fromCodePoint(code) : all;
  });
}
