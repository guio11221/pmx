/** Desenha um QR Code: texto em bytes, correção de erros L, até a versão 10. Nenhum texto daqui passa disso. */

const ECC_LENGTH = [7, 10, 15, 20, 26, 18, 20, 24, 30, 18];
const BLOCKS = [1, 1, 1, 1, 1, 2, 2, 2, 2, 4];

/** As linhas do código, com `true` nos quadrados escuros. Nada, se o texto não couber. */
export function qrCode(text: string): boolean[][] | undefined {
  const bytes = [...new TextEncoder().encode(text)];
  const version = ECC_LENGTH.findIndex((_, i) => bytes.length + (i < 9 ? 2 : 3) <= dataLength(i + 1)) + 1;
  if (!version) return undefined;
  const size = version * 4 + 17;
  const dark = Array.from({ length: size }, () => Array<boolean>(size).fill(false));
  const fixed = Array.from({ length: size }, () => Array<boolean>(size).fill(false));
  const set = (x: number, y: number, value: boolean) => {
    dark[y]![x] = value;
    fixed[y]![x] = true;
  };

  // Linhas de sincronia, os três cantos e os quadradinhos de alinhamento.
  for (let i = 0; i < size; i++) {
    set(6, i, i % 2 === 0);
    set(i, 6, i % 2 === 0);
  }
  for (const [cx, cy] of [[3, 3], [size - 4, 3], [3, size - 4]] as const) {
    for (let y = -4; y <= 4; y++) for (let x = -4; x <= 4; x++) {
      const ring = Math.max(Math.abs(x), Math.abs(y));
      if (cx + x >= 0 && cx + x < size && cy + y >= 0 && cy + y < size) set(cx + x, cy + y, ring !== 2 && ring !== 4);
    }
  }
  const marks = version === 1 ? [] : version < 7 ? [6, size - 7] : [6, version * 2 + 8, size - 7];
  marks.forEach((cy, i) => marks.forEach((cx, j) => {
    if ((!i && !j) || (!i && j === marks.length - 1) || (i === marks.length - 1 && !j)) return;
    for (let y = -2; y <= 2; y++) for (let x = -2; x <= 2; x++) set(cx + x, cy + y, Math.max(Math.abs(x), Math.abs(y)) !== 1);
  }));

  // Correção L (01) com a máscara 0 (000).
  const format = ((0b01000 << 10) | remainder(0b01000, 10, 0x537)) ^ 0x5412;
  const bit = (value: number, i: number) => ((value >>> i) & 1) === 1;
  for (let i = 0; i < 15; i++) {
    set(8, i < 6 ? i : i < 8 ? i + 1 : size - 15 + i, bit(format, i));
    set(i < 8 ? size - 1 - i : i < 9 ? 7 : 14 - i, 8, bit(format, i));
  }
  set(8, size - 8, true);
  if (version >= 7) {
    const info = (version << 12) | remainder(version, 12, 0x1f25);
    for (let i = 0; i < 18; i++) {
      const [a, b] = [size - 11 + (i % 3), Math.floor(i / 3)];
      set(a, b, bit(info, i));
      set(b, a, bit(info, i));
    }
  }

  // Os dados sobem e descem em pares de colunas, da direita para a esquerda, com a máscara aplicada.
  const words = withCorrection(bytes, version);
  let at = 0;
  for (let right = size - 1; right > 0; right -= 2) {
    if (right === 6) right--;
    const up = ((right + 1) & 2) === 0;
    for (let i = 0; i < size; i++) for (const x of [right, right - 1]) {
      const y = up ? size - 1 - i : i;
      if (fixed[y]![x]) continue;
      dark[y]![x] = bit(words[at >> 3] ?? 0, 7 - (at & 7)) !== ((x + y) % 2 === 0);
      at++;
    }
  }
  return dark;
}

/** Quantos bytes cabem ao todo, com a correção. */
function totalLength(version: number): number {
  const marks = version === 1 ? 0 : version < 7 ? 2 : 3;
  const modules = (16 * version + 128) * version + 64 - (marks ? (25 * marks - 10) * marks - 55 : 0) - (version >= 7 ? 36 : 0);
  return Math.floor(modules / 8);
}

function dataLength(version: number): number {
  return totalLength(version) - ECC_LENGTH[version - 1]! * BLOCKS[version - 1]!;
}

function withCorrection(bytes: number[], version: number): number[] {
  const room = dataLength(version);
  const header = version < 10 ? [bytes.length] : [bytes.length >> 8, bytes.length & 255];
  // O modo (4 bits) desloca tudo em meio byte.
  const nibbles = [4, ...[...header, ...bytes].flatMap((b) => [b >> 4, b & 15]), 0];
  const data = Array.from({ length: nibbles.length / 2 }, (_, i) => (nibbles[i * 2]! << 4) | nibbles[i * 2 + 1]!);
  for (let pad = 0xec; data.length < room; pad ^= 0xec ^ 0x11) data.push(pad);

  const [blocks, ecc] = [BLOCKS[version - 1]!, ECC_LENGTH[version - 1]!];
  const [short, longer] = [Math.floor(room / blocks), room % blocks];
  let from = 0;
  const parts = Array.from({ length: blocks }, (_, i) => data.slice(from, (from += short + (i >= blocks - longer ? 1 : 0))));
  const corrections = parts.map((part) => reedSolomon(part, ecc));
  const weave = (lists: number[][], length: number) => Array.from({ length }, (_, i) => lists.flatMap((list) => list[i] ?? [])).flat();
  return [...weave(parts, short + 1), ...weave(corrections, ecc)];
}

function reedSolomon(data: number[], length: number): number[] {
  let divisor = [1];
  for (let i = 0, root = 1; i < length; i++, root = multiply(root, 2)) {
    divisor = [...divisor, 0].map((value, j) => value ^ (j ? multiply(divisor[j - 1]!, root) : 0));
  }
  const rest = Array<number>(length).fill(0);
  for (const byte of data) {
    const factor = byte ^ rest.shift()!;
    rest.push(0);
    for (let i = 0; i < length; i++) rest[i]! ^= multiply(divisor[i + 1]!, factor);
  }
  return rest;
}

/** Multiplicação em GF(2^8), módulo 0x11d. */
function multiply(a: number, b: number): number {
  let result = 0;
  for (let i = 7; i >= 0; i--) result = ((result << 1) ^ ((result >>> 7) * 0x11d)) ^ (((b >>> i) & 1) * a);
  return result;
}

function remainder(value: number, bits: number, generator: number): number {
  let rest = value;
  for (let i = 0; i < bits; i++) rest = (rest << 1) ^ ((rest >>> (bits - 1)) * generator);
  return rest;
}
