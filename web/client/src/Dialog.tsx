import { useEffect, useRef, type ReactNode } from "react";
import { Icon } from "./Icon.tsx";

/** Uma janela sobre a página. Fecha com Esc, pelo próprio navegador. */
export function Dialog({ title, children, onClose }: { title: string; children: ReactNode; onClose: () => void }): ReactNode {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current!;
    if (!element.open) element.showModal();
    return () => element.close();
  }, []);
  return (
    <dialog ref={dialog} aria-label={title} onCancel={(e) => { e.preventDefault(); onClose(); }}>
      <header>
        <h2>{title}</h2>
        <button type="button" className="icon-button" aria-label="Fechar" onClick={onClose}><Icon name="close" /></button>
      </header>
      {children}
    </dialog>
  );
}
