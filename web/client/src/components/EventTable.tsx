import type { ReactNode } from "react";
import type { LogTarget } from "@web/api.ts";
import { EVENTS } from "@/lib/appStatus.ts";
import { clock, dayName, shortKey } from "@/lib/format.ts";
import { appPath } from "@/lib/route.ts";
import { isInProject } from "@/lib/target.ts";
import { usePanel } from "@/live/PanelContext.ts";
import { StatusLabel } from "./Status.tsx";
import { Table } from "./Table.tsx";

/** O que aconteceu com os apps, do mais novo para o mais antigo. Com `target` ou `place`, só com o app ou o projeto dele. */
export function EventTable({ target, place, limit }: { target?: LogTarget; place?: { machineId: string; project: string }; limit?: number }): ReactNode {
  const events = usePanel().machines
    .filter((m) => m.id === (target ?? place)?.machineId || (!target && !place))
    .flatMap((machine) => machine.events.map((event) => ({ machine, event })))
    .filter(({ event }) => (!target || event.app === target.key) && (!place || isInProject(event.app, place.project)))
    .sort((a, b) => b.event.at - a.event.at)
    .slice(0, limit);
  return (
    <Table
      titles={["Hora", "O quê", ...(target ? [] : ["App", ...(place ? [] : ["Servidor"])]), "Detalhe"]}
      groups={events.map(({ event }) => dayName(event.at))}
      empty="Nada aconteceu ainda, ou nenhum servidor está conectado."
      rows={events.map(({ machine, event }) => [
        <time className="muted">{clock(event.at)}</time>,
        <StatusLabel kind={EVENTS[event.type]?.kind ?? "off"}>{EVENTS[event.type]?.label ?? event.type}</StatusLabel>,
        ...(target ? [] : [<a href={appPath(machine.id, event.app)}>{shortKey(event.app)}</a>, ...(place ? [] : [machine.name])]),
        event.detail && <code className="muted">{event.detail}</code>,
      ])}
    />
  );
}
