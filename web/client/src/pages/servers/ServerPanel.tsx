import { useState, type ReactNode } from "react";
import type { LinkAction, LinkApp } from "@pmx/link.ts";
import type { MachineInfo } from "@web/api.ts";
import { Empty } from "@/components/Panel.tsx";
import { isActive } from "@/lib/appStatus.ts";
import { duration, plural, splitKey } from "@/lib/format.ts";
import { usePanel } from "@/live/PanelContext.ts";
import { AppRow, AppRowTitles } from "./AppRow.tsx";
import { RemoveMachine, RenewToken } from "./ServerDialogs.tsx";
import { ServerMeters, ServerStatus } from "./ServerStatus.tsx";

export function ServerPanel({ machine, openApps }: { machine: MachineInfo; openApps: boolean }): ReactNode {
  const [dialog, setDialog] = useState<"token" | "remove">();
  const { system } = machine;
  const projects = [...Map.groupBy(machine.apps, (a) => splitKey(a.key).project)];
  const specs = [
    machine.hostname,
    system && `${system.cpuModel} x${system.cores}`,
    system && `Node ${system.node}`,
    machine.version && `PMX ${machine.version}`,
    system && `ligado há ${duration(system.uptimeMs)}`,
  ].filter(Boolean);
  return (
    <section className="panel flush server" aria-label={`Servidor ${machine.name}`}>
      <header className="server-head">
        <div className="server-name">
          <h2>{machine.name}</h2>
          <ServerStatus machine={machine} />
          {specs.length > 0 && <p className="muted">{specs.map((spec) => <span key={spec}>{spec}</span>)}</p>}
        </div>
        <ServerMeters machine={machine} />
        <div className="buttons quiet">
          <button type="button" onClick={() => setDialog("token")}>Token</button>
          <button type="button" className="danger" onClick={() => setDialog("remove")}>Remover</button>
        </div>
      </header>
      {machine.apps.length > 0 && <AppRowTitles />}
      {projects.map(([project, apps]) => (
        <section key={project} aria-label={`Projeto ${project}`}>
          <ProjectHead machine={machine} project={project} apps={apps} />
          {apps.map((app) => <AppRow key={app.key} machine={machine} app={app} startOpen={openApps} />)}
        </section>
      ))}
      {!machine.apps.length && <Empty>{emptyText(machine)}</Empty>}
      {dialog === "token" && <RenewToken machine={machine} onClose={() => setDialog(undefined)} />}
      {dialog === "remove" && <RemoveMachine machine={machine} onClose={() => setDialog(undefined)} />}
    </section>
  );
}

/** O nome do projeto e as ações sobre todos os apps dele. */
function ProjectHead({ machine, project, apps }: { machine: MachineInfo; project: string; apps: LinkApp[] }): ReactNode {
  const { act } = usePanel();
  const active = apps.filter(isActive).map((a) => a.key);
  const idle = apps.filter((a) => !isActive(a)).map((a) => a.key);
  const all = (label: string, method: LinkAction, keys: string[]) => keys.length > 0 && <button type="button" onClick={() => act(machine.id, method, keys)}>{label}</button>;
  return (
    <header className="project-head">
      <h3>{project}</h3>
      <span className="muted">{apps.filter((a) => a.status === "online").length} de {plural(apps.length, "app", "apps")} rodando</span>
      {apps.length > 1 && (
        <div className="buttons quiet">
          {all("Iniciar todos", "start", idle)}
          {all("Reiniciar todos", "restart", active)}
          {all("Parar todos", "stop", active)}
        </div>
      )}
    </header>
  );
}

function emptyText({ online, daemon, lastSeenAt }: MachineInfo): ReactNode {
  if (!online && !lastSeenAt) return "Esperando a primeira conexão. Se perdeu o comando, gere outro em Token.";
  if (!online) return <>Volta sozinho quando o PMX abrir nessa máquina. Para conferir lá: <code>pmx link</code></>;
  if (!daemon) return <>O PMX está parado nessa máquina. Abra com <code>pmx start</code>.</>;
  return <>Nenhum app ainda. Na pasta do projeto, rode <code>pmx init</code> e <code>pmx start</code>.</>;
}
