import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from "react";
import type { MachineInfo, UserInfo } from "@web/api.ts";
import { Dialog } from "@/components/Dialog.tsx";
import { CodeField, Field, Form } from "@/components/Form.tsx";
import { Icon } from "@/components/Icon.tsx";
import { Menu } from "@/components/Menu.tsx";
import { canDo, NO_SERVER_ACCESS } from "@/lib/access.ts";
import { api } from "@/lib/api.ts";
import { isUnsafe } from "@/lib/browser.ts";
import { copyText } from "@/lib/copy.ts";
import { splitPath } from "@/lib/files.ts";
import { ago, splitKey } from "@/lib/format.ts";
import { chromeOf, shellPlace, THEMES } from "@/lib/terminalLook.ts";
import { useApi } from "@/lib/useApi.ts";
import { usePanel } from "@/live/PanelContext.ts";
import { CommandPicker } from "./CommandPicker.tsx";
import { FindBar } from "./FindBar.tsx";
import { LookPanel } from "./LookPanel.tsx";
import { MAX_PANES, type TerminalCenter, type TerminalTab } from "./TerminalCenter.ts";

const STATES = { opening: "abrindo…", open: "conectado", waiting: "sem conexão", locked: "bloqueado", ended: "encerrado" };
const KINDS = { opening: "wait", open: "ok", waiting: "wait", locked: "wait", ended: "off" };

/** Só aparecem no toque ou em uma janela estreita. */
const KEYS: Array<[label: string, key: string, name?: string]> = [
  ["Esc", "\x1b"], ["Tab", "\t"], ["^C", "\x03", "Ctrl C, interromper"], ["^D", "\x04", "Ctrl D, sair"],
  ["←", "\x1b[D", "Esquerda"], ["↑", "\x1b[A", "Cima"], ["↓", "\x1b[B", "Baixo"], ["→", "\x1b[C", "Direita"],
];

interface Props {
  center: TerminalCenter;
  /** Está embaixo de outra tela. Esconde sem fechar nada. */
  onHide?: () => void;
}

