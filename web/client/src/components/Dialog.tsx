import { useEffect, useRef, type ReactNode } from "react";
import { Icon } from "./Icon.tsx";

/** Uma janela sobre a página. Fecha com Esc, pelo próprio navegador. `bare` tira o título e fecha também com um clique fora. */
export function Dialog({ title, bare, children, onClose }: { title: string; bare?: boolean; children: ReactNode; onClose: () => void }): ReactNode {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current!;
    if (!element.open) {
      element.showModal();
      // O navegador escolhe o botão de fechar, e o autoFocus do React age antes de a janela aparecer.
      element.querySelector<HTMLElement>("input:not([type=checkbox], [type=radio], [type=file], [readonly]), textarea")?.focus();
    }
    return () => element.close();
  }, []);
  return (
    <dialog ref={dialog} className={bare ? "bare" : undefined} aria-label={title} onCancel={(e) => { e.preventDefault(); onClose(); }}
      onPointerDown={(e) => { if (bare && e.target === e.currentTarget) onClose(); }}>
      {!bare && (
        <header>
          <h2>{title}</h2>
          <button type="button" className="icon-button" aria-label="Fechar" onClick={onClose}><Icon name="close" /></button>
        </header>
      )}
      {children}
    </dialog>
  );
}
