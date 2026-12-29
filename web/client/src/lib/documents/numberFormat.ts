/** Os formatos que o Excel cita só pelo número. */
const BUILT_IN: Record<number, string> = {
  1: "0", 2: "0.00", 3: "#,##0", 4: "#,##0.00", 9: "0%", 10: "0.00%", 11: "0.00E+00", 14: "dd/mm/yyyy", 15: "d-mmm-yy", 16: "d-mmm", 17: "mmm-yy", 18: "h:mm", 19: "h:mm:ss", 20: "h:mm", 21: "h:mm:ss", 22: "dd/mm/yyyy h:mm",
  37: "#,##0", 38: "#,##0", 39: "#,##0.00", 40: "#,##0.00", 45: "mm:ss", 46: "[h]:mm:ss", 47: "mm:ss", 49: "@",
};
const DAY_MS = 86_400_000;

/** Criar um formatador custa mais que usar mil vezes o mesmo, e uma planilha tem poucos formatos. */
const formatters = new Map<string, Intl.NumberFormat | Intl.DateTimeFormat>();
function reuse<T extends Intl.NumberFormat | Intl.DateTimeFormat>(key: string, create: () => T): T {
  if (!formatters.has(key)) formatters.set(key, create());
  return formatters.get(key) as T;
}
const numberWith = (useGrouping: boolean, min: number, max: number): Intl.NumberFormat =>
  reuse(`${useGrouping} ${min} ${max}`, () => new Intl.NumberFormat("pt-BR", { useGrouping, minimumFractionDigits: min, maximumFractionDigits: max }));

export const formatOf = (id: number, custom: ReadonlyMap<number, string>): string => custom.get(id) ?? BUILT_IN[id] ?? "";

/** Mostra um número como o Excel mostraria. O que não conhece aparece como número comum. */
export function formatNumber(value: number, format: string, from1904: boolean): string {
  const [positive = "", negative] = format.split(";");
  const section = value < 0 && negative ? negative : positive;
  // Sem o que é só enfeite: textos entre aspas, cores e o espaço de um caractere.
  const code = section.replace(/"[^"]*"|\\.|_.|\*./g, "").replace(/\[(?!h+\]|m+\]|s+\])[^\]]*\]/gi, "");
  if (/[dy]|h|m+:|:s|s{1,2}/i.test(code) && !/[#0]\.?0*%?$/.test(code.replace(/s\.0+/i, "s"))) return formatDate(value, code, from1904);
  if (!code || code === "@" || /general/i.test(code)) return general(value);
  if (/e[+-]/i.test(code)) return value.toExponential(decimalsOf(code)).replace(".", ",").toUpperCase();
  if (code.includes("%")) return `${fixed(value * 100, code)}%`;
  if (!/[#0]/.test(code)) return general(value);
  // O sinal some quando o formato dos negativos já diz isso de outro jeito, como com parênteses.
  const number = fixed(value < 0 && negative ? -value : value, code);
  const currency = /R\$|US\$|[$€£]/.exec(section.replace(/\[\$([^\]-]*)[^\]]*\]/g, "$1"))?.[0];
  const signed = value < 0 && negative && section.includes("(") ? `(${number})` : value < 0 && negative ? `-${number}` : number;
  return currency ? `${currency} ${signed}` : signed;
}

const decimalsOf = (code: string): number => Math.min(20, /\.([0#?]+)/.exec(code)?.[1]?.length ?? 0);
const general = (value: number): string => (Math.abs(value) >= 1e15 || (value !== 0 && Math.abs(value) < 1e-9) ? value.toExponential(5).replace(".", ",") : numberWith(false, 0, 10).format(value));
const fixed = (value: number, code: string): string => numberWith(code.includes(","), Math.min(20, /\.(0*)/.exec(code)?.[1]?.length ?? 0), decimalsOf(code)).format(value);

/** O Excel conta os dias desde 1900, e a hora é a fração do dia. */
function formatDate(value: number, code: string, from1904: boolean): string {
  if (/\[h+\]/i.test(code)) {
    const minutes = Math.round(value * 24 * 60);
    return `${Math.floor(minutes / 60)}:${String(Math.abs(minutes % 60)).padStart(2, "0")}`;
  }
  // Ele acha que 1900 teve 29 de fevereiro, então antes de março daquele ano há um dia a menos.
  const days = from1904 ? value + 1462 : value < 60 ? value + 1 : value;
  const date = new Date(Math.round((days - 25569) * DAY_MS / 1000) * 1000);
  if (Number.isNaN(date.getTime()) || value < 0) return general(value);
  const hasDay = /d/i.test(code);
  const hasYear = /y/i.test(code);
  const hasTime = /h|:s|m+:/i.test(code);
  const seconds = /s/i.test(code);
  const formatter = reuse(`${hasDay} ${hasYear} ${hasTime} ${seconds}`, () => {
    const day: Intl.DateTimeFormatOptions = { day: hasDay ? "2-digit" : undefined, month: hasDay || hasYear ? "2-digit" : undefined, year: hasYear ? "numeric" : undefined };
    const time: Intl.DateTimeFormatOptions = hasTime ? { hour: "2-digit", minute: "2-digit", second: seconds ? "2-digit" : undefined } : {};
    return new Intl.DateTimeFormat("pt-BR", { timeZone: "UTC", ...day, ...time });
  });
  return formatter.format(date).replace(", ", " ");
}
