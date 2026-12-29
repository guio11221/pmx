import type { ReactNode } from "react";
import { clock, count, percent } from "@/lib/format.ts";
import { targetId } from "@/lib/target.ts";
import type { AppLabel } from "./appLabels.ts";
import type { Pattern } from "./records.ts";

const MAX_ROWS = 200;
const LEVEL_NAMES = { error: "Erro", warn: "Aviso", info: "Informação", debug: "Detalhe" };

interface Props {
  patterns: Pattern[];
  labels: ReadonlyMap<string, AppLabel>;
  hidden: string[];
  onOpen: (pattern: Pattern) => void;
  onHide: (signature: string, on: boolean) => void;
}

/** O que mais se repete no log. Mostra o que faz barulho e o que está dando errado sem ler linha por linha. */
export function PatternTable({ patterns, labels, hidden, onOpen, onHide }: Props): ReactNode {
  const total = patterns.reduce((sum, p) => sum + p.count, 0);
  const most = patterns[0]?.count ?? 1;
  return (
    <div className="panel routes patterns">
      <div className="table">
        <table>
          <thead><tr><th scope="col">Mensagem</th>{labels.size > 0 && <th scope="col">App</th>}<th scope="col">Nível</th><th scope="col">Vezes</th><th scope="col">Do total</th><th scope="col">Última</th><th scope="col">Nas linhas</th></tr></thead>
          <tbody>
            {patterns.slice(0, MAX_ROWS).map((p) => {
              const app = labels.get(targetId(p));
              return (
                <tr key={p.id} data-level-name={p.level}>
                  <td><button type="button" className="route" title="Ver só estas linhas" onClick={() => onOpen(p)}>{p.sample}</button></td>
                  {labels.size > 0 && <td><span className="pattern-app" data-app={app?.tone}>{app?.name}</span></td>}
                  <td><span className="pattern-level">{LEVEL_NAMES[p.level]}</span></td>
                  <td>{count(p.count)}</td>
                  <td><span className="route-time">{percent((p.count / total) * 100)}<i style={{ width: `${(p.count / most) * 100}%` }} /></span></td>
                  <td className="muted">{p.last === undefined ? "–" : clock(p.last)}</td>
                  <td><label><input type="checkbox" checked={!hidden.includes(p.signature)} onChange={(e) => onHide(p.signature, !e.target.checked)} />Mostrar</label></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {patterns.length > MAX_ROWS && <p className="muted">As {MAX_ROWS} que mais aparecem, de {count(patterns.length)}. Busque um texto para achar as outras.</p>}
    </div>
  );
}
