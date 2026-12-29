/** As linhas de um gráfico: em quais valores ficam, e até onde ele vai. */
export interface Scale {
  top: number;
  /** Do zero ao topo. */
  ticks: number[];
}

const MEGABYTE = 1024 ** 2;
const LINES = 4;

/** Valores redondos, como 0, 20, 40 e 60. Com `exact`, o topo é o próprio máximo, como a memória que o computador tem. */
export function scaleOf(max: number, exact = false): Scale {
  if (!(max > 0)) return { top: 1, ticks: [0] };
  let step = max / LINES;
  let lines = LINES;
  if (!exact) {
    // Um número deste tamanho só pode ser de bytes, que são redondos em MB.
    const unit = max >= MEGABYTE ? MEGABYTE : 1;
    const power = 10 ** Math.floor(Math.log10(step / unit));
    step = [1, 2, 5, 10].find((n) => n * power * unit >= step * 0.999)! * power * unit;
    lines = Math.ceil((max / step) * 0.999);
  }
  return { top: step * lines, ticks: Array.from({ length: lines + 1 }, (_, i) => step * i) };
}

const DAY_MS = 24 * 60 * 60_000;

/** A hora em um período curto, e o dia em um longo. */
export function tickTime(at: number, spanMs: number): string {
  return new Date(at).toLocaleString("pt-BR", spanMs <= DAY_MS * 1.5 ? { hour: "2-digit", minute: "2-digit" } : { day: "2-digit", month: "2-digit" });
}
