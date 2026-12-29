import { useMemo, useState, type KeyboardEvent, type ReactNode } from "react";
import { Dialog } from "@/components/Dialog.tsx";
import { Icon, type IconName } from "@/components/Icon.tsx";
import { fuzzy } from "@/lib/fuzzy.ts";

export interface Choice {
  label: string;
  /** À direita, mais apagado: a tecla ou a pasta. */
  detail?: string;
  icon: IconName;
  onPick: () => void;
}

const MAX_SHOWN = 200;

/** Uma lista para escolher digitando: os comandos, os símbolos de um arquivo ou os lugares de uma definição. */
export function Picker({ title, placeholder, choices, empty, onClose }: { title: string; placeholder: string; choices: Choice[]; empty: string; onClose: () => void }): ReactNode {
  const [text, setText] = useState("");
  const [position, setPosition] = useState(0);
  const shown = useMemo(() => {
    if (!text.trim()) return choices.slice(0, MAX_SHOWN);
    return choices.flatMap((choice) => { const fit = fuzzy(text, choice.label); return fit ? [{ choice, score: fit.score }] : []; }).sort((a, b) => b.score - a.score).slice(0, MAX_SHOWN).map(({ choice }) => choice);
  }, [text, choices]);
  const active = Math.min(position, shown.length - 1);
  const pick = (choice: Choice | undefined) => {
    if (!choice) return;
    onClose();
    // Depois de a janela fechar, para o que a escolha focar não perder o foco.
    setTimeout(choice.onPick);
  };
  const onKeyDown = (event: KeyboardEvent) => {
    const step = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
    if (event.key === "Enter") pick(shown[active]);
    else if (step && shown.length) {
      const next = (active + step + shown.length) % shown.length;
      setPosition(next);
      document.getElementById(`picker-${next}`)?.scrollIntoView({ block: "nearest" });
    } else return;
    event.preventDefault();
  };
  return (
    <Dialog title={title} bare onClose={onClose}>
      <div className="palette">
        <label className="palette-input">
          <Icon name="search" />
          <input type="text" autoFocus placeholder={placeholder} autoComplete="off" spellCheck={false} value={text}
            role="combobox" aria-label={title} aria-expanded="true" aria-controls="picker-choices" aria-activedescendant={shown.length ? `picker-${active}` : undefined}
            onChange={(e) => { setText(e.target.value); setPosition(0); }} onKeyDown={onKeyDown} />
        </label>
        <ul id="picker-choices" role="listbox" aria-label={title}>
          {shown.map((choice, i) => (
            <li key={i} id={`picker-${i}`} role="option" aria-selected={i === active} onPointerMove={() => setPosition(i)} onClick={() => pick(choice)}>
              <Icon name={choice.icon} /><span>{choice.label}</span>{choice.detail && <small>{choice.detail}</small>}
            </li>
          ))}
        </ul>
        {!shown.length && <p className="empty">{empty}</p>}
      </div>
    </Dialog>
  );
}
