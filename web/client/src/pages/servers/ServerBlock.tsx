import { useState, type ReactNode } from "react";
import type { MachineInfo } from "@web/api.ts";
import { Icon } from "@/components/Icon.tsx";
import { Menu } from "@/components/Menu.tsx";
import { offText } from "@/components/OffNotice.tsx";
import { canDo } from "@/lib/access.ts";
import { filesPath, openPage, projectPath, serverPath } from "@/lib/route.ts";
import { usePanel } from "@/live/PanelContext.ts";
import { useAppControls } from "@/live/useAppControls.ts";
import { groupProjects } from "@/pages/projects/groupProjects.ts";
import { RemoveMachine, RenewToken } from "./ServerDialogs.tsx";
import { ServerMeters, ServerStatus, specsOf } from "./ServerStatus.tsx";

/** Um computador: o que ele é, quanto está usando e os projetos que rodam nele. */
export function ServerBlock({ machine }: { machine: MachineInfo }): ReactNode {
  const { issues, openNewProject } = usePanel();
  const { apps, online, daemon, lastSeenAt } = machine;
  const working = online && daemon;
  const projects = groupProjects([machine], issues);
  return (
    <section className="block" aria-label={`Servidor ${machine.name}`}>
      <header>
        <div className="block-id">
          <h2><a href={serverPath(machine.id)}>{machine.name}</a></h2>
          <ServerStatus machine={machine} />
          <p className="block-meta"><span>{specsOf(machine) || machine.hostname}</span></p>
        </div>
        <dl className="figures">
          <div><dt>Projetos</dt><dd>{projects.length}</dd></div>
          <div><dt>Apps no ar</dt><dd>{apps.filter((app) => app.status === "online").length}<small> de {apps.length}</small></dd></div>
          <div><dt>Bancos</dt><dd>{machine.databases.length}</dd></div>
        </dl>
        <div className="block-tools"><ServerMenu machine={machine} /></div>
      </header>
      {!working && <p className="block-note">{online || lastSeenAt ? offText(machine) : "Esperando a primeira conexão. Se perdeu o comando, gere outro token no menu."}</p>}
      {working && machine.system && <div className="block-body"><ServerMeters machine={machine} allDisks /></div>}
      {projects.length > 0 && (
        <ul className="block-projects" aria-label="Projetos neste servidor">
          {projects.map(({ project, kind, label }) => <li key={project}><a href={projectPath(machine.id, project)} title={`${project}: ${label}`}><span className="status" data-kind={kind}><i aria-hidden="true" /></span>{project}<span className="sr-only">, {label}</span></a></li>)}
        </ul>
      )}
      {working && !apps.length && <p className="block-note">Nenhum projeto neste servidor ainda.{canDo(machine, "full") && <button type="button" onClick={() => openNewProject(machine.id)}><Icon name="plus" />Novo projeto</button>}</p>}
    </section>
  );
}

function ServerMenu({ machine }: { machine: MachineInfo }): ReactNode {
  const [dialog, setDialog] = useState<"token" | "remove">();
  const { start, stop, restart } = useAppControls();
  const { openTerminal, openNewProject, user } = usePanel();
  const operates = machine.apps.some((app) => canDo(machine, "operate", app.key));
  const placed = machine.apps.map((app) => ({ machine, app }));
  // Sem apps, ou com o PMX desligado, não há em que mexer.
  const idle = machine.apps.every((app) => app.off);
  return (
    <>
      <Menu label={`Ações de ${machine.name}`} items={[
        machine.terminal?.enabled && machine.terminal.files && { label: "Ver os arquivos", icon: "folder", onSelect: () => openPage(filesPath(machine.id)) },
        machine.terminal?.enabled && { label: "Abrir terminal", icon: "terminal", onSelect: () => openTerminal(machine.id) },
        machine.online && canDo(machine, "full") && { label: "Novo projeto", icon: "plus", onSelect: () => openNewProject(machine.id) },
        operates && { label: "Iniciar os parados", icon: "start", disabled: idle, onSelect: () => start(placed) },
        operates && { label: "Reiniciar todos os apps", icon: "restart", disabled: idle, onSelect: () => restart(placed) },
        operates && { label: "Parar todos os apps", icon: "stop", disabled: idle, onSelect: () => stop(placed) },
        user.owner && { label: "Gerar outro token", icon: "key", onSelect: () => setDialog("token") },
        user.owner && { label: "Remover do painel", icon: "trash", danger: true, onSelect: () => setDialog("remove") },
      ]} />
      {dialog === "token" && <RenewToken machine={machine} onClose={() => setDialog(undefined)} />}
      {dialog === "remove" && <RemoveMachine machine={machine} onClose={() => setDialog(undefined)} />}
    </>
  );
}
