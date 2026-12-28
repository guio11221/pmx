import type { ReactNode } from "react";

interface Props {
  title: ReactNode;
  /** As telas acima desta, para voltar. */
  trail?: Array<{ label: string; href: string }>;
  /** Como está o que a tela mostra. */
  state?: ReactNode;
  note?: ReactNode;
  children?: ReactNode;
}

/** A barra no topo de cada tela: onde ela fica, como está e os controles à direita. */
export function PageHead({ title, trail, state, note, children }: Props): ReactNode {
  return (
    <header className="page-head">
      <div className="page-title">
        {trail && <nav className="trail" aria-label="Você está em">{trail.map(({ label, href }) => <a key={href} href={href}>{label}</a>)}</nav>}
        <h1>{title}</h1>
        {state}
        {note && <p className="muted" title={typeof note === "string" ? note : undefined}>{note}</p>}
      </div>
      {children && <div className="page-tools">{children}</div>}
    </header>
  );
}
