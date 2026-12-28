import type { ReactNode } from "react";
import type { MachineInfo } from "@web/api.ts";
import { Meter } from "@/components/Meter.tsx";
import { StatusLabel } from "@/components/Status.tsx";
import { ago, gigabytes, percent } from "@/lib/format.ts";

export function ServerStatus({ machine: { online, daemon, lastSeenAt } }: { machine: MachineInfo }): ReactNode {
  if (!online) return <StatusLabel kind="bad">{lastSeenAt ? `desconectado ${ago(lastSeenAt)}` : "nunca se conectou"}</StatusLabel>;
  return daemon ? <StatusLabel kind="ok">conectado</StatusLabel> : <StatusLabel kind="wait">PMX parado</StatusLabel>;
}

/** CPU e memória do computador inteiro. */
export function ServerMeters({ machine: { system } }: { machine: MachineInfo }): ReactNode {
  if (!system) return null;
  return (
    <div className="meters">
      <Meter label="CPU" value={percent(system.cpuPercent)} share={system.cpuPercent / 100} />
      <Meter label="Memória" value={`${gigabytes(system.memoryBytes)} de ${gigabytes(system.totalMemoryBytes)}`} share={system.memoryBytes / system.totalMemoryBytes} />
    </div>
  );
}
