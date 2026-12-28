import type { ReactNode } from "react";

interface Props {
  title?: string;
  /** Quantos itens há nele. */
  amount?: string;
  /** À direita do título. */
  tools?: ReactNode;
  /** Sem margem interna, para listas e tabelas que vão de ponta a ponta. */
  flush?: boolean;
  children: ReactNode;
}

export function Panel({ title, amount, tools, flush, children }: Props): ReactNode {
  return (
    <section className={flush ? "panel flush" : "panel"}>
      {title && <header className="panel-head"><h2>{title}{amount && <small>{amount}</small>}</h2>{tools}</header>}
      {children}
    </section>
  );
}

/** Um assunto de uma tela de ajustes: o que é, à esquerda, e os controles, à direita. */
export function Section({ title, note, children }: { title: string; note?: ReactNode; children: ReactNode }): ReactNode {
  return (
    <section className="ask">
      <header><h2>{title}</h2>{note && <p className="muted">{note}</p>}</header>
      <div>{children}</div>
    </section>
  );
}

/** Uma área sem nada para mostrar, com o que fazer a respeito. */
export function Empty({ children }: { children: ReactNode }): ReactNode {
  return <div className="empty">{children}</div>;
}

/** Enquanto os dados não chegam, ou se não vierem. Um gráfico vazio diria que nada aconteceu. */
export function Waiting({ problem }: { problem?: string }): ReactNode {
  return <Empty>{problem ?? "Carregando…"}</Empty>;
}
