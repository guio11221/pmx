import { createPublicKey, verify } from "node:crypto";
import { hashSecret, randomSecret } from "./secrets.ts";

const CHALLENGE_MS = 60 * 1000;
/** Curto, porque a tela pede outra sozinha quando esta vence. */
const KEY_MS = 15 * 60 * 1000;
/** Por login. Passando disso, a mais antiga sai. */
const MAX_PER_SESSION = 50;

/**
 * As chaves das telas abertas. O cookie sozinho não abre a API: ao entrar, cada tela assina um desafio
 * com a chave privada do navegador, que não pode ser copiada dele, e recebe uma chave só dela.
 * Ficam na memória: se o painel reiniciar, as telas pedem outra.
 */
export class PageKeys {
  private readonly challenges = new Secrets(CHALLENGE_MS);
  private readonly keys = new Secrets(KEY_MS);

  challenge(sessionId: string): string {
    return this.challenges.create(sessionId);
  }

  /** Cada desafio vale uma vez, mesmo se a assinatura estiver errada. */
  answer(sessionId: string, deviceKey: string | null, challenge: string, signature = ""): string | undefined {
    if (!this.challenges.take(sessionId, challenge)) return undefined;
    // Sem https, o navegador não tem como criar a chave, e o login ficou sem ela.
    if (deviceKey !== null && !isSigned(deviceKey, challenge, signature)) return undefined;
    return this.open(sessionId);
  }

  open(sessionId: string): string {
    return this.keys.create(sessionId);
  }

  isValid(sessionId: string, key: string | undefined): boolean {
    return key !== undefined && this.keys.has(sessionId, key);
  }
}

/** A chave pública que o navegador manda ao entrar: P-256, em SPKI e base64. */
export function isDeviceKey(text: string): boolean {
  try {
    const key = readKey(text);
    return key.asymmetricKeyType === "ec" && key.asymmetricKeyDetails?.namedCurve === "prime256v1";
  } catch {
    return false;
  }
}

function isSigned(deviceKey: string, challenge: string, signature: string): boolean {
  return verify("sha256", Buffer.from(`pmx-enter:${challenge}`), { key: readKey(deviceKey), dsaEncoding: "ieee-p1363" }, Buffer.from(signature, "base64"));
}

function readKey(text: string) {
  return createPublicKey({ key: Buffer.from(text, "base64"), format: "der", type: "spki" });
}

/** Valores com prazo, cada um de um login. */
class Secrets {
  private readonly lifeMs: number;
  /** Do hash ao dono e ao prazo, do mais antigo ao mais novo. */
  private readonly all = new Map<string, { sessionId: string; until: number }>();

  constructor(lifeMs: number) {
    this.lifeMs = lifeMs;
  }

  create(sessionId: string): string {
    // Todos duram o mesmo, então os vencidos estão sempre no começo.
    for (const [hash, { until }] of this.all) {
      if (until > Date.now()) break;
      this.all.delete(hash);
    }
    const own = [...this.all].filter(([, entry]) => entry.sessionId === sessionId);
    if (own.length >= MAX_PER_SESSION) this.all.delete(own[0]![0]);
    const secret = randomSecret();
    this.all.set(hashSecret(secret), { sessionId, until: Date.now() + this.lifeMs });
    return secret;
  }

  has(sessionId: string, secret: string): boolean {
    const entry = this.all.get(hashSecret(secret));
    return entry?.sessionId === sessionId && entry.until > Date.now();
  }

  take(sessionId: string, secret: string): boolean {
    const valid = this.has(sessionId, secret);
    if (valid) this.all.delete(hashSecret(secret));
    return valid;
  }
}
