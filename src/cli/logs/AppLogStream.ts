import { paths } from "../../storage/paths.ts";
import { LogReader } from "./LogReader.ts";

export type LogSource = "out" | "error";

export interface LogLine {
  source: LogSource;
  text: string;
}

/** As últimas linhas de um dos arquivos. */
export interface LogBlock {
  source: LogSource;
  file: string;
  lines: string[];
  /** Em que byte do arquivo termina a última delas. */
  end: number;
}

/** Junta os dois logs de um app, que ficam em arquivos separados. */
export class AppLogStream {
  readonly key: string;
  private readonly readers: Array<{ source: LogSource; reader: LogReader }>;

  constructor(key: string, sources: readonly LogSource[] = ["out", "error"]) {
    const files = paths.appLogs(key);
    this.key = key;
    this.readers = sources.map((source) => ({ source, reader: new LogReader(files[source]) }));
  }

  /**
   * O final de cada arquivo, em blocos. As linhas não têm horário, então não há como
   * intercalar as antigas; como no pm2, o arquivo alterado por último vem no fim.
   */
  tail(count: number): LogBlock[] {
    return this.oldestFirst().map(({ source, reader }) => ({ source, file: reader.file, lines: reader.tail(count), end: reader.end }));
  }

  /** O que chegou nos dois arquivos desde a última leitura. */
  readNew(): LogLine[] {
    return this.oldestFirst().flatMap(({ source, reader }) => reader.readNew().map((text) => ({ source, text })));
  }

  /** Linhas ainda sem quebra no final, para quem não vai continuar lendo. */
  flush(): LogLine[] {
    return this.readers.flatMap(({ source, reader }) => reader.flush().map((text) => ({ source, text })));
  }

  private oldestFirst(): Array<{ source: LogSource; reader: LogReader }> {
    return this.readers
      .map((entry) => ({ ...entry, modifiedAt: entry.reader.modifiedAt }))
      .sort((a, b) => a.modifiedAt - b.modifiedAt);
  }
}
