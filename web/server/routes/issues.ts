import type { FastifyInstance, FastifyRequest } from "fastify";
import type { Level } from "../../shared/access.ts";
import type { IssueDetail, IssueInfo, IssueStatus } from "../../shared/api.ts";
import { appsOf } from "../auth/Viewer.ts";
import type { Database } from "../database.ts";
import type { Issue } from "../generated/client.ts";
import { HttpError } from "../http/HttpError.ts";
import type { Hub } from "../live/Hub.ts";

const DAY_MS = 24 * 60 * 60_000;
const MAX_ISSUES = 500;
const STATUSES: IssueStatus[] = ["open", "resolved", "ignored"];

/** Problemas: a lista, os detalhes e a mudança de situação. */
export function issueRoutes(app: FastifyInstance, db: Database, hub: Hub): void {
  const within = async (request: FastifyRequest, level: Level) => ({ in: (await appsOf(db, request.session!.viewer, level)).map(({ id }) => id) });

  app.get<{ Querystring: { status: IssueStatus } }>(
    "/api/issues",
    { schema: { querystring: { type: "object", required: ["status"], properties: { status: { enum: STATUSES } } } } },
    async (request): Promise<IssueInfo[]> => {
      const since = new Date(Date.now() - DAY_MS);
      const issues = await db.issue.findMany({
        where: { status: request.query.status, appId: await within(request, "view") },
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
      const since = new Date(Date.now() - DAY_MS);
      const issue = await db.issue.findFirst({
        where: { id: request.params.id, appId: await within(request, "view") },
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
      await db.issue.updateMany({ where: { id: { in: ids }, appId: await within(request, "operate") }, data: { status } });
      hub.issuesChanged(request.session!.viewer.accountId);
      return {};
    },
  );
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
