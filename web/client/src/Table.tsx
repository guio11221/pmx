import type { ReactNode } from "react";

export function Table({ titles, rows, empty }: { titles: string[]; rows: ReactNode[][]; empty: string }): ReactNode {
  if (!rows.length) return <p className="muted">{empty}</p>;
  return (
    <div className="table">
      <table>
        <thead><tr>{titles.map((title) => <th key={title} scope="col">{title}</th>)}</tr></thead>
        <tbody>{rows.map((row, i) => <tr key={i}>{row.map((cell, j) => <td key={j}>{cell}</td>)}</tr>)}</tbody>
      </table>
    </div>
  );
}
