import type { ReactNode } from "react";
import { MAX_LOGS, type LogTarget, type MachineInfo } from "../../shared/api.ts";
import { LogView } from "./LogView.tsx";
import { targetId, type LogEntry } from "./useLive.ts";

interface Props {
  machines: MachineInfo[];
  targets: LogTarget[];
  log: LogEntry[];
  onChange: (targets: LogTarget[]) => void;
}

/** O log de vários apps juntos, na ordem em que as linhas chegam. */
export function LogsPage({ machines, targets, log, onChange }: Props): ReactNode {
  const chosen = new Set(targets.map(targetId));
  const online = machines.filter((m) => m.online);
  return (
    <>
      <header className="page-head"><h1>Logs</h1></header>
      <div className="chips" role="group" aria-label="Apps no log">
        {online.flatMap((machine) => machine.apps.map(({ key }) => {
          const target = { machineId: machine.id, key };
          const on = chosen.has(targetId(target));
          return (
            <button key={targetId(target)} type="button" aria-pressed={on} disabled={!on && targets.length >= MAX_LOGS}
              onClick={() => onChange(on ? targets.filter((t) => targetId(t) !== targetId(target)) : [...targets, target])}>
              {key}{online.length > 1 && <span className="muted"> {machine.name}</span>}
            </button>
          );
        }))}
      </div>
      {targets.length ? <LogView log={log} online={online.length > 0} showApp /> : <p className="panel muted">{online.length ? "Escolha pelo menos um app acima." : "Nenhum servidor conectado agora."}</p>}
    </>
  );
}
