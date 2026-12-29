import type { ReactNode } from "react";
import type { MachineInfo } from "@web/api.ts";
import { PageHead } from "@/components/PageHead.tsx";
import { Empty, Panel } from "@/components/Panel.tsx";
import { Table } from "@/components/Table.tsx";
import { backupState, describeJob, whyNoDatabases } from "@/lib/databases.ts";
import { bytes } from "@/lib/files.ts";
import { shortKey } from "@/lib/format.ts";
import { databasePath } from "@/lib/route.ts";
import { usePanel } from "@/live/PanelContext.ts";

/** Os bancos que os apps usam, com a situação do backup de cada um. */
export function DatabasesPage(): ReactNode {
  const { machines } = usePanel();
  return (
    <>
      <PageHead title="Bancos de dados" note="Os PostgreSQL que os seus apps usam, achados nos .env" />
      {machines.map((machine) => <Panel key={machine.id} title={machines.length > 1 ? machine.name : undefined} flush><List machine={machine} /></Panel>)}
      {!machines.length && <Panel><Empty>Conecte um servidor para ver os bancos dele. <a href="#/servers">Ver como</a></Empty></Panel>}
    </>
  );
}

function List({ machine }: { machine: MachineInfo }): ReactNode {
  const reason = whyNoDatabases(machine);
  if (reason) return <Empty><p>{reason.text}</p>{reason.command && <p><code>{reason.command}</code></p>}</Empty>;
  return (
    <Table titles={["Banco", "Apps", "Tamanho", "Último backup", "Todo dia"]} empty="Nenhum app deste servidor tem um banco PostgreSQL no .env. São lidos o endereço inteiro, como DATABASE_URL, e as partes, como DB_HOST e DB_NAME." rows={machine.databases.map((db) => {
      const state = backupState(db, machine.now);
      return [
        <><a href={databasePath(machine.id, db.id)}><b>{db.name}</b></a><small className="db-place">{db.host}:{db.port}</small></>,
        db.apps.map(shortKey).join(", ") || "Nenhum app usa mais",
        db.problem ? <span className="bad" title={db.problem}>não conectou</span> : db.bytes === undefined ? "–" : bytes(db.bytes),
        db.job ? <span className="status" data-kind="wait"><i aria-hidden="true" />{describeJob(db.job)}</span> : <span className="status" data-kind={state.kind}><i aria-hidden="true" />{state.text}</span>,
        db.schedule ? `às ${db.schedule.time}` : <span className="muted">desligado</span>,
      ];
    })} />
  );
}
