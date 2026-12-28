import { createHash } from "node:crypto";
import type { LinkIssue } from "../../../src/shared/link.ts";
import type { AppEvent, EventType } from "../../../src/shared/protocol.ts";
import type { Database } from "../database.ts";
import type { Issue } from "../generated/client.ts";
import type { Recorder } from "./Recorder.ts";

const HOUR_MS = 60 * 60_000;
/** Um app que inventa uma mensagem nova a cada erro não pode encher o banco. */
const MAX_PER_APP = 500;

/** Eventos que também são problemas. O texto precisa fazer sentido sem o resto da tela. */
const PROBLEMS: Partial<Record<EventType, string>> = {
  crashed: "O processo caiu",
  "gave-up": "O PMX desistiu de reiniciar",
  failed: "O app não iniciou",
  unhealthy: "O app parou de responder",
};

interface Occurrence {
  app: string;
  kind: "error" | "crash";
  at: number;
  count: number;
  title: string;
  source?: string;
  stack: string;
  before: string;
}

/** Guarda os problemas dos apps, somando os que são o mesmo. */
export class IssueStore {
  private readonly db: Database;
  private readonly recorder: Recorder;

  constructor(db: Database, recorder: Recorder) {
    this.db = db;
    this.recorder = recorder;
  }

  addErrors(machineId: string, issues: LinkIssue[], at = Date.now()): Promise<Issue[]> {
    return this.add(machineId, issues.map(({ before, ...issue }) => ({ ...issue, kind: "error", at, before: before.join("\n") })));
  }

  addEvents(machineId: string, events: AppEvent[]): Promise<Issue[]> {
    return this.add(machineId, events.flatMap(({ app, type, at, detail }) => {
      const problem = PROBLEMS[type];
      const reason = detail?.split(";")[0]; // Depois vem a tentativa e a espera, que mudam a cada queda.
      return problem ? [{ app, kind: "crash", at, count: 1, title: reason ? `${problem}: ${reason}` : problem, stack: "", before: "" }] : [];
    }));
  }

  /** Devolve os que são novidade: nunca vistos, ou que voltaram depois de resolvidos. */
  private async add(machineId: string, found: Occurrence[]): Promise<Issue[]> {
    const news: Issue[] = [];
    for (const occurrence of found) {
      const issue = await this.addOne(await this.recorder.appId(machineId, occurrence.app), occurrence);
      if (issue) news.push(issue);
    }
    return news;
  }

  private async addOne(appId: string, { kind, at, count, title, source, stack, before }: Occurrence): Promise<Issue | undefined> {
    const fingerprint = fingerprintOf(title, source);
    const where = { appId_fingerprint: { appId, fingerprint } };
    const seenAt = new Date(at);
    const known = await this.db.issue.findUnique({ where });
    if (!known && (await this.db.issue.count({ where: { appId } })) >= MAX_PER_APP) return undefined;

    const isLatest = !known || seenAt >= known.lastSeenAt;
    const returned = known?.status === "resolved" && isLatest;
    const hour = new Date(Math.floor(at / HOUR_MS) * HOUR_MS);
    return this.db.$transaction(async (tx) => {
      const issue = await tx.issue.upsert({
        where,
        create: { appId, fingerprint, kind, title, source, stack, before, count, firstSeenAt: seenAt, lastSeenAt: seenAt },
        update: { count: { increment: count }, ...(isLatest && { title, stack, before, lastSeenAt: seenAt }), ...(returned && { status: "open" }) },
      });
      await tx.issueHour.upsert({
        where: { issueId_at: { issueId: issue.id, at: hour } },
        create: { issueId: issue.id, at: hour, count },
        update: { count: { increment: count } },
      });
      return !known || returned ? issue : undefined;
    });
  }
}

/** "Pedido 41 falhou" e "Pedido 42 falhou" são o mesmo problema. */
function fingerprintOf(title: string, source = ""): string {
  const same = title.replace(/[0-9a-f]{8}-[0-9a-f-]{27}|0x[0-9a-f]+|\d+/gi, "#");
  return createHash("sha256").update(`${same}\n${source}`).digest("hex");
}
