import http from "node:http";
import { text } from "node:stream/consumers";
import { setTimeout as sleep } from "node:timers/promises";
import { PROTOCOL_VERSION, type DaemonReply, type DaemonRequest } from "../shared/protocol.ts";
import { isAbsent } from "../system/listenAlone.ts";
import { paths } from "../storage/paths.ts";
import { agentClient } from "./AgentClient.ts";
import { spawnBackground } from "./spawnBackground.ts";

const POLL_MS = 100;
const START_TIMEOUT_MS = 10_000;
const STOP_TIMEOUT_MS = 5000;

/** Fala com o daemon e o abre em segundo plano quando preciso. */
export class DaemonClient {
  /** Envia um pedido, abrindo o daemon antes se ele não estiver no ar. */
  async request(request: DaemonRequest): Promise<DaemonReply> {
    const running = await this.ping();
    if (running) assertSameVersion(running);
    else await this.startDaemon();
    return this.send(request);
  }

  /** O mesmo, sem abrir o daemon: quem o encerrou não quer que ele volte sozinho. */
  async requestIfRunning(request: DaemonRequest): Promise<DaemonReply | undefined> {
    const running = await this.ping();
    if (!running) return undefined;
    assertSameVersion(running);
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
      if (isAbsent(e as NodeJS.ErrnoException)) return undefined;
      throw e;
    }
  }

  private async startDaemon(): Promise<void> {
    spawnBackground("daemon", paths.daemonLog);
    if (!(await this.waitUntil(true, START_TIMEOUT_MS))) {
      throw new Error(`O daemon não iniciou. Veja ${paths.daemonLog}`);
    }
    agentClient.start();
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

function assertSameVersion({ protocol }: DaemonReply): void {
  if (protocol === PROTOCOL_VERSION) return;
  throw new Error("O PMX foi atualizado, mas o daemon antigo ainda está ativo. Rode: pmx kill (isso para os apps) e depois pmx start all");
}
