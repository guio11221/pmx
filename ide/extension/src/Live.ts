import type { LinkLogLine } from "../../../src/shared/link.ts";
import type { LiveMessage, MachineInfo, PageMessage } from "../../../web/shared/api.ts";
import { Refused, type PanelAccess } from "./PanelAccess.ts";

const RETRY_MS = 3000;
const READ_MS = 5000;
/** O código com que o painel fecha a conexão de quem saiu. */
const ACCESS_ENDED = 4401;

type Without<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;
/** O que dá para pedir a um servidor e tem resposta. */
export type Request = Without<Extract<PageMessage, { id: string; machineId: string }>, "id" | "machineId">;
export interface Answer {
  errors: string[];
  output?: string;
}

export interface LiveNews {
  /** Ausente se o servidor saiu do painel. */
  machine: (machine: MachineInfo | undefined) => void;
  /** `reset`: são as linhas antigas, e não uma continuação. */
  log: (key: string, lines: LinkLogLine[], reset: boolean) => void;
  /** Os erros guardados no painel mudaram. */
  issues: () => void;
  /** "ended": o acesso acabou, e só um link novo o traz de volta. */
  connection: (state: "on" | "retrying" | "ended") => void;
}

/** O que acontece no servidor agora, pela mesma conexão que a página do painel usa. */
export class Live {
  private readonly access: () => Promise<PanelAccess | undefined>;
  private readonly news: LiveNews;
  private readonly pending = new Map<string, (answer: Answer) => void>();
  private socket: WebSocket | undefined;
  private machineId = "";
  /** Todos os servidores que a pessoa vê no painel, e não só o desta janela. */
  machines: MachineInfo[] = [];
  private logs: string[] = [];
  /** Logs lidos uma vez, sem acompanhar. */
  private readonly reading = new Map<string, (lines: LinkLogLine[]) => void>();
  private isOnline = false;
  private isConnecting = false;
  private isClosed = false;
  private retry: ReturnType<typeof setTimeout> | undefined;

  constructor(access: () => Promise<PanelAccess | undefined>, news: LiveNews) {
    this.access = access;
    this.news = news;
  }

  /** Conecta, se ainda não estiver conectado. */
  async connect(): Promise<void> {
    if (this.isClosed || this.isConnecting || this.socket) return;
    clearTimeout(this.retry);
    this.isConnecting = true;
    try {
      const access = await this.access();
      if (!access) return this.news.connection("ended");
      const socket = await access.live();
      if (this.isClosed) return socket.close();
      this.machineId = access.saved.machineId;
      this.socket = socket;
      socket.addEventListener("message", ({ data }) => this.receive(JSON.parse(String(data)) as LiveMessage));
      socket.addEventListener("close", ({ code }) => this.dropped(code));
      this.news.connection("on");
    } catch (e) {
      if (e instanceof Refused && e.status === 401) this.news.connection("ended");
      else this.later(RETRY_MS);
    } finally {
      this.isConnecting = false;
    }
  }

  /** Acompanha estes logs, e só eles. */
  follow(keys: string[]): void {
    this.logs = keys;
    this.askLogs();
  }

  /** As últimas linhas de um log. Vazio se ele não chega a tempo. */
  read(key: string): Promise<LinkLogLine[]> {
    return new Promise((resolve) => {
      const done = (lines: LinkLogLine[]) => {
        clearTimeout(timer);
        if (this.reading.get(key) !== done) return;
        this.reading.delete(key);
        if (!this.logs.includes(key)) this.askLogs();
        resolve(lines);
      };
      const timer = setTimeout(() => done([]), READ_MS);
      this.reading.get(key)?.([]);
      this.reading.set(key, done);
      this.askLogs();
    });
  }

  ask(request: Request): Promise<Answer> {
    const id = crypto.randomUUID();
    return new Promise((resolve) => {
      if (this.socket?.readyState !== WebSocket.OPEN) return resolve({ errors: ["Sem conexão com o painel."] });
      this.pending.set(id, resolve);
      this.send({ ...request, id, machineId: this.machineId } as PageMessage);
    });
  }

  close(): void {
    this.isClosed = true;
    clearTimeout(this.retry);
    this.socket?.close();
  }

  private receive(message: LiveMessage): void {
    if (message.type === "machines") {
      this.machines = message.machines;
      this.changed(message.machines.find(({ id }) => id === this.machineId));
    } else if (message.type === "machine") {
      this.machines = this.machines.map((machine) => (machine.id === message.machine.id ? message.machine : machine));
      if (message.machine.id === this.machineId) this.changed(message.machine);
    }
    else if (message.type === "log" && message.machineId === this.machineId) {
      if (this.logs.includes(message.key)) this.news.log(message.key, message.lines, message.reset);
      if (message.reset) this.reading.get(message.key)?.(message.lines);
    }
    else if (message.type === "result") {
      this.pending.get(message.id)?.(message);
      this.pending.delete(message.id);
    } else if (message.type === "issues") this.news.issues();
  }

  private changed(machine: MachineInfo | undefined): void {
    const isBack = machine?.online === true && !this.isOnline;
    this.isOnline = machine?.online === true;
    // O log só existe com o servidor conectado, então é pedido de novo quando ele volta.
    if (isBack) this.askLogs();
    this.news.machine(machine);
  }

  private askLogs(): void {
    if (this.isOnline) this.send({ type: "logs", targets: [...new Set([...this.logs, ...this.reading.keys()])].map((key) => ({ machineId: this.machineId, key })) });
  }

  private send(message: PageMessage): void {
    if (this.socket?.readyState === WebSocket.OPEN) this.socket.send(JSON.stringify(message));
  }

  private dropped(code: number): void {
    this.socket = undefined;
    this.isOnline = false;
    for (const resolve of this.pending.values()) resolve({ errors: ["A conexão caiu antes da resposta. Confira se deu certo."] });
    this.pending.clear();
    // Um link novo encerra o acesso antigo, então vale tentar já com o que está guardado.
    this.later(code === ACCESS_ENDED ? 0 : RETRY_MS);
  }

  private later(ms: number): void {
    if (this.isClosed) return;
    this.news.connection("retrying");
    clearTimeout(this.retry);
    this.retry = setTimeout(() => void this.connect(), ms);
  }
}
