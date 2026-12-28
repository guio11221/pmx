import { Fragment, type ReactNode } from "react";
import { Empty } from "./Panel.tsx";

interface Props {
  titles: string[];
  rows: ReactNode[][];
  empty: string;
  /** O título acima de cada linha, como o dia. Só aparece quando muda. */
  groups?: string[];
}

export function Table({ titles, rows, empty, groups }: Props): ReactNode {
  if (!rows.length) return <Empty>{empty}</Empty>;
  return (
    <div className="table">
      <table>
        <thead><tr>{titles.map((title) => <th key={title} scope="col">{title}</th>)}</tr></thead>
        <tbody>
          {rows.map((row, i) => (
            <Fragment key={i}>
              {groups && groups[i] !== groups[i - 1] && <tr className="table-group"><th scope="rowgroup" colSpan={titles.length}>{groups[i]}</th></tr>}
              <tr>{row.map((cell, j) => <td key={j}>{cell}</td>)}</tr>
            </Fragment>
          ))}
        </tbody>
      </table>
    </div>
  );
}
