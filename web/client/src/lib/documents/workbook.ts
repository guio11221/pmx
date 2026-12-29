import { formatNumber, formatOf } from "./numberFormat.ts";
import { elements, first, Parts, unescapeXml } from "./zip.ts";

export interface Cell {
  text: string;
  /** Fica à direita, como no Excel. */
  number?: true;
  bold?: true;
  formula?: string;
}

/** `rows`: a posição é o número da linha, e falta o que está vazio. */
export interface Sheet {
  name: string;
  rows: Array<Array<Cell | undefined> | undefined>;
  columns: number;
  /** Em caracteres, só das que têm uma própria. */
  widths: Record<number, number>;
  /** Tem mais linhas ou colunas do que aparecem. */
  cut: boolean;
}

const MAX_ROWS = 100_000;
const MAX_COLUMNS = 300;

/** Lê um .xlsx: os valores que o Excel calculou da última vez, com o formato de cada um. */
export function readWorkbook(data: Uint8Array): Sheet[] {
  const parts = new Parts(data, /^xl\/(workbook|sharedStrings|styles)\.xml$|^xl\/_rels\/|^xl\/worksheets\/[^/]+\.xml$/i);
  const book = parts.text("xl/workbook.xml");
  if (!book) throw new Error("Este arquivo não é uma planilha do Excel.");
  const links = parts.links("xl/workbook.xml");
  const from1904 = /^(1|true)$/.test(first(book, "workbookPr")?.attributes.date1904 ?? "");
  const strings = [...elements(parts.text("xl/sharedStrings.xml"), "si")].map(({ inner }) => textOf(inner));
  const styles = readStyles(parts.text("xl/styles.xml"));
  return [...elements(book, "sheet")].filter(({ attributes }) => !attributes.state || attributes.state === "visible").map(({ attributes }) =>
    readSheet(attributes.name ?? "", parts.text(links.get(attributes["r:id"] ?? "") ?? ""), strings, styles, from1904));
}

interface Style {
  format: string;
  bold: boolean;
}

function readStyles(xml: string): Style[] {
  const custom = new Map([...elements(xml, "numFmt")].map(({ attributes: a }) => [Number(a.numFmtId), a.formatCode ?? ""] as const));
  const fonts = [...elements(first(xml, "fonts")?.inner ?? "", "font")].map(({ inner }) => /<(?:\w+:)?b(?:\s*\/|\s+val="(?:1|true)"\s*\/|)>/.test(inner));
  return [...elements(first(xml, "cellXfs")?.inner ?? "", "xf")].map(({ attributes: a }) => ({ format: formatOf(Number(a.numFmtId), custom), bold: fonts[Number(a.fontId)] ?? false }));
}

function readSheet(name: string, xml: string, strings: string[], styles: Style[], from1904: boolean): Sheet {
  const sheet: Sheet = { name, rows: [], columns: 0, widths: {}, cut: false };
  for (const { attributes: a } of elements(first(xml, "cols")?.inner ?? "", "col")) {
    if (!a.width) continue;
    // Uma largura só pode valer para as 16 mil colunas.
    for (let i = Number(a.min) - 1; i < Math.min(Number(a.max), MAX_COLUMNS); i++) sheet.widths[i] = a.hidden === "1" ? 0 : Number(a.width);
  }
  let row = -1;
  for (const { attributes, inner } of elements(first(xml, "sheetData")?.inner ?? "", "row")) {
    row = attributes.r ? Number(attributes.r) - 1 : row + 1;
    if (row >= MAX_ROWS) {
      sheet.cut = true;
      break;
    }
    let column = -1;
    for (const { attributes: a, inner: content } of elements(inner, "c")) {
      column = a.r ? columnOf(a.r) : column + 1;
      const cell = readCell(a, content, strings, styles[Number(a.s ?? 0)], from1904);
      if (!cell) continue;
      if (column >= MAX_COLUMNS) {
        sheet.cut = true;
        break;
      }
      (sheet.rows[row] ??= [])[column] = cell;
      sheet.columns = Math.max(sheet.columns, column + 1);
    }
  }
  return sheet;
}

