import { memo, type ReactNode } from "react";
import { Icon } from "@/components/Icon.tsx";
import { clock, milliseconds } from "@/lib/format.ts";
import type { AppLabel } from "./appLabels.ts";
import { LogDetail } from "./LogDetail.tsx";
import type { HttpCall } from "./parseLine.ts";
import type { LogRecord } from "./records.ts";

/** A partir daqui a pessoa sente a espera. */
export const SLOW_MS = 1000;
/** Curtos, para o nível ficar sempre na mesma coluna. */
const LEVEL_TAGS = { error: "ERRO", warn: "AVISO", info: "INFO", debug: "DEBUG" };
const LEVEL_NAMES = { error: "Erro", warn: "Aviso", info: "Informação", debug: "Detalhe" };

export interface RowProps {
  record: LogRecord;
  /** Quantas linhas o registro tem além da primeira. Muda quando uma pilha continua chegando. */
  size: number;
  /** Ausente se só há um app no log. */
  app?: AppLabel;
  open: boolean;
  marked: boolean;
  filtering: boolean;
  onToggle: (record: LogRecord) => void;
  onAround?: (record: LogRecord) => void;
  onOnly?: (record: LogRecord) => void;
  onHide?: (record: LogRecord) => void;
}

export const LogRow = memo(function LogRow({ record, size, app, open, marked, filtering, onToggle, onAround, onOnly, onHide }: RowProps): ReactNode {
  const { id, level, at, key, context, message, http, event } = record;
  // Selecionar um trecho para copiar não pode abrir a linha.
  const onClick = () => {
    if (getSelection()?.isCollapsed !== false) onToggle(record);
  };
  return (
    <div className="log-row" data-id={id} data-level-name={level} data-event={event} data-open={open || undefined} data-marked={marked || undefined}>
      <div className="log-line" onClick={onClick}>
        <button type="button" className="log-toggle" aria-expanded={open} aria-label={`${LEVEL_NAMES[level]}: detalhes da linha`} title={LEVEL_NAMES[level]} onClick={(e) => { e.stopPropagation(); onToggle(record); }}><LevelTag level={level} event={event} /></button>
        <time>{at === undefined ? "" : clock(at)}</time>
        {app && <span className="log-app" data-app={app.tone} title={key}>{app.text}</span>}
        <span className="log-text">
          {context && <span className="log-context">{context}</span>}
          {http ? <Call http={http} message={message} /> : message}
          {record.group && <Times count={record.group.ids.length} />}
          {size > 0 && <span className="log-more">+{size}</span>}
        </span>
        {http?.status !== undefined && <span className="log-status" data-class={Math.floor(http.status / 100)}>{http.status}</span>}
        {http?.ms !== undefined && <span className={http.ms >= SLOW_MS ? "log-ms slow" : "log-ms"}>{milliseconds(http.ms)}</span>}
        <Icon name="chevron" />
      </div>
      {open && <LogDetail record={record} filtering={filtering} onAround={onAround} onOnly={onOnly} onHide={onHide} />}
    </div>
  );
}, same);

/** O nível escrito, e não só na cor. Um aviso do próprio PMX não tem nível. */
export const LevelTag = ({ level, event }: Pick<LogRecord, "level" | "event">): ReactNode => <span className="log-level" data-level-tag={event ? "pmx" : level}>{event ? "PMX" : LEVEL_TAGS[level]}</span>;

/** Quantas linhas iguais esta representa. */
export function Times({ count }: { count: number }): ReactNode {
  return <span className="log-times" title={`${count} linhas iguais seguidas`}>×{count}</span>;
}

/** Uma linha fechada só usa `onToggle`, que é sempre a mesma função. As outras são da linha aberta. */
export function same(a: RowProps, b: RowProps): boolean {
  return !a.open && !b.open && a.record.id === b.record.id && a.record.group?.ids.length === b.record.group?.ids.length && a.size === b.size && a.app?.text === b.app?.text && a.app?.tone === b.app?.tone && a.marked === b.marked;
}

/** Método e rota em destaque. O status e a duração têm coluna própria, então saem do texto. */
function Call({ http, message }: { http: HttpCall; message: string }): ReactNode {
  const start = message.indexOf(`${http.method} `);
  const before = start > 0 ? message.slice(0, start).replace(/["\s-]+$/, "") : "";
  const after = start < 0 ? message : message.slice(message.indexOf(http.path, start) + http.path.length)
    .replace(/^\s*HTTP\/[\d.]+"?/, "").replace(/^"?\s*[1-5]\d{2}\b/, "").replace(/^\s*[-|]?\s*\d+(?:[.,]\d+)?\s?m?s\b/, "").trim();
  return <>{before && <span className="muted">{before} </span>}<b className="log-method" data-method={http.method}>{http.method}</b> {http.path}{after && <span className="muted"> {after}</span>}</>;
}
