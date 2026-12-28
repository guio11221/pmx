import type { ReactNode } from "react";
import type { LogTarget } from "@web/api.ts";
import { EVENTS } from "@/lib/appStatus.ts";
import { dateTime } from "@/lib/format.ts";
import { appPath } from "@/lib/route.ts";
import { isInProject } from "@/lib/target.ts";
import { usePanel } from "@/live/PanelContext.ts";
import { Table } from "./Table.tsx";

/** O que aconteceu com os apps, do mais novo para o mais antigo. Com `target` ou `project`, só com ele. */
export function EventTable({ target, project, limit }: { target?: LogTarget; project?: string; limit?: number }): ReactNode {
  const events = usePanel().machines
    .filter((m) => !target || m.id === target.machineId)
    .flatMap((machine) => machine.events.map((event) => ({ machine, event })))
    .filter(({ event }) => (!target || event.app === target.key) && (!project || isInProject(event.app, project)))
    .sort((a, b) => b.event.at - a.event.at)
    .slice(0, limit);
  return (
    <Table
      titles={["Quando", ...(target ? [] : ["App", "Servidor"]), "O quê", "Detalhe"]}
      empty="Nada aconteceu ainda, ou nenhum servidor está conectado."
      rows={events.map(({ machine, event }) => [
        <time className="muted">{dateTime(event.at)}</time>,
        ...(target ? [] : [<a href={appPath(machine.id, event.app)}>{event.app}</a>, machine.name]),
        <span className={EVENTS[event.type]?.bad ? "bad" : ""}>{EVENTS[event.type]?.label ?? event.type}</span>,
        event.detail ?? "",
      ])}
    />
  );
}
