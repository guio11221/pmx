import type { FastifyInstance } from "fastify";
import type { NewToken } from "../../shared/api.ts";
import { hashSecret, randomSecret } from "../auth/secrets.ts";
import { requireOwner } from "../auth/Viewer.ts";
import type { Database } from "../database.ts";
import { HttpError } from "../http/HttpError.ts";
import type { Hub, Stores } from "../live/Hub.ts";

const params = { type: "object", properties: { id: { type: "string", format: "uuid" } } };

export function machineRoutes(app: FastifyInstance, db: Database, hub: Hub, { recorder, uptime, limits, notifier }: Omit<Stores, "issues" | "releases">, publicUrl: string): void {
  const newToken = (): { token: string; tokenHash: string } => {
    const token = `pmx_${randomSecret()}`;
    return { token, tokenHash: hashSecret(token) };
  };
  const answer = (id: string, token: string): NewToken => ({ id, token, command: `pmx link ${publicUrl} ${token}` });

  app.post<{ Body: { name: string } }>(
    "/api/machines",
    { schema: { body: { type: "object", required: ["name"], additionalProperties: false, properties: { name: { type: "string", maxLength: 100, pattern: "\\S" } } } } },
    async (request): Promise<NewToken> => {
      const { token, tokenHash } = newToken();
      const userId = requireOwner(request);
      const machine = await db.machine.create({ data: { name: request.body.name.trim(), tokenHash, userId } });
      await hub.refreshPages(userId);
      return answer(machine.id, token);
    },
  );

  /** Troca o token. O antigo para de valer na hora. */
  app.post<{ Params: { id: string } }>("/api/machines/:id/token", { schema: { params } }, async (request): Promise<NewToken> => {
    const { token, tokenHash } = newToken();
    const { id } = request.params;
    const { count } = await db.machine.updateMany({ where: { id, userId: requireOwner(request) }, data: { tokenHash } });
    if (!count) throw new HttpError(404, "Máquina não encontrada.");
    hub.disconnectMachine(id);
    return answer(id, token);
  });

  /** Remove a máquina e o histórico dela. Os apps continuam rodando lá. */
  app.delete<{ Params: { id: string } }>("/api/machines/:id", { schema: { params } }, async (request) => {
    const { id } = request.params;
    const userId = requireOwner(request);
    const { count } = await db.machine.deleteMany({ where: { id, userId } });
    if (!count) throw new HttpError(404, "Máquina não encontrada.");
    hub.disconnectMachine(id);
    recorder.forget(id);
    uptime.forget(id);
    limits.forget(id);
    limits.rulesChanged(userId);
    notifier.forget(id);
    await hub.refreshPages(userId);
    hub.issuesChanged(userId);
    return {};
  });
}
