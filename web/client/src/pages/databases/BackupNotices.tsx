import type { ReactNode } from "react";
import { Icon } from "@/components/Icon.tsx";
import { describeResult } from "@/lib/databases.ts";
import { databasePath } from "@/lib/route.ts";
import { usePanel } from "@/live/PanelContext.ts";

/** Os bancos cujo último backup automático falhou. */
export function BackupNotices(): ReactNode {
  const { machines } = usePanel();
  const shown = machines.flatMap((machine) => machine.databases.filter(({ last }) => last?.auto && last.problem && !last.retrying).map((db) => ({ machine, db })));
  if (!shown.length) return null;
  return (
    <ul className="sync-notices" aria-label="Backups com problema">
      {shown.map(({ machine, db }) => (
        <li key={`${machine.id} ${db.id}`} data-needs>
          <Icon name="database" />
          <p><b>{db.name}</b><span>{describeResult(db.last!)}</span><small>{machine.name}</small></p>
          <a className="button" href={databasePath(machine.id, db.id)}>Resolver</a>
        </li>
      ))}
    </ul>
  );
}
