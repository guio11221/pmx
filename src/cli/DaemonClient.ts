import { spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { text } from "node:stream/consumers";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { PROTOCOL_VERSION, type DaemonReply, type DaemonRequest } from "../shared/protocol.ts";
import { paths } from "../storage/paths.ts";

const POLL_MS = 100;
const START_TIMEOUT_MS = 10_000;
const STOP_TIMEOUT_MS = 5000;

/** Fala com o daemon e o abre em segundo plano quando preciso. */
export class DaemonClient {
  /** Envia um pedido, abrindo o daemon antes se ele não estiver no ar. */
  async request(request: DaemonRequest): Promise<DaemonReply> {
    const running = await this.ping();
    if (!running) await this.startDaemon();
    else if (running.protocol !== PROTOCOL_VERSION) {
      throw new Error("O PMX foi atualizado, mas o daemon antigo ainda está ativo. Rode: pmx kill (isso para os apps) e depois pmx start all");
    }
    return this.send(request);
  }

  /** Para tudo e encerra o daemon. Devolve `undefined` se ele não estava no ar. */
  async kill(): Promise<DaemonReply | undefined> {
    if (!(await this.isRunning())) return undefined;
    const reply = await this.send({ method: "kill" });
    // Só devolve o terminal quando um novo daemon já puder subir.
    if (!reply.errors.length) await this.waitUntil(false, STOP_TIMEOUT_MS);
    return reply;
  }

  private async isRunning(): Promise<boolean> {
    return (await this.ping()) !== undefined;
  }

  /** Devolve `undefined` se não houver daemon no ar. */
  private async ping(): Promise<DaemonReply | undefined> {
    try {
      return await this.send({ method: "ping" });
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "ENOENT") return undefined; // O pipe não existe.
      throw e;
    }
  }

  private async startDaemon(): Promise<void> {
    fs.mkdirSync(paths.home, { recursive: true });
    const log = fs.openSync(paths.daemonLog, "a");
    // Mesma extensão deste arquivo: .js depois do build, .ts nos testes.
    const main = path.join(import.meta.dirname, "..", "daemon", "main" + path.extname(fileURLToPath(import.meta.url)));
    spawn(process.execPath, [main], {
      detached: true, // Continua vivo depois que este terminal fechar.
      windowsHide: true,
      cwd: paths.home, // Para não prender a pasta de onde foi chamado.
      stdio: ["ignore", log, log],
    }).unref();
    fs.closeSync(log);
    if (!(await this.waitUntil(true, START_TIMEOUT_MS))) {
      throw new Error(`O daemon não iniciou. Veja ${paths.daemonLog}`);
    }
  }

  private async waitUntil(running: boolean, timeoutMs: number): Promise<boolean> {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      // Enquanto o daemon sai, a conexão pode ser cortada no meio: conta como ainda no ar.
      if ((await this.isRunning().catch(() => !running)) === running) return true;
      await sleep(POLL_MS);
    }
    return false;
  }

  private send(request: DaemonRequest): Promise<DaemonReply> {
    return new Promise((resolve, reject) => {
      const req = http.request({ socketPath: paths.pipe, method: "POST", agent: false }, (res) => {
        text(res).then((body) => resolve(JSON.parse(body) as DaemonReply)).catch(reject);
      });
      req.on("error", reject);
      req.end(JSON.stringify(request));
    });
  }
}
