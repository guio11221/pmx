import type { FastifyInstance } from "fastify";
import type { AppEvent } from "../../src/shared/protocol.ts";
import type { History, HistoryRange, NewToken } from "../shared/api.ts";
import { hashSecret, randomSecret } from "./auth/secrets.ts";
import type { Database } from "./database.ts";
import { HttpError } from "./HttpError.ts";
import type { Hub } from "./live/Hub.ts";
import type { Notifier } from "./live/Notifier.ts";
import type { Recorder } from "./live/Recorder.ts";

const MINUTE = 60;
/** Período e tamanho de cada ponto, em segundos: nunca mais de 360 pontos no gráfico. */
const RANGES: Record<HistoryRange, { period: number; step: number }> = {
  "1h": { period: 60 * MINUTE, step: MINUTE },
  "24h": { period: 24 * 60 * MINUTE, step: 5 * MINUTE },
  "7d": { period: 7 * 24 * 60 * MINUTE, step: 30 * MINUTE },
  "30d": { period: 30 * 24 * 60 * MINUTE, step: 120 * MINUTE },
};
const MAX_EVENTS = 500;

const params = { type: "object", properties: { id: { type: "string", format: "uuid" } } };

export function machineRoutes(app: FastifyInstance, db: Database, hub: Hub, recorder: Recorder, notifier: Notifier, publicUrl: string): void {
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
      const userId = request.session!.user.id;
      const machine = await db.machine.create({ data: { name: request.body.name.trim(), tokenHash, userId } });
      await hub.refreshPages(userId);
      return answer(machine.id, token);
    },
  );

  /** Troca o token. O antigo para de valer na hora. */
  app.post<{ Params: { id: string } }>("/api/machines/:id/token", { schema: { params } }, async (request): Promise<NewToken> => {
    const { token, tokenHash } = newToken();
    const { id } = request.params;
    const { count } = await db.machine.updateMany({ where: { id, userId: request.session!.user.id }, data: { tokenHash } });
    if (!count) throw new HttpError(404, "Máquina não encontrada.");
    hub.disconnectMachine(id);
    return answer(id, token);
  });

  /** Remove a máquina e o histórico dela. Os apps continuam rodando lá. */
  app.delete<{ Params: { id: string } }>("/api/machines/:id", { schema: { params } }, async (request) => {
    const { id } = request.params;
    const userId = request.session!.user.id;
    const { count } = await db.machine.deleteMany({ where: { id, userId } });
    if (!count) throw new HttpError(404, "Máquina não encontrada.");
    hub.disconnectMachine(id);
    recorder.forget(id);
    notifier.forget(id);
    await hub.refreshPages(userId);
    hub.issuesChanged(userId);
    return {};
  });

  app.get<{ Params: { id: string }; Querystring: { key: string; range: HistoryRange } }>(
    "/api/machines/:id/history",
    { schema: { params, querystring: { type: "object", required: ["key", "range"], properties: { key: { type: "string", maxLength: 401 }, range: { enum: Object.keys(RANGES) } } } } },
    async (request): Promise<History> => {
      const { key, range } = request.query;
      const { period, step } = RANGES[range];
      const to = Date.now();
      const from = new Date(to - period * 1000);
      const result: History = { from: from.getTime(), to, stepMs: step * 1000, points: [], events: [] };
      const found = await db.app.findFirst({ where: { key, machineId: request.params.id, machine: { userId: request.session!.user.id } } });
      if (!found) return result;

      const [rows, events] = await Promise.all([
        db.$queryRaw<Array<{ at: Date; cpuAverage: number; cpuMax: number; memoryMax: bigint }>>`
          SELECT date_bin(make_interval(secs => ${step}::int), "at", 'epoch'::timestamptz) AS "at",
                 avg("cpuAverage") AS "cpuAverage", max("cpuMax") AS "cpuMax", max("memoryMax") AS "memoryMax"
          FROM "Metric" WHERE "appId" = ${found.id}::uuid AND "at" >= ${from}
          GROUP BY 1 ORDER BY 1`,
        db.event.findMany({ where: { appId: found.id, at: { gte: from } }, orderBy: { at: "desc" }, take: MAX_EVENTS }),
      ]);
      result.points = rows.map((r) => ({ at: r.at.getTime(), cpuAverage: r.cpuAverage, cpuMax: r.cpuMax, memoryMax: Number(r.memoryMax) }));
      result.events = events.reverse().map((e) => ({ app: key, at: e.at.getTime(), type: e.type as AppEvent["type"], detail: e.detail ?? undefined }));
      return result;
    },
  );
}
