/** O que uma pessoa convidada pode, do menor para o maior. Cada nível inclui os de antes. */
export const LEVELS = ["view", "operate", "manage", "full"] as const;
/**
 * "view": ver a situação, os logs e os problemas. "operate": iniciar, parar e usar as ações do app.
 * "manage": configurar e sincronizar. "full": terminal, arquivos e bancos, só para um servidor inteiro:
 * quem grava um arquivo ou abre um terminal controla o servidor todo, e não um projeto.
 */
export type Level = (typeof LEVELS)[number];

export interface Grant {
  /** Ausente: todos os servidores, inclusive os que forem conectados depois. */
  machineId?: string;
  /** Ausente: o servidor inteiro. */
  project?: string;
  level: Level;
}

/** O que quem está vendo pode em uma máquina. */
export interface MachineAccess {
  /** No servidor inteiro. Ausente se a pessoa só tem alguns projetos. */
  server?: Level;
  projects: Array<{ name: string; level: Level }>;
}

export const FULL_ACCESS: MachineAccess = { server: "full", projects: [] };

const higher = (a: Level | undefined, b: Level | undefined): Level | undefined => (a && b ? (LEVELS.indexOf(a) > LEVELS.indexOf(b) ? a : b) : a ?? b);

/** Junta as permissões que valem em uma máquina. Nada, se a pessoa não tem nenhuma nela. */
export function accessIn(grants: Grant[], machineId: string): MachineAccess | undefined {
  const own = grants.filter((grant) => grant.machineId === undefined || grant.machineId === machineId);
  if (!own.length) return undefined;
  const access: MachineAccess = { projects: [] };
  for (const { project, level } of own) {
    if (project === undefined) access.server = higher(access.server, level);
    else {
      const known = access.projects.find(({ name }) => name === project);
      if (known) known.level = higher(known.level, level)!;
      else access.projects.push({ name: project, level });
    }
  }
  return access;
}

/** "projeto/app" ou só o projeto. */
export const projectOf = (key: string): string => key.split("/", 1)[0]!;

/** Se a pessoa chega a este nível no servidor ou, com `key`, no projeto deste app. */
export function allows(access: MachineAccess | undefined, needed: Level, key?: string): boolean {
  if (!access) return false;
  const project = key === undefined ? undefined : access.projects.find(({ name }) => name === projectOf(key))?.level;
  const own = higher(access.server, project);
  return own !== undefined && LEVELS.indexOf(own) >= LEVELS.indexOf(needed);
}
