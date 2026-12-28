import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

/** Os códigos de 6 dígitos dos aplicativos de autenticação (RFC 6238). */

const STEP_MS = 30_000;
const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

/** Em base32, como os aplicativos esperam. São 160 bits, o recomendado para o SHA-1. */
export function newTotpSecret(): string {
  return randomBase32(32);
}

/** Cada letra vale 5 bits. */
export function randomBase32(length: number): string {
  return [...randomBytes(length)].map((byte) => ALPHABET[byte % 32]).join("");
}

export function stepAt(ms: number): number {
  return Math.floor(ms / STEP_MS);
}

export function totpCode(secret: string, step: number): string {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const mac = createHmac("sha1", decode(secret)).update(counter).digest();
  const at = mac[19]! & 15;
  return String((mac.readUInt32BE(at) & 0x7fffffff) % 1_000_000).padStart(6, "0");
}

/** O período do código, ou nada se ele estiver errado. Aceita um a mais e um a menos, para relógios um pouco fora da hora. */
export function matchTotp(secret: string, code: string, now = Date.now()): number | undefined {
  const step = stepAt(now);
  return [step, step - 1, step + 1].find((s) => timingSafeEqual(Buffer.from(totpCode(secret, s)), Buffer.from(code)));
}

function decode(secret: string): Buffer {
  const bits = [...secret].map((letter) => ALPHABET.indexOf(letter).toString(2).padStart(5, "0")).join("");
  return Buffer.from((bits.match(/.{8}/g) ?? []).map((byte) => parseInt(byte, 2)));
}
