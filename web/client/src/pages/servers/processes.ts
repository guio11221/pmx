import type { Kind } from "@/lib/appStatus.ts";
import { statusOf } from "@/lib/appStatus.ts";
import { splitKey } from "@/lib/format.ts";
import type { IssueInfo } from "@web/api.ts";
import { targetId, targetOf, type PlacedApp } from "@/lib/target.ts";

/** Regras da tabela de processos: filtrar, ordenar e agrupar. */

export type StatusFilter = "all" | "running" | "problem" | "stopped";
export type Grouping = "project" | "server" | "none";
export type SortColumn = "name" | "status" | "cpu" | "memory" | "loop" | "requests" | "latency" | "uptime" | "restarts" | "issues";
export interface Sorting {
  column: SortColumn;
  descending: boolean;
}

/** Um app e o que a tabela precisa saber dele além do estado. */
export interface Row extends PlacedApp {
  id: string;
  issues: number;
}

export function toRows(apps: PlacedApp[], issues: IssueInfo[]): Row[] {
  const counts = Map.groupBy(issues, targetId);
  return apps.map((placed) => { const id = targetId(targetOf(placed)); return { ...placed, id, issues: counts.get(id)?.length ?? 0 }; });
}

const FILTERS: Record<StatusFilter, (kind: Kind, row: Row) => boolean> = {
  all: () => true,
  running: (_, { app }) => app.status === "online",
  problem: (kind, { issues }) => kind === "bad" || issues > 0,
  stopped: (kind) => kind === "off",
};
const SEVERITY: Record<Kind, number> = { bad: 0, wait: 1, ok: 2, off: 3 };

export const matchesStatus = (row: Row, filter: StatusFilter): boolean => FILTERS[filter](statusOf(row.app).kind, row);

const plain = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/** Todas as palavras, no nome, no servidor, no comando, na porta ou no PID. */
export function matchesText({ app, machine }: Row, query: string): boolean {
  const text = plain([app.key, machine.name, app.command, ...app.ports, ...app.processes.map((p) => p.pid)].join(" "));
  return plain(query).split(/\s+/).every((word) => text.includes(word));
}

function valueOf({ app, machine, issues }: Row, column: SortColumn): number | string | undefined {
  const online = app.status === "online";
  switch (column) {
    case "name": return splitKey(app.key).name;
    case "status": return SEVERITY[statusOf(app).kind];
    case "cpu": return online ? app.cpuPercent : undefined;
    case "memory": return online ? app.memoryBytes : undefined;
    case "loop": return app.inside?.loopDelayMs;
    case "requests": return app.inside?.http?.perMinute;
    case "latency": return app.inside?.http?.p95Ms;
    case "uptime": return online && app.startedAt ? machine.now - app.startedAt : undefined;
    case "restarts": return app.restarts;
    case "issues": return issues;
  }
}

/** Quem não tem o valor fica sempre no fim. Sem ordem escolhida, vale a do PMX. */
export function sortRows(rows: Row[], sorting: Sorting | undefined): Row[] {
  if (!sorting) return rows;
  const { column, descending } = sorting;
  return rows.toSorted((a, b) => {
    const [x, y] = [valueOf(a, column), valueOf(b, column)];
    if (x === undefined || y === undefined) return Number(x === undefined) - Number(y === undefined);
    const order = typeof x === "string" ? x.localeCompare(String(y)) : x - Number(y);
    return descending ? -order : order;
  });
}

/** As medidas que só existem em apps Node com o módulo do PMX. Sem nenhum valor, a coluna seria só traços. */
const OPTIONAL: SortColumn[] = ["loop", "requests", "latency"];

export function emptyColumns(rows: Row[]): SortColumn[] {
  return OPTIONAL.filter((column) => rows.every((row) => row.app.status !== "online" || valueOf(row, column) === undefined));
}

export function groupRows(rows: Row[], grouping: Grouping): Array<{ id: string; title: string; rows: Row[] }> {
  if (grouping === "none") return [{ id: "all", title: "", rows }];
  const groups = Map.groupBy(rows, ({ machine, app }) => (grouping === "server" ? machine.id : splitKey(app.key).project));
  return [...groups].map(([id, own]) => ({ id, title: grouping === "server" ? own[0]!.machine.name : id, rows: own }));
}
