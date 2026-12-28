import { memo, type ReactNode } from "react";
import { Highlight } from "@/components/Highlight.tsx";
import { clock } from "@/lib/format.ts";
import type { AppLabel } from "./appLabels.ts";
import type { LogRecord } from "./records.ts";

interface Props {
  record: LogRecord;
  /** Ausente se só há um app no log. */
  app?: AppLabel;
  /** Muda quando uma pilha continua chegando. */
  size: number;
  /** O que destacar. A mesma lista enquanto a busca não muda. */
  terms: string[];
}

/** Uma linha como no terminal: a hora, o app na cor dele, e o texto como o app escreveu. */
export const PlainLine = memo(function PlainLine({ record, app, terms }: Props): ReactNode {
  const { id, at, level, event, more, raw, cut = 0 } = record;
  const first = raw.split("\n", 1)[0]!.slice(cut);
  return (
    <div className="plain-line" data-id={id} data-level-name={level} data-event={event}>
      <time>{at === undefined ? "" : clock(at)}</time>
      {app && <span className="plain-app" data-app={event ? undefined : app.tone} title={record.key}>{event ? "PMX" : app.text}</span>}
      <pre>
        {event && !app && "[PMX] "}
        {terms.length ? <Highlight text={first} terms={terms} /> : <Colored text={first} record={record} />}
        {more.length > 0 && <span className="plain-more">{"\n"}<Highlight text={more.join("\n")} terms={terms} /></span>}
      </pre>
    </div>
  );
}, (a, b) => a.record.id === b.record.id && a.size === b.size && a.app?.text === b.app?.text && a.app?.tone === b.app?.tone && a.terms === b.terms);

/** Destaca quem escreveu, o método e o status, sem mudar o texto. */
function Colored({ text, record: { context, http } }: { text: string; record: LogRecord }): ReactNode {
  const parts: ReactNode[] = [];
  let done = 0;
  const mark = (piece: string, props: { className: string; "data-class"?: number }) => {
    const start = text.indexOf(piece, done);
    if (start < 0) return;
    parts.push(text.slice(done, start), <span key={start} {...props}>{piece}</span>);
    done = start + piece.length;
  };
  if (context) mark(`[${context}]`, { className: "plain-context" });
  if (http) {
    mark(http.method, { className: "plain-method" });
    const path = text.indexOf(http.path, done);
    if (path >= 0 && http.status !== undefined) {
      parts.push(text.slice(done, (done = path + http.path.length)));
      mark(String(http.status), { className: "log-status", "data-class": Math.floor(http.status / 100) });
    }
  }
  return <>{parts}{text.slice(done)}</>;
}
