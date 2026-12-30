import { stripVTControlCharacters } from "node:util";
import type { LinkLogLine } from "../../../src/shared/link.ts";
import type { MachineInfo, PanelApp } from "../../../web/shared/api.ts";
import { toUriPath } from "./link.ts";

export type Kind = "ok" | "wait" | "bad" | "off";

export interface Project {
  name: string;
  apps: PanelApp[];
  /** É o projeto aberto nesta janela. */
  isOpen: boolean;
}

/** A mesma situação que o painel mostra. Um teste confere se as duas continuam iguais. */
export function statusOf(app: PanelApp): { kind: Kind; label: string } {
  if (app.off) return { kind: "off", label: "desligado" };
  if (app.status === "errored") return { kind: "bad", label: "erro" };
  if (app.status === "restarting") return { kind: "wait", label: "reiniciando" };
  if (app.status === "stopped") return { kind: "off", label: "parado" };
  if (app.status === "finished") return { kind: "off", label: "concluído" };
  if (app.health === "unhealthy") return { kind: "bad", label: "sem resposta" };
  if (app.health === "starting") return { kind: "wait", label: "iniciando" };
  return { kind: "ok", label: "rodando" };
}

export const isActive = ({ status }: PanelApp): boolean => status === "online" || status === "restarting";

/** De "loja/api", "api". */
export const nameOf = (key: string): string => key.slice(key.indexOf("/") + 1);

/** Os apps por projeto, com o da janela primeiro. `folder` é o caminho aberto, como o VS Code o escreve. */
export function groupApps({ apps, projects }: Pick<MachineInfo, "apps" | "projects">, folder: string | undefined): Project[] {
  const same = (path: string) => folder !== undefined && toUriPath(path).toLowerCase() === folder.toLowerCase();
  const groups = new Map<string, PanelApp[]>();
  for (const app of apps) {
    const name = app.key.slice(0, app.key.indexOf("/"));
    groups.set(name, [...(groups.get(name) ?? []), app]);
  }
  return [...groups]
    .map(([name, own]) => ({ name, apps: own, isOpen: projects.some((p) => p.name === name && same(p.folder)) }))
    .sort((a, b) => Number(b.isOpen) - Number(a.isOpen) || a.name.localeCompare(b.name));
}

/** O que aparece ao lado do nome. */
export function describeApp(app: PanelApp): string {
  const { label } = statusOf(app);
  if (app.off || app.status !== "online") return [label, app.error].filter(Boolean).join(" · ");
  const memory = `${Math.round(app.memoryBytes / 1024 / 1024).toLocaleString("pt-BR")} MB`;
  return [label, `${Math.round(app.cpuPercent)}%`, memory, ...app.ports.map((port) => `:${port}`)].join(" · ");
}

/** Sem as cores do terminal, que o painel Saída mostraria como letras soltas. */
export function formatLog(lines: LinkLogLine[], now?: number): string {
  return lines
    .map(({ source, text, at = now }) => {
      const time = at === undefined ? "" : `${new Date(at).toLocaleTimeString("pt-BR")} `;
      return `${time}${source === "error" ? "[erro] " : ""}${stripVTControlCharacters(text)}\n`;
    })
    .join("");
}
