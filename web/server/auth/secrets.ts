import { createHash, randomBytes, scrypt, timingSafeEqual, type ScryptOptions } from "node:crypto";

const KEY_BYTES = 32;
/** O recomendado pela OWASP para o scrypt: cerca de 128 MB por tentativa. */
const COST: ScryptOptions = { N: 2 ** 17, r: 8, p: 1, maxmem: 256 * 1024 * 1024 };

/** Um valor que ninguém adivinha, para cookies e tokens. */
export function randomSecret(): string {
  return randomBytes(32).toString("base64url");
}

/**
 * Para guardar cookies e tokens. Um hash rápido basta, porque eles são aleatórios e longos;
 * senhas são curtas e usam o hashPassword.
 */
export function hashSecret(secret: string): string {
  return createHash("sha256").update(secret).digest("hex");
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  return `${salt.toString("base64url")}.${(await derive(password, salt)).toString("base64url")}`;
}

export async function checkPassword(password: string, stored: string): Promise<boolean> {
  const [salt = "", hash = ""] = stored.split(".");
  const expected = Buffer.from(hash, "base64url");
  const actual = await derive(password, Buffer.from(salt, "base64url"));
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

/** Um por vez: cada cálculo usa muita memória, e vários logins juntos a esgotariam. */
let queue: Promise<unknown> = Promise.resolve();

function derive(password: string, salt: Buffer): Promise<Buffer> {
  const run = () =>
    new Promise<Buffer>((resolve, reject) => {
      scrypt(password.normalize("NFKC"), salt, KEY_BYTES, COST, (e, key) => (e ? reject(e) : resolve(key)));
    });
  const result = queue.then(run);
  queue = result.catch(() => {});
  return result;
}
