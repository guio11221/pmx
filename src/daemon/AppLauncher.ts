import { spawn, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import fs from "node:fs";
import path from "node:path";
import type { AppConfig } from "../config/types.ts";
import type { AppLogs } from "../storage/AppLogs.ts";
import { isWindows } from "../system/platform.ts";
import { paths } from "../storage/paths.ts";

const MODULE = path.join(import.meta.dirname, "..", "module", "pmx.cjs");

export interface LaunchOptions {
  key: string;
  app: AppConfig;
  cwd: string;
  logs: AppLogs;
  /** Ambiente do terminal de quem pediu. */
  env: NodeJS.ProcessEnv;
}

/** Cria o processo de um app, sem janela e com a saída indo para os logs. */
export class AppLauncher {
  async launch({ key, app, cwd, logs, env }: LaunchOptions): Promise<ChildProcess> {
    if (!fs.statSync(cwd, { throwIfNoEntry: false })?.isDirectory()) throw new Error(`Pasta não encontrada: ${cwd}`);

    // O app escreve direto nos arquivos, sem passar pelo daemon: se o daemon cair, os logs continuam.
    const out = logs.out.open();
    const error = logs.error.open();
    try {
      const child = spawn(app.command, {
        shell: true, // Permite "npm run dev", que no Windows é um .cmd.
        cwd,
        windowsHide: true,
        // No Linux, cada app abre uma sessão: é por ela que os processos dele são achados.
        // No Windows, isto abriria uma janela.
        detached: !isWindows,
        stdio: ["ignore", out, error],
        env: {
          ...env,
          PYTHONUNBUFFERED: "1", // Sem isso o Python segura a saída, e o log ao vivo atrasa.
          ...(app.port ? { PORT: String(app.port) } : {}),
          ...app.env,
          ...(app.metrics === false ? {} : moduleEnv(key, app.env?.NODE_OPTIONS ?? env.NODE_OPTIONS)),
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

/** Faz todo processo Node do app carregar o módulo do PMX. Os outros programas ignoram a variável. */
export function moduleEnv(key: string, options = ""): NodeJS.ProcessEnv {
  // Entre aspas por causa de espaços no caminho. Com barras normais, não há o que escapar.
  const load = `--require "${MODULE.replaceAll("\\", "/")}"`;
  return {
    PMX_APP: key,
    PMX_PIPE: paths.modulePipe,
    // O terminal já pode ter o módulo, se foi aberto de dentro de um app.
    NODE_OPTIONS: options.includes(load) ? options : `${options} ${load}`.trim(),
  };
}
