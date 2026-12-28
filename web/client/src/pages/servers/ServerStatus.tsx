import type { ReactNode } from "react";
import type { MachineInfo } from "@web/api.ts";
import { Meter } from "@/components/Meter.tsx";
import { StatusLabel } from "@/components/Status.tsx";
import { ago, duration, gigabytes, percent } from "@/lib/format.ts";

export function ServerStatus({ machine: { online, daemon, lastSeenAt } }: { machine: MachineInfo }): ReactNode {
  if (!online) return <StatusLabel kind="bad">{lastSeenAt ? `desconectado ${ago(lastSeenAt)}` : "nunca se conectou"}</StatusLabel>;
  return daemon ? <StatusLabel kind="ok">conectado</StatusLabel> : <StatusLabel kind="wait">PMX parado</StatusLabel>;
}

/** O computador e as versões, em uma linha. */
export function specsOf({ system, version }: MachineInfo): string {
  return [system && `${system.cpuModel} x${system.cores}`, system && `Node ${system.node.replace(/^v/, "")}`, version && `PMX ${version}`, system && `ligado há ${duration(system.uptimeMs)}`].filter(Boolean).join(" · ");
}

/** CPU, memória e disco do computador inteiro. Sem `allDisks`, só o disco mais cheio. */
export function ServerMeters({ machine: { system }, allDisks }: { machine: MachineInfo; allDisks?: boolean }): ReactNode {
  if (!system) return null;
  const disks = (system.disks ?? []).filter((d) => d.totalBytes > 0).toSorted((a, b) => b.usedBytes / b.totalBytes - a.usedBytes / a.totalBytes);
  return (
    <div className="meters">
      <Meter label="CPU" value={percent(system.cpuPercent)} share={system.cpuPercent / 100} />
      <Meter label="Memória" value={`${gigabytes(system.memoryBytes)} de ${gigabytes(system.totalMemoryBytes)}`} share={system.memoryBytes / system.totalMemoryBytes} />
      {(allDisks ? disks : disks.slice(0, 1)).map(({ name, usedBytes, totalBytes }) => <Meter key={name} label={`Disco ${name.replace(/(?<=:)\\$/, "")}`} value={`${gigabytes(usedBytes)} de ${gigabytes(totalBytes)}`} share={usedBytes / totalBytes} />)}
    </div>
  );
}
