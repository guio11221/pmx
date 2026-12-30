import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { Grant } from "../../shared/access.ts";
import type { AccessInfo, InviteOffer, SessionInfo, UserInfo } from "../../shared/api.ts";
import { MIN_PASSWORD, passwordProblem } from "../../shared/password.ts";
import type { Database } from "../database.ts";
import type { User } from "../generated/client.ts";
import { HttpError } from "../http/HttpError.ts";
import type { Hub } from "../live/Hub.ts";
import { AttemptLimiter } from "../auth/AttemptLimiter.ts";
import { checkPassword, hashPassword, hashSecret, randomSecret } from "../auth/secrets.ts";
import { isDeviceKey, type PageKeys } from "../auth/PageKeys.ts";
import type { Sessions } from "../auth/Sessions.ts";
import { TwoFactor } from "../auth/TwoFactor.ts";

const password = { type: "string", minLength: MIN_PASSWORD, maxLength: 200 };
const typedPassword = { type: "string", maxLength: 200 };
const code = { type: "string", maxLength: 40 };
const deviceKey = { type: "string", maxLength: 400 };
const TOO_MANY = "Muitas tentativas. Espere 15 minutos.";
const email = { type: "string", maxLength: 200, pattern: "^\\s*[^\\s@]+@[^\\s@]+\\s*$" };
const body = (properties: Record<string, object>, optional: Record<string, object> = {}) => ({
  schema: { body: { type: "object", required: Object.keys(properties), additionalProperties: false, properties: { ...properties, ...optional } } },
});

interface Access {
  sessions: Sessions;
  keys: PageKeys;
  /** O navegador consegue criar a chave dele neste endereço, então ela é exigida. */
  needsDeviceKey: boolean;
}

