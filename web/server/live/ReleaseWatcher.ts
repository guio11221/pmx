import type { LinkIssue, LinkRepo } from "../../../src/shared/link.ts";
import type { AppEvent, EventType } from "../../../src/shared/protocol.ts";
import { RELEASE_WATCH_MS, type ReleaseInfo, type ReleaseStatus } from "../../shared/api.ts";
import { can, type Viewer } from "../auth/Viewer.ts";
import type { Database } from "../database.ts";
import type { Release } from "../generated/client.ts";

const HOUR_MS = 60 * 60_000;
const DAY_MS = 24 * HOUR_MS;
/** Mais que isto parado sem notícia, e já não dá para dizer como a atualização foi. */
const MAX_LATE_MS = DAY_MS;
const CHECK_MS = 10_000;
/** Um erro ou outro aparece logo que um app inicia, mesmo em uma versão boa. */
const FEW_ERRORS = 4;
/** Quantas vezes mais que o normal é uma piora. */
const WORSE = 3;
const FALLS: EventType[] = ["crashed", "gave-up", "failed", "unhealthy"];

interface Watched {
  /** A última atualização de cada pasta. */
  releases: Map<string, Release>;
  checkedAt: number;
}

export interface ReleaseChanges {
  changed: boolean;
  /** As que acabaram de dar problema. */
  worse: ReleaseInfo[];
}

/** Acompanha os apps logo depois de cada atualização e compara com o último dia da versão de antes. */
export class ReleaseWatcher {
  private readonly db: Database;
  private readonly machines = new Map<string, Watched>();

  constructor(db: Database) {
    this.db = db;
  }

  /** `now`: o relógio da máquina, que é o das atualizações e dos eventos. `events`: os novos, que já precisam estar no banco. */
  async check(machineId: string, repos: LinkRepo[], events: AppEvent[], issues: LinkIssue[], now: number): Promise<ReleaseChanges> {
    const watched = this.machines.get(machineId) ?? (await this.load(machineId));
    this.machines.set(machineId, watched);
    let changed = false;
    for (const repo of repos) changed = (await this.follow(machineId, watched, repo, now)) || changed;

    const active = [...watched.releases.values()].filter((r) => isWatching(r, now));
    if (events.some((e) => FALLS.includes(e.type))) watched.checkedAt = -Infinity;
    for (const release of active) {
      const errors = issues.filter((i) => release.apps.includes(i.app)).reduce((sum, i) => sum + i.count, 0);
      if (!errors) continue;
      release.errors += errors;
      watched.checkedAt = -Infinity;
      await this.db.release.updateMany({ where: { id: release.id }, data: { errors: release.errors } });
    }
    const worse: ReleaseInfo[] = [];
    if (!active.length || Math.abs(now - watched.checkedAt) < CHECK_MS) return { changed, worse };
    watched.checkedAt = now;
    for (const release of active) {
      const reasons = await this.compare(machineId, release);
      const status: ReleaseStatus = reasons.length ? "bad" : now >= endOf(release) ? "good" : "watching";
      if (status === release.status && reasons.join() === release.reasons.join()) continue;
      if (status === "bad" && release.status !== "bad") worse.push(toInfo({ ...release, status, reasons }));
      Object.assign(release, { status, reasons });
      await this.db.release.updateMany({ where: { id: release.id }, data: { status, reasons } });
      changed = true;
    }
    return { changed, worse };
  }

  current(machineId: string): ReleaseInfo[] {
    return [...(this.machines.get(machineId)?.releases.values() ?? [])].map(toInfo);
  }

  /** A pessoa viu e decidiu ficar com a versão nova. */
  async dismiss(viewer: Viewer, id: string): Promise<boolean> {
    const found = await this.db.release.findFirst({ where: { id, machine: { userId: viewer.accountId } } });
    if (!found || !found.apps.every((key) => can(viewer, "manage", found.machineId, key))) return false;
    const { count } = await this.db.release.updateMany({ where: { id }, data: { status: "dismissed" } });
    for (const { releases } of this.machines.values()) for (const release of releases.values()) if (count && release.id === id) release.status = "dismissed";
    return count > 0;
  }

  /** A máquina se desconectou ou saiu do painel. */
  forget(machineId: string): void {
    this.machines.delete(machineId);
  }

