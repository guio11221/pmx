import type { ReactNode } from "react";

/** O título de cada tela, com uma linha de apoio e os controles à direita. */
export function PageHead({ title, note, children }: { title: ReactNode; note?: ReactNode; children?: ReactNode }): ReactNode {
  return (
    <header className="page-head">
      <div className="page-title">
        <h1>{title}</h1>
        {note && <p className="muted">{note}</p>}
      </div>
      {children && <div className="page-tools">{children}</div>}
    </header>
  );
}
