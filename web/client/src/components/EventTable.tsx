import type { ReactNode } from "react";
import type { LogTarget } from "@web/api.ts";
import { EVENTS } from "@/lib/appStatus.ts";
import { clock, dayName, shortKey } from "@/lib/format.ts";
import { appPath } from "@/lib/route.ts";
import { isInProject } from "@/lib/target.ts";
import { usePanel } from "@/live/PanelContext.ts";
import { StatusLabel } from "./Status.tsx";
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
      titles={["Hora", "O quê", ...(target ? [] : ["App", "Servidor"]), "Detalhe"]}
      groups={events.map(({ event }) => dayName(event.at))}
      empty="Nada aconteceu ainda, ou nenhum servidor está conectado."
      rows={events.map(({ machine, event }) => [
        <time className="muted">{clock(event.at)}</time>,
        <StatusLabel kind={EVENTS[event.type]?.kind ?? "off"}>{EVENTS[event.type]?.label ?? event.type}</StatusLabel>,
        ...(target ? [] : [<a href={appPath(machine.id, event.app)}>{shortKey(event.app)}</a>, machine.name]),
        event.detail && <code className="muted">{event.detail}</code>,
      ])}
    />
  );
}
