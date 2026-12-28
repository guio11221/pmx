import type { FastifyInstance } from "fastify";
import type { AlertSettings, AppHours, HourPoint, IssueDetail, IssueInfo, IssueStatus } from "../shared/api.ts";
import type { Database } from "./database.ts";
import type { Issue } from "./generated/client.ts";
import { HttpError } from "./HttpError.ts";
import type { Hub } from "./live/Hub.ts";
import { sendWebhook, type Notifier } from "./live/Notifier.ts";

const HOUR_MS = 60 * 60_000;
const DAY_HOURS = 24;
const MAX_ISSUES = 500;
const STATUSES: IssueStatus[] = ["open", "resolved", "ignored"];
const boolean = { type: "boolean" };

/** Problemas, resumos por hora e avisos. */
export function insightRoutes(app: FastifyInstance, db: Database, hub: Hub, notifier: Notifier): void {
  app.get<{ Querystring: { status: IssueStatus } }>(
    "/api/issues",
    { schema: { querystring: { type: "object", required: ["status"], properties: { status: { enum: STATUSES } } } } },
    async (request): Promise<IssueInfo[]> => {
      const since = new Date(Date.now() - DAY_HOURS * HOUR_MS);
      const issues = await db.issue.findMany({
        where: { status: request.query.status, app: { machine: { userId: request.session!.user.id } } },
        omit: { stack: true, before: true },
        include: { app: true, hours: { where: { at: { gte: since } } } },
        orderBy: { lastSeenAt: "desc" },
        take: MAX_ISSUES,
      });
      return issues.map(toInfo);
    },
  );

  app.get<{ Params: { id: string } }>(
    "/api/issues/:id",
    { schema: { params: { type: "object", properties: { id: { type: "string", format: "uuid" } } } } },
    async (request): Promise<IssueDetail> => {
      const since = new Date(Date.now() - DAY_HOURS * HOUR_MS);
      const issue = await db.issue.findFirst({
        where: { id: request.params.id, app: { machine: { userId: request.session!.user.id } } },
        include: { app: true, hours: { where: { at: { gte: since } } } },
      });
      if (!issue) throw new HttpError(404, "Problema não encontrado.");
      return { ...toInfo(issue), stack: issue.stack, before: issue.before };
    },
  );

  app.post<{ Body: { ids: string[]; status: IssueStatus } }>(
    "/api/issues/status",
    {
      schema: {
        body: {
          type: "object", required: ["ids", "status"], additionalProperties: false,
          properties: { ids: { type: "array", maxItems: MAX_ISSUES, items: { type: "string", format: "uuid" } }, status: { enum: STATUSES } },
        },
      },
    },
    async (request) => {
      const { ids, status } = request.body;
      const userId = request.session!.user.id;
      await db.issue.updateMany({ where: { id: { in: ids }, app: { machine: { userId } } }, data: { status } });
      hub.issuesChanged(userId);
      return {};
    },
  );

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
      const apps = await db.app.findMany({ where: { machineId, key, machine: { userId: request.session!.user.id } } });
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

  app.get("/api/alerts", (request): Promise<AlertSettings> => notifier.settings(request.session!.user.id));

  app.put<{ Body: AlertSettings }>(
    "/api/alerts",
    {
      schema: {
        body: {
          type: "object", required: ["crashed", "gaveUp", "unhealthy", "issue", "offline", "offlineSeconds"], additionalProperties: false,
          properties: {
            webhookUrl: { type: "string", maxLength: 2000 }, crashed: boolean, gaveUp: boolean, unhealthy: boolean, issue: boolean, offline: boolean,
            offlineSeconds: { type: "integer", minimum: 30, maximum: 86_400 },
          },
        },
      },
    },
    async (request): Promise<AlertSettings> => {
      const { webhookUrl, ...choices } = request.body;
      const data = { ...choices, webhookUrl: webhookUrl ? readUrl(webhookUrl) : null };
      const userId = request.session!.user.id;
      await db.alerts.upsert({ where: { userId }, create: { userId, ...data }, update: data });
      return notifier.settings(userId);
    },
  );

  app.post("/api/alerts/test", async (request) => {
    const { webhookUrl } = await notifier.settings(request.session!.user.id);
    if (!webhookUrl) throw new HttpError(400, "Salve o endereço do webhook antes de testar.");
    await sendWebhook(webhookUrl, "Teste do PMX: os avisos vão chegar aqui.").catch((e: Error) => {
      throw new HttpError(502, e.message);
    });
    return {};
  });
}

function readUrl(value: string): string {
  const url = URL.canParse(value.trim()) ? new URL(value.trim()) : undefined;
  if (!url || !["http:", "https:"].includes(url.protocol)) throw new HttpError(400, "Endereço do webhook inválido. Ele começa com https://");
  return url.href;
}

type IssueRow = Omit<Issue, "stack" | "before"> & { app: { machineId: string; key: string }; hours: Array<{ at: Date; count: number }> };

function toInfo(issue: IssueRow): IssueInfo {
  return {
    id: issue.id,
    machineId: issue.app.machineId,
    key: issue.app.key,
    kind: issue.kind === "crash" ? "crash" : "error",
    title: issue.title,
    source: issue.source ?? undefined,
    status: issue.status,
    count: issue.count,
    firstSeenAt: issue.firstSeenAt.getTime(),
    lastSeenAt: issue.lastSeenAt.getTime(),
    hours: issue.hours.map((h) => ({ at: h.at.getTime(), errors: h.count })),
  };
}
