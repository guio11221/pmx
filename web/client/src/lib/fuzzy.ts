/** Onde as letras digitadas aparecem no caminho, e o quanto ele combina com elas. */
export interface Fit {
  score: number;
  at: number[];
}

const plain = (text: string): string => text.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");
const isStart = (path: string, i: number): boolean => i === 0 || /[/\\._\- ]/.test(path[i - 1]!) || (/[a-z\d]/.test(path[i - 1]!) && /[A-Z]/.test(path[i]!));

/** Como no VS Code: "apmod" acha src/app.module.ts. As letras precisam vir em ordem, e o nome do arquivo vale mais que as pastas. */
export function fuzzy(query: string, path: string): Fit | undefined {
  const wanted = plain(query).replace(/\s+/g, "").replaceAll("\\", "/");
  if (!wanted) return { score: 0, at: [] };
  const text = plain(path).replaceAll("\\", "/");
  // Uma letra que muda de tamanho sem o acento tiraria as posições do lugar.
  const name = text.length === path.length ? text.lastIndexOf("/") + 1 : 0;
  return fit(wanted, text, path, name, name) ?? fit(wanted, text, path, 0, name);
}

function fit(wanted: string, text: string, path: string, from: number, name: number): Fit | undefined {
  const whole = text.indexOf(wanted, from);
  if (whole >= 0) {
    const bonus = (whole === name ? 60 : isStart(path, whole) ? 30 : 0) + (whole >= name ? 100 : 0);
    return { score: 200 + bonus - path.length / 10, at: Array.from(wanted, (_, i) => whole + i) };
  }
  const at: number[] = [];
  let score = from === name ? 100 : 0;
  let next = from;
  for (const letter of wanted) {
    let found = text.indexOf(letter, next);
    if (found < 0) return undefined;
    // O começo de uma palavra diz mais que uma letra solta no meio, desde que o resto ainda caiba.
    for (let i = found; found !== next && i >= 0 && !isStart(path, found); i = text.indexOf(letter, i + 1)) {
      if (isStart(path, i) && rest(wanted.slice(at.length + 1), text, i + 1)) { found = i; break; }
    }
    score += (found === next && at.length ? 8 : 0) + (isStart(path, found) ? 6 : 0) - Math.min(4, found - next);
    at.push(found);
    next = found + 1;
  }
  return { score: score - path.length / 10, at };
}

function rest(letters: string, text: string, from: number): boolean {
  for (const letter of letters) {
    from = text.indexOf(letter, from) + 1;
    if (!from) return false;
  }
  return true;
}
