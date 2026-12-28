import { AppLogStream, type LogSource } from "../cli/logs/AppLogStream.ts";
import { plain } from "../cli/ui/text.ts";
import type { LinkIssue } from "../shared/link.ts";
import { ErrorFinder } from "./ErrorFinder.ts";

const SOURCES: LogSource[] = ["out", "error"];
/** Erros diferentes em um envio só. Um app em pane não pode encher o painel. */
const MAX_ISSUES = 50;

interface Watched {
  stream: AppLogStream;
  finders: Record<LogSource, ErrorFinder>;
}

/** Acompanha os logs de todos os apps e junta os erros que aparecem neles. */
export class ErrorCollector {
  private apps: Map<string, Watched> | undefined;

  /** Os erros desde a última chamada, com os repetidos somados. */
  collect(keys: Iterable<string>): LinkIssue[] {
    const first = this.apps === undefined;
    const old = this.apps ?? new Map<string, Watched>();
    this.apps = new Map([...keys].map((key) => [key, old.get(key) ?? watch(key, first)]));

    const issues = new Map<string, LinkIssue>();
    for (const [app, { stream, finders }] of this.apps) {
      const lines = stream.readNew();
      for (const source of SOURCES) {
        const own = lines.filter((line) => line.source === source).map((line) => plain(line.text));
        for (const error of own.length ? finders[source].push(own) : finders[source].flush()) {
          const id = `${app} ${error.title} ${error.source}`;
          const known = issues.get(id);
          if (known) known.count++;
          else if (issues.size < MAX_ISSUES) issues.set(id, { app, count: 1, ...error });
        }
      }
    }
    return [...issues.values()];
  }
}

/** Os erros antigos não têm horário, então só valem os que aparecerem a partir de agora. */
function watch(key: string, skipOld: boolean): Watched {
  const stream = new AppLogStream(key);
  if (skipOld) stream.tail(0);
  return { stream, finders: { out: new ErrorFinder(), error: new ErrorFinder() } };
}