  private async load(machineId: string): Promise<Watched> {
    const rows = await this.db.release.findMany({ where: { machineId }, orderBy: { at: "desc" }, distinct: ["root"] });
    return { releases: new Map(rows.map((row) => [row.root, row])), checkedAt: -Infinity };
  }

  /** Começa a acompanhar uma atualização nova, ou nota que ela foi desfeita. */
  private async follow(machineId: string, { releases }: Watched, { root, apps, release }: LinkRepo, now: number): Promise<boolean> {
    if (!release) return false;
    const known = releases.get(root);
    if (known?.at.getTime() === release.at) {
      if (release.undoneAt === undefined || !release.done || known.undoneAt) return false;
      const data = { undoneAt: new Date(release.undoneAt) };
      await this.db.release.updateMany({ where: { id: known.id }, data });
      Object.assign(known, data);
      return true;
    }
    if (!release.done || release.undoneAt !== undefined || !apps.length) return false;
    // A que veio antes não chegou ao fim do período.
    if (known?.status === "watching") await this.db.release.updateMany({ where: { id: known.id }, data: { status: "dismissed" } });
    const data = {
      machineId, root, apps, fromId: release.from.id, fromTitle: release.from.title, toId: release.to.id, toTitle: release.to.title,
      at: new Date(release.at), status: now - release.at > MAX_LATE_MS ? "dismissed" : "watching",
    };
    releases.set(root, await this.db.release.upsert({ where: { machineId_root_at: { machineId, root, at: data.at } }, create: data, update: {} }));
    return true;
  }

  /** O que piorou em relação às 24 horas de antes, no mesmo ritmo. Vazio se nada piorou. */
  private async compare(machineId: string, release: Release): Promise<string[]> {
    const { apps, at, errors } = release;
    const day = new Date(at.getTime() - DAY_MS);
    // A hora da atualização tem erros dos dois lados, então fica de fora.
    const hour = new Date(Math.floor(at.getTime() / HOUR_MS) * HOUR_MS);
    const [events, before] = await Promise.all([
      this.db.event.findMany({ where: { app: { machineId, key: { in: apps } }, type: { in: FALLS }, at: { gte: day, lte: new Date(endOf(release)) } }, include: { app: true } }),
      this.db.issueHour.aggregate({ _sum: { count: true }, where: { at: { gte: day, lt: hour }, issue: { kind: "error", app: { machineId, key: { in: apps } } } } }),
    ]);
    const reasons = apps.flatMap((key) => {
      const own = events.filter((e) => e.app.key === key);
      const [old, now] = [own.filter((e) => e.at < at), own.filter((e) => e.at >= at)];
      if (now.length <= usual(old.length) * WORSE) return [];
      const has = (type: EventType) => now.some((e) => e.type === type);
      const crashes = now.filter((e) => e.type === "crashed").length;
      return [`${key} ${has("gave-up") ? "caiu demais e ficou parado" : has("failed") ? "não iniciou" : crashes ? `caiu ${crashes === 1 ? "1 vez" : `${crashes} vezes`}` : "parou de responder"}`];
    });
    const normal = usual(before._sum.count ?? 0);
    if (errors > Math.max(FEW_ERRORS, normal * WORSE)) reasons.push(`${errors} erros nos logs, quando o normal nesse tempo ${Math.round(normal) === 1 ? "seria 1" : `seriam ${Math.round(normal)}`}`);
    return reasons;
  }
}

/** Quanto do último dia caberia no período acompanhado. */
const usual = (count: number): number => (count * RELEASE_WATCH_MS) / DAY_MS;
const endOf = ({ at }: Release): number => at.getTime() + RELEASE_WATCH_MS;
/** Com o servidor fora do painel, o resultado só sai na volta dele. Uma que já deu problema continua contando até o fim. */
const isWatching = (release: Release, now: number): boolean =>
  !release.undoneAt && (release.status === "watching" || (release.status === "bad" && now < endOf(release)));

export function toInfo({ id, root, apps, at, undoneAt, fromId, fromTitle, toId, toTitle, status, reasons }: Release): ReleaseInfo {
  return { id, root, apps, at: at.getTime(), undoneAt: undoneAt?.getTime(), from: { id: fromId, title: fromTitle }, to: { id: toId, title: toTitle }, status: status as ReleaseStatus, reasons };
}
