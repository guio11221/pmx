import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { Empty } from "@/components/Panel.tsx";
import { Icon } from "@/components/Icon.tsx";
import { columnName, type Sheet } from "@/lib/documents/workbook.ts";
import { plural } from "@/lib/format.ts";

const ROW = 26;
const NUMBERS = 56;
/** Linhas desenhadas além das que aparecem, para a rolagem não mostrar um vazio. */
const SPARE = 12;

interface Place {
  row: number;
  column: number;
}

/** Uma planilha para ver. Só as linhas que aparecem são desenhadas, então cem mil abrem na hora. */
export function SheetView({ sheets }: { sheets: Sheet[] }): ReactNode {
  const [shown, setShown] = useState(0);
  const sheet = sheets[Math.min(shown, sheets.length - 1)];
  if (!sheet) return <Empty>A planilha está vazia.</Empty>;
  return (
    <>
      <Grid key={shown} sheet={sheet} />
      {sheets.length > 1 && <div className="sheet-tabs" role="tablist" aria-label="Abas da planilha">{sheets.map(({ name }, i) => <button key={i} type="button" role="tab" aria-selected={i === shown} onClick={() => setShown(i)}>{name}</button>)}</div>}
    </>
  );
}

function Grid({ sheet }: { sheet: Sheet }): ReactNode {
  const view = useRef<HTMLDivElement>(null);
  const [range, setRange] = useState({ from: 0, to: 60 });
  const [at, setAt] = useState<Place>({ row: 0, column: 0 });
  const [query, setQuery] = useState("");
  const widths = useMemo(() => widthsOf(sheet), [sheet]);
  const lefts = useMemo(() => widths.reduce<number[]>((all, width) => [...all, all.at(-1)! + width], [NUMBERS]), [widths]);
  const found = useMemo(() => find(sheet, query), [sheet, query]);
  const isFound = useMemo(() => new Set(found.map(({ row, column }) => `${row} ${column}`)), [found]);
  const cell = sheet.rows[at.row]?.[at.column];
  const position = found.findIndex((p) => p.row === at.row && p.column === at.column);

  const measure = () => {
    const { scrollTop, clientHeight } = view.current!;
    // Em blocos, para não redesenhar a cada linha.
    const from = Math.max(0, Math.floor(scrollTop / ROW / SPARE) * SPARE - SPARE);
    const to = from + Math.ceil(clientHeight / ROW / SPARE) * SPARE + SPARE * 3;
    setRange((old) => (old.from === from && old.to === to ? old : { from, to }));
  };
  useEffect(() => {
    const observer = new ResizeObserver(measure);
    observer.observe(view.current!);
    return () => observer.disconnect();
  }, []);

  const go = (place: Place) => {
    const { row, column } = place;
    const box = view.current!;
    setAt(place);
    // O cabeçalho e os números das linhas ficam por cima das células.
    const [top, left] = [row * ROW, lefts[column]!];
    if (top < box.scrollTop) box.scrollTop = top;
    else if (top + ROW * 2 > box.scrollTop + box.clientHeight) box.scrollTop = top + ROW * 2 - box.clientHeight;
    if (left - NUMBERS < box.scrollLeft) box.scrollLeft = left - NUMBERS;
    else if (left + widths[column]! > box.scrollLeft + box.clientWidth) box.scrollLeft = left + widths[column]! - box.clientWidth;
  };
  const onKeyDown = (event: KeyboardEvent) => {
    const page = Math.max(1, Math.floor(view.current!.clientHeight / ROW) - 2);
    const step = ({ ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1], PageUp: [-page, 0], PageDown: [page, 0] } as Record<string, [number, number]>)[event.key];
    if (!step || event.ctrlKey || event.metaKey || event.altKey) return;
    event.preventDefault();
    go({ row: Math.max(0, Math.min(sheet.rows.length - 1, at.row + step[0])), column: Math.max(0, Math.min(sheet.columns - 1, at.column + step[1])) });
  };
  const next = (step: number) => found.length && go(found[position < 0 ? nearest(found, at) : (position + step + found.length) % found.length]!);

  if (!sheet.rows.length) return <Empty>Esta aba está vazia.</Empty>;
  const rows = [];
  for (let row = range.from; row < Math.min(range.to, sheet.rows.length); row++) {
    rows.push(
      <div key={row} className="sheet-row" role="row" aria-rowindex={row + 2} style={{ top: (row + 1) * ROW }}>
        <span role="rowheader">{row + 1}</span>
        {widths.map((width, column) => {
          const value = sheet.rows[row]?.[column];
          const selected = row === at.row && column === at.column;
          return <span key={column} role="gridcell" aria-selected={selected} data-number={value?.number} data-bold={value?.bold} data-found={isFound.has(`${row} ${column}`) || undefined} style={{ width }} onClick={() => setAt({ row, column })}>{value?.text}</span>;
        })}
      </div>,
    );
  }
  return (
    <>
      <div className="doc-bar">
        <b className="sheet-place">{columnName(at.column)}{at.row + 1}</b>
        <span className="sheet-value" title={cell?.text}>{cell?.formula ? <><code>{cell.formula}</code>{cell.text}</> : cell?.text}</span>
        {query && <span>{found.length ? `${position + 1 || "–"} de ${found.length}` : "Nada achado"}</span>}
        <input type="search" placeholder="Buscar" aria-label="Buscar nesta aba" value={query} onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") next(e.shiftKey ? -1 : 1); }} />
        <button type="button" className="icon-button" aria-label="Anterior" disabled={!found.length} onClick={() => next(-1)}><Icon name="up" /></button>
        <button type="button" className="icon-button" aria-label="Próximo" disabled={!found.length} onClick={() => next(1)}><Icon name="down" /></button>
      </div>
      <div ref={view} className="sheet" role="grid" aria-label={sheet.name || "Planilha"} aria-rowcount={sheet.rows.length + 1} aria-colcount={sheet.columns} tabIndex={0} onScroll={measure} onKeyDown={onKeyDown}>
        <div className="sheet-all" style={{ width: lefts.at(-1), height: (sheet.rows.length + 1) * ROW }}>
          <div className="sheet-head" role="row"><span role="columnheader" aria-label="Linha" />{widths.map((width, i) => <span key={i} role="columnheader" style={{ width }}>{columnName(i)}</span>)}</div>
          {rows}
        </div>
      </div>
      <footer><span>{plural(sheet.rows.length, "linha", "linhas")}, {plural(sheet.columns, "coluna", "colunas")}</span>{sheet.cut && <span className="bad">A planilha é maior que isto. Baixe-a para ver tudo.</span>}<span className="footer-gap" /><span>Só para ver</span></footer>
    </>
  );
}

/** A largura que a planilha pede ou, sem ela, a do texto das primeiras linhas. */
function widthsOf({ rows, columns, widths }: Sheet): number[] {
  return Array.from({ length: columns }, (_, i) => {
    const own = widths[i];
    if (own !== undefined) return Math.round(own * 7.4 + 6);
    let longest = 0;
    for (let row = 0; row < Math.min(rows.length, 200); row++) longest = Math.max(longest, rows[row]?.[i]?.text.length ?? 0);
    return Math.max(64, Math.min(320, longest * 7.4 + 18));
  });
}

function find({ rows }: Sheet, query: string): Place[] {
  const wanted = query.trim().toLowerCase();
  if (!wanted) return [];
  return rows.flatMap((cells, row) => cells?.flatMap((cell, column) => (cell?.text.toLowerCase().includes(wanted) ? [{ row, column }] : [])) ?? []);
}

/** O primeiro achado depois da célula escolhida ou, sem nenhum, o primeiro de todos. */
const nearest = (found: Place[], at: Place): number => Math.max(0, found.findIndex((p) => p.row > at.row || (p.row === at.row && p.column >= at.column)));
