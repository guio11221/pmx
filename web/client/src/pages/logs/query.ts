import type { Level } from "./parseLine.ts";
import type { LogRecord } from "./records.ts";

/** O que a busca do log entende além de palavras. */
interface Term {
  not: boolean;
  /** O que destacar no texto. Um filtro como "status:500" não destaca nada. */
  mark?: string | RegExp;
  test: (record: LogRecord, text: () => string) => boolean;
}

const TOKEN = /(-?)(?:(\p{L}+):)?(?:"([^"]+)"?|([^\s"]\S*))/giu;
const LEVELS: Record<string, Level> = { erro: "error", erros: "error", error: "error", aviso: "warn", avisos: "warn", warn: "warn", info: "info", detalhe: "debug", debug: "debug" };
const plain = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/** ">500", ">=500", "<2s" ou "500". */
function comparison(text: string): ((value: number) => boolean) | undefined {
  const [, sign, digits, unit] = /^(>=|<=|>|<)?(\d+(?:[.,]\d+)?)(ms|s)?$/.exec(text) ?? [];
  if (digits === undefined) return undefined;
  const limit = Number(digits.replace(",", ".")) * (unit === "s" ? 1000 : 1);
  switch (sign) {
    case ">": return (v) => v > limit;
    case ">=": return (v) => v >= limit;
    case "<": return (v) => v < limit;
    case "<=": return (v) => v <= limit;
    default: return (v) => v === limit;
  }
}

/** Ausente se não é um filtro conhecido: aí é texto comum, como "http://loja" ou "id:42". */
function filterOf(name: string, value: string): Omit<Term, "not"> | undefined {
  switch (plain(name)) {
    case "nivel": {
      const level = LEVELS[plain(value)];
      return level && { test: (r) => r.level === level };
    }
    case "app": return { test: (r) => plain(r.key).includes(plain(value)) };
    case "status": {
      const family = /^([1-5])xx$/i.exec(value)?.[1];
      const matches = family ? (v: number) => Math.floor(v / 100) === Number(family) : comparison(value);
      return matches && { test: (r) => r.http?.status !== undefined && matches(r.http.status) };
    }
    case "tempo": {
      const matches = comparison(value);
      return matches && { test: (r) => r.http?.ms !== undefined && matches(r.http.ms) };
    }
    case "re":
      try {
        const pattern = new RegExp(value, "i");
        return { mark: pattern, test: (r) => pattern.test(r.raw) };
      } catch {
        return undefined; // Ainda está sendo digitada.
      }
    default: return undefined;
  }
}

function read(query: string): Term[] {
  return [...query.matchAll(TOKEN)].map(([, minus, name, quoted, bare]) => {
    const value = quoted ?? bare!;
    const filter = name === undefined ? undefined : filterOf(name, value);
    const text = name === undefined ? value : `${name}:${value}`;
    const wanted = plain(text);
    return { not: minus === "-", ...(filter ?? { mark: text, test: (_: LogRecord, all: () => string) => all().includes(wanted) }) };
  });
}

/** O que destacar no texto: tudo o que foi buscado, menos o que foi excluído. */
export const termsOf = (query: string): Array<string | RegExp> => read(query).flatMap((t) => (t.not || t.mark === undefined ? [] : [t.mark]));

const texts = new WeakMap<LogRecord, { raw: string; text: string }>();
/** Tirar os acentos de milhares de linhas a cada letra digitada atrasaria a busca. */
function textOf(record: LogRecord): string {
  const known = texts.get(record);
  if (known?.raw === record.raw) return known.text;
  const text = plain(`${record.raw} ${record.key}`);
  texts.set(record, { raw: record.raw, text });
  return text;
}

/** Tudo precisa valer. Com um "-" na frente, não pode. Aspas juntam palavras. */
export function matcher(query: string): (record: LogRecord) => boolean {
  const terms = read(query);
  if (!terms.length) return () => true;
  return (record) => terms.every((t) => t.test(record, () => textOf(record)) !== t.not);
}
