import type { FastifyInstance } from "fastify";
import type { AppHours, HourPoint } from "../../shared/api.ts";
import { appsOf } from "../auth/Viewer.ts";
import type { Database } from "../database.ts";

const HOUR_MS = 60 * 60_000;
const DAY_HOURS = 24;

export function hourRoutes(app: FastifyInstance, db: Database): void {
  /** Consumo e problemas de cada hora, de todos os apps ou só de um. */
  app.get<{ Querystring: { days: number; machineId?: string; key?: string } }>(
    "/api/hours",
    {
      schema: {
        querystring: {
          type: "object", required: ["days"],
          properties: { days: { type: "integer", minimum: 1, maximum: 30 }, machineId: { type: "string", format: "uuid" }, key: { type: "string", maxLength: 401 } },
        },
      },
    },
    async (request): Promise<AppHours[]> => {
      const { days, machineId, key } = request.query;
      const apps = await appsOf(db, request.session!.viewer, "view", { machineId, key });
      const ids = apps.map((a) => a.id);
      const from = new Date((Math.floor(Date.now() / HOUR_MS) - days * DAY_HOURS + 1) * HOUR_MS);
      const [usage, errors] = await Promise.all([
        db.$queryRaw<Array<{ appId: string; at: Date; cpu: number; memory: bigint }>>`
          SELECT "appId", date_trunc('hour', "at", 'UTC') AS "at", avg("cpuAverage") AS "cpu", max("memoryMax") AS "memory"
          FROM "Metric" WHERE "appId" = ANY(${ids}::uuid[]) AND "at" >= ${from} GROUP BY 1, 2`,
        db.$queryRaw<Array<{ appId: string; at: Date; errors: number }>>`
          SELECT i."appId", h."at", sum(h."count")::float8 AS "errors"
          FROM "IssueHour" h JOIN "Issue" i ON i."id" = h."issueId"
          WHERE i."appId" = ANY(${ids}::uuid[]) AND h."at" >= ${from} AND i."status" <> 'ignored' GROUP BY 1, 2`,
      ]);
      return apps.map((a) => {
        const hours = new Map<number, HourPoint>();
        const hour = (at: Date): HourPoint => {
          const point = hours.get(at.getTime()) ?? { at: at.getTime(), errors: 0 };
          hours.set(point.at, point);
          return point;
        };
        for (const row of usage) if (row.appId === a.id) Object.assign(hour(row.at), { cpu: row.cpu, memory: Number(row.memory) });
        for (const row of errors) if (row.appId === a.id) hour(row.at).errors = row.errors;
        return { machineId: a.machineId, key: a.key, hours: [...hours.values()].sort((x, y) => x.at - y.at) };
      });
    },
  );
}
