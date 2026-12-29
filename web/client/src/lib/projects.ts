import type { ProjectRequest } from "@pmx/link.ts";
import type { MachineInfo } from "@web/api.ts";
import { canDo, NO_SERVER_ACCESS } from "./access.ts";
import { joinPath, splitPath } from "./files.ts";

/** Cria ou remove um projeto. Se faltar confirmar a senha, ela é pedida antes. */
export type AskProject = (machineId: string, request: ProjectRequest) => Promise<void>;

/** Por que não dá para criar nem remover projetos nesta máquina. */
export function whyNoProjects(machine: MachineInfo): { text: string; command?: string } | undefined {
  const { online, daemon, terminal } = machine;
  if (!canDo(machine, "full")) return { text: NO_SERVER_ACCESS };
  if (!online) return { text: "Este servidor está desconectado." };
  if (!terminal?.projects) return { text: "O PMX deste servidor é de uma versão anterior. Na pasta dele, rode npm run build e depois o comando abaixo. Os apps não param.", command: "pmx link --terminal" };
  if (!terminal.enabled) return { text: "Um projeto roda o que vier no repositório, então isso precisa ser liberado no próprio servidor, uma vez:", command: "pmx link --terminal" };
  if (!daemon) return { text: "O PMX está desligado neste servidor. Rode nele:", command: "pmx list" };
  return undefined;
}

/** Ao lado dos outros projetos: a pasta que mais deles têm em comum. Sem nenhum, a do usuário. */
export function suggestFolder({ projects }: Pick<MachineInfo, "projects">, name: string): string {
  const parents = Map.groupBy(projects, ({ folder }) => splitPath(folder).folder);
  const [parent] = [...parents].sort((a, b) => b[1].length - a[1].length)[0] ?? [];
  return parent === undefined ? `~/${name}` : joinPath(parent, name);
}
