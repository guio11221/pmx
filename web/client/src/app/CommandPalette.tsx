import { Fragment, useState, type KeyboardEvent, type ReactNode } from "react";
import { Dialog } from "@/components/Dialog.tsx";
import { Icon } from "@/components/Icon.tsx";
import { statusOf } from "@/lib/appStatus.ts";
import { appPath, databasePath, projectPath, serverPath } from "@/lib/route.ts";
import { splitKey } from "@/lib/format.ts";
import { placedApps } from "@/lib/target.ts";
import { usePanel } from "@/live/PanelContext.ts";
import { menuFor } from "./menu.ts";

interface Choice {
  group: string;
  href: string;
  label: string;
  note: string;
  mark: ReactNode;
}

const plain = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/** Vai direto a um app ou a uma tela, só pelo teclado. */
export function CommandPalette({ onClose }: { onClose: () => void }): ReactNode {
  const panel = usePanel();
  const { machines } = panel;
  const [text, setText] = useState("");
  const [position, setPosition] = useState(0);
  const all: Choice[] = [
    ...placedApps(machines).map(({ machine, app }) => ({
      group: "Apps", href: appPath(machine.id, app.key), label: app.key, note: machine.name, mark: <span className="status" data-kind={statusOf(app).kind}><i aria-hidden="true" /></span>,
    })),
    ...machines.flatMap((m) => [...new Set(m.apps.map((a) => splitKey(a.key).project))].map((project) => ({ group: "Projetos", href: projectPath(m.id, project), label: project, note: m.name, mark: <Icon name="apps" /> }))),
    ...machines.map(({ id, name }) => ({ group: "Servidores", href: serverPath(id), label: name, note: "", mark: <Icon name="servers" /> })),
    ...machines.flatMap((m) => m.databases.map((db) => ({ group: "Bancos de dados", href: databasePath(m.id, db.id), label: db.name, note: m.name, mark: <Icon name="database" /> }))),
    ...menuFor(panel).flatMap(({ items }) => items).map(({ page, icon, label }) => ({ group: "Telas", href: `#/${page}`, label, note: "", mark: <Icon name={icon} /> })),
    { group: "Telas", href: "#/account", label: "Sua conta", note: "", mark: <Icon name="user" /> },
  ];
  const words = plain(text).split(/\s+/).filter(Boolean);
  const choices = all.filter(({ group, label, note }) => words.every((w) => plain(`${label} ${group} ${note}`).includes(w)));
  const active = Math.min(position, choices.length - 1);
  const go = (choice: Choice | undefined) => {
    if (!choice) return;
    location.hash = choice.href;
    onClose();
  };
  const onKeyDown = (event: KeyboardEvent) => {
    const step = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
    if (event.key === "Enter") go(choices[active]);
    else if (step && choices.length) {
      const next = (active + step + choices.length) % choices.length;
      setPosition(next);
      document.getElementById(`choice-${next}`)?.scrollIntoView({ block: "nearest" });
    } else return;
    event.preventDefault();
  };
  return (
    <Dialog title="Buscar" bare onClose={onClose}>
      <div className="palette">
        <label className="palette-input">
          <Icon name="search" />
          <input type="text" autoFocus placeholder="Nome do app, projeto, servidor, banco ou tela" autoComplete="off" spellCheck={false} value={text}
            role="combobox" aria-label="Buscar app ou tela" aria-expanded="true" aria-controls="choices" aria-activedescendant={choices.length ? `choice-${active}` : undefined}
            onChange={(e) => { setText(e.target.value); setPosition(0); }} onKeyDown={onKeyDown} />
        </label>
        <ul id="choices" role="listbox" aria-label="Resultados">
          {choices.map((choice, i) => (
            <Fragment key={choice.href}>
              {choice.group !== choices[i - 1]?.group && <li className="palette-group" role="presentation">{choice.group}</li>}
              <li id={`choice-${i}`} role="option" aria-selected={i === active} onPointerMove={() => setPosition(i)} onClick={() => go(choice)}>
                {choice.mark}<span>{choice.label}</span>{choice.note && <small>{choice.note}</small>}
              </li>
            </Fragment>
          ))}
        </ul>
        {!choices.length && <p className="empty">Nada com esse nome.</p>}
      </div>
    </Dialog>
  );
}
