import type { ReactNode } from "react";
import { Icon, type IconName } from "./Icon.tsx";

interface Props {
  label: string;
  value: string;
  icon?: IconName;
  note?: string;
  bad?: boolean;
  href?: string;
  /** Um gráfico pequeno ou uma linha de apoio, embaixo do número. */
  children?: ReactNode;
}

/** Um indicador. */
export function Stat({ label, value, icon, note, bad, href, children }: Props): ReactNode {
  const content = (
    <>
      <span className="stat-label">{label}{icon && <span className="tile" data-bad={bad || undefined}><Icon name={icon} /></span>}</span>
      <p><strong className={bad ? "bad" : undefined}>{value}</strong>{note && <span className="muted"> {note}</span>}</p>
      {children && <div className="stat-more">{children}</div>}
    </>
  );
  return href ? <a className="stat" href={href}>{content}</a> : <div className="stat">{content}</div>;
}

interface DeltaProps {
  now: number;
  before: number;
  format: (difference: number) => string;
  /** O período de comparação: "as 24 horas anteriores". */
  past: string;
  moreIsBetter?: boolean;
}

/** A diferença para o período anterior. A seta diz para onde foi, e a cor, se foi bom. */
export function Delta({ now, before, format, past, moreIsBetter = false }: DeltaProps): ReactNode {
  const text = format(Math.abs(now - before));
  // Uma diferença que some no arredondamento não é uma mudança.
  if (text === format(0)) return <p className="stat-foot">Sem mudança ante {past}</p>;
  const more = now > before;
  return (
    <p className="stat-foot">
      <span className="delta" data-good={more === moreIsBetter || undefined}><Icon name={more ? "rise" : "fall"} />{text} a {more ? "mais" : "menos"}</span> que n{past}
    </p>
  );
}
