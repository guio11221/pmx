import assert from "node:assert/strict";
import { test } from "node:test";
import { strToU8, zipSync } from "fflate";
import { formatNumber } from "../src/lib/documents/numberFormat.ts";
import { readSlides } from "../src/lib/documents/slides.ts";
import { columnName, readCsv, readWorkbook } from "../src/lib/documents/workbook.ts";
import { listZip } from "../src/lib/documents/zip.ts";
import { documentOf, previewOf } from "../src/lib/fileKinds.ts";

const zip = (files: Record<string, string>) => zipSync(Object.fromEntries(Object.entries(files).map(([name, text]) => [name, strToU8(text)])));
const RELS = (...targets: string[]) => `<Relationships>${targets.map((t, i) => `<Relationship Id="rId${i + 1}" Target="${t}"/>`).join("")}</Relationships>`;

test("excel: textos, datas, fórmulas e a ordem das abas", () => {
  const sheets = readWorkbook(zip({
    "xl/workbook.xml": `<workbook><sheets><sheet name="Vendas &amp; metas" r:id="rId2"/><sheet name="Oculta" state="hidden" r:id="rId1"/><sheet name="Vazia" r:id="rId1"/></sheets></workbook>`,
    "xl/_rels/workbook.xml.rels": RELS("worksheets/sheet1.xml", "/xl/worksheets/sheet2.xml"),
    "xl/sharedStrings.xml": `<sst><si><t>Cliente</t></si><si><r><t xml:space="preserve">Ana </t></r><r><t>&lt;Souza&gt;</t></r><rPh><t>x</t></rPh></si></sst>`,
    "xl/styles.xml": `<styleSheet><numFmts><numFmt numFmtId="164" formatCode="&quot;R$&quot;\\ #,##0.00"/></numFmts><fonts><font><sz val="11"/></font><font><b/><sz val="11"/></font></fonts><cellXfs><xf numFmtId="0" fontId="0"/><xf numFmtId="0" fontId="1"/><xf numFmtId="14" fontId="0"/><xf numFmtId="164" fontId="0"/></cellXfs></styleSheet>`,
    "xl/worksheets/sheet1.xml": `<worksheet><sheetData/></worksheet>`,
    "xl/worksheets/sheet2.xml": `<worksheet><cols><col min="2" max="16384" width="20.5"/></cols><sheetData><row r="1"><c r="A1" s="1" t="s"><v>0</v></c><c r="B1" s="1"/><c r="AB1" t="inlineStr"><is><t>longe</t></is></c></row><row r="4"><c r="A4" t="s"><v>1</v></c><c r="B4" s="2"><v>45292</v></c><c r="C4" s="3"><f>SUM(C1:C3)&gt;0</f><v>1234.5</v></c><c r="D4" t="b"><v>1</v></c></row></sheetData></worksheet>`,
  }));
  assert.deepEqual(sheets.map((s) => s.name), ["Vendas & metas", "Vazia"]);
  const [sales] = sheets;
  assert.deepEqual(sales!.rows[0]![0], { text: "Cliente", bold: true });
  assert.equal(sales!.rows[0]![27]!.text, "longe");
  assert.equal(sales!.rows[1], undefined);
  assert.deepEqual(sales!.rows[3]!.map((c) => c?.text), ["Ana <Souza>", "01/01/2024", "R$ 1.234,50", "VERDADEIRO"]);
  assert.equal(sales!.rows[3]![2]!.formula, "=SUM(C1:C3)>0");
  assert.deepEqual([sales!.columns, sales!.widths[0], sales!.widths[1]], [28, undefined, 20.5]);
});

test("excel: os números aparecem como lá", () => {
  const show = (value: number, format: string) => formatNumber(value, format, false).replace(/\u00a0/g, " ");
  assert.deepEqual([show(0.1 + 0.2, ""), show(1234567, "General"), show(0.256, "0.0%"), show(-5, "#,##0;(#,##0)"), show(1234.5, "#,##0.00_);[Red]\\(#,##0.00\\)")], ["0,3", "1234567", "25,6%", "(5)", "1.234,50"]);
  assert.deepEqual([show(45292.75, "dd/mm/yyyy hh:mm"), show(0.5, "h:mm:ss"), show(1.5, "[h]:mm:ss"), show(45292, "mmm-yy"), show(1, "dd/mm/yyyy"), show(61, "dd/mm/yyyy")], ["01/01/2024 18:00", "12:00:00", "36:00", "01/2024", "01/01/1900", "01/03/1900"]);
  assert.deepEqual([show(12, "[$R$-416] #,##0.00"), show(-12, "[$$-409]#,##0"), show(3, "0")], ["R$ 12,00", "$ -12", "3"]);
  assert.deepEqual([0, 25, 26, 701, 702].map(columnName), ["A", "Z", "AA", "ZZ", "AAA"]);
});

