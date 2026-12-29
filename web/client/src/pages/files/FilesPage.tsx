import type { ReactNode } from "react";
import { Icon } from "@/components/Icon.tsx";
import { PageHead } from "@/components/PageHead.tsx";
import { Empty, Panel } from "@/components/Panel.tsx";
import { appFolders, whyNoFiles } from "@/lib/files.ts";
import { shortKey } from "@/lib/format.ts";
import { filesPath } from "@/lib/route.ts";
import { usePanel } from "@/live/PanelContext.ts";
import { NoAccess } from "./NoAccess.tsx";
import { Workspace } from "./Workspace.tsx";

/** Os arquivos dos servidores. Sem uma pasta, mostra por onde começar. */
export function FilesPage({ machineId, folder, file }: { machineId?: string; folder?: string; file?: string }): ReactNode {
  const { machines } = usePanel();
  const machine = machines.find((m) => m.id === machineId);
  if (machine && !whyNoFiles(machine)) return <Workspace key={machine.id} machine={machine} folder={folder ?? ""} file={file} />;
  return (
    <>
      <PageHead title="Arquivos" />
      {(machine ? [machine] : machines).map((m) => (
        <Panel key={m.id} title={m.name} flush>
          {whyNoFiles(m) ? <NoAccess machine={m} /> : (
            <ul className="places">
              {appFolders(m).map(({ path, apps }) => <li key={path}><a href={filesPath(m.id, path)}><span className="file-icon" data-kind="folder"><Icon name="folder" /></span><span><b>{apps.map(shortKey).join(", ")}</b><small>{path}</small></span></a></li>)}
              <li><a href={filesPath(m.id, "")}><span className="file-icon"><Icon name="user" /></span><span><b>Pasta do usuário {m.terminal!.user}</b><small>Todas as outras pastas ficam a partir daqui</small></span></a></li>
            </ul>
          )}
        </Panel>
      ))}
      {!machines.length && <Panel><Empty>Conecte um servidor para ver os arquivos dele. <a href="#/servers">Ver como</a></Empty></Panel>}
    </>
  );
}
