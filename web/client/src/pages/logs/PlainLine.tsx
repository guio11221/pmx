import { memo, type ReactNode } from "react";
import { CodeText } from "@/components/CodeText.tsx";
import { Highlight } from "@/components/Highlight.tsx";
import { clock } from "@/lib/format.ts";
import { LogDetail } from "./LogDetail.tsx";
import { LevelTag, same, Times, type RowProps } from "./LogRow.tsx";
import type { LogRecord } from "./records.ts";

/** Uma linha como no terminal: a hora, o app na cor dele, e o texto como o app escreveu. Um clique abre os detalhes. */
export const PlainLine = memo(function PlainLine({ record, app, terms, open, marked, filtering, onToggle, onAround, onOnly, onHide }: RowProps & {
  /** O que destacar. A mesma lista enquanto a busca não muda. */
  terms: Array<string | RegExp>;
}): ReactNode {
  const { id, at, level, event, more, raw, group, cut = 0 } = record;
  const first = raw.split("\n", 1)[0]!.slice(cut);
  // Selecionar um trecho para copiar não pode abrir a linha.
  const onClick = () => {
    if (getSelection()?.isCollapsed !== false) onToggle(record);
  };
  return (
    <>
      <div className="plain-line" data-id={id} data-level-name={level} data-event={event} data-open={open || undefined} data-marked={marked || undefined} onClick={onClick}>
        <time>{at === undefined ? "" : clock(at)}</time>
        <LevelTag level={level} event={event} />
        {app && <span className="plain-app" data-app={event ? undefined : app.tone} title={record.key}>{event ? "" : app.text}</span>}
        <pre>
          {terms.length ? <Highlight text={first} terms={terms} /> : <Colored text={first} record={record} />}
          {group && <Times count={group.ids.length} />}
          {more.length > 0 && <span className="plain-more">{"\n"}{open && !terms.length ? <CodeText text={more.join("\n")} target={record} /> : <Highlight text={more.join("\n")} terms={terms} />}</span>}
        </pre>
      </div>
      {open && <LogDetail textShown record={record} filtering={filtering} onAround={onAround} onOnly={onOnly} onHide={onHide} />}
    </>
  );
}, (a, b) => a.terms === b.terms && same(a, b));

/** Destaca quem escreveu, o método e o status, sem mudar o texto. */
function Colored({ text, record: { context, http } }: { text: string; record: LogRecord }): ReactNode {
  const parts: ReactNode[] = [];
  let done = 0;
  const mark = (piece: string, props: { className: string; "data-class"?: number; "data-method"?: string }) => {
    const start = text.indexOf(piece, done);
    if (start < 0) return;
    parts.push(text.slice(done, start), <span key={start} {...props}>{piece}</span>);
    done = start + piece.length;
  };
  if (context) mark(`[${context}]`, { className: "plain-context" });
  if (http) {
    mark(http.method, { className: "log-method", "data-method": http.method });
    const path = text.indexOf(http.path, done);
    if (path >= 0 && http.status !== undefined) {
      parts.push(text.slice(done, (done = path + http.path.length)));
      mark(String(http.status), { className: "log-status", "data-class": Math.floor(http.status / 100) });
    }
  }
  return <>{parts}{text.slice(done)}</>;
}
