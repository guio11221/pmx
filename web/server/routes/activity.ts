import type { FastifyInstance } from "fastify";
import type { ActivityInfo } from "../../shared/api.ts";
import { appsOf, can } from "../auth/Viewer.ts";
import type { Database } from "../database.ts";

const MAX_ROWS = 300;

/** O que foi feito pelo painel, do mais novo para o mais antigo. */
export function activityRoutes(app: FastifyInstance, db: Database): void {
  app.get<{ Querystring: { machineId?: string; key?: string } }>(
    "/api/activity",
    { schema: { querystring: { type: "object", properties: { machineId: { type: "string", format: "uuid" }, key: { type: "string", maxLength: 401 } } } } },
    async (request): Promise<ActivityInfo[]> => {
      const { machineId, key } = request.query;
      const { viewer } = request.session!;
      const machines = await db.machine.findMany({ where: { id: machineId, userId: viewer.accountId }, select: { id: true } });
      const whole = machines.filter(({ id }) => can(viewer, "full", id)).map(({ id }) => id);
      // Quem não cuida do servidor inteiro só vê o que foi feito nos apps que alcança.
      const apps = Map.groupBy((await appsOf(db, viewer, "view", { machineId })).filter((app) => !whole.includes(app.machineId)), (app) => app.machineId);
      const where = { key, OR: [{ machineId: { in: whole } }, ...[...apps].map(([id, own]) => ({ machineId: id, key: { in: own.map((app) => app.key) } }))] };
      const rows = await db.activity.findMany({ where, orderBy: { at: "desc" }, take: MAX_ROWS });
      return rows.map((r) => ({ id: r.id, machineId: r.machineId, user: r.userName, key: r.key, action: r.action, detail: r.detail ?? undefined, problem: r.problem ?? undefined, at: r.at.getTime() }));
    },
  );
}
