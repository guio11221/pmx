import { LogFile } from "./LogFile.ts";
import { paths } from "./paths.ts";

/**
 * Os dois logs de um app, em arquivos separados como no pm2: a saída normal (stdout) e os
 * erros (stderr). Só recebem o que o app escreve; o que o PMX tem a dizer vai para o histórico.
 */
export class AppLogs {
  readonly out: LogFile;
  readonly error: LogFile;

  constructor(key: string) {
    const files = paths.appLogs(key);
    this.out = new LogFile(files.out);
    this.error = new LogFile(files.error);
  }

  rotateIfNeeded(): void {
    this.out.rotateIfNeeded();
    this.error.rotateIfNeeded();
  }

  clear(): void {
    this.out.clear();
    this.error.clear();
  }
}