test("csv: descobre o separador e respeita as aspas", () => {
  const read = (text: string) => readCsv(text).rows.map((row) => row!.map((c) => c?.text));
  assert.deepEqual(read('\uFEFFnome;valor\r\n"Silva; Ana";1,5\r\n'), [["nome", "valor"], ["Silva; Ana", "1,5"]]);
  assert.deepEqual(read('a,b\n"linha 1\nlinha ""2""",'), [["a", "b"], ['linha 1\nlinha "2"', undefined]]);
  assert.equal(readCsv("a;1,5").rows[0]![1]!.number, true);
  assert.deepEqual(read(""), []);
});

test("powerpoint: o texto na ordem da apresentação", () => {
  const slide = (title: string, line: string) => `<p:sld><p:sp><p:nvPr><p:ph type="title"/></p:nvPr><a:p><a:r><a:t>${title}</a:t></a:r></a:p></p:sp><p:sp><a:p><a:pPr lvl="1"/><a:r><a:t>${line}</a:t></a:r><a:r><a:t> fim</a:t></a:r></a:p><a:p/></p:sp><a:blip r:embed="rId1"/></p:sld>`;
  const slides = readSlides(zip({
    "ppt/presentation.xml": `<p:presentation><p:sldIdLst><p:sldId id="256" r:id="rId2"/><p:sldId id="257" r:id="rId1"/></p:sldIdLst></p:presentation>`,
    "ppt/_rels/presentation.xml.rels": RELS("slides/slide1.xml", "slides/slide2.xml"),
    "ppt/slides/slide1.xml": slide("Depois", "b"), "ppt/slides/slide2.xml": slide("Antes", "a"),
    "ppt/slides/_rels/slide2.xml.rels": RELS("../media/foto.png"), "ppt/media/foto.png": "x",
  }));
  assert.deepEqual(slides.map(({ title, lines, images }) => [title, lines, images.length]), [["Antes", [{ text: "a fim", level: 1 }], 1], ["Depois", [{ text: "b fim", level: 1 }], 0]]);
});

test("zip: lista sem abrir, e um arquivo que não é zip é explicado", () => {
  assert.deepEqual(listZip(zip({ "b/2.txt": "oi", "a.txt": "" })), [{ name: "a.txt", bytes: 0 }, { name: "b/2.txt", bytes: 2 }]);
  // O começo de um .xls antigo, ou de um .xlsx com senha.
  assert.throws(() => readWorkbook(new Uint8Array([0xd0, 0xcf, 0x11, 0xe0])), /senha/);
  assert.throws(() => listZip(strToU8("PK quebrado")), /danificado/);
  assert.throws(() => readWorkbook(zip({ "a.txt": "x" })), /não é uma planilha/);
});

test("documentos: o que abre, pelo nome", () => {
  assert.deepEqual(["a.PDF", "b.docx", "c.xlsm", "d.pptx", "e.zip", "f.xls", "g.ts", "pdf"].map(documentOf), ["pdf", "word", "sheet", "slides", "archive", "old", undefined, undefined]);
  assert.deepEqual(["README.md", "a.csv", "b.svg", "c.ts"].map(previewOf), ["markdown", "table", "svg", undefined]);
});

test("abrir rápido: o nome vale mais que a pasta, e as letras vêm em ordem", async () => {
  const { fuzzy } = await import("../src/lib/fuzzy.ts");
  const best = (query: string, ...files: string[]) => files.flatMap((file) => { const fit = fuzzy(query, file); return fit ? [{ file, ...fit }] : []; }).sort((a, b) => b.score - a.score).map(({ file }) => file);
  assert.deepEqual(best("app", "app/rotas/index.ts", "src/app.ts", "src/mapa-pp.ts", "outro.ts")[0], "src/app.ts");
  assert.deepEqual(best("apmod", "src/app.module.ts", "src/domapa.ts"), ["src/app.module.ts"]);
  assert.deepEqual(best("telas/lg", "src/telas/Login.tsx", "src/Login.tsx"), ["src/telas/Login.tsx"]);
  assert.deepEqual(best("TELAS\\log", "src\\telas\\Login.tsx"), ["src\\telas\\Login.tsx"]);
  assert.deepEqual(best("relatorio", "docs/Relatório.docx"), ["docs/Relatório.docx"]);
  assert.equal(fuzzy("xyz", "src/app.ts"), undefined);
  const { at } = fuzzy("fp", "src/FilesPage.tsx")!;
  assert.deepEqual(at.map((i) => "src/FilesPage.tsx"[i]), ["F", "P"]);
});

test("markdown: um link relativo aponta para um arquivo do servidor", async () => {
  const { resolvePath } = await import("../src/lib/markdownLinks.ts");
  assert.deepEqual([resolvePath("/a/b", "../c.md#x"), resolvePath("/a", "./d%20e/f.png?raw=1"), resolvePath("/", "a.md"), resolvePath("C:\\x\\y", "../z/a.md")], ["/a/c.md", "/a/d e/f.png", "/a.md", "C:\\x\\z\\a.md"]);
  for (const other of ["https://a.b/c", "javascript:alert(1)", "//a.b/c", "#titulo", "/absoluto", "%", ".."]) assert.equal(resolvePath("/a", other), undefined, other);
});
