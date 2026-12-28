import { spawn, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import fs from "node:fs";
import type { AppConfig } from "../config/types.ts";
import type { LogFile } from "../storage/LogFile.ts";

export interface LaunchOptions {
  app: AppConfig;
  cwd: string;
  log: LogFile;
  /** Ambiente do terminal de quem pediu. */
  env: NodeJS.ProcessEnv;
}

/** Cria o processo de um app, sem janela e com a saída indo para o log. */
export class AppLauncher {
  async launch({ app, cwd, log, env }: LaunchOptions): Promise<ChildProcess> {
    if (!fs.statSync(cwd, { throwIfNoEntry: false })?.isDirectory()) throw new Error(`Pasta não encontrada: ${cwd}`);

    log.note(`iniciando: ${app.command}`);
    // O app escreve direto no arquivo, sem passar pelo daemon: se o daemon cair, os logs continuam.
    const output = log.open();
    try {
      const child = spawn(app.command, {
        shell: true, // Permite "npm run dev", que no Windows é um .cmd.
        cwd,
        windowsHide: true,
        stdio: ["ignore", output, output],
        env: {
          ...env,
          PYTHONUNBUFFERED: "1", // Sem isso o Python segura a saída, e o log ao vivo atrasa.
          ...(app.port ? { PORT: String(app.port) } : {}),
          ...app.env,
        },
      });
      await once(child, "spawn"); // Rejeita se o evento "error" vier antes.
      return child;
    } finally {
      fs.closeSync(output); // O app já tem a própria cópia.
    }
  }
}
