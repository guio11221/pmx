import type { FastifyReply, FastifyRequest } from "fastify";
import type { Database } from "../database.ts";
import type { User } from "../generated/client.ts";
import { hashSecret, randomSecret } from "./secrets.ts";

const COOKIE = "pmx_session";
const DURATION_MS = 30 * 24 * 60 * 60 * 1000;

export interface OpenSession {
  id: string;
  user: User;
}

/** Quem está logado. O navegador guarda um valor aleatório, e o banco, só o hash dele. */
export class Sessions {
  private readonly db: Database;
  private readonly secure: boolean;

  constructor(db: Database, secure: boolean) {
    this.db = db;
    this.secure = secure;
  }

  async open(reply: FastifyReply, userId: string): Promise<void> {
    const secret = randomSecret();
    const expiresAt = new Date(Date.now() + DURATION_MS);
    await this.db.session.deleteMany({ where: { expiresAt: { lt: new Date() } } });
    await this.db.session.create({ data: { tokenHash: hashSecret(secret), userId, expiresAt } });
    reply.setCookie(COOKIE, secret, { path: "/", httpOnly: true, sameSite: "strict", secure: this.secure, expires: expiresAt });
  }

  async find(request: FastifyRequest): Promise<OpenSession | undefined> {
    const secret = request.cookies[COOKIE];
    return secret ? this.get(hashSecret(secret)) : undefined;
  }

  async get(id: string): Promise<OpenSession | undefined> {
    const session = await this.db.session.findUnique({ where: { tokenHash: id }, include: { user: true } });
    return session && session.expiresAt > new Date() ? { id, user: session.user } : undefined;
  }

  async close(reply: FastifyReply, id: string): Promise<void> {
    await this.db.session.deleteMany({ where: { tokenHash: id } });
    reply.clearCookie(COOKIE, { path: "/" });
  }

  /** Ao trocar a senha, quem entrou com a antiga precisa sair. */
  async closeOthers(userId: string, keep: string): Promise<void> {
    await this.db.session.deleteMany({ where: { userId, tokenHash: { not: keep } } });
  }
}