function readCell({ t: type }: Record<string, string>, inner: string, strings: string[], style: Style | undefined, from1904: boolean): Cell | undefined {
  const raw = unescapeXml(first(inner, "v")?.inner ?? "");
  const formula = unescapeXml(first(inner, "f")?.inner ?? "");
  const extra = { ...(style?.bold && { bold: true as const }), ...(formula && { formula: `=${formula}` }) };
  const text = type === "s" ? strings[Number(raw)] : type === "inlineStr" ? textOf(inner) : type === "b" ? (raw === "1" ? "VERDADEIRO" : "FALSO") : type === "str" || type === "e" || type === "d" ? raw : undefined;
  if (text !== undefined) return text || formula ? { text, ...extra } : undefined;
  if (raw === "") return formula ? { text: "", ...extra } : undefined;
  const value = Number(raw);
  return Number.isFinite(value) ? { text: formatNumber(value, style?.format ?? "", from1904), number: true, ...extra } : { text: raw, ...extra };
}

/** Um texto pode vir em pedaços, um para cada formato. As leituras em japonês repetiriam o que já está nele. */
function textOf(xml: string): string {
  return [...elements(xml.replace(/<(\w+:)?rPh[\s\S]*?<\/(\w+:)?rPh>/g, ""), "t")].map(({ inner }) => unescapeXml(inner)).join("");
}

/** "AB12" é a coluna 27, contando do zero. */
function columnOf(reference: string): number {
  let column = 0;
  for (const letter of /^[A-Z]+/.exec(reference)?.[0] ?? "A") column = column * 26 + letter.charCodeAt(0) - 64;
  return column - 1;
}

export function columnName(index: number): string {
  let name = "";
  for (let i = index + 1; i > 0; i = Math.floor((i - 1) / 26)) name = String.fromCharCode(65 + ((i - 1) % 26)) + name;
  return name;
}

/** Um .csv como planilha. O separador é o que mais aparece na primeira linha: o Excel em português usa ponto e vírgula. */
export function readCsv(text: string): Sheet {
  const head = text.slice(0, text.search(/\r?\n|$/)).replace(/"[^"]*"/g, "");
  const separator = [";", ",", "\t", "|"].map((char) => [char, head.split(char).length] as const).sort((a, b) => b[1] - a[1])[0]![0];
  const sheet: Sheet = { name: "", rows: [], columns: 0, widths: {}, cut: false };
  let row: string[] = [];
  let field = "";
  let quoted = false;
  const endField = () => { row.push(field); field = ""; };
  const endRow = () => {
    endField();
    if (row.length > MAX_COLUMNS) sheet.cut = true;
    const cells = row.slice(0, MAX_COLUMNS).map((value): Cell | undefined => (value ? { text: value, ...(/^-?[\d.,]*\d%?$/.test(value) && { number: true as const }) } : undefined));
    sheet.rows.push(cells);
    sheet.columns = Math.max(sheet.columns, cells.length);
    row = [];
  };
  for (let i = text.charCodeAt(0) === 0xfeff ? 1 : 0; i < text.length; i++) {
    const char = text[i]!;
    if (quoted) {
      if (char !== '"') field += char;
      else if (text[i + 1] === '"') { field += char; i++; }
      else quoted = false;
    } else if (char === '"' && !field) quoted = true;
    else if (char === separator) endField();
    else if (char === "\n") {
      if (field.endsWith("\r")) field = field.slice(0, -1);
      endRow();
      if (sheet.rows.length >= MAX_ROWS) {
        sheet.cut = true;
        return sheet;
      }
    } else field += char;
  }
  if (field || row.length) endRow();
  return sheet;
}
