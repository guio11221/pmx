import type { ReactNode } from "react";
import type { LogTarget } from "@web/api.ts";
import { PageHead } from "@/components/PageHead.tsx";
import { Empty, Panel } from "@/components/Panel.tsx";
import { usePanel } from "@/live/PanelContext.ts";
import type { LogEntry } from "@/live/useLive.ts";
import { AppPicker } from "./AppPicker.tsx";
import { LogExplorer } from "./LogExplorer.tsx";

/** O log de um projeto inteiro, ou de apps de vários, em uma linha do tempo só. */
export function LogsPage({ targets, log, onChange }: { targets: LogTarget[]; log: LogEntry[]; onChange: (targets: LogTarget[]) => void }): ReactNode {
  const online = usePanel().machines.filter((m) => m.online);
  return (
    <>
      <PageHead title="Logs" note="Ao vivo, com os apps de um projeto em uma linha do tempo só" />
      <div className="logs-layout">
        <AppPicker machines={online} targets={targets} onChange={onChange} />
        {targets.length ? <LogExplorer log={log} targets={targets} online={online.length > 0} />
          : <Panel><Empty>{online.length ? "Escolha um projeto ou um app na lista." : "Nenhum servidor conectado agora."}</Empty></Panel>}
      </div>
    </>
  );
}
