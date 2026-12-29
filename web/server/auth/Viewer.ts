import type { FastifyRequest } from "fastify";
import { accessIn, allows, FULL_ACCESS, type Grant, type Level, type MachineAccess } from "../../shared/access.ts";
import type { MachineInfo } from "../../shared/api.ts";
import type { Database } from "../database.ts";
import type { App, Grant as GrantRow, User } from "../generated/client.ts";
import { HttpError } from "../http/HttpError.ts";

export const NOT_ALLOWED = "Você não tem permissão para isto. Peça a quem convidou você para o painel.";

/** Quem está pedindo, e o que pode. */
export interface Viewer {
  /** A conta dona das máquinas: a própria ou, para um convidado, a de quem convidou. */
  accountId: string;
  owner: boolean;
  grants: Grant[];
}

export function viewerOf({ id, ownerId, grants }: User & { grants: GrantRow[] }): Viewer {
  return { accountId: ownerId ?? id, owner: ownerId === null, grants: grants.map(toGrant) };
}

export const toGrant = ({ machineId, project, level }: Pick<GrantRow, "machineId" | "project" | "level">): Grant => ({ machineId: machineId ?? undefined, project: project ?? undefined, level: level as Level });

/** O que a pessoa pode em uma máquina da conta. De qual conta ela é, quem chama confere. */
export const accessOf = ({ owner, grants }: Viewer, machineId: string): MachineAccess | undefined => (owner ? FULL_ACCESS : accessIn(grants, machineId));
export const can = (viewer: Viewer, level: Level, machineId: string, key?: string): boolean => allows(accessOf(viewer, machineId), level, key);

/** O que só quem criou a conta faz: servidores, avisos e equipe. */
export function requireOwner(request: FastifyRequest): string {
  const { viewer } = request.session!;
  if (!viewer.owner) throw new HttpError(403, NOT_ALLOWED);
  return viewer.accountId;
}

/** Os apps que a pessoa alcança. Compara os nomes aqui, e não no banco, onde "_" valeria por qualquer letra. */
export async function appsOf(db: Database, viewer: Viewer, level: Level = "view", where: { machineId?: string; key?: string } = {}): Promise<App[]> {
  const apps = await db.app.findMany({ where: { ...where, machine: { userId: viewer.accountId } } });
  return apps.filter((app) => can(viewer, level, app.machineId, app.key));
}

/** Tira da máquina o que a pessoa não pode ver. Nada, se ela não pode ver a máquina. */
export function visible(info: Omit<MachineInfo, "access">, viewer: Viewer): MachineInfo | undefined {
  const access = accessOf(viewer, info.id);
  if (!access) return undefined;
  if (allows(access, "full")) return { ...info, access };
  const sees = (key: string) => allows(access, "view", key);
  const manages = (key: string) => allows(access, "manage", key);
  return {
    ...info,
    access,
    ip: undefined,
    apps: info.apps.filter(({ key }) => sees(key)),
    events: info.events.filter(({ app }) => sees(app)),
    overLimits: info.overLimits.filter(({ key }) => sees(key)),
    // Sincronizar mexe em todos os apps da pasta, e o andamento mostra a saída dos comandos e as perguntas do Git.
    repos: info.repos.filter(({ apps }) => apps.length > 0 && apps.every(manages)),
    releases: info.releases.filter(({ apps }) => apps.some(sees)).map((release) => visibleRelease(release, sees)),
    projects: info.projects.filter(({ name }) => sees(name)),
    // Diz o que o PMX de lá sabe fazer, mas nada que dependa do servidor inteiro.
    terminal: info.terminal && { ...info.terminal, enabled: false, user: "" },
    setup: undefined,
    databases: [],
  };
}

/** Cada motivo de um app começa com o nome dele. */
export function visibleRelease<T extends { apps: string[]; reasons: string[] }>(release: T, sees: (key: string) => boolean): T {
  const hidden = release.apps.filter((key) => !sees(key));
  return { ...release, apps: release.apps.filter(sees), reasons: release.reasons.filter((reason) => !hidden.some((key) => reason.startsWith(`${key} `))) };
}
