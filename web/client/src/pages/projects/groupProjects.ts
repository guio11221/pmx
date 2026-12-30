import type { IssueInfo, MachineInfo } from "@web/api.ts";
import { statusOf, type Kind } from "@/lib/appStatus.ts";
import { plural, splitKey } from "@/lib/format.ts";
import type { PlacedRepo } from "@/lib/repos.ts";
import { isInProject, placedApps } from "@/lib/target.ts";
import { toRows, type Row } from "@/pages/servers/processes.ts";

/** Um projeto de um servidor, com o que se quer saber dele de relance. O de mesmo nome em outro servidor é outro projeto. */
export interface ProjectGroup extends ProjectState {
  id: string;
  machine: MachineInfo;
  project: string;
  rows: Row[];
}

export interface ProjectState {
  kind: Kind;
  label: string;
  running: number;
  /** Só do que está rodando. */
  cpu: number;
  memory: number;
  ports: number[];
  issues: number;
}

const SEVERITY: Record<Kind, number> = { bad: 0, wait: 1, ok: 2, off: 3 };

export function stateOfRows(rows: Row[]): ProjectState {
  const running = rows.filter(({ app }) => app.status === "online" && !app.off);
  const kinds = rows.map(({ app }) => statusOf(app).kind);
  const failing = kinds.filter((kind) => kind === "bad").length;
  const sum = (read: (row: Row) => number, from = running) => from.reduce((total, row) => total + read(row), 0);
  const numbers = { running: running.length, cpu: sum((r) => r.app.cpuPercent), memory: sum((r) => r.app.memoryBytes), ports: [...new Set(running.flatMap((r) => r.app.ports))], issues: sum((r) => r.issues, rows) };
  const [kind, label] = ((): [Kind, string] => {
    if (rows.every(({ app }) => app.off)) return ["off", "desligado"];
    if (failing) return ["bad", rows.length === 1 ? statusOf(rows[0]!.app).label : `${plural(failing, "app", "apps")} com falha`];
    if (kinds.includes("wait")) return ["wait", "iniciando"];
    if (running.length === rows.length) return ["ok", "no ar"];
    if (running.length) return ["wait", "parcialmente no ar"];
    return ["off", "parado"];
  })();
  return { ...numbers, kind, label };
}

/** Todos os projetos. Primeiro os que estão com falha, e os parados no fim. */
export function groupProjects(machines: MachineInfo[], issues: IssueInfo[]): ProjectGroup[] {
  return machines.flatMap((machine) =>
    [...Map.groupBy(toRows(placedApps([machine]), issues.filter((i) => i.machineId === machine.id)), ({ app }) => splitKey(app.key).project)].map(([project, rows]) => ({ ...stateOfRows(rows), id: `${machine.id} ${project}`, machine, project, rows })),
  ).sort((a, b) => SEVERITY[a.kind] - SEVERITY[b.kind] || a.project.localeCompare(b.project));
}

/** O repositório de onde o projeto vem, se ele tem um. */
export function repoOf(machine: MachineInfo, project: string): PlacedRepo | undefined {
  const repo = machine.repos.find((r) => r.apps.some((key) => isInProject(key, project)));
  return repo && { machine, repo };
}
