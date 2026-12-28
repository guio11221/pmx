import { useState, type ReactNode } from "react";
import type { MachineInfo } from "@web/api.ts";
import { Icon } from "@/components/Icon.tsx";
import { Menu } from "@/components/Menu.tsx";
import { duration } from "@/lib/format.ts";
import { useAppControls } from "@/live/useAppControls.ts";
import { RemoveMachine, RenewToken } from "./ServerDialogs.tsx";
import { ServerMeters, ServerStatus } from "./ServerStatus.tsx";

/** Um computador. Clicar no nome mostra só os apps dele. */
export function ServerCard({ machine, chosen, onChoose }: { machine: MachineInfo; chosen: boolean; onChoose: () => void }): ReactNode {
  const [dialog, setDialog] = useState<"token" | "remove">();
  const { start, stop, restart } = useAppControls();
  const { system, apps } = machine;
  const placed = apps.map((app) => ({ machine, app }));
  const empty = emptyText(machine);
  const specs = [system && `${system.cpuModel} x${system.cores}`, system && `Node ${system.node.replace(/^v/, "")}`, machine.version && `PMX ${machine.version}`, system && `ligado há ${duration(system.uptimeMs)}`].filter(Boolean).join(" · ");
  return (
    <section className="server-card" data-chosen={chosen || undefined} aria-label={`Servidor ${machine.name}`}>
      <header>
        <button type="button" className="server-name" aria-pressed={chosen} title={chosen ? "Mostrar todos os servidores" : `Mostrar só ${machine.name}`} onClick={onChoose}><Icon name="servers" /><span>{machine.name}</span></button>
        <ServerStatus machine={machine} />
        <Menu label={`Ações de ${machine.name}`} items={[
          { label: "Iniciar os parados", icon: "start", disabled: !machine.online || !apps.length, onSelect: () => start(placed) },
          { label: "Reiniciar todos os apps", icon: "restart", disabled: !machine.online || !apps.length, onSelect: () => restart(placed) },
          { label: "Parar todos os apps", icon: "stop", disabled: !machine.online || !apps.length, onSelect: () => stop(placed) },
          { label: "Gerar outro token", icon: "key", onSelect: () => setDialog("token") },
          { label: "Remover do painel", icon: "trash", danger: true, onSelect: () => setDialog("remove") },
        ]} />
      </header>
      {empty ? <p className="muted">{empty}</p> : <ServerMeters machine={machine} />}
      {specs && <p className="muted server-specs" title={specs}>{specs}</p>}
      {dialog === "token" && <RenewToken machine={machine} onClose={() => setDialog(undefined)} />}
      {dialog === "remove" && <RemoveMachine machine={machine} onClose={() => setDialog(undefined)} />}
    </section>
  );
}

function emptyText({ online, daemon, lastSeenAt, apps }: MachineInfo): ReactNode {
  if (!online && !lastSeenAt) return "Esperando a primeira conexão. Se perdeu o comando, gere outro token no menu.";
  if (!online) return <>Volta sozinho quando o PMX abrir nessa máquina. Para conferir lá: <code>pmx link</code></>;
  if (!daemon) return <>O PMX está parado nessa máquina. Abra com <code>pmx start</code>.</>;
  return apps.length ? undefined : <>Nenhum app ainda. Na pasta do projeto, rode <code>pmx init</code> e <code>pmx start</code>.</>;
}
