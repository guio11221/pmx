import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import type { MachineInfo, SessionInfo } from "@web/api.ts";
import { CodeField, Field, Form } from "@/components/Form.tsx";
import { Icon } from "@/components/Icon.tsx";
import { Menu } from "@/components/Menu.tsx";
import { api } from "@/lib/api.ts";
import { isUnsafe } from "@/lib/browser.ts";
import { ago, splitKey } from "@/lib/format.ts";
import { useApi } from "@/lib/useApi.ts";
import { usePanel } from "@/live/PanelContext.ts";
import type { TerminalCenter, TerminalTab } from "./TerminalCenter.ts";

const STATES = { opening: "abrindo…", open: "conectado", waiting: "sem conexão", locked: "bloqueado", ended: "encerrado" };
const KINDS = { opening: "wait", open: "ok", waiting: "wait", locked: "wait", ended: "off" };

/** O terminal dos servidores, com uma aba para cada shell aberto. */
export function TerminalPage({ center }: { center: TerminalCenter }): ReactNode {
  const { machines, confirm } = usePanel();
  const { tabs, active, fontSize } = useSyncExternalStore(center.subscribe, center.getSnapshot);
  const page = useRef<HTMLDivElement>(null);
  const [full, setFull] = useState(false);
  const current = tabs.find((tab) => tab.id === active);
  const nameOf = (tab: TerminalTab) => (tab.key ? splitKey(tab.key).name : machines.find((m) => m.id === tab.machineId)?.name ?? "Servidor");
  const ready = machines.filter((m) => m.terminal?.enabled);

  useEffect(() => {
    const onChange = () => setFull(document.fullscreenElement === page.current);
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);

  const close = async (tab: TerminalTab) => {
    const running = tab.state === "open" || tab.state === "waiting";
    if (running && !(await confirm({ title: `Fechar o terminal de ${nameOf(tab)}?`, text: "O que estiver rodando nele é encerrado. Os apps do PMX continuam.", button: "Fechar terminal" }))) return;
    center.close(tab.id);
  };

  return (
    <div className="term-page" ref={page}>
      <header className="term-bar">
        <h1 className="sr-only">Terminal</h1>
        <div className="term-tabs">
          {tabs.map((tab) => (
            <div key={tab.id} className="term-tab" data-active={tab.id === active || undefined}>
              <button type="button" aria-pressed={tab.id === active} title={tab.title ?? nameOf(tab)} onClick={() => { center.select(tab.id); center.focus(tab.id); }}>
                <span className="status" data-kind={KINDS[tab.state]}><i aria-hidden="true" /></span><span>{nameOf(tab)}</span>
              </button>
              <button type="button" className="icon-button" aria-label={`Fechar o terminal de ${nameOf(tab)}`} title="Fechar" onClick={() => void close(tab)}><Icon name="close" /></button>
            </div>
          ))}
          {tabs.length > 0 && (ready.length > 1
            ? <Menu label="Abrir outro terminal" icon="plus" items={ready.map((m) => ({ label: m.name, icon: "servers" as const, onSelect: () => center.open(m.id) }))} />
            : ready.map((m) => <button key={m.id} type="button" className="icon-button" aria-label="Abrir outro terminal" title="Abrir outro terminal" onClick={() => center.open(m.id)}><Icon name="plus" /></button>))}
        </div>
        <div className="term-tools">
          <button type="button" className="icon-button" aria-label="Diminuir a letra" title="Diminuir a letra" onClick={() => center.zoom(-1)}>A−</button>
          <button type="button" className="icon-button" aria-label="Aumentar a letra" title={`Aumentar a letra (${fontSize})`} onClick={() => center.zoom(1)}>A+</button>
          <button type="button" className="icon-button" aria-label={full ? "Sair da tela cheia" : "Tela cheia"} title={full ? "Sair da tela cheia" : "Tela cheia"} onClick={() => void (full ? document.exitFullscreen() : page.current!.requestFullscreen())}><Icon name="expand" /></button>
        </div>
      </header>
      {current ? <Shell key={current.id} center={center} tab={current} name={nameOf(current)} machine={machines.find((m) => m.id === current.machineId)} /> : <ServerPicker center={center} />}
    </div>
  );
}

function Shell({ center, tab, name, machine }: { center: TerminalCenter; tab: TerminalTab; name: string; machine: MachineInfo | undefined }): ReactNode {
  const place = useRef<HTMLDivElement>(null);
  useEffect(() => center.show(tab.id, place.current!), [center, tab.id]);
  // Depois da senha, o que se digita já vai para o shell.
  useEffect(() => {
    if (tab.state === "open") center.focus(tab.id);
  }, [center, tab.id, tab.state]);
  const again = () => {
    center.close(tab.id);
    center.open(tab.machineId, tab.key);
  };
  return (
    <>
      <div className="term-body">
        <div className="term-place" ref={place} aria-label={`Terminal de ${name}`} inert={tab.state === "locked" || tab.state === "ended"} />
        {tab.state === "locked" && <div className="term-cover"><Unlock center={center} /></div>}
        {tab.state === "ended" && (
          <div className="term-cover" role="alert">
            <div className="term-card"><h2>Terminal encerrado</h2><p>{tab.problem}</p><div className="buttons"><button type="button" className="primary" onClick={again}>Abrir outro</button><button type="button" onClick={() => center.close(tab.id)}>Fechar aba</button></div></div>
          </div>
        )}
      </div>
      <footer className="term-foot">
        <span className="status" data-kind={KINDS[tab.state]}><i aria-hidden="true" />{STATES[tab.state]}</span>
        <span className="term-title">{tab.state === "waiting" ? "Volta sozinho quando a conexão voltar. O que está rodando continua por 5 minutos." : tab.title ?? (machine?.terminal && `${machine.terminal.user}@${machine.name}`)}</span>
        {machine?.terminal?.user === "root" && <span className="term-root" title="Os comandos rodam sem nenhuma restrição">root</span>}
        <span>{tab.size}</span>
      </footer>
    </>
  );
}

/** Quem achou o navegador aberto não chega ao servidor: a senha é pedida de novo. */
function Unlock({ center }: { center: TerminalCenter }): ReactNode {
  const session = useApi<SessionInfo>("/api/session").data;
  if (!session) return null;
  return (
    <div className="term-card">
      <h2><Icon name="key" />Confirme que é você</h2>
      <p>O terminal dá acesso ao servidor inteiro. Depois de 30 minutos sem digitar, a senha é pedida de novo.</p>
      {isUnsafe && <p className="term-warning"><Icon name="issues" />Este painel está sem https: a senha e o que você digitar passam abertos pela rede.</p>}
      <Form submit="Abrir o terminal" onSubmit={async (fields) => { await api("POST", "/api/terminal/unlock", fields); center.unlocked(); }}>
        <Field label="Sua senha" name="password" type="password" autoComplete="current-password" autoFocus />
        {session.user?.twoFactor && <CodeField waits />}
      </Form>
    </div>
  );
}

function ServerPicker({ center }: { center: TerminalCenter }): ReactNode {
  const { machines } = usePanel();
  return (
    <div className="term-body term-picker">
      <h2>{machines.length ? "Em qual servidor?" : "Nenhum servidor conectado"}</h2>
      {!machines.length && <p>Conecte um servidor para abrir um terminal nele. <a href="#/servers">Ver como</a></p>}
      <ul>
        {machines.map((machine) => {
          const reason = whyNot(machine);
          return (
            <li key={machine.id}>
              <Icon name="servers" />
              <div><b>{machine.name}</b><p>{reason ?? `${machine.terminal!.user}@${machine.hostname ?? machine.name}`}</p></div>
              {!reason && <button type="button" className="primary" onClick={() => center.open(machine.id)}>Abrir terminal</button>}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** O que falta para o terminal abrir neste servidor. */
function whyNot({ online, terminal, lastSeenAt }: MachineInfo): ReactNode {
  if (!online) return `Desconectado${lastSeenAt ? `, visto ${ago(lastSeenAt)}` : ""}.`;
  if (!terminal) return <>O PMX deste servidor é de uma versão anterior. Na pasta dele, rode <code>npm run build</code> e <code>pmx link --terminal</code>. Os apps não param.</>;
  if (!terminal.enabled) return <>Ainda não foi liberado. Por segurança, isso só se faz no próprio servidor: <code>pmx link --terminal</code></>;
  return undefined;
}
