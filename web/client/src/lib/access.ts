import type { MachineInfo } from "@web/api.ts";
import { allows, LEVELS, type Grant, type Level } from "@web/access.ts";

/** Se quem está vendo pode isto no servidor ou, com `key`, no projeto deste app. O servidor confere de novo: aqui é só para não oferecer o que não daria certo. */
export const canDo = ({ access }: MachineInfo, level: Level, key?: string): boolean => allows(access, level, key);

/** Terminal, arquivos e bancos em algum servidor. */
export const hasWholeServer = (machines: MachineInfo[]): boolean => machines.some((m) => canDo(m, "full"));

export const NO_SERVER_ACCESS = "Seu acesso não inclui isto neste servidor. Quem convidou você pode mudar.";

export const LEVEL_LABELS: Record<Level, string> = { view: "Só ver", operate: "Ver e reiniciar", manage: "Tudo nos apps", full: "Servidor inteiro" };
export const LEVEL_NOTES: Record<Level, string> = {
  view: "Situação, logs, problemas e gráficos.",
  operate: "Também inicia, para e reinicia, usa as ações do app e resolve problemas.",
  manage: "Também configura, sincroniza com o GitHub, apaga logs e encerra processos.",
  full: "Também usa terminal, arquivos e bancos e cria projetos. É o controle da máquina toda.",
};

/** O nível escolhido em cada lugar do formulário. */
export type Choices = Record<string, Level>;
export const placeId = (machineId?: string, project?: string): string => [machineId, project].filter(Boolean).join(" ");

export const toChoices = (grants: Grant[]): Choices => Object.fromEntries(grants.map(({ machineId, project, level }) => [placeId(machineId, project), level]));
export function toGrants(choices: Choices): Grant[] {
  return Object.entries(choices).map(([place, level]) => {
    const [machineId, project] = place.split(" ");
    return { machineId: machineId || undefined, project, level };
  });
}

/** Os níveis que acrescentam algo ao que a pessoa já tem de cima: um projeto não tira o que o servidor dá. */
export const levelsAbove = (given: Level | undefined, isProject: boolean): Level[] => LEVELS.filter((level) => !(isProject && level === "full") && (given === undefined || LEVELS.indexOf(level) > LEVELS.indexOf(given)));
export const highest = (...levels: Array<Level | undefined>): Level | undefined => LEVELS.findLast((level) => levels.includes(level));

/** Os projetos de um servidor, com os que já têm permissão e hoje não estão nele. */
export function projectsOf(machine: MachineInfo, choices: Choices): string[] {
  const chosen = Object.keys(choices).flatMap((place) => (place.startsWith(`${machine.id} `) ? [place.slice(machine.id.length + 1)] : []));
  return [...new Set([...machine.projects.map(({ name }) => name), ...machine.apps.map(({ key }) => key.split("/")[0]!), ...chosen])].sort();
}

/** O acesso de uma pessoa em poucas palavras, um item por lugar. */
export function describeGrants(grants: Grant[], machines: Array<Pick<MachineInfo, "id" | "name">>): Array<{ place: string; level: Level }> {
  const nameOf = (id: string) => machines.find((m) => m.id === id)?.name ?? "servidor removido";
  return grants.map(({ machineId, project, level }) => ({ place: machineId === undefined ? "Todos os servidores" : project === undefined ? nameOf(machineId) : `${project} em ${nameOf(machineId)}`, level }));
}
