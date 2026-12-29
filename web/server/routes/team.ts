import type { FastifyInstance, FastifyRequest } from "fastify";
import { LEVELS, type Grant } from "../../shared/access.ts";
import { TERMINAL_LOCKED, type InviteInfo, type InviteLink, type TeamInfo } from "../../shared/api.ts";
import { hashSecret, randomSecret } from "../auth/secrets.ts";
import { requireOwner, toGrant } from "../auth/Viewer.ts";
import type { Database } from "../database.ts";
import { HttpError } from "../http/HttpError.ts";
import type { Hub } from "../live/Hub.ts";

/** Quem recebe o link abre logo. Um esquecido em uma conversa não pode valer para sempre. */
const INVITE_MS = 3 * 24 * 60 * 60 * 1000;
const MAX_GRANTS = 200;
const MAX_PEOPLE = 100;

const params = { type: "object", properties: { id: { type: "string", format: "uuid" } } };
const grants = {
  type: "array", minItems: 1, maxItems: MAX_GRANTS,
  items: {
    type: "object", required: ["level"], additionalProperties: false,
    properties: { machineId: { type: "string", format: "uuid" }, project: { type: "string", minLength: 1, maxLength: 200 }, level: { enum: LEVELS } },
  },
};

/** A equipe: quem mais entra no painel, e o que cada pessoa pode. Só para quem criou a conta. */
export function teamRoutes(app: FastifyInstance, db: Database, hub: Hub, publicUrl: string): void {
  /** Dar acesso a alguém pode entregar o servidor, então ter a página aberta não basta. */
  const confirmed = (request: FastifyRequest): string => {
    const ownerId = requireOwner(request);
    if (!hub.terminals.useSession(request.session!.id)) throw new HttpError(403, TERMINAL_LOCKED);
    return ownerId;
  };
  const check = async (ownerId: string, asked: Grant[]): Promise<Grant[]> => {
    const places = new Set<string>();
    for (const { machineId, project, level } of asked) {
      if (project !== undefined && machineId === undefined) throw new HttpError(400, "Escolha o servidor do projeto.");
      if (project !== undefined && level === "full") throw new HttpError(400, "Terminal, arquivos e bancos dão acesso ao servidor inteiro, e não a um projeto só.");
      if (project?.includes("/")) throw new HttpError(400, "Projeto inválido.");
      const place = JSON.stringify([machineId, project]);
      if (places.has(place)) throw new HttpError(400, "O mesmo lugar está na lista duas vezes.");
      places.add(place);
    }
    const machines = [...new Set(asked.flatMap(({ machineId }) => machineId ?? []))];
    if ((await db.machine.count({ where: { id: { in: machines }, userId: ownerId } })) !== machines.length) throw new HttpError(404, "Servidor não encontrado.");
    return asked;
  };

  app.get("/api/team", async (request): Promise<TeamInfo> => {
    const ownerId = requireOwner(request);
    const [people, invites] = await Promise.all([
      db.user.findMany({ where: { ownerId }, include: { grants: true, sessions: { orderBy: { lastSeenAt: "desc" }, take: 1 } }, orderBy: { createdAt: "asc" } }),
      db.invite.findMany({ where: { ownerId, expiresAt: { gt: new Date() } }, orderBy: { createdAt: "asc" } }),
    ]);
    return {
      members: people.map((p) => ({ id: p.id, name: p.name, email: p.email, twoFactor: p.twoFactorSecret !== null, createdAt: p.createdAt.getTime(), lastSeenAt: p.sessions[0]?.lastSeenAt.getTime(), grants: p.grants.map(toGrant) })),
      invites: invites.map((i): InviteInfo => ({ id: i.id, email: i.email, expiresAt: i.expiresAt.getTime(), grants: i.grants as unknown as Grant[] })),
    };
  });

  /** O link só aparece nesta resposta. Convidar o mesmo email de novo cancela o link de antes. */
  app.post<{ Body: { email: string; grants: Grant[] } }>(
    "/api/team/invites",
    { schema: { body: { type: "object", required: ["email", "grants"], additionalProperties: false, properties: { email: { type: "string", maxLength: 200, pattern: "^\\s*[^\\s@]+@[^\\s@]+\\s*$" }, grants } } } },
    async (request): Promise<InviteLink> => {
      const ownerId = confirmed(request);
      const email = request.body.email.trim().toLowerCase();
      const chosen = await check(ownerId, request.body.grants);
      if (await db.user.count({ where: { email } })) throw new HttpError(409, "Já existe uma conta com este email.");
      const [people, invites] = await Promise.all([db.user.count({ where: { ownerId } }), db.invite.count({ where: { ownerId, email: { not: email } } })]);
      if (people + invites >= MAX_PEOPLE) throw new HttpError(400, `A equipe pode ter até ${MAX_PEOPLE} pessoas.`);
      const token = randomSecret();
      const data = { tokenHash: hashSecret(token), grants: chosen as object[], expiresAt: new Date(Date.now() + INVITE_MS) };
      await db.invite.upsert({ where: { ownerId_email: { ownerId, email } }, create: { ownerId, email, ...data }, update: data });
      // Depois do "#", o navegador não manda a ninguém: o convite não fica no log de um proxy.
      return { url: `${publicUrl.replace(/\/$/, "")}/#/invite/${token}` };
    },
  );

  app.delete<{ Params: { id: string } }>("/api/team/invites/:id", { schema: { params } }, async (request) => {
    await db.invite.deleteMany({ where: { id: request.params.id, ownerId: requireOwner(request) } });
    return {};
  });

  /** Troca todas as permissões da pessoa. Vale na hora, também nas telas que ela já tem abertas. */
  app.put<{ Params: { id: string }; Body: { grants: Grant[] } }>(
    "/api/team/members/:id",
    { schema: { params, body: { type: "object", required: ["grants"], additionalProperties: false, properties: { grants } } } },
    async (request) => {
      const ownerId = confirmed(request);
      const { id } = request.params;
      const chosen = await check(ownerId, request.body.grants);
      if (!(await db.user.count({ where: { id, ownerId } }))) throw new HttpError(404, "Pessoa não encontrada.");
      // A primeira linha faz duas trocas ao mesmo tempo esperarem uma pela outra, em vez de somarem.
      await db.$transaction([db.$queryRaw`SELECT 1 FROM "User" WHERE "id" = ${id}::uuid FOR UPDATE`, db.grant.deleteMany({ where: { userId: id } }), db.grant.createMany({ data: chosen.map((grant) => ({ ...grant, userId: id })) })]);
      await hub.recheckSessions();
      return {};
    },
  );

  /** Remove a pessoa e a tira de todos os navegadores. O que ela fez continua no histórico. */
  app.delete<{ Params: { id: string } }>("/api/team/members/:id", { schema: { params } }, async (request) => {
    const { count } = await db.user.deleteMany({ where: { id: request.params.id, ownerId: requireOwner(request) } });
    if (!count) throw new HttpError(404, "Pessoa não encontrada.");
    await hub.recheckSessions();
    return {};
  });
}