export function authRoutes(app: FastifyInstance, db: Database, { sessions, keys, needsDeviceKey }: Access, hub: Hub): void {
  const limiter = new AttemptLimiter(10, 15 * 60 * 1000);
  // Para quem troca de endereço a cada tentativa. É mais folgado, para ninguém trancar a conta alheia com poucos erros.
  const accountLimiter = new AttemptLimiter(50, 15 * 60 * 1000);
  const twoFactor = new TwoFactor(db);
  // Comparar com um hash qualquer faz um email desconhecido demorar o mesmo que um certo.
  const decoy = hashPassword(randomSecret());

  app.get("/api/session", async (request): Promise<SessionInfo> => {
    const session = await sessions.find(request);
    // Só com o cookie, nem o nome da conta aparece.
    if (session) return { challenge: keys.challenge(session.id), setup: false };
    return { setup: (await db.user.count()) === 0 };
  });

  /** Uma tela abriu: ela prova que está no navegador que fez o login e recebe a chave dela. */
  app.post<{ Body: { challenge: string; signature?: string } }>(
    "/api/enter",
    body({ challenge: { type: "string", maxLength: 100 } }, { signature: { type: "string", maxLength: 200 } }),
    async (request): Promise<SessionInfo> => {
      const session = await sessions.find(request);
      const known = session && (session.deviceKey !== null || !needsDeviceKey);
      const key = known && keys.answer(session.id, session.deviceKey, request.body.challenge, request.body.signature);
      if (!session || !key) {
        if (session) request.log.warn({ ip: request.ip, user: session.user.id }, "acesso recusado: a tela não provou de qual navegador é");
        throw new HttpError(401, "Entre na sua conta.");
      }
      return { user: toInfo(session.user), key, setup: false };
    },
  );

  const checkDeviceKey = (deviceKey: string | undefined) => {
    if (deviceKey === undefined ? needsDeviceKey : !isDeviceKey(deviceKey)) throw new HttpError(400, "Este navegador não criou a chave de acesso. Recarregue a página ou atualize o navegador.");
  };
  const signIn = async (request: FastifyRequest, reply: FastifyReply, user: User, remember: boolean, deviceKey?: string): Promise<SessionInfo> => {
    const id = await sessions.open(request, reply, user.id, remember, deviceKey);
    return { user: toInfo(user), key: keys.open(id), setup: false };
  };

  app.get("/api/account", async (request): Promise<UserInfo> => toInfo(request.session!.user));

  /** Cria a primeira conta, e só ela. */
  app.post<{ Body: { name: string; email: string; password: string; deviceKey?: string } }>(
    "/api/setup",
    body({ name: { type: "string", minLength: 1, maxLength: 100, pattern: "\\S" }, email, password }, { deviceKey }),
    async (request, reply): Promise<SessionInfo> => {
      const { name, email, password, deviceKey } = request.body;
      checkDeviceKey(deviceKey);
      // Antes do hash, que é caro: sem isso, qualquer visitante ocuparia o servidor com ele.
      if (await db.user.count()) throw new HttpError(409, "A conta já foi criada. Entre com ela.");
      refuseWeak(password, name, email);
      const passwordHash = await hashPassword(password);
      const user = await db.$transaction(async (tx) => {
        // A trava impede que dois pedidos ao mesmo tempo criem duas primeiras contas.
        await tx.$executeRaw`LOCK TABLE "User" IN EXCLUSIVE MODE`;
        if (await tx.user.count()) throw new HttpError(409, "A conta já foi criada. Entre com ela.");
        return tx.user.create({ data: { name: name.trim(), email: normalize(email), passwordHash } });
      });
      return signIn(request, reply, user, false, deviceKey);
    },
  );

  /** O convite do link, se ainda vale. */
  const inviteOf = async (request: FastifyRequest, token: string) => {
    const from = `invite ${request.ip}`;
    if (limiter.isBlocked(from)) throw new HttpError(429, TOO_MANY);
    const invite = await db.invite.findUnique({ where: { tokenHash: hashSecret(token) }, include: { owner: true } });
    if (invite && invite.expiresAt > new Date()) return invite;
    limiter.count(from);
    throw new HttpError(404, "Este convite não vale mais. Peça outro a quem convidou você.");
  };

  app.post<{ Body: { token: string } }>("/api/invite", body({ token: typedPassword }), async (request): Promise<InviteOffer> => {
    const { email, owner } = await inviteOf(request, request.body.token);
    return { email, by: owner.name };
  });

  /** A pessoa convidada cria a conta dela. O email e as permissões são os do convite. */
  app.post<{ Body: { token: string; name: string; password: string; deviceKey?: string } }>(
    "/api/invite/accept",
    body({ token: typedPassword, name: { type: "string", minLength: 1, maxLength: 100, pattern: "\\S" }, password }, { deviceKey }),
    async (request, reply): Promise<SessionInfo> => {
      const { token, name, password, deviceKey } = request.body;
      checkDeviceKey(deviceKey);
      const { id, email, ownerId } = await inviteOf(request, token);
      refuseWeak(password, name, email);
      const passwordHash = await hashPassword(password);
      const user = await db.$transaction(async (tx) => {
        // Apagar primeiro: de dois pedidos ao mesmo tempo, só um acha o convite. O valor pode ter mudado enquanto isso, então vale o de agora.
        const [invite] = await tx.invite.findMany({ where: { id, tokenHash: hashSecret(token) } });
        const { count } = await tx.invite.deleteMany({ where: { id, tokenHash: hashSecret(token) } });
        if (!invite || !count) throw new HttpError(404, "Este convite não vale mais. Peça outro a quem convidou você.");
        if (await tx.user.count({ where: { email } })) throw new HttpError(409, "Já existe uma conta com este email.");
        // Um servidor removido depois do convite sai da lista: sem ele, a permissão valeria para todos.
        const known = new Set((await tx.machine.findMany({ where: { userId: ownerId }, select: { id: true } })).map((m) => m.id));
        const grants = (invite.grants as unknown as Grant[]).filter(({ machineId }) => machineId === undefined || known.has(machineId));
        return tx.user.create({ data: { name: name.trim(), email, passwordHash, ownerId, grants: { create: grants } } });
      });
      request.log.info({ user: user.id }, "convite aceito");
      return signIn(request, reply, user, false, deviceKey);
    },
  );

  app.post<{ Body: { email: string; password: string; remember?: boolean; code?: string; deviceKey?: string } }>(
    "/api/login",
    body({ email: typedPassword, password: typedPassword }, { remember: { type: "boolean" }, code, deviceKey }),
    async (request, reply): Promise<SessionInfo> => {
      checkDeviceKey(request.body.deviceKey);
      const email = normalize(request.body.email);
      if (limiter.isBlocked(request.ip) || accountLimiter.isBlocked(email)) throw new HttpError(429, TOO_MANY);
      limiter.count(request.ip);
      accountLimiter.count(email);
      const user = await db.user.findUnique({ where: { email } });
      const right = await checkPassword(request.body.password, user?.passwordHash ?? (await decoy));
      if (!user || !right) throw new HttpError(401, "Email ou senha incorretos.");
      if (user.twoFactorSecret) {
        // A contagem continua: quem descobriu a senha não ganha tentativas de sobra para o código.
        if (!request.body.code) return { setup: false, needsCode: true };
        if (!(await twoFactor.check(user, request.body.code))) throw new HttpError(401, "Código incorreto ou já usado. Espere o próximo e tente de novo.");
      }
      limiter.clear(request.ip);
      accountLimiter.clear(email);
      return signIn(request, reply, user, request.body.remember ?? false, request.body.deviceKey);
    },
  );

  app.post("/api/logout", async (request, reply) => {
    const session = await sessions.find(request);
    if (session) {
      await sessions.close(reply, session.id);
      await hub.recheckSessions();
    }
    return {};
  });

  /** Mudar a proteção da conta pede a senha de novo: um navegador esquecido aberto não basta. */
  const confirmPassword = async (user: User, typed: string) => {
    if (limiter.isBlocked(user.id)) throw new HttpError(429, TOO_MANY);
    limiter.count(user.id);
    if (!(await checkPassword(typed, user.passwordHash))) throw new HttpError(400, "A senha atual está incorreta.");
  };

  app.get("/api/sessions", async (request): Promise<AccessInfo[]> => {
    const { id, user } = request.session!;
    return (await sessions.list(user.id)).map((s) => ({
      id: s.tokenHash, current: s.tokenHash === id, ip: s.ip ?? undefined, userAgent: s.userAgent ?? undefined, createdAt: s.createdAt.getTime(), lastSeenAt: s.lastSeenAt.getTime(),
    }));
  });

  app.delete<{ Params: { id: string } }>("/api/sessions/:id", async (request) => {
    await sessions.closeOne(request.session!.user.id, request.params.id);
    await hub.recheckSessions();
    return {};
  });

  /** Sai de todos os outros navegadores. */
  app.delete("/api/sessions", async (request) => {
    await sessions.closeOthers(request.session!.user.id, request.session!.id);
    await hub.recheckSessions();
    return {};
  });

  app.post<{ Body: { password: string } }>("/api/two-factor/start", body({ password: typedPassword }), async (request): Promise<{ secret: string }> => {
    const { user } = request.session!;
    await confirmPassword(user, request.body.password);
    limiter.clear(user.id);
    if (user.twoFactorSecret) throw new HttpError(409, "A verificação em duas etapas já está ligada.");
    return { secret: twoFactor.start(user.id) };
  });

  app.post<{ Body: { code: string } }>("/api/two-factor/confirm", body({ code }), async (request): Promise<{ recovery: string[] }> => {
    const { id, user } = request.session!;
    const recovery = await twoFactor.confirm(user.id, request.body.code);
    if (!recovery) throw new HttpError(400, "Código incorreto. Confira a hora do celular e use o código que está na tela.");
    await sessions.closeOthers(user.id, id);
    await hub.recheckSessions();
    return { recovery };
  });

  app.post<{ Body: { password: string; code: string } }>("/api/two-factor/remove", body({ password: typedPassword, code }), async (request) => {
    const { user } = request.session!;
    await confirmPassword(user, request.body.password);
    if (!(await twoFactor.check(user, request.body.code))) throw new HttpError(400, "Código incorreto ou já usado. Espere o próximo e tente de novo.");
    limiter.clear(user.id);
    await twoFactor.remove(user.id);
    return {};
  });

  /** Um terminal dá acesso ao servidor inteiro, então ter a página aberta não basta. */
  app.post<{ Body: { password: string; code?: string } }>("/api/terminal/unlock", body({ password: typedPassword }, { code }), async (request) => {
    const { id, user } = request.session!;
    await confirmPassword(user, request.body.password);
    if (user.twoFactorSecret && !(await twoFactor.check(user, request.body.code ?? ""))) throw new HttpError(400, "Código incorreto ou já usado. Espere o próximo e tente de novo.");
    limiter.clear(user.id);
    hub.terminals.unlock(id);
    return {};
  });

  app.post<{ Body: { current: string; next: string } }>(
    "/api/password",
    body({ current: typedPassword, next: password }),
    async (request) => {
      const { id, user } = request.session!;
      refuseWeak(request.body.next, user.name, user.email);
      await confirmPassword(user, request.body.current);
      limiter.clear(user.id);
      await db.user.update({ where: { id: user.id }, data: { passwordHash: await hashPassword(request.body.next) } });
      await sessions.closeOthers(user.id, id);
      await hub.recheckSessions();
      return {};
    },
  );
}

function normalize(email: string): string {
  return email.trim().toLowerCase();
}

function refuseWeak(password: string, ...known: string[]): void {
  const problem = passwordProblem(password, known);
  if (problem) throw new HttpError(400, problem);
}

export function toInfo({ name, email, twoFactorSecret, ownerId }: User): UserInfo {
  return { name, email, twoFactor: twoFactorSecret !== null, owner: ownerId === null };
}
