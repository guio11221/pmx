import { useState, type ReactNode } from "react";
import { Segmented } from "@/components/Segmented.tsx";
import { count, milliseconds } from "@/lib/format.ts";
import { SLOW_MS } from "./LogRow.tsx";
import type { RouteStats } from "./records.ts";

const SORTS = { calls: "Mais chamadas", p95: "Mais lentas", failures: "Mais falhas" };

interface Props {
  routes: RouteStats[];
  hidden: string[];
  onOpen: (signature: string) => void;
  onHide: (signature: string, on: boolean) => void;
}

/** As chamadas que estão no log, somadas por rota. */
export function RouteTable({ routes, hidden, onOpen, onHide }: Props): ReactNode {
  const [sort, setSort] = useState<keyof typeof SORTS>("calls");
  const slowest = Math.max(1, ...routes.map((r) => r.p95 ?? 0));
  const value = (r: RouteStats) => (sort === "failures" ? r.failures * 1e6 + r.refused : (r[sort] ?? 0));
  const sorted = [...routes].sort((a, b) => value(b) - value(a) || b.calls - a.calls);
  return (
    <div className="panel routes">
      <header className="panel-head"><Segmented label="Ordem" options={SORTS} value={sort} onChange={setSort} /></header>
      <div className="table">
        <table>
          <thead><tr><th scope="col">Rota</th><th scope="col">Chamadas</th><th scope="col" title="Respostas 5xx">Falhas</th><th scope="col" title="Respostas 4xx">Recusadas</th><th scope="col">Média</th><th scope="col" title="95 de cada 100 chamadas levaram no máximo isto">p95</th><th scope="col">Nas linhas</th></tr></thead>
          <tbody>
            {sorted.map((r) => {
              const [method, path] = r.signature.split(" ");
              return (
                <tr key={r.signature}>
                  <td><button type="button" className="route" title="Ver as linhas desta rota" onClick={() => onOpen(r.signature)}><b>{method}</b> {path}</button></td>
                  <td>{count(r.calls)}</td>
                  <td className={r.failures ? "bad" : "muted"}>{count(r.failures)}</td>
                  <td className={r.refused ? undefined : "muted"}>{count(r.refused)}</td>
                  <td>{r.average === undefined ? "–" : milliseconds(r.average)}</td>
                  <td>{r.p95 === undefined ? "–" : <span className={r.p95 >= SLOW_MS ? "route-time slow" : "route-time"}>{milliseconds(r.p95)}<i style={{ width: `${(r.p95 / slowest) * 100}%` }} /></span>}</td>
                  <td><label><input type="checkbox" checked={!hidden.includes(r.signature)} onChange={(e) => onHide(r.signature, !e.target.checked)} />Mostrar</label></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
