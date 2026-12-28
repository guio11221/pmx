import { stripVTControlCharacters } from "node:util";

const SEGMENTER = new Intl.Segmenter();
/** Emojis e letras do leste asiático ocupam duas colunas no terminal. */
const WIDE = /\p{Emoji_Presentation}|\uFE0F|[\u1100-\u115F\u2E80-\uA4CF\uAC00-\uD7A3\uF900-\uFAFF\uFE30-\uFE6F\uFF01-\uFF60\uFFE0-\uFFE6]/u;
const ZERO_WIDTH = /^[\p{Mn}\p{Me}\p{Cf}]+$/u;
const ASCII = /^[\x20-\x7e]*$/;

/** Quantas colunas o texto ocupa na tela. As cores não contam. */
export function textWidth(text: string): number {
  const visible = stripVTControlCharacters(text);
  if (ASCII.test(visible)) return visible.length;
  let width = 0;
  for (const { segment } of SEGMENTER.segment(visible)) width += charWidth(segment);
  return width;
}

/** Deixa o texto com exatamente `width` colunas, cortando ou completando. Mantém as cores. */
export function fit(text: string, width: number, align: "left" | "right" = "left"): string {
  if (width <= 0) return "";
  const space = width - textWidth(text);
  if (space < 0) return cut(text, width);
  return align === "right" ? " ".repeat(space) + text : text + " ".repeat(space);
}

/** Quebra um texto sem cores em pedaços de até `width` colunas. Juntos, eles são o texto original. */
export function wrap(text: string, width: number): string[] {
  const rows: string[] = [];
  let row = "";
  let used = 0;
  for (const { segment } of textWidth(text) > width ? SEGMENTER.segment(text) : [{ segment: text }]) {
    const size = textWidth(segment);
    if (row && used + size > width) {
      rows.push(row);
      row = "";
      used = 0;
    }
    row += segment;
    used += size;
  }
  return [...rows, row];
}

/** Um texto em cada ponta da linha. Se não couberem, o da direita some. */
export function spread(left: string, right: string, width: number): string {
  const space = width - textWidth(right);
  return space > textWidth(left) ? fit(left, space) + right : fit(left, width);
}

/** Tira cores e movimentos de cursor, que bagunçariam uma tela desenhada. */
export function plain(text: string): string {
  return stripVTControlCharacters(text).replaceAll("\t", "  ").replace(/\p{Cc}/gu, "");
}

function cut(text: string, width: number): string {
  let result = "";
  let used = 0;
  let full = false;
  for (const part of text.split(/(\x1b\[[0-9;]*m)/)) {
    // Os códigos de cor depois do corte continuam, para fechar os que foram abertos.
    if (part.startsWith("\x1b[")) {
      result += part;
      continue;
    }
    if (full) continue;
    for (const { segment } of SEGMENTER.segment(part)) {
      const size = charWidth(segment);
      if (used + size > width - 1) {
        result += "…" + " ".repeat(width - 1 - used);
        full = true;
        break;
      }
      result += segment;
      used += size;
    }
  }
  return result;
}

function charWidth(char: string): number {
  if (WIDE.test(char)) return 2;
  return ZERO_WIDTH.test(char) ? 0 : 1;
}
