import type { FastifyInstance } from "fastify";
import type { ActivityInfo } from "../../shared/api.ts";
import type { Database } from "../database.ts";

const MAX_ROWS = 300;

/** O que foi feito pelo painel, do mais novo para o mais antigo. */
export function activityRoutes(app: FastifyInstance, db: Database): void {
  app.get<{ Querystring: { machineId?: string; key?: string } }>(
    "/api/activity",
    { schema: { querystring: { type: "object", properties: { machineId: { type: "string", format: "uuid" }, key: { type: "string", maxLength: 401 } } } } },
    async (request): Promise<ActivityInfo[]> => {
      const { machineId, key } = request.query;
      const rows = await db.activity.findMany({ where: { machineId, key, machine: { userId: request.session!.user.id } }, orderBy: { at: "desc" }, take: MAX_ROWS });
      return rows.map((r) => ({ id: r.id, machineId: r.machineId, user: r.userName, key: r.key, action: r.action, detail: r.detail ?? undefined, problem: r.problem ?? undefined, at: r.at.getTime() }));
    },
  );
}
