import { useId, type ReactNode } from "react";

interface Props {
  label: string;
  className: string;
  /** O que aparece no botão. */
  button: ReactNode;
  children: ReactNode;
}

/** Um botão da barra que abre um quadro. O navegador já o fecha com Esc e com um clique fora. */
export function Flyout({ label, className, button, children }: Props): ReactNode {
  const id = useId();
  return (
    <>
      <button type="button" className={className} popoverTarget={id} aria-label={label} title={label}>{button}</button>
      {/* Um link ou uma ação daqui termina o assunto. */}
      <div id={id} popover="auto" className="flyout" role="group" aria-label={label} onClick={(e) => (e.target as HTMLElement).closest("a, [data-closes]") && e.currentTarget.hidePopover()}>{children}</div>
    </>
  );
}
