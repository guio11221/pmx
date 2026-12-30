import type { FastifyInstance } from "fastify";
import type { LinkEditor } from "../../../src/shared/link.ts";
import { TERMINAL_LOCKED } from "../../shared/api.ts";
import { ideLink, type IdeAccess, type IdePlace } from "../../shared/ide.ts";
import { AttemptLimiter } from "../auth/AttemptLimiter.ts";
import { IdeCodes } from "../auth/IdeCodes.ts";
import { isDeviceKey, type PageKeys } from "../auth/PageKeys.ts";
import type { Sessions } from "../auth/Sessions.ts";
import { can, NOT_ALLOWED } from "../auth/Viewer.ts";
import type { Database } from "../database.ts";
import { HttpError } from "../http/HttpError.ts";
import type { Hub } from "../live/Hub.ts";
import { toInfo } from "./auth.ts";

const OLD_LINK = "Este link já foi usado ou venceu. Clique de novo em Abrir na IDE, no painel.";
const text = (maxLength: number) => ({ type: "string", minLength: 1, maxLength });
const object = (properties: Record<string, object>, optional: Record<string, object> = {}) => ({ type: "object", required: Object.keys(properties), additionalProperties: false, properties: { ...properties, ...optional } });
const body = (...fields: Parameters<typeof object>) => ({ schema: { body: object(...fields) } });
const position = { type: "integer", minimum: 1, maximum: 10_000_000 };
const PLACE = object({ path: text(4000), line: position, key: text(400) }, { column: position });

/** O link que abre um projeto na IDE instalada, e a troca dele por um acesso só dela. */
export function ideRoutes(app: FastifyInstance, db: Database, { sessions, keys }: { sessions: Sessions; keys: PageKeys }, hub: Hub, publicUrl: string): void {
  const codes = new IdeCodes();
  const limiter = new AttemptLimiter(20, 15 * 60 * 1000);

  app.post<{ Body: { machineId: string; folder: string; place?: IdePlace } }>(
    "/api/ide/link",
    body({ machineId: { type: "string", format: "uuid" }, folder: text(4000) }, { place: PLACE }),
    async (request): Promise<{ link: string }> => {
      const { id, viewer } = request.session!;
      const { machineId, folder, place } = request.body;
      const machine = await db.machine.findFirst({ where: { id: machineId, userId: viewer.accountId } });
      if (!machine || !can(viewer, "full", machineId)) throw new HttpError(403, NOT_ALLOWED);
      // A IDE abre com os arquivos liberados, então a senha é confirmada aqui, antes de existir um link.
      if (!hub.terminals.useSession(id)) throw new HttpError(403, TERMINAL_LOCKED);
      return { link: ideLink(new URL(publicUrl).origin, codes.create({ sessionId: id, machineId, folder, place })) };
    },
  );

  /** Sem login: quem prova quem é a pessoa é o código. */
  app.post<{ Body: { code: string; deviceKey: string } }>("/api/ide/enter", body({ code: text(200), deviceKey: text(400) }), async (request, reply): Promise<IdeAccess> => {
    if (limiter.isBlocked(request.ip)) throw new HttpError(429, "Muitas tentativas. Espere 15 minutos.");
    const { code, deviceKey } = request.body;
    if (!isDeviceKey(deviceKey)) throw new HttpError(400, "A IDE não criou a chave de acesso.");
    const target = codes.take(code);
    const opener = target && (await sessions.get(target.sessionId));
    const machine = target && (await db.machine.findUnique({ where: { id: target.machineId } }));
    if (!target || !opener || !machine || !can(opener.viewer, "full", target.machineId)) {
      limiter.count(request.ip);
      throw new HttpError(401, OLD_LINK);
    }
    const id = await sessions.open(request, reply, opener.user.id, false, deviceKey);
    hub.terminals.unlock(id);
    request.log.info({ user: opener.user.id, machineId: target.machineId }, "IDE conectada");
    return { user: toInfo(opener.user), key: keys.open(id), machineId: target.machineId, machineName: machine.name, folder: target.folder, place: target.place };
  });

  /** A IDE pergunta até o servidor dela estar pronto. */
  app.post<{ Body: { machineId: string } }>("/api/ide/server", body({ machineId: { type: "string", format: "uuid" } }), async ({ session, body: { machineId } }): Promise<LinkEditor> => {
    if (!can(session!.viewer, "full", machineId)) throw new HttpError(403, NOT_ALLOWED);
    if (!hub.terminals.useSession(session!.id)) throw new HttpError(403, TERMINAL_LOCKED);
    return hub.startEditor(session!, machineId);
  });

  app.get<{ Querystring: { machineId: string } }>(
    "/ide/tunnel",
    { websocket: true, schema: { querystring: { type: "object", required: ["machineId"], properties: { machineId: { type: "string", format: "uuid" } } } } },
    (socket, { session, query }) => hub.addTunnel(socket, session!, query.machineId),
  );
}
