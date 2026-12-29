import { useState, type ReactNode } from "react";
import type { MachineInfo } from "@web/api.ts";
import { AppActions } from "@/components/AppActions.tsx";
import { Icon } from "@/components/Icon.tsx";
import { Menu } from "@/components/Menu.tsx";
import { offText } from "@/components/OffNotice.tsx";
import { Status } from "@/components/Status.tsx";
import { canDo } from "@/lib/access.ts";
import { ago, count, duration, megabytes, percent, plural, splitKey } from "@/lib/format.ts";
import { describeLimit } from "@/lib/limits.ts";
import { appPath, serverPath } from "@/lib/route.ts";
import { targetOf } from "@/lib/target.ts";
import { usePanel } from "@/live/PanelContext.ts";
import { useAppControls } from "@/live/useAppControls.ts";
import { SyncTag } from "@/pages/sync/SyncNotices.tsx";
import type { Row } from "./processes.ts";
import { RemoveMachine, RenewToken } from "./ServerDialogs.tsx";
import { ServerMeters, ServerStatus } from "./ServerStatus.tsx";

/** Um computador: quanto está usando e, logo abaixo, os apps dele. `rows` são só os que passaram pelos filtros. */
export function ServerBlock({ machine, rows, opened }: { machine: MachineInfo; rows: Row[]; opened?: string }): ReactNode {
  const { openNewProject } = usePanel();
  const { apps, online, daemon, lastSeenAt } = machine;
  const running = apps.filter((app) => app.status === "online").length;
  const working = online && daemon;
  return (
    <section className="server-block" aria-label={`Servidor ${machine.name}`}>
      <header>
        <div className="server-id">
          <h2><a href={serverPath(machine.id)} title="Ver o histórico"><Icon name="servers" /><span>{machine.name}</span></a></h2>
          <ServerStatus machine={machine} />
          {apps.length > 0 && <small>{count(running)} de {plural(apps.length, "app", "apps")} rodando</small>}
        </div>
        {working && <ServerMeters machine={machine} />}
        <ServerMenu machine={machine} />
      </header>
      {!working && <p className="server-note"><span>{online || lastSeenAt ? offText(machine) : "Esperando a primeira conexão. Se perdeu o comando, gere outro token no menu."}</span></p>}
      {rows.length > 0 && (
        <table>
          <thead>
            <tr><th scope="col">App</th><th scope="col">Situação</th><th scope="col">CPU</th><th scope="col">Memória</th><th scope="col">No ar há</th><th aria-label="Ações" /></tr>
          </thead>
          <tbody>{rows.map((row) => <AppRow key={row.id} row={row} opened={opened === row.id} />)}</tbody>
        </table>
      )}
      {working && !apps.length && <p className="server-note">Nenhum app neste servidor ainda.{canDo(machine, "full") && <button type="button" onClick={() => openNewProject(machine.id)}><Icon name="plus" />Novo projeto</button>}</p>}
    </section>
  );
}

function AppRow({ row, opened }: { row: Row; opened: boolean }): ReactNode {
  const { busy, inspect } = usePanel();
  const { menu } = useAppControls();
  const { machine, app, id, issues } = row;
  const online = app.status === "online";
  const { project, name } = splitKey(app.key);
  const over = new Map(machine.overLimits.filter((o) => o.key === app.key).map((o) => [o.metric, describeLimit(o)]));
  const place = [project !== name && project, app.ports.length > 0 && `:${app.ports.join(", :")}`].filter(Boolean).join(" · ");
  const open = () => inspect(targetOf(row));
  const none = <span className="muted">–</span>;
  return (
    // A linha inteira abre os detalhes com o mouse. No teclado, é o botão com o nome.
    <tr data-opened={opened || undefined} onClick={() => getSelection()?.isCollapsed !== false && open()}>
      <td>
        <button type="button" className="app-name" aria-expanded={opened} onClick={(e) => { e.stopPropagation(); open(); }}>{name}</button>
        <SyncTag apps={[row]} />
        {place && <small>{place}</small>}
      </td>
      <td>
        <Status app={app} busy={busy.get(id)} />
        {issues > 0 && <a className="issue-count" href={appPath(machine.id, app.key, "issues")} onClick={(e) => e.stopPropagation()}>{plural(issues, "problema", "problemas")}</a>}
        {app.off && <small>{machine.online || !machine.lastSeenAt ? "PMX desligado" : `visto ${ago(machine.lastSeenAt)}`}</small>}
        {app.error && <small className="bad" title={app.error}>{app.error}</small>}
      </td>
      <td className={over.has("cpu") ? "bad" : undefined} title={over.get("cpu")}>{online ? percent(app.cpuPercent) : none}</td>
      <td className={over.has("memory") ? "bad" : undefined} title={over.get("memory")}>{online ? megabytes(app.memoryBytes) : none}</td>
      <td>{online && app.startedAt ? duration(machine.now - app.startedAt) : none}</td>
      <td onClick={(e) => e.stopPropagation()}><AppActions machine={machine} app={app} compact /><Menu label={`Mais ações de ${name}`} items={menu(row)} /></td>
    </tr>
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
        { label: "Ver o histórico", icon: "events", onSelect: () => { location.hash = serverPath(machine.id); } },
        machine.databases.length > 0 && { label: "Ver os bancos de dados", icon: "database", onSelect: () => { location.hash = "#/databases"; } },
        machine.terminal?.enabled && machine.terminal.files && { label: "Ver os arquivos", icon: "folder", onSelect: () => { location.hash = `#/files/${machine.id}`; } },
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
