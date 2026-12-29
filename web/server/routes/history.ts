import type { FastifyInstance } from "fastify";
import type { AppEvent } from "../../../src/shared/protocol.ts";
import type { History, HistoryRange, MachineHistory } from "../../shared/api.ts";
import { accessOf, appsOf, can, visibleRelease } from "../auth/Viewer.ts";
import type { Database } from "../database.ts";
import { toInfo } from "../live/ReleaseWatcher.ts";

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

/** O consumo gravado de um app, já resumido para caber no gráfico. */
export function historyRoutes(app: FastifyInstance, db: Database): void {
  app.get<{ Params: { id: string }; Querystring: { key: string; range: HistoryRange } }>(
    "/api/machines/:id/history",
    { schema: { params, querystring: { type: "object", required: ["key", "range"], properties: { key: { type: "string", maxLength: 401 }, range: { enum: Object.keys(RANGES) } } } } },
    async (request): Promise<History> => {
      const { key, range } = request.query;
      const { period, step } = RANGES[range];
      const to = Date.now();
      const from = new Date(to - period * 1000);
      const result: History = { from: from.getTime(), to, stepMs: step * 1000, points: [], events: [], releases: [] };
      const { viewer } = request.session!;
      const [found] = await appsOf(db, viewer, "view", { key, machineId: request.params.id });
      if (!found) return result;

      const [rows, events, releases] = await Promise.all([
        db.$queryRaw<Array<{ at: Date; cpuAverage: number; cpuMax: number; memoryMax: bigint; heapMax: bigint | null; loopDelayMax: number | null; perMinute: number | null; p95Max: number | null }>>`
          SELECT date_bin(make_interval(secs => ${step}::int), "at", 'epoch'::timestamptz) AS "at",
                 avg("cpuAverage") AS "cpuAverage", max("cpuMax") AS "cpuMax", max("memoryMax") AS "memoryMax",
                 max("heapMax") AS "heapMax", max("loopDelayMax") AS "loopDelayMax", avg("perMinute") AS "perMinute", max("p95Max") AS "p95Max"
          FROM "Metric" WHERE "appId" = ${found.id}::uuid AND "at" >= ${from}
          GROUP BY 1 ORDER BY 1`,
        db.event.findMany({ where: { appId: found.id, at: { gte: from } }, orderBy: { at: "desc" }, take: MAX_EVENTS }),
        db.release.findMany({ where: { machineId: request.params.id, apps: { has: key }, OR: [{ at: { gte: from } }, { undoneAt: { gte: from } }] }, orderBy: { at: "asc" } }),
      ]);
      result.points = rows.map((r) => ({
        at: r.at.getTime(), cpuAverage: r.cpuAverage, cpuMax: r.cpuMax, memoryMax: Number(r.memoryMax),
        heapMax: r.heapMax === null ? undefined : Number(r.heapMax), loopDelayMax: r.loopDelayMax ?? undefined, perMinute: r.perMinute ?? undefined, p95Max: r.p95Max ?? undefined,
      }));
      result.events = events.reverse().map((e) => ({ app: key, at: e.at.getTime(), type: e.type as AppEvent["type"], detail: e.detail ?? undefined }));
      result.releases = releases.map((release) => visibleRelease(toInfo(release), (app) => can(viewer, "view", request.params.id, app)));
      return result;
    },
  );

  /** O consumo gravado do computador inteiro. */
  app.get<{ Params: { id: string }; Querystring: { range: HistoryRange } }>(
    "/api/machines/:id/usage",
    { schema: { params, querystring: { type: "object", required: ["range"], properties: { range: { enum: Object.keys(RANGES) } } } } },
    async (request): Promise<MachineHistory> => {
      const { period, step } = RANGES[request.query.range];
      const to = Date.now();
      const from = new Date(to - period * 1000);
      const { viewer } = request.session!;
      if (!accessOf(viewer, request.params.id)) return { from: from.getTime(), to, stepMs: step * 1000, points: [] };
      const rows = await db.$queryRaw<Array<{ at: Date; cpuAverage: number; cpuMax: number; memoryMax: bigint; memoryTotal: bigint; diskMax: number | null }>>`
        SELECT date_bin(make_interval(secs => ${step}::int), u."at", 'epoch'::timestamptz) AS "at",
               avg(u."cpuAverage") AS "cpuAverage", max(u."cpuMax") AS "cpuMax", max(u."memoryMax") AS "memoryMax", max(u."memoryTotal") AS "memoryTotal", max(u."diskMax") AS "diskMax"
        FROM "MachineMetric" u JOIN "Machine" m ON m."id" = u."machineId"
        WHERE m."id" = ${request.params.id}::uuid AND m."userId" = ${viewer.accountId}::uuid AND u."at" >= ${from}
        GROUP BY 1 ORDER BY 1`;
      const points = rows.map((r) => ({ at: r.at.getTime(), cpuAverage: r.cpuAverage, cpuMax: r.cpuMax, memoryMax: Number(r.memoryMax), memoryTotal: Number(r.memoryTotal), diskMax: r.diskMax ?? undefined }));
      return { from: from.getTime(), to, stepMs: step * 1000, points };
    },
  );
}
