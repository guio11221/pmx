import type { FastifyInstance } from "fastify";
import type { SessionInfo, UserInfo } from "../../shared/api.ts";
import type { Database } from "../database.ts";
import type { User } from "../generated/client.ts";
import { HttpError } from "../http/HttpError.ts";
import type { Hub } from "../live/Hub.ts";
import { AttemptLimiter } from "../auth/AttemptLimiter.ts";
import { checkPassword, hashPassword, randomSecret } from "../auth/secrets.ts";
import type { Sessions } from "../auth/Sessions.ts";

const password = { type: "string", minLength: 10, maxLength: 200 };
const email = { type: "string", maxLength: 200, pattern: "^\\s*[^\\s@]+@[^\\s@]+\\s*$" };
const body = (properties: Record<string, object>) => ({
  schema: { body: { type: "object", required: Object.keys(properties), additionalProperties: false, properties } },
});

export function authRoutes(app: FastifyInstance, db: Database, sessions: Sessions, hub: Hub): void {
  const limiter = new AttemptLimiter(10, 15 * 60 * 1000);
  // Comparar com um hash qualquer faz um email desconhecido demorar o mesmo que um certo.
  const decoy = hashPassword(randomSecret());

  app.get("/api/session", async (request): Promise<SessionInfo> => {
    const session = await sessions.find(request);
    if (session) return { user: toInfo(session.user), setup: false };
    return { setup: (await db.user.count()) === 0 };
  });

  /** Cria a primeira conta, e só ela. */
  app.post<{ Body: { name: string; email: string; password: string } }>(
    "/api/setup",
    body({ name: { type: "string", minLength: 1, maxLength: 100, pattern: "\\S" }, email, password }),
    async (request, reply): Promise<SessionInfo> => {
      const { name, email, password } = request.body;
      const passwordHash = await hashPassword(password);
      const user = await db.$transaction(async (tx) => {
        // A trava impede que dois pedidos ao mesmo tempo criem duas primeiras contas.
        await tx.$executeRaw`LOCK TABLE "User" IN EXCLUSIVE MODE`;
        if (await tx.user.count()) throw new HttpError(409, "A conta já foi criada. Entre com ela.");
        return tx.user.create({ data: { name: name.trim(), email: normalize(email), passwordHash } });
      });
      await sessions.open(reply, user.id);
      return { user: toInfo(user), setup: false };
    },
  );

  app.post<{ Body: { email: string; password: string } }>(
    "/api/login",
    body({ email: { type: "string", maxLength: 200 }, password: { type: "string", maxLength: 200 } }),
    async (request, reply): Promise<SessionInfo> => {
      if (limiter.isBlocked(request.ip)) throw new HttpError(429, "Muitas tentativas. Espere 15 minutos.");
      limiter.count(request.ip);
      const user = await db.user.findUnique({ where: { email: normalize(request.body.email) } });
      const right = await checkPassword(request.body.password, user?.passwordHash ?? (await decoy));
      if (!user || !right) throw new HttpError(401, "Email ou senha incorretos.");
      limiter.clear(request.ip);
      await sessions.open(reply, user.id);
      return { user: toInfo(user), setup: false };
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

  app.post<{ Body: { current: string; next: string } }>(
    "/api/password",
    body({ current: { type: "string", maxLength: 200 }, next: password }),
    async (request) => {
      const { id, user } = request.session!;
      if (limiter.isBlocked(user.id)) throw new HttpError(429, "Muitas tentativas. Espere 15 minutos.");
      limiter.count(user.id);
      if (!(await checkPassword(request.body.current, user.passwordHash))) throw new HttpError(400, "A senha atual está incorreta.");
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

function toInfo({ name, email }: User): UserInfo {
  return { name, email };
}
