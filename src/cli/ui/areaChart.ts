const BARS = " ▁▂▃▄▅▆▇█";
const STEPS = BARS.length - 1;

/**
 * Gráfico de área com várias linhas de altura, da de cima para a de baixo.
 * A largura representa `slots` medições: enquanto não há todas, o começo fica vazio.
 */
export function areaChart(values: number[], slots: number, width: number, height: number, max: number): string[] {
  const columns = resample(values, slots, width);
  const top = Math.max(max, ...values);
  return Array.from({ length: height }, (_, row) => {
    const below = (height - 1 - row) * STEPS;
    return columns
      .map((value) => {
        if (value === undefined) return " ";
        // Um valor zero ainda aparece como um traço, para não parecer falta de medição.
        const level = Math.max(1, Math.round((top ? value / top : 0) * height * STEPS));
        return BARS[Math.max(0, Math.min(STEPS, level - below))];
      })
      .join("");
  });
}

/** Ajusta as medições à largura. Ao juntar várias em uma coluna, fica a maior, para um pico não sumir. */
function resample(values: number[], slots: number, width: number): Array<number | undefined> {
  const recent = values.slice(-slots);
  const missing = slots - recent.length;
  return Array.from({ length: Math.max(0, width) }, (_, column) => {
    const from = Math.floor((column * slots) / width);
    const to = Math.max(from + 1, Math.floor(((column + 1) * slots) / width));
    const bucket = recent.slice(Math.max(0, from - missing), Math.max(0, to - missing));
    return bucket.length ? Math.max(...bucket) : undefined;
  });
}