/** O terminal dos servidores. Cada aba tem um shell, ou até quatro lado a lado. */
export function TerminalPage({ center, onHide }: Props): ReactNode {
  const { machines, confirm, notify, fail } = usePanel();
  const { tabs, active, together, look } = useSyncExternalStore(center.subscribe, center.getSnapshot);
  const page = useRef<HTMLDivElement>(null);
  const [full, setFull] = useState(false);
  const [finding, setFinding] = useState<string>();
  const [picking, setPicking] = useState(false);
  const [dressing, setDressing] = useState(false);
  const theme = THEMES[look.theme];
  const chrome = useMemo(() => ({ ...chromeOf(theme), colorScheme: theme.light ? "light" : "dark" }) as CSSProperties, [theme]);
  const [renaming, setRenaming] = useState<TerminalTab>();
  const current = tabs.find((tab) => tab.id === active);
  const panes = tabs.filter((tab) => tab.group === current?.group);
  const groups = [...Map.groupBy(tabs, (tab) => tab.group).values()];
  const machineOf = (tab: TerminalTab) => machines.find((m) => m.id === tab.machineId);
  const nameOf = (tab: TerminalTab) => tab.name ?? (tab.key ? splitKey(tab.key).name : (tab.folder && splitPath(tab.folder).name) || machineOf(tab)?.name || "Servidor");
  const ready = machines.filter((m) => m.terminal?.enabled);
  const canSplit = current !== undefined && panes.length < MAX_PANES;

  useEffect(() => {
    const onChange = () => setFull(document.fullscreenElement === page.current);
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);
  useEffect(() => {
    center.onShortcut = (shortcut) => {
      const id = center.getSnapshot().active;
      if (!id) return;
      if (shortcut === "find") setFinding(id);
      else if (shortcut === "split") center.split(id);
      else if (shortcut === "commands") setPicking(true);
      else center.move(shortcut === "next" ? 1 : -1);
    };
    return () => { center.onShortcut = () => undefined; };
  }, [center]);

  const close = async (closing: TerminalTab[]) => {
    const running = closing.filter(({ state }) => state === "open" || state === "waiting");
    const title = closing.length > 1 ? `Fechar os ${closing.length} terminais desta aba?` : `Fechar o terminal de ${nameOf(closing[0]!)}?`;
    if (running.length && !(await confirm({ title, text: "O que estiver rodando é encerrado. Os apps do PMX continuam.", button: closing.length > 1 ? "Fechar todos" : "Fechar terminal" }))) return;
    for (const { id } of closing) center.close(id);
  };
  const copyAll = async (id: string) => {
    if (await copyText(center.screen(id)!.text())) notify("Copiado");
    else fail("O navegador não deixou copiar.");
  };
  const save = (tab: TerminalTab) => {
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([center.screen(tab.id)!.text()], { type: "text/plain" }));
    link.download = `terminal-${nameOf(tab).replace(/[^\p{L}\p{N}._-]+/gu, "-")}.txt`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
  };

  return (
    <div className="term-page" data-look={look.theme} ref={page} style={chrome}>
      <header className="term-bar">
        <h1 className="sr-only">Terminal</h1>
        <div className="term-tabs">
          {groups.map((group) => {
            const isActive = group[0]!.group === current?.group;
            const names = [...Map.groupBy(group, nameOf)].map(([name, same]) => (same.length > 1 ? `${name} (${same.length})` : name)).join(" | ");
            const worst = group.find(({ state }) => state !== "open") ?? group[0]!;
            return (
              <div key={group[0]!.group} className="term-tab" data-active={isActive || undefined} onAuxClick={(e) => { if (e.button === 1) void close(group); }}>
                <button type="button" aria-pressed={isActive} title={group.map((tab) => tab.title ?? nameOf(tab)).join("\n")} onClick={() => center.selectGroup(group[0]!.group)} onDoubleClick={() => setRenaming(isActive ? current : group[0])}>
                  <span className="status" data-kind={KINDS[worst.state]}><i aria-hidden="true" /></span><span>{names}</span>
                  {group.some(({ news }) => news) && <i className="term-news" title="Tem algo novo"><span className="sr-only">, com algo novo</span></i>}
                </button>
                <button type="button" className="icon-button" aria-label={`Fechar o terminal de ${names}`} title="Fechar" onClick={() => void close(group)}><Icon name="close" /></button>
              </div>
            );
          })}
          {tabs.length > 0 && (ready.length > 1
            ? <Menu label="Abrir outro terminal" icon="plus" items={ready.map((m) => ({ label: m.name, icon: "servers" as const, onSelect: () => center.open(m.id) }))} />
            : ready.map((m) => <button key={m.id} type="button" className="icon-button" aria-label="Abrir outro terminal" title="Abrir outro terminal" onClick={() => center.open(m.id)}><Icon name="plus" /></button>))}
        </div>
        <div className="term-tools">
          {current && (
            <>
              <button type="button" className="icon-button" disabled={!canSplit} aria-label="Dividir" title="Dividir (Ctrl Shift D)" onClick={() => center.split(current.id)}><Icon name="split" /></button>
              <button type="button" className="icon-button" aria-label="Buscar no terminal" title="Buscar (Ctrl Shift F)" aria-pressed={finding === current.id} onClick={() => setFinding(finding === current.id ? undefined : current.id)}><Icon name="search" /></button>
              <button type="button" className="icon-button" aria-label="Comandos salvos" title="Comandos salvos (Ctrl Shift S)" onClick={() => setPicking(true)}><Icon name="archive" /></button>
              <Menu label="Mais ações do terminal" items={[
                { label: "Renomear", icon: "file", onSelect: () => setRenaming(current) },
                panes.length > 1 && { label: together === current.group ? "Parar de digitar em todos" : "Digitar em todos desta aba", icon: "copy", onSelect: () => { center.typeTogether(together === current.group ? undefined : current.group); center.focus(current.id); } },
                { label: "Copiar tudo", icon: "copy", onSelect: () => void copyAll(current.id) },
                { label: "Baixar como texto", icon: "download", onSelect: () => save(current) },
                { label: "Limpar a tela", icon: "trash", onSelect: () => center.screen(current.id)?.clear() },
              ]} />
            </>
          )}
          <button type="button" className="icon-button" aria-label="Aparência" title="Tema, letra e cursor" aria-pressed={dressing} onClick={() => setDressing(!dressing)}><Icon name="palette" /></button>
          {onHide && <a className="icon-button" href="/terminal" aria-label="Abrir em uma tela só para ele" title="Abrir em uma tela só para ele"><Icon name="expand" /></a>}
          {onHide && <button type="button" className="icon-button" aria-label="Esconder o terminal" title="Esconder. O que está rodando continua." onClick={onHide}><Icon name="chevron" /></button>}
          {!onHide && <button type="button" className="icon-button" aria-label={full ? "Sair da tela cheia" : "Tela cheia"} title={full ? "Sair da tela cheia" : "Tela cheia"} onClick={() => void (full ? document.exitFullscreen() : page.current!.requestFullscreen())}><Icon name="expand" /></button>}
        </div>
      </header>
      {together !== undefined && together === current?.group && <p className="term-together" role="status">O que você digitar vai para os {panes.length} terminais desta aba. <button type="button" className="link-button" onClick={() => { center.typeTogether(undefined); center.focus(current.id); }}>Parar</button></p>}
      <div className="term-main">
      {current ? (
        <div className="term-work">
          <div className="term-panes" data-count={panes.length}>
            {panes.map((tab) => (
              <Shell key={tab.id} center={center} tab={tab} name={nameOf(tab)} active={tab.id === active}
                onClose={panes.length > 1 ? () => void close([tab]) : undefined}>
                {finding === tab.id && <FindBar center={center} id={tab.id} onClose={() => setFinding(undefined)} />}
              </Shell>
            ))}
          </div>
          {/* O preventDefault mantém o teclado do celular aberto. */}
          <div className="term-keys" role="group" aria-label="Teclas" onPointerDown={(e) => e.preventDefault()} onMouseDown={(e) => e.preventDefault()}>
            {KEYS.map(([label, key, name]) => <button key={label} type="button" aria-label={name} onClick={() => center.screen(current.id)?.press(key)}>{label}</button>)}
          </div>
        </div>
      ) : <ServerPicker center={center} />}
      {dressing && <LookPanel look={look} onChange={(changes) => center.setLook(changes)} onClose={() => { setDressing(false); if (current) center.focus(current.id); }} />}
      </div>
      {current && <Status tab={current} machine={machineOf(current)} theme={theme.name} onTheme={() => setDressing(!dressing)} />}
      {picking && current && <CommandPicker onPick={(command) => setTimeout(() => center.screen(current.id)?.paste(command))} onClose={() => { setPicking(false); setTimeout(() => center.focus(current.id)); }} />}
      {renaming && (
        <Dialog title="Renomear terminal" onClose={() => setRenaming(undefined)}>
          <Form submit="Renomear" onSubmit={async ({ name }) => { center.rename(renaming.id, name!.trim()); setRenaming(undefined); }}>
            <Field label="Nome" name="name" maxLength={40} autoComplete="off" autoFocus defaultValue={nameOf(renaming)} />
          </Form>
        </Dialog>
      )}
    </div>
  );
}

