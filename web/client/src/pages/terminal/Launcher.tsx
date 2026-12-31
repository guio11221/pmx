import { Fragment, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from "react";
import type { MachineInfo } from "@web/api.ts";
import { Dialog } from "@/components/Dialog.tsx";
import { Icon } from "@/components/Icon.tsx";
import { gigabytes, percent } from "@/lib/format.ts";
import { usePanel } from "@/live/PanelContext.ts";
import { canOpen, whyNot } from "./places.ts";
import type { TerminalCenter } from "./TerminalCenter.ts";

const plain = (text: string): string => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/** Sem nenhum terminal aberto: os servidores, e os projetos de cada um para já abrir na pasta. */
export function Launcher({ center, colors }: { center: TerminalCenter; colors: Map<string, string> }): ReactNode {
  const { machines } = usePanel();
  // Os que dá para abrir vêm antes.
  const sorted = machines.toSorted((a, b) => Number(canOpen(b)) - Number(canOpen(a)));
  return (
    <div className="term-start">
      <header>
        <h2>{machines.length ? "Abrir um terminal" : "Nenhum servidor conectado"}</h2>
        <p>{machines.length ? "Escolha o servidor ou, para já começar na pasta certa, um projeto dele." : <>Conecte um servidor para abrir um terminal nele. <a href="/servers">Ver como</a></>}</p>
      </header>
      <ul>
        {sorted.map((machine) => <ServerCard key={machine.id} machine={machine} color={colors.get(machine.id)} onOpen={(folder) => center.open(machine.id, { folder })} />)}
      </ul>
    </div>
  );
}

function ServerCard({ machine, color, onOpen }: { machine: MachineInfo; color: string | undefined; onOpen: (folder?: string) => void }): ReactNode {
  const { name, hostname, terminal, system, projects } = machine;
  const reason = whyNot(machine);
  return (
    <li className="term-server-card" data-off={reason ? "" : undefined} style={{ "--server": color } as CSSProperties}>
      <button type="button" disabled={reason !== undefined} aria-label={`Abrir terminal em ${name}`} onClick={() => onOpen()}>
        <span className="term-server-icon"><Icon name="terminal" /></span>
        <span><b>{name}</b>{terminal && <code>{terminal.user}@{hostname ?? name}</code>}</span>
        {!reason && <Icon name="plus" />}
      </button>
      {reason && <p>{reason.text}{reason.command && <code>{reason.command}</code>}</p>}
      {!reason && system && <p className="term-server-use"><span>CPU <b>{percent(system.cpuPercent)}</b></span><span>Memória <b>{gigabytes(system.memoryBytes)}</b> de {gigabytes(system.totalMemoryBytes)}</span></p>}
      {!reason && projects.length > 0 && (
        <ul aria-label={`Projetos de ${name}`}>
          {projects.map((project) => <li key={project.name}><button type="button" title={project.folder} onClick={() => onOpen(project.folder)}><Icon name="folder" /><span>{project.name}</span></button></li>)}
        </ul>
      )}
    </li>
  );
}

/** O mesmo, com terminais já abertos: uma busca rápida, só pelo teclado. */
export function OpenDialog({ center, colors, onClose }: { center: TerminalCenter; colors: Map<string, string>; onClose: () => void }): ReactNode {
  const { machines } = usePanel();
  const [text, setText] = useState("");
  const [position, setPosition] = useState(0);
  const words = plain(text).split(/\s+/).filter(Boolean);
  const all = machines.filter(canOpen).flatMap((machine) => [
    { machine, label: "Pasta do usuário", folder: undefined as string | undefined },
    ...machine.projects.map(({ name, folder }) => ({ machine, label: name, folder: folder as string | undefined })),
  ]);
  const found = all.filter(({ machine, label, folder = "" }) => words.every((word) => plain(`${machine.name} ${label} ${folder}`).includes(word)));
  const active = Math.min(position, found.length - 1);
  const pick = (index: number) => {
    const choice = found[index];
    if (!choice) return;
    onClose();
    center.open(choice.machine.id, { folder: choice.folder });
  };
  const onKeyDown = (event: KeyboardEvent) => {
    const step = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
    if (event.key === "Enter") pick(active);
    else if (step && found.length) {
      const next = (active + step + found.length) % found.length;
      setPosition(next);
      document.getElementById(`place-${next}`)?.scrollIntoView({ block: "nearest" });
    } else return;
    event.preventDefault();
  };
  return (
    <Dialog title="Abrir terminal" bare onClose={onClose}>
      <div className="palette">
        <label className="palette-input">
          <Icon name="search" />
          <input type="text" autoFocus placeholder="Em qual servidor ou projeto?" autoComplete="off" spellCheck={false} value={text}
            role="combobox" aria-label="Servidor ou projeto" aria-expanded="true" aria-controls="places" aria-activedescendant={found.length ? `place-${active}` : undefined}
            onChange={(e) => { setText(e.target.value); setPosition(0); }} onKeyDown={onKeyDown} />
        </label>
        <ul id="places" role="listbox" aria-label="Lugares" className="term-places">
          {found.map(({ machine, label, folder }, i) => (
            <Fragment key={`${machine.id} ${folder ?? ""} ${label}`}>
              {machine !== found[i - 1]?.machine && <li className="palette-group" role="presentation">{machine.name}</li>}
              <li id={`place-${i}`} role="option" aria-selected={i === active} style={{ "--server": colors.get(machine.id) } as CSSProperties} onPointerMove={() => setPosition(i)} onClick={() => pick(i)}>
                <Icon name={folder === undefined ? "terminal" : "folder"} /><span>{label}</span><small>{folder ?? `${machine.terminal!.user}@${machine.hostname ?? machine.name}`}</small>
              </li>
            </Fragment>
          ))}
        </ul>
        {!found.length && <p className="empty">{all.length ? "Nada com esse nome." : "Nenhum servidor disponível agora."}</p>}
      </div>
    </Dialog>
  );
}
