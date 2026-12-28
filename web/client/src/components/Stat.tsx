import type { ReactNode } from "react";

interface Props {
  label: string;
  value: string;
  note?: string;
  bad?: boolean;
  href?: string;
  /** Um gráfico pequeno, embaixo do número. */
  children?: ReactNode;
}

/** Um número importante. */
export function Stat({ label, value, note, bad, href, children }: Props): ReactNode {
  const content = (
    <>
      <span className="muted">{label}</span>
      <p><strong className={bad ? "bad" : undefined}>{value}</strong>{note && <span className="muted"> {note}</span>}</p>
      {children}
    </>
  );
  return href ? <a className="stat" href={href}>{content}</a> : <div className="stat">{content}</div>;
}
