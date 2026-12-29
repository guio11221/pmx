import type { FastifyInstance } from "fastify";
import { MAX_LIMIT_MINUTES, type LimitMetric, type LimitRule } from "../../shared/api.ts";
import { requireOwner } from "../auth/Viewer.ts";
import type { Database } from "../database.ts";
import { HttpError } from "../http/HttpError.ts";
import type { LimitWatcher } from "../live/LimitWatcher.ts";

const MAX_RULES = 100;
/** O maior valor que faz sentido em cada medida. */
const HIGHEST: Record<LimitMetric, number> = { cpu: 100, memory: 1024 * 1024, latency: 600_000, errors: 1_000_000 };

/** Os limites de consumo que geram aviso. */
export function limitRoutes(app: FastifyInstance, db: Database, watcher: LimitWatcher): void {
  app.get("/api/limits", async (request): Promise<LimitRule[]> => watcher.rulesOf(requireOwner(request)));

  app.put<{ Body: LimitRule[] }>(
    "/api/limits",
    {
      schema: {
        body: {
          type: "array", maxItems: MAX_RULES,
          items: {
            type: "object", required: ["metric", "max", "minutes"], additionalProperties: false,
            properties: {
              metric: { enum: Object.keys(HIGHEST) }, max: { type: "number", minimum: 0 }, minutes: { type: "integer", minimum: 1, maximum: MAX_LIMIT_MINUTES },
              machineId: { type: "string", format: "uuid" }, key: { type: "string", maxLength: 401 },
            },
          },
        },
      },
    },
    async (request): Promise<LimitRule[]> => {
      const userId = requireOwner(request);
      const rules = request.body;
      const ids = new Set<string>();
      for (const { metric, max, machineId, key } of rules) {
        if (max > HIGHEST[metric]) throw new HttpError(400, `O maior limite dessa medida é ${HIGHEST[metric].toLocaleString("pt-BR")}.`);
        if ((machineId === undefined) !== (key === undefined)) throw new HttpError(400, "Escolha o servidor e o app do limite.");
        const id = `${metric} ${machineId} ${key}`;
        if (ids.has(id)) throw new HttpError(400, "Há dois limites iguais. Cada app tem um só por medida.");
        ids.add(id);
      }
      const machines = [...new Set(rules.flatMap((rule) => rule.machineId ?? []))];
      if ((await db.machine.count({ where: { id: { in: machines }, userId } })) !== machines.length) throw new HttpError(404, "Máquina não encontrada.");
      return watcher.save(userId, rules);
    },
  );
}
