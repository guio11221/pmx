import type { WebSocket } from "ws";
import type { OpenSession, Sessions } from "../auth/Sessions.ts";
import { hashSecret, randomSecret } from "../auth/secrets.ts";
import { can } from "../auth/Viewer.ts";

/** Quanto esperar a máquina vir buscar a conexão. */
const MEET_MS = 15_000;
/** Acima disto esperando a rede de um lado, o outro para de mandar. */
const MAX_WAITING = 4 * 1024 * 1024;

interface Tunnel {
  ide: WebSocket;
  machine?: WebSocket;
  session: OpenSession;
  machineId: string;
}

/**
 * Liga a PMX IDE ao servidor dela em uma máquina. Cada conexão são duas metades: a da IDE, que já provou quem
 * é, e a da máquina, que chega com um segredo de uso único. O painel só repassa os bytes, sem guardar nada.
 */
export class Tunnels {
  private readonly sessions: Sessions;
  private readonly open = new Set<Tunnel>();
  /** Do hash do segredo a quem espera por ele. */
  private readonly waiting = new Map<string, (machine: WebSocket) => void>();

  constructor(sessions: Sessions) {
    this.sessions = sessions;
  }

  /** `call`: pede à máquina que venha com o segredo. */
  add(ide: WebSocket, session: OpenSession, machineId: string, call: (secret: string) => Promise<{ errors: string[] }>): void {
    ide.pause(); // Até a outra metade chegar.
    const tunnel: Tunnel = { ide, session, machineId };
    const secret = randomSecret();
    const hash = hashSecret(secret);
    const timer = setTimeout(() => close(tunnel, 1013), MEET_MS);
    this.open.add(tunnel);
    this.waiting.set(hash, (machine) => {
      clearTimeout(timer);
      tunnel.machine = machine;
      relay(ide, machine);
      relay(machine, ide);
      machine.on("close", () => close(tunnel));
      ide.resume();
    });
    ide.on("error", () => {});
    ide.on("close", () => {
      clearTimeout(timer);
      this.waiting.delete(hash);
      this.open.delete(tunnel);
      close(tunnel);
    });
    call(secret).then(({ errors }) => { if (errors.length) close(tunnel, 1013); }, () => close(tunnel, 1013));
  }

  /** Uma máquina veio buscar uma conexão. A primeira mensagem é o segredo. */
  meet(machine: WebSocket): void {
    const timer = setTimeout(() => machine.terminate(), MEET_MS);
    machine.on("error", () => {});
    machine.once("message", (data) => {
      clearTimeout(timer);
      const hash = hashSecret(String(data));
      const take = this.waiting.get(hash);
      this.waiting.delete(hash);
      if (take) take(machine);
      else machine.terminate();
    });
  }

  /** Os logins com uma IDE aberta. */
  get inUse(): Set<string> {
    return new Set([...this.open].map(({ session }) => session.id));
  }

  /** Fecha as de quem saiu ou não pode mais. */
  async recheck(): Promise<void> {
    await Promise.all([...this.open].map(async (tunnel) => {
      const session = await this.sessions.get(tunnel.session.id);
      if (!session || !can(session.viewer, "full", tunnel.machineId)) close(tunnel, 4401);
    }));
  }

  /** A máquina se desconectou ou saiu do painel. Se foi só a rede, a IDE volta sozinha. */
  machineGone(machineId: string): void {
    for (const tunnel of this.open) if (tunnel.machineId === machineId) close(tunnel, 1012);
  }

  closeAll(): void {
    for (const tunnel of this.open) close(tunnel, 1012);
  }
}

function relay(from: WebSocket, to: WebSocket): void {
  from.on("message", (data) => {
    if (to.readyState !== to.OPEN) return;
    to.send(data as Buffer, { binary: true }, () => {
      if (from.isPaused && to.bufferedAmount < MAX_WAITING / 2) from.resume();
    });
    if (to.bufferedAmount > MAX_WAITING) from.pause();
  });
}

function close({ ide, machine }: Tunnel, code = 1000): void {
  for (const socket of [ide, machine]) {
    if (!socket) continue;
    socket.resume(); // Pausada, ela não veria a resposta ao fechamento.
    socket.close(code);
  }
}
