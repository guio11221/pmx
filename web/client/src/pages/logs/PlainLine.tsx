import { memo, type ReactNode } from "react";
import { clock } from "@/lib/format.ts";
import type { LogRecord } from "./records.ts";

/** Uma linha como no terminal: a hora e o app à esquerda, e o texto como o app escreveu. */
export const PlainLine = memo(function PlainLine({ record, app }: { record: LogRecord; app?: string; /** Muda quando uma pilha continua chegando. */ size: number }): ReactNode {
  return (
    <div className="plain-line" data-id={record.id} data-level-name={record.level} data-event={record.event}>
      <span className="plain-side"><time>{record.at === undefined ? "" : clock(record.at)}</time>{app && <span title={app}>{app}</span>}</span>
      <pre>{record.event ? `[PMX] ${record.raw}` : record.raw}</pre>
    </div>
  );
}, (a, b) => a.record.id === b.record.id && a.size === b.size && a.app === b.app);
