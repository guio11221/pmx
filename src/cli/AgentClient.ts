import http from "node:http";
import { text } from "node:stream/consumers";
import { setTimeout as sleep } from "node:timers/promises";
import type { AgentStatus } from "../shared/link.ts";
import { isAbsent } from "../system/listenAlone.ts";
import { linkStore } from "../storage/LinkStore.ts";
import { paths } from "../storage/paths.ts";
import { spawnBackground } from "./spawnBackground.ts";

const POLL_MS = 100;
const STOP_TIMEOUT_MS = 5000;

/** Liga, desliga e consulta o agente que conecta esta máquina ao painel web. */
export const agentClient = {
  /** Não faz nada se a máquina não estiver conectada a um painel, ou se o agente já estiver no ar. */
  start(): void {
    if (linkStore.load()) spawnBackground("agent", paths.agentLog);
  },

  /** Devolve `undefined` se o agente não estiver no ar. */
  status(): Promise<AgentStatus | undefined> {
    return send("GET") as Promise<AgentStatus | undefined>;
  },

  async stop(): Promise<void> {
    if (!(await send("DELETE"))) return;
    const deadline = Date.now() + STOP_TIMEOUT_MS;
    // Só volta quando um novo agente já puder subir.
    while (Date.now() < deadline && (await send("GET").catch(() => true))) await sleep(POLL_MS);
  },
};

function send(method: "GET" | "DELETE"): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const req = http.request({ socketPath: paths.agentPipe, method, agent: false }, (res) => {
      text(res).then((body) => resolve(JSON.parse(body))).catch(reject);
    });
    req.on("error", (e: NodeJS.ErrnoException) => (isAbsent(e) ? resolve(undefined) : reject(e)));
    req.end();
  });
}
