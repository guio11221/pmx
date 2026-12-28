import { useMemo } from "react";
import type { LogTarget, MachineInfo } from "@web/api.ts";
import { EVENTS } from "@/lib/appStatus.ts";
import { targetId } from "@/lib/target.ts";
import { usePanel } from "@/live/PanelContext.ts";
import type { LogEntry } from "@/live/useLive.ts";
import { buildRecords, type LogRecord } from "./records.ts";

/** O log pronto para mostrar, com o que o PMX registrou sobre os apps no lugar certo. */
export function useRecords(log: LogEntry[], targets: LogTarget[]): LogRecord[] {
  const { machines } = usePanel();
  return useMemo(() => buildRecords(log, log.length ? eventRecords(machines, targets) : []), [log, machines, targets]);
}

function eventRecords(machines: MachineInfo[], targets: LogTarget[]): LogRecord[] {
  const wanted = new Set(targets.map(targetId));
  return machines.flatMap(({ id: machineId, events }) => events
    .filter((e) => wanted.has(targetId({ machineId, key: e.app })))
    .map((e) => {
      const { label, kind } = EVENTS[e.type] ?? { label: e.type };
      const message = `${e.app} ${label}${e.detail ? `: ${e.detail}` : ""}`;
      return { id: `${machineId} ${e.app} ${e.at} ${e.type}`, machineId, key: e.app, level: kind === "bad" ? "error" : "info", at: e.at, order: e.at, message, raw: message, signature: message, more: [], fields: [], event: true };
    }));
}