interface ShellProps {
  center: TerminalCenter;
  tab: TerminalTab;
  name: string;
  /** Recebe o que se digita. */
  active: boolean;
  /** Só com outros ao lado: sozinho, quem fecha é a aba. */
  onClose?: () => void;
  children: ReactNode;
}

function Shell({ center, tab, name, active, onClose, children }: ShellProps): ReactNode {
  const place = useRef<HTMLDivElement>(null);
  useEffect(() => center.show(tab.id, place.current!), [center, tab.id]);
  // Depois da senha, o que se digita já vai para o shell.
  useEffect(() => {
    if (tab.state === "open" && center.getSnapshot().active === tab.id) center.focus(tab.id);
  }, [center, tab.id, tab.state]);
  return (
    <section className="term-pane" data-active={active || undefined} aria-label={`Terminal de ${name}`} onPointerDown={() => { if (!active) center.select(tab.id); }}>
      {onClose && (
        <header>
          <span className="status" data-kind={KINDS[tab.state]}><i aria-hidden="true" /></span><b>{name}</b><span>{tab.title}</span>
          <button type="button" className="icon-button" aria-label={`Fechar ${name}`} title="Fechar" onClick={onClose}><Icon name="close" /></button>
        </header>
      )}
      <div className="term-body">
        <div className="term-place" ref={place} inert={tab.state === "locked" || tab.state === "ended"} />
        {children}
        {tab.state === "locked" && <div className="term-cover">{active ? <Unlock center={center} /> : <p>Esperando a senha.</p>}</div>}
        {tab.state === "ended" && (
          <div className="term-cover" role="alert">
            <div className="term-card"><h2>Terminal encerrado</h2><p>{tab.problem}</p><div className="buttons"><button type="button" className="primary" onClick={() => center.again(tab.id)}>Abrir outro</button><button type="button" onClick={() => center.close(tab.id)}>Fechar</button></div></div>
          </div>
        )}
      </div>
    </section>
  );
}

