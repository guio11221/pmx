import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { paths } from "../storage/paths.ts";

/** Abre o daemon ou o agente em segundo plano, com o console em um arquivo. */
export function spawnBackground(part: "daemon" | "agent", logPath: string): void {
  fs.mkdirSync(paths.home, { recursive: true, mode: 0o700 });
  const log = fs.openSync(logPath, "a");
  // Mesma extensão deste arquivo: .js depois do build, .ts nos testes.
  const main = path.join(import.meta.dirname, "..", part, "main" + path.extname(fileURLToPath(import.meta.url)));
  spawn(process.execPath, [main], {
    detached: true, // Continua vivo depois que este terminal fechar.
    windowsHide: true,
    env: { ...process.env, PMX_APP: undefined }, // Aberto de dentro de um app, não é parte dele.
    cwd: paths.home, // Para não prender a pasta de onde foi chamado.
    stdio: ["ignore", log, log],
  }).unref();
  fs.closeSync(log);
}
