import type { ReactNode } from "react";
import type { AppProcess } from "@pmx/protocol.ts";
import { canDo } from "@/lib/access.ts";
import { duration, megabytes, percent } from "@/lib/format.ts";
import type { PlacedApp } from "@/lib/target.ts";
import { useAppControls } from "@/live/useAppControls.ts";
import { Table } from "./Table.tsx";

/** Pais antes dos filhos, com a profundidade de cada um. */
export function asTree(processes: AppProcess[]): Array<{ process: AppProcess; depth: number }> {
  const pids = new Set(processes.map((p) => p.pid));
  const children = Map.groupBy(processes, (p) => (p.parentPid !== undefined && p.parentPid !== p.pid && pids.has(p.parentPid) ? p.parentPid : undefined));
  const seen = new Set<number>();
  const walk = (parent: number | undefined, depth: number): Array<{ process: AppProcess; depth: number }> =>
    (children.get(parent) ?? []).flatMap((process) => {
      if (seen.has(process.pid)) return [];
      seen.add(process.pid);
      return [{ process, depth }, ...walk(process.pid, depth + 1)];
    });
  return walk(undefined, 0);
}

/** Os processos que formam o app, em árvore. */
export function ProcessList(placed: PlacedApp): ReactNode {
  const { killProcess } = useAppControls();
  const { app, machine } = placed;
  const canKill = machine.online && app.settings !== undefined && canDo(machine, "manage", app.key);
  return (
    <Table titles={["Processo", "PID", "CPU", "Memória", "No ar há", ""]} empty="Nenhum. O app não está rodando." rows={asTree(app.processes).map(({ process: p, depth }) => [
      <span className="tree" style={{ paddingLeft: depth * 16 }}>{p.name}</span>, p.pid,
      p.cpuPercent === undefined ? "–" : percent(p.cpuPercent), megabytes(p.memoryBytes),
      p.startedAt ? duration(machine.now - p.startedAt) : "–",
      canKill && <button type="button" className="link-button danger" onClick={() => killProcess(placed, p.pid, p.name)}>Encerrar</button>,
    ])} />
  );
}
