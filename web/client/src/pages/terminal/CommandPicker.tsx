import { useState, type KeyboardEvent, type ReactNode } from "react";
import { Dialog } from "@/components/Dialog.tsx";
import { Icon } from "@/components/Icon.tsx";
import { dropCommand, keepCommand, savedCommands } from "@/lib/terminal.ts";

/** Os comandos guardados. Escolher um só o escreve no terminal: quem aperta Enter é a pessoa. */
export function CommandPicker({ onPick, onClose }: { onPick: (command: string) => void; onClose: () => void }): ReactNode {
  const [saved, setSaved] = useState(savedCommands);
  const [text, setText] = useState("");
  const [position, setPosition] = useState(0);
  const typed = text.trim();
  const found = saved.filter((command) => typed.toLowerCase().split(/\s+/).every((word) => command.toLowerCase().includes(word)));
  const isNew = typed !== "" && !saved.includes(typed);
  const total = found.length + (isNew ? 1 : 0);
  const active = Math.min(position, total - 1);

  const pick = (index: number) => {
    const command = found[index] ?? typed;
    if (!command) return;
    keepCommand(command);
    onPick(command);
    onClose();
  };
  const onKeyDown = (event: KeyboardEvent) => {
    const step = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
    if (event.key === "Enter") pick(active);
    else if (step && total) {
      const next = (active + step + total) % total;
      setPosition(next);
      document.getElementById(`command-${next}`)?.scrollIntoView({ block: "nearest" });
    } else return;
    event.preventDefault();
  };
  return (
    <Dialog title="Comandos salvos" bare onClose={onClose}>
      <div className="palette">
        <label className="palette-input">
          <Icon name="search" />
          <input type="text" autoFocus placeholder="Buscar ou escrever um comando novo" autoComplete="off" spellCheck={false} maxLength={2000} value={text}
            role="combobox" aria-label="Comando" aria-expanded="true" aria-controls="commands" aria-activedescendant={total ? `command-${active}` : undefined}
            onChange={(e) => { setText(e.target.value); setPosition(0); }} onKeyDown={onKeyDown} />
        </label>
        <ul id="commands" role="listbox" aria-label="Comandos" className="commands">
          {found.map((command, i) => (
            <li key={command} id={`command-${i}`} role="option" aria-selected={i === active} onPointerMove={() => setPosition(i)} onClick={() => pick(i)}>
              <Icon name="terminal" /><code>{command}</code>
              <button type="button" className="icon-button" tabIndex={-1} aria-label={`Apagar ${command}`} title="Apagar" onClick={(e) => { e.stopPropagation(); dropCommand(command); setSaved(savedCommands()); }}><Icon name="trash" /></button>
            </li>
          ))}
          {isNew && <li id={`command-${found.length}`} role="option" aria-selected={active === found.length} onPointerMove={() => setPosition(found.length)} onClick={() => pick(found.length)}><Icon name="plus" /><span>Salvar e usar <code>{typed}</code></span></li>}
        </ul>
        {!total && <p className="empty">Nenhum comando salvo. Escreva um em cima e aperte Enter.</p>}
        <p className="palette-foot"><span>Ficam só neste navegador. Não salve senhas.</span></p>
      </div>
    </Dialog>
  );
}
