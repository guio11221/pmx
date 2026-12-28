import type { ReactNode } from "react";
import { Icon, type IconName } from "./Icon.tsx";

interface Props {
  title: ReactNode;
  icon?: IconName;
  /** Como está o que a tela mostra, em um selo ao lado do título. */
  state?: ReactNode;
  note?: ReactNode;
  children?: ReactNode;
}

/** A faixa no topo de cada tela: o que ela é, como está e os controles à direita. */
export function PageHead({ title, icon, state, note, children }: Props): ReactNode {
  return (
    <header className="page-head">
      {icon && <span className="tile"><Icon name={icon} /></span>}
      <div className="page-title">
        <h1>{title}{state}</h1>
        {note && <p className="muted">{note}</p>}
      </div>
      {children && <div className="page-tools">{children}</div>}
    </header>
  );
}
