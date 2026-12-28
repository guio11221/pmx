import { stripVTControlCharacters } from "node:util";

const CELL_WIDTH = 8.4;
const LINE_HEIGHT = 20;
const FONT_SIZE = 14;
const PADDING = 20;
const TITLE_BAR = 38;

const FOREGROUND = "#d6deeb";
const BACKGROUND = "#0f1623";
const COLORS: Record<number, string> = {
  31: "#ff6b6b",
  32: "#5fd38d",
  33: "#f2c14e",
  34: "#6ea8fe",
  35: "#c792ea",
  36: "#5ccfe6",
  90: "#7a869a",
};

interface Style {
  color?: string;
  bold: boolean;
  inverse: boolean;
}

interface Run extends Style {
  column: number;
  text: string;
}

/** Desenha a saída de um terminal, com as cores dela, como uma janela em SVG. */
export function terminalSvg(command: string, output: string): string {
  const lines = [`\x1b[32m❯\x1b[39m \x1b[1m${command}\x1b[22m`, ...output.trimEnd().split(/\r?\n/)];
  const columns = Math.max(60, ...lines.map((line) => stripVTControlCharacters(line).length));
  const width = Math.ceil(columns * CELL_WIDTH + PADDING * 2);
  const height = TITLE_BAR + lines.length * LINE_HEIGHT + PADDING * 1.5;
  const body = lines.flatMap((line, i) => parseRuns(line).map((run) => drawRun(run, i))).join("\n");

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="Terminal: ${escape(command)}">
<rect width="${width}" height="${height}" rx="10" fill="${BACKGROUND}"/>
<circle cx="22" cy="19" r="6" fill="#ff5f57"/><circle cx="42" cy="19" r="6" fill="#febc2e"/><circle cx="62" cy="19" r="6" fill="#28c840"/>
<g font-family="Cascadia Mono, Consolas, Menlo, DejaVu Sans Mono, monospace" font-size="${FONT_SIZE}">
${body}
</g>
</svg>
`;
}

function drawRun(run: Run, line: number): string {
  const x = PADDING + run.column * CELL_WIDTH;
  const y = TITLE_BAR + line * LINE_HEIGHT + LINE_HEIGHT * 0.75;
  const width = run.text.length * CELL_WIDTH;
  const color = run.color ?? FOREGROUND;
  const box = run.inverse
    ? `<rect x="${x.toFixed(1)}" y="${(y - LINE_HEIGHT * 0.75).toFixed(1)}" width="${width.toFixed(1)}" height="${LINE_HEIGHT}" fill="${color}"/>`
    : "";
  // textLength prende o texto às colunas em qualquer fonte; sem isso, as tabelas desalinham.
  return `${box}<text x="${x.toFixed(1)}" y="${y}" fill="${run.inverse ? BACKGROUND : color}"${run.bold ? ' font-weight="700"' : ""} textLength="${width.toFixed(1)}" lengthAdjust="spacingAndGlyphs" xml:space="preserve">${escape(run.text)}</text>`;
}

/** Separa a linha em trechos de mesmo estilo, seguindo os códigos de cor ANSI. */
function parseRuns(line: string): Run[] {
  const runs: Run[] = [];
  let style: Style = { bold: false, inverse: false };
  let column = 0;
  for (const part of line.split(/(\x1b\[[0-9;]*m)/)) {
    const codes = /^\x1b\[([0-9;]*)m$/.exec(part);
    if (codes) {
      for (const code of codes[1]!.split(";")) style = applyCode(style, Number(code));
      continue;
    }
    const text = stripVTControlCharacters(part);
    if (text.trim() || (text && style.inverse)) runs.push({ ...style, column, text });
    column += text.length;
  }
  return runs;
}

function applyCode(style: Style, code: number): Style {
  if (code === 0) return { bold: false, inverse: false };
  if (code === 1) return { ...style, bold: true };
  if (code === 22) return { ...style, bold: false };
  if (code === 7) return { ...style, inverse: true };
  if (code === 27) return { ...style, inverse: false };
  if (code === 39) return { ...style, color: undefined };
  return COLORS[code] ? { ...style, color: COLORS[code] } : style;
}

function escape(text: string): string {
  return text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
}
