const UNITS: Record<string, number> = { K: 1024, M: 1024 ** 2, G: 1024 ** 3 };

/** Converte "300M" ou "1.5G" em bytes, no formato do pm2. Devolve `undefined` se for inválido. */
export function parseMemory(text: string): number | undefined {
  const match = /^(\d+(?:\.\d+)?)([KMG])B?$/i.exec(text.trim());
  const bytes = match ? Number(match[1]) * UNITS[match[2]!.toUpperCase()]! : 0;
  return bytes > 0 ? bytes : undefined;
}
