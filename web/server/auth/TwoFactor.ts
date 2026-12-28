import type { Database } from "../database.ts";
import type { User } from "../generated/client.ts";
import { hashSecret } from "./secrets.ts";
import { matchTotp, newTotpSecret, randomBase32 } from "./totp.ts";

const SETUP_MS = 15 * 60 * 1000;
const RECOVERY_CODES = 8;

/** A segunda etapa do login: um código do celular ou, sem ele, um de recuperação. */
export class TwoFactor {
  private readonly db: Database;
  /** Chaves mostradas e ainda não confirmadas. Só valem depois do primeiro código certo. */
  private readonly pending = new Map<string, { secret: string; until: number }>();

  constructor(db: Database) {
    this.db = db;
  }

  start(userId: string): string {
    const secret = newTotpSecret();
    this.pending.set(userId, { secret, until: Date.now() + SETUP_MS });
    return secret;
  }

  /** Liga e devolve os códigos de recuperação, que só aparecem aqui. Nada, se o código estiver errado. */
  async confirm(userId: string, code: string): Promise<string[] | undefined> {
    const entry = this.pending.get(userId);
    if (!entry || entry.until < Date.now()) return undefined;
    const step = /^\d{6}$/.test(clean(code)) ? matchTotp(entry.secret, clean(code)) : undefined;
    if (step === undefined) return undefined;
    this.pending.delete(userId);
    const codes = Array.from({ length: RECOVERY_CODES }, () => randomBase32(10));
    await this.db.user.update({ where: { id: userId }, data: { twoFactorSecret: entry.secret, twoFactorStep: step, recoveryHashes: codes.map(hashSecret) } });
    return codes.map((c) => `${c.slice(0, 5)}-${c.slice(5)}`);
  }

  /** Cada código serve uma vez só, mesmo com dois pedidos juntos: é o banco que decide quem chegou primeiro. */
  async check(user: User, typed: string): Promise<boolean> {
    if (!user.twoFactorSecret) return false;
    const code = clean(typed);
    if (/^\d{6}$/.test(code)) {
      const step = matchTotp(user.twoFactorSecret, code);
      if (step === undefined) return false;
      const { count } = await this.db.user.updateMany({ where: { id: user.id, twoFactorStep: { lt: step } }, data: { twoFactorStep: step } });
      return count === 1;
    }
    const hash = hashSecret(code);
    const used = await this.db.$executeRaw`UPDATE "User" SET "recoveryHashes" = array_remove("recoveryHashes", ${hash}) WHERE "id" = ${user.id}::uuid AND ${hash} = ANY("recoveryHashes")`;
    return used === 1;
  }

  async remove(userId: string): Promise<void> {
    await this.db.user.update({ where: { id: userId }, data: { twoFactorSecret: null, twoFactorStep: 0, recoveryHashes: [] } });
  }
}

function clean(code: string): string {
  return code.replace(/[\s-]/g, "").toUpperCase();
}
