import { Fragment, useCallback, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { plural } from "@/lib/format.ts";
import { targetId } from "@/lib/target.ts";
import type { AppLabel } from "./appLabels.ts";
import type { LogRecord } from "./records.ts";
import { PlainLine } from "./PlainLine.tsx";
import { LogRow, type RowProps } from "./LogRow.tsx";

/** Perto do fim ainda conta como no fim. */
const BOTTOM_PX = 24;
/** Mais que isso de uma vez deixa a página lenta. */
const PAGE = 800;

interface Props {
  /** Como no terminal, sem colunas nem detalhes. */
  plain: boolean;
  records: LogRecord[];
  /** O nome e a cor de cada app, por alvo. Vazio se só há um no log. */
  labels: ReadonlyMap<string, AppLabel>;
  /** Trechos para destacar. */
  terms: Array<string | RegExp>;
  empty: string;
  filtering: boolean;
  paused: boolean;
  /** O que chegou depois da pausa. */
  news?: { lines: number; errors: number };
  /** O que diz o botão que volta ao final. */
  resume?: string;
  /** Uma linha para levar até a tela. */
  focus?: string;
  onFocused?: () => void;
  onPause: (on: boolean) => void;
  onAround?: (record: LogRecord) => void;
  onOnly?: (record: LogRecord) => void;
  onHide?: (record: LogRecord) => void;
}

const DAY = new Intl.DateTimeFormat("pt-BR", { weekday: "long", day: "numeric", month: "long" });
const dayOf = (at: number) => new Date(at).setHours(0, 0, 0, 0);

/** As linhas. Acompanha o final, a não ser que a pessoa role para cima ou abra uma linha. */
export function LogLines({ plain, records, labels, terms, empty, filtering, paused, news, resume: resumeText = "Voltar ao vivo", focus, onFocused, onPause, onAround, onOnly, onHide }: Props): ReactNode {
  const box = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const [limit, setLimit] = useState(PAGE);
  const [marked, setMarked] = useState<string>();
  /** Altura antes de mostrar as mais antigas, para a tela não pular. */
  const height = useRef<number>(undefined);
  const focused = focus === undefined ? -1 : records.findIndex((r) => r.id === focus || r.group?.ids.includes(focus));
  const visible = records.slice(-Math.max(limit, focused < 0 ? 0 : records.length - focused + PAGE / 2));

  const isAtEnd = ({ scrollHeight, scrollTop, clientHeight }: HTMLElement) => scrollHeight - scrollTop - clientHeight < BOTTOM_PX;
  /** Onde a rolagem ficou da última vez que foi levada ao final. */
  const end = useRef(0);
  /** Onde ficou ao trazer uma linha. Se ela está perto do fim, isso não é a pessoa voltando ao final. */
  const broughtTo = useRef<number>(undefined);
  const toEnd = () => {
    const element = box.current!;
    element.scrollTop = element.scrollHeight;
    end.current = element.scrollTop;
  };
  // Antes de o navegador pintar, para a rolagem não tremer.
  useLayoutEffect(() => {
    const element = box.current!;
    if (focused >= 0) {
      setLimit(Math.max(limit, visible.length));
      const { id } = records[focused]!;
      setMarked(id);
      const row = element.querySelector<HTMLElement>(`[data-id="${CSS.escape(id)}"]`);
      if (row) element.scrollTop = row.offsetTop - element.clientHeight / 3;
      broughtTo.current = element.scrollTop;
      onFocused?.();
    } else if (height.current !== undefined) {
      element.scrollTop += element.scrollHeight - height.current;
      height.current = undefined;
    } else if (!paused) {
      // A pessoa pode ter acabado de rolar para cima, e o navegador ainda não avisou.
      const movedUp = element.scrollTop < end.current - 1 && !isAtEnd(element);
      if (!movedUp) toEnd();
    }
  });

  const onScroll = () => {
    const brought = broughtTo.current === box.current!.scrollTop;
    broughtTo.current = undefined;
    if (brought) return;
    // Voltar ao final com uma linha aberta não retoma sozinho: ela sairia da tela.
    if (!isAtEnd(box.current!)) onPause(true);
    else if (!open.size) onPause(false);
  };
  // As linhas fechadas não são desenhadas de novo, então a função delas precisa ser sempre a mesma.
  const toggle = useCallback((record: LogRecord) => latest.current(record), []);
  const latest = useRef<(record: LogRecord) => void>(undefined!);
  latest.current = (record) => {
    const next = new Set(open);
    if (!next.delete(record.id)) {
      next.add(record.id);
      onPause(true);
    }
    setOpen(next);
  };
  const resume = () => {
    setOpen(new Set());
    setMarked(undefined);
    setLimit(PAGE);
    onPause(false);
    toEnd();
  };

  const rowOf = (record: LogRecord): RowProps => ({ record, size: record.more.length, app: labels.get(targetId(record)), open: open.has(record.id), marked: marked === record.id, filtering, onToggle: toggle, onAround, onOnly, onHide });
  const arrived = news?.lines ? `${plural(news.lines, "linha nova", "linhas novas")}${news.errors ? `, ${plural(news.errors, "erro", "erros")}` : ""}. ` : "";
  let day: number | undefined;
  return (
    <div className="log-box">
      <div ref={box} className={plain ? "log plain" : "log"} tabIndex={0} role="log" aria-live="off" aria-label="Log" onScroll={onScroll}>
        {visible.length < records.length && (
          <button type="button" className="log-older" onClick={() => { height.current = box.current!.scrollHeight; onPause(true); setLimit(limit + PAGE); }}>Mostrar mais antigas</button>
        )}
        {visible.map((record) => {
          const own = record.at === undefined ? (day ?? 0) : dayOf(record.at);
          const changed = own !== day;
          day = own;
          return (
            <Fragment key={record.id}>
              {changed && <p className="log-day">{own ? DAY.format(own) : "Linhas antigas, sem horário"}</p>}
              {plain ? <PlainLine {...rowOf(record)} terms={terms} /> : <LogRow {...rowOf(record)} />}
            </Fragment>
          );
        })}
        {!records.length && <p className="empty">{empty}</p>}
      </div>
      {paused && <button type="button" className="log-live primary" onClick={resume}>{arrived}{resumeText}</button>}
    </div>
  );
}
