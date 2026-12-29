import type { FastifyReply, FastifyRequest } from "fastify";
import type { Database } from "../database.ts";
import type { Session, User } from "../generated/client.ts";
import { hashSecret, randomSecret } from "./secrets.ts";
import { viewerOf, type Viewer } from "./Viewer.ts";

const COOKIE = "pmx_session";
const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
/** Com "Manter conectado". Mesmo assim, o acesso esquecido por uma semana termina. */
const LONG_MS = 30 * DAY_MS;
const IDLE_MS = 7 * DAY_MS;
const SHORT_MS = 12 * HOUR_MS;
/** De quanto em quanto tempo o último uso é gravado. */
const SEEN_EVERY_MS = 5 * 60 * 1000;

export interface OpenSession {
  id: string;
  user: User;
  /** O que esta pessoa pode. */
  viewer: Viewer;
  deviceKey: string | null;
}

/** Quem está logado. O navegador guarda um valor aleatório, e o banco, só o hash dele. */
export class Sessions {
  private readonly db: Database;
  private readonly secure: boolean;

  constructor(db: Database, secure: boolean) {
    this.db = db;
    this.secure = secure;
  }

  /** Devolve o id do login criado. */
  async open(request: FastifyRequest, reply: FastifyReply, userId: string, remember: boolean, deviceKey?: string): Promise<string> {
    const secret = randomSecret();
    const expiresAt = new Date(Date.now() + (remember ? LONG_MS : SHORT_MS));
    await this.db.session.deleteMany({ where: { OR: [{ expiresAt: { lt: new Date() } }, { lastSeenAt: { lt: idleLimit() } }] } });
    // Quem entra de novo no mesmo navegador não deixa o acesso anterior aberto.
    const previous = request.cookies[COOKIE];
    if (previous) await this.db.session.deleteMany({ where: { tokenHash: hashSecret(previous) } });
    await this.db.session.create({ data: { tokenHash: hashSecret(secret), userId, deviceKey, expiresAt, ip: request.ip, userAgent: request.headers["user-agent"]?.slice(0, 400) } });
    // Sem prazo no cookie, o navegador o esquece ao ser fechado.
    reply.setCookie(COOKIE, secret, { path: "/", httpOnly: true, sameSite: "strict", secure: this.secure, ...(remember && { expires: expiresAt }) });
    return hashSecret(secret);
  }

  async find(request: FastifyRequest): Promise<OpenSession | undefined> {
    const secret = request.cookies[COOKIE];
    return secret ? this.get(hashSecret(secret)) : undefined;
  }

  async get(id: string): Promise<OpenSession | undefined> {
    const session = await this.db.session.findUnique({ where: { tokenHash: id }, include: { user: { include: { grants: true } } } });
    if (!session || session.expiresAt <= new Date() || session.lastSeenAt < idleLimit()) return undefined;
    if (session.lastSeenAt.getTime() < Date.now() - SEEN_EVERY_MS) await this.db.session.updateMany({ where: { tokenHash: id }, data: { lastSeenAt: new Date() } });
    return { id, user: session.user, viewer: viewerOf(session.user), deviceKey: session.deviceKey };
  }

  /** Os acessos abertos, do usado há menos tempo ao mais antigo. */
  list(userId: string): Promise<Session[]> {
    return this.db.session.findMany({ where: { userId, expiresAt: { gt: new Date() }, lastSeenAt: { gt: idleLimit() } }, orderBy: { lastSeenAt: "desc" } });
  }

  async close(reply: FastifyReply, id: string): Promise<void> {
    await this.db.session.deleteMany({ where: { tokenHash: id } });
    reply.clearCookie(COOKIE, { path: "/" });
  }

  async closeOne(userId: string, id: string): Promise<void> {
    await this.db.session.deleteMany({ where: { userId, tokenHash: id } });
  }

  /** Ao trocar a senha ou ligar as duas etapas, quem entrou do jeito antigo precisa sair. */
  async closeOthers(userId: string, keep: string): Promise<void> {
    await this.db.session.deleteMany({ where: { userId, tokenHash: { not: keep } } });
  }
}

function idleLimit(): Date {
  return new Date(Date.now() - IDLE_MS);
}
