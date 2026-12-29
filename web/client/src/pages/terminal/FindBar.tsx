import { useEffect, useRef, useState, type ReactNode } from "react";
import { Icon } from "@/components/Icon.tsx";
import type { FoundInfo } from "./Screen.ts";
import type { TerminalCenter } from "./TerminalCenter.ts";

/** Procura no que já passou pelo terminal. */
export function FindBar({ center, id, onClose }: { center: TerminalCenter; id: string; onClose: () => void }): ReactNode {
  const input = useRef<HTMLInputElement>(null);
  const [text, setText] = useState("");
  const [matchCase, setMatchCase] = useState(false);
  const [found, setFound] = useState<FoundInfo>();
  const close = () => { onClose(); center.focus(id); };
  useEffect(() => { input.current!.focus(); }, []);
  useEffect(() => {
    const stop = center.screen(id)?.onFound(setFound);
    return () => { stop?.(); center.screen(id)?.find("", {}); };
  }, [center, id]);
  useEffect(() => { center.screen(id)?.find(text, { matchCase, typing: true }); }, [center, id, text, matchCase]);
  const next = (back: boolean) => center.screen(id)?.find(text, { matchCase, back });
  return (
    <div className="term-find" role="search">
      <input ref={input} type="text" aria-label="Buscar no terminal" placeholder="Buscar" autoComplete="off" spellCheck={false} value={text} onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") next(!e.shiftKey);
          else if (e.key === "Escape") close();
          else return;
          e.preventDefault();
        }} />
      <span role="status">{text && found && (found.total ? `${found.current + 1} de ${found.total}` : "Nada")}</span>
      <button type="button" className="icon-button" aria-label="Diferenciar maiúsculas" title="Diferenciar maiúsculas" aria-pressed={matchCase} onClick={() => setMatchCase(!matchCase)}>Aa</button>
      <button type="button" className="icon-button" aria-label="Mais antigo" title="Mais antigo (Enter)" onClick={() => next(true)}><Icon name="up" /></button>
      <button type="button" className="icon-button" aria-label="Mais novo" title="Mais novo (Shift Enter)" onClick={() => next(false)}><Icon name="down" /></button>
      <button type="button" className="icon-button" aria-label="Fechar a busca" title="Fechar a busca (Esc)" onClick={close}><Icon name="close" /></button>
    </div>
  );
}
