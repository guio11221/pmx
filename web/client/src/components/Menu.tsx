import { useEffect, useRef, useState, type ReactNode } from "react";
import { Icon, type IconName } from "./Icon.tsx";

export interface MenuItem {
  label: string;
  icon?: IconName;
  danger?: boolean;
  disabled?: boolean;
  onSelect: () => void;
}

const GAP = 4;
const MARGIN = 8;

/** Um botão "⋯" com as ações que não cabem na linha. Fica preso à janela, então uma tabela com rolagem não o corta. */
/** Com `text`, o botão mostra a escolha atual, e a lista abre alinhada à esquerda dele. */
export function Menu({ label, icon = "more", text, items }: { label: string; icon?: IconName; text?: string; items: Array<MenuItem | false | undefined> }): ReactNode {
  const [place, setPlace] = useState<{ top: number; right?: number | "auto"; left?: number }>();
  const root = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const open = place !== undefined;

  useEffect(() => {
    if (!open) return;
    const close = () => setPlace(undefined);
    const outside = (e: Event) => !root.current?.contains(e.target as Node) && close();
    addEventListener("pointerdown", outside);
    addEventListener("scroll", outside, true);
    addEventListener("resize", close);
    // Na camada de cima do navegador: a célula fixa da linha seguinte cobriria o menu.
    list.current!.showPopover();
    // Perto do fim da janela, abre para cima.
    const { height } = list.current!.getBoundingClientRect();
    const anchor = button.current!.getBoundingClientRect();
    if (anchor.bottom + height + MARGIN > innerHeight) list.current!.style.top = `${Math.max(MARGIN, anchor.top - height - GAP)}px`;
    list.current!.querySelector<HTMLElement>("button:enabled")?.focus();
    return () => {
      removeEventListener("pointerdown", outside);
      removeEventListener("scroll", outside, true);
      removeEventListener("resize", close);
    };
  }, [open]);

  const toggle = () => {
    const { bottom, right, left } = button.current!.getBoundingClientRect();
    setPlace(open ? undefined : { top: bottom + GAP, ...(text === undefined ? { right: document.documentElement.clientWidth - right } : { left, right: "auto" }) });
  };
  const onKey = (event: React.KeyboardEvent) => {
    if (!open) return;
    if (event.key === "Escape") {
      event.stopPropagation();
      setPlace(undefined);
      button.current?.focus();
    }
    const step = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
    if (!step) return;
    event.preventDefault();
    const all = [...list.current!.querySelectorAll<HTMLElement>("button:enabled")];
    all.at((all.indexOf(document.activeElement as HTMLElement) + step) % all.length)?.focus();
  };
  return (
    <div className="menu" ref={root} onKeyDown={onKey} onClick={(e) => e.stopPropagation()}>
      <button ref={button} type="button" className={text === undefined ? "icon-button" : "menu-text"} aria-haspopup="menu" aria-expanded={open} aria-label={label} title={label} onClick={toggle}><Icon name={icon} />{text !== undefined && <><b>{text}</b><Icon name="chevron" /></>}</button>
      {place && (
        <div ref={list} popover="manual" className="menu-list" role="menu" style={place}>
          {items.map((item) => item && (
            <button key={item.label} type="button" role="menuitem" className={item.danger ? "danger" : undefined} disabled={item.disabled} onClick={() => { setPlace(undefined); item.onSelect(); }}>
              <Icon name={item.icon ?? "chevron"} />{item.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
