import type { ReactNode } from "react";
import { Icon } from "@/components/Icon.tsx";
import { OffNotice } from "@/components/OffNotice.tsx";
import { PageHead } from "@/components/PageHead.tsx";
import { Empty, Panel } from "@/components/Panel.tsx";
import { splitPath, whyNoFiles } from "@/lib/files.ts";
import { shortKey } from "@/lib/format.ts";
import { projectsIn } from "@/lib/projectRoot.ts";
import { filesPath } from "@/lib/route.ts";
import { usePanel } from "@/live/PanelContext.ts";
import { NoAccess } from "./NoAccess.tsx";
import { Workspace } from "./Workspace.tsx";

/** Os arquivos dos servidores. Sem uma pasta, mostra os projetos para escolher um. */
export function FilesPage({ machineId, folder, file, at }: { machineId?: string; folder?: string; file?: string; at?: string }): ReactNode {
  const { machines } = usePanel();
  const machine = machines.find((m) => m.id === machineId);
  if (machine && folder !== undefined && !whyNoFiles(machine)) return <Workspace key={machine.id} machine={machine} folder={folder} file={file} at={at} />;
  return (
    <>
      <PageHead title={machine ? machine.name : "Arquivos"} trail={machine && [{ label: "Arquivos", href: "/files" }]} note="Escolha um projeto para abrir" />
      <OffNotice machines={(machine ? [machine] : machines).filter((m) => !whyNoFiles(m))} />
      {(machine ? [machine] : machines).map((m) => (
        <Panel key={m.id} title={m.name} flush>
          {whyNoFiles(m) ? <NoAccess machine={m} /> : (
            <ul className="places">
              {projectsIn(m).map(({ root, apps }) => <li key={root}><a href={filesPath(m.id, root)}><span className="file-icon" data-kind="folder"><Icon name="folder" /></span><span><b>{splitPath(root).name}</b><small>{[apps.map(shortKey).join(", "), root].filter((text) => text !== splitPath(root).name).join(" · ")}</small></span></a></li>)}
              <li><a href={filesPath(m.id, "")}><span className="file-icon"><Icon name="user" /></span><span><b>Pasta do usuário {m.terminal!.user}</b><small>Para o que fica fora dos projetos</small></span></a></li>
            </ul>
          )}
        </Panel>
      ))}
      {!machines.length && <Panel><Empty>Conecte um servidor para ver os arquivos dele. <a href="/servers">Ver como</a></Empty></Panel>}
    </>
  );
}
