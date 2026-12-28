import type { ReactNode } from "react";
import type { LogTarget } from "@web/api.ts";
import { Empty, Panel } from "@/components/Panel.tsx";
import { placedApps } from "@/lib/target.ts";
import { usePanel } from "@/live/PanelContext.ts";
import type { LogEntry } from "@/live/useLive.ts";
import { LogExplorer } from "./LogExplorer.tsx";

/** Tudo o que os apps escrevem, em um log só, como no `pmx logs`. */
export function LogsPage({ targets, log }: { targets: LogTarget[]; log: LogEntry[] }): ReactNode {
  const online = usePanel().machines.filter((m) => m.online);
  const total = placedApps(online).length;
  return (
    <>
      <h1 className="sr-only">Logs</h1>
      {total > targets.length && targets.length > 0 && <p className="muted">Mostrando {targets.length} de {total} apps. Os outros estão na página de cada projeto.</p>}
      {targets.length ? <LogExplorer log={log} targets={targets} online />
        : <Panel><Empty>{online.length ? "Nenhum app nos servidores conectados." : "Nenhum servidor conectado agora."}</Empty></Panel>}
    </>
  );
}
