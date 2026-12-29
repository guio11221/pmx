import { useState, type ReactNode } from "react";
import type { MachineInfo } from "@web/api.ts";
import { Icon } from "@/components/Icon.tsx";
import { Menu } from "@/components/Menu.tsx";
import { offText } from "@/components/OffNotice.tsx";
import { serverPath } from "@/lib/route.ts";
import { usePanel } from "@/live/PanelContext.ts";
import { useAppControls } from "@/live/useAppControls.ts";
import { RemoveMachine, RenewToken } from "./ServerDialogs.tsx";
import { ServerMeters, ServerStatus, specsOf } from "./ServerStatus.tsx";

/** Um computador por linha. Clicar no nome mostra só os apps dele. */
export function ServerRow({ machine, chosen, onChoose }: { machine: MachineInfo; chosen: boolean; onChoose: () => void }): ReactNode {
  const [dialog, setDialog] = useState<"token" | "remove">();
  const { start, stop, restart } = useAppControls();
  const { openTerminal, openNewProject } = usePanel();
  const { apps } = machine;
  const placed = apps.map((app) => ({ machine, app }));
  // Sem apps, ou com o PMX desligado, não há em que mexer.
  const idle = apps.every((app) => app.off);
  const empty = emptyText(machine);
  const specs = specsOf(machine);
  return (
    <section className="server-row" data-chosen={chosen || undefined} aria-label={`Servidor ${machine.name}`}>
      <div className="server-id">
        <button type="button" className="server-name" aria-pressed={chosen} title={chosen ? "Mostrar todos os servidores" : `Mostrar só ${machine.name}`} onClick={onChoose}><Icon name="servers" /><span>{machine.name}</span></button>
        <ServerStatus machine={machine} />
        {specs && <p className="muted server-specs" title={specs}>{specs}</p>}
      </div>
      {empty ? <p className="muted">{empty}</p> : <ServerMeters machine={machine} />}
      <Menu label={`Ações de ${machine.name}`} items={[
        { label: "Ver o histórico", icon: "events", onSelect: () => { location.hash = serverPath(machine.id); } },
        machine.databases.length > 0 && { label: "Ver os bancos de dados", icon: "database", onSelect: () => { location.hash = "#/databases"; } },
        machine.terminal?.enabled && machine.terminal.files && { label: "Ver os arquivos", icon: "folder", onSelect: () => { location.hash = `#/files/${machine.id}`; } },
        machine.terminal?.enabled && { label: "Abrir terminal", icon: "terminal", onSelect: () => openTerminal(machine.id) },
        machine.online && { label: "Novo projeto", icon: "plus", onSelect: () => openNewProject(machine.id) },
        { label: "Iniciar os parados", icon: "start", disabled: idle, onSelect: () => start(placed) },
        { label: "Reiniciar todos os apps", icon: "restart", disabled: idle, onSelect: () => restart(placed) },
        { label: "Parar todos os apps", icon: "stop", disabled: idle, onSelect: () => stop(placed) },
        { label: "Gerar outro token", icon: "key", onSelect: () => setDialog("token") },
        { label: "Remover do painel", icon: "trash", danger: true, onSelect: () => setDialog("remove") },
      ]} />
      {dialog === "token" && <RenewToken machine={machine} onClose={() => setDialog(undefined)} />}
      {dialog === "remove" && <RemoveMachine machine={machine} onClose={() => setDialog(undefined)} />}
    </section>
  );
}

function emptyText(machine: MachineInfo): ReactNode {
  const { online, daemon, lastSeenAt, apps } = machine;
  if (!online && !lastSeenAt) return "Esperando a primeira conexão. Se perdeu o comando, gere outro token no menu.";
  if (!online || !daemon) return offText(machine);
  return apps.length ? undefined : <>Nenhum app ainda. Crie um em <b>Novo projeto</b> ou, na pasta do projeto, rode <code>pmx init</code> e <code>pmx start</code>.</>;
}
