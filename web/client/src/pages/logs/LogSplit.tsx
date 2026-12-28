import type { ReactNode } from "react";
import type { LogTarget } from "@web/api.ts";
import { AppActions } from "@/components/AppActions.tsx";
import { Menu } from "@/components/Menu.tsx";
import { Status } from "@/components/Status.tsx";
import { appPath } from "@/lib/route.ts";
import { targetId } from "@/lib/target.ts";
import { usePanel } from "@/live/PanelContext.ts";
import { useAppControls } from "@/live/useAppControls.ts";
import type { LogEntry } from "@/live/useLive.ts";
import { LogPane } from "./LogPane.tsx";
import type { LevelFilter } from "./records.ts";

/** Cada app em um quadro, com os controles dele. A busca e o nível valem para todos. */
export function LogSplit({ log, targets, names, query, level }: { log: LogEntry[]; targets: LogTarget[]; names: ReadonlyMap<string, string>; query: string; level: LevelFilter }): ReactNode {
  const { machines, busy } = usePanel();
  const { menu } = useAppControls();
  return (
    <div className="log-split" data-count={Math.min(targets.length, 3)}>
      {targets.map((target) => {
        const id = targetId(target);
        const machine = machines.find((m) => m.id === target.machineId);
        const app = machine?.apps.find((a) => a.key === target.key);
        const name = names.get(id) ?? target.key;
        return (
          <section key={id} aria-label={`Log de ${name}`}>
            <header>
              <h3><a href={appPath(target.machineId, target.key, "logs")}>{name}</a></h3>
              {app && <Status app={app} busy={busy.get(id)} />}
              {machine && app && <div className="row-end"><AppActions machine={machine} app={app} compact /><Menu label={`Mais ações de ${name}`} items={menu({ machine, app }).filter((item) => item && !/^Ver|^Config/.test(item.label))} /></div>}
            </header>
            <LogPane log={log} target={target} online={machine?.online ?? false} query={query} level={level} />
          </section>
        );
      })}
    </div>
  );
}
