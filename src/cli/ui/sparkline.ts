const BARS = "▁▂▃▄▅▆▇█";

/** Desenha valores como barrinhas. O topo é `max`, ou o maior valor se ele for maior. */
export function sparkline(values: number[], width: number, max = 0): string {
  const recent = width > 0 ? values.slice(-width) : [];
  const top = Math.max(max, ...recent);
  if (!top) return BARS[0]!.repeat(recent.length);
  return recent.map((v) => BARS[Math.round((v / top) * (BARS.length - 1))]).join("");
}
