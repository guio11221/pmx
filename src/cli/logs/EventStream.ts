import type { AppEvent } from "../../shared/protocol.ts";
import { EventLog, parseEvent } from "../../storage/EventLog.ts";
import { paths } from "../../storage/paths.ts";
import { LogReader } from "./LogReader.ts";

/** Acompanha no histórico o que o PMX registra sobre alguns apps. */
export class EventStream {
  private readonly keys: string[];
  private readonly reader = new LogReader(paths.events);

  constructor(keys: string[]) {
    this.keys = keys;
  }

  tail(count: number): AppEvent[] {
    this.reader.tail(0); // Marca de onde o readNew continua.
    return new EventLog(paths.events).recent(this.keys, count);
  }

  readNew(): AppEvent[] {
    return this.reader
      .readNew()
      .flatMap(parseEvent)
      .filter((event) => this.keys.includes(event.app));
  }
}