function Status({ tab, machine, theme, onTheme }: { tab: TerminalTab; machine: MachineInfo | undefined; theme: string; onTheme: () => void }): ReactNode {
  const place = shellPlace(tab.title);
  const who = place?.who ?? (machine?.terminal && `${machine.terminal.user}@${machine.name}`);
  return (
    <footer className="term-foot">
      <span className="term-state" data-kind={KINDS[tab.state]}><i aria-hidden="true" />{STATES[tab.state]}</span>
      {who && <span className="term-who" data-root={machine?.terminal?.user === "root" || undefined} title={machine?.terminal?.user === "root" ? "Usuário root: os comandos rodam sem nenhuma restrição" : undefined}>{who}</span>}
      <span className="term-title">{tab.state === "waiting" ? "Volta sozinho quando a conexão voltar. O que está rodando continua por 5 minutos." : place?.folder ?? tab.title}</span>
      <span className="term-cells" title="Colunas e linhas">{tab.size}</span>
      <button type="button" title="Mudar a aparência" onClick={onTheme}><Icon name="palette" />{theme}</button>
    </footer>
  );
}

/** Quem achou o navegador aberto não chega ao servidor: a senha é pedida de novo. */
function Unlock({ center }: { center: TerminalCenter }): ReactNode {
  const user = useApi<UserInfo>("/api/account").data;
  if (!user) return null;
  return (
    <div className="term-card">
      <h2><Icon name="key" />Confirme que é você</h2>
      <p>O terminal dá acesso ao servidor inteiro. Depois de 30 minutos sem digitar, a senha é pedida de novo.</p>
      {isUnsafe && <p className="term-warning"><Icon name="issues" />Este painel está sem https: a senha e o que você digitar passam abertos pela rede.</p>}
      <Form submit="Abrir o terminal" onSubmit={async (fields) => { await api("POST", "/api/terminal/unlock", fields); center.unlocked(); }}>
        <Field label="Sua senha" name="password" type="password" autoComplete="current-password" autoFocus />
        {user.twoFactor && <CodeField waits />}
      </Form>
    </div>
  );
}

function ServerPicker({ center }: { center: TerminalCenter }): ReactNode {
  const { machines } = usePanel();
  // Os que dá para abrir vêm antes.
  const sorted = machines.toSorted((a, b) => Number(whyNot(a) !== undefined) - Number(whyNot(b) !== undefined));
  return (
    <div className="term-body term-picker">
      <p className="term-line"><b aria-hidden="true">pmx</b><i aria-hidden="true">❯</i><span>terminal --abrir</span></p>
      <h2>{machines.length ? "Em qual servidor?" : "Nenhum servidor conectado"}</h2>
      {!machines.length && <p>Conecte um servidor para abrir um terminal nele. <a href="/servers">Ver como</a></p>}
      <ul>
        {sorted.map((machine) => {
          const reason = whyNot(machine);
          if (reason) return <li key={machine.id}><div><i aria-hidden="true">×</i><p>{reason}</p><b>{machine.name}</b></div></li>;
          return (
            <li key={machine.id}>
              <button type="button" aria-label={`Abrir terminal em ${machine.name}`} onClick={() => center.open(machine.id)}>
                <i aria-hidden="true">❯</i><code>{machine.terminal!.user}@{machine.hostname ?? machine.name}</code><b>{machine.name}</b><kbd aria-hidden="true">Enter ↵</kbd>
              </button>
            </li>
          );
        })}
      </ul>
      {machines.length > 0 && <p className="term-line" aria-hidden="true"><b>pmx</b><i>❯</i><span className="terminal-cursor" /></p>}
    </div>
  );
}

/** O que falta para o terminal abrir neste servidor. */
function whyNot(machine: MachineInfo): ReactNode {
  const { online, terminal, lastSeenAt } = machine;
  if (!canDo(machine, "full")) return NO_SERVER_ACCESS;
  if (!online) return `Desconectado${lastSeenAt ? `, visto ${ago(lastSeenAt)}` : ""}.`;
  if (!terminal) return <>O PMX deste servidor é de uma versão anterior. Na pasta dele, rode <code>npm run build</code> e <code>pmx link --terminal</code>. Os apps não param.</>;
  if (!terminal.enabled) return <>Ainda não foi liberado. Por segurança, isso só se faz no próprio servidor: <code>pmx link --terminal</code></>;
  return undefined;
}
