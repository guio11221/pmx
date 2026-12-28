import { spawn, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import fs from "node:fs";
import type { AppConfig } from "../config/types.ts";
import type { AppLogs } from "../storage/AppLogs.ts";

export interface LaunchOptions {
  app: AppConfig;
  cwd: string;
  logs: AppLogs;
  /** Ambiente do terminal de quem pediu. */
  env: NodeJS.ProcessEnv;
}

/** Cria o processo de um app, sem janela e com a saída indo para os logs. */
export class AppLauncher {
  async launch({ app, cwd, logs, env }: LaunchOptions): Promise<ChildProcess> {
    if (!fs.statSync(cwd, { throwIfNoEntry: false })?.isDirectory()) throw new Error(`Pasta não encontrada: ${cwd}`);

    // O app escreve direto nos arquivos, sem passar pelo daemon: se o daemon cair, os logs continuam.
    const out = logs.out.open();
    const error = logs.error.open();
    try {
      const child = spawn(app.command, {
        shell: true, // Permite "npm run dev", que no Windows é um .cmd.
        cwd,
        windowsHide: true,
        stdio: ["ignore", out, error],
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
      // O app já tem as próprias cópias.
      fs.closeSync(out);
      fs.closeSync(error);
    }
  }
}
