import type { FastifyInstance } from "fastify";
import type { AppEvent } from "../../../src/shared/protocol.ts";
import type { AppUptime, Outage } from "../../shared/api.ts";
import { appsOf } from "../auth/Viewer.ts";
import type { Database } from "../database.ts";
import { findOutages } from "../live/outages.ts";

const HOUR_MS = 60 * 60_000;
const DAY_MS = 24 * HOUR_MS;
const KEEP_DAYS = 30;
const MAX_EVENTS = 5000;
const MAX_OUTAGES = 100;

const target = { machineId: { type: "string", format: "uuid" }, key: { type: "string", maxLength: 401 } };

/** Quanto tempo os apps ficaram no ar, e as quedas deles. */
export function uptimeRoutes(app: FastifyInstance, db: Database): void {
  app.get<{ Querystring: { days: number; machineId?: string; key?: string } }>(
    "/api/uptime",
    { schema: { querystring: { type: "object", required: ["days"], properties: { days: { type: "integer", minimum: 1, maximum: KEEP_DAYS }, ...target } } } },
    async (request): Promise<AppUptime[]> => {
      const { days, machineId, key } = request.query;
      const from = new Date((Math.floor(Date.now() / HOUR_MS) - days * 24 + 1) * HOUR_MS);
      const own = await appsOf(db, request.session!.viewer, "view", { machineId, key });
      const apps = await db.app.findMany({
        where: { id: { in: own.map((a) => a.id) } },
        include: { uptime: { where: { at: { gte: from } }, orderBy: { at: "asc" } } },
      });
      return apps.map((a) => ({ machineId: a.machineId, key: a.key, hours: a.uptime.map((h) => ({ at: h.at.getTime(), up: h.upSeconds, down: h.downSeconds })) }));
    },
  );

  app.get<{ Querystring: { machineId: string; key: string } }>(
    "/api/outages",
    { schema: { querystring: { type: "object", required: ["machineId", "key"], properties: target } } },
    async (request): Promise<Outage[]> => {
      const { machineId, key } = request.query;
      const [own] = await appsOf(db, request.session!.viewer, "view", { machineId, key });
      if (!own) return [];
      const events = await db.event.findMany({
        where: { at: { gte: new Date(Date.now() - KEEP_DAYS * DAY_MS) }, appId: own.id },
        orderBy: { at: "desc" },
        take: MAX_EVENTS,
      });
      return findOutages(events.reverse().map((e) => ({ app: key, at: e.at.getTime(), type: e.type as AppEvent["type"], detail: e.detail ?? undefined }))).slice(0, MAX_OUTAGES);
    },
  );
}
