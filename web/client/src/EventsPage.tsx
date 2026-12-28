import type { ReactNode } from "react";
import type { MachineInfo } from "../../shared/api.ts";
import { dateTime, EVENTS } from "./format.ts";
import { appPath } from "./route.ts";
import { Table } from "./Table.tsx";

/** O que aconteceu com os apps, do mais novo para o mais antigo. Com `appKey`, só com ele. */
export function EventsPage({ machines, appKey }: { machines: MachineInfo[]; appKey?: string }): ReactNode {
  const events = machines
    .flatMap((machine) => machine.events.map((event) => ({ machine, event })))
    .filter(({ event }) => !appKey || event.app === appKey)
    .sort((a, b) => b.event.at - a.event.at);
  return (
    <>
      {!appKey && <header className="page-head"><h1>Eventos</h1></header>}
      <section className="panel">
        <Table
          titles={["Quando", ...(appKey ? [] : ["App", "Servidor"]), "O quê", "Detalhe"]}
          empty="Nada aconteceu ainda, ou nenhum servidor está conectado."
          rows={events.map(({ machine, event }) => [
            dateTime(event.at),
            ...(appKey ? [] : [<a href={appPath(machine.id, event.app)}>{event.app}</a>, machine.name]),
            <span className={EVENTS[event.type]?.bad ? "bad" : ""}>{EVENTS[event.type]?.label ?? event.type}</span>,
            event.detail ?? "",
          ])}
        />
      </section>
    </>
  );
}
