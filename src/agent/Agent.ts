import os from "node:os";
import { CLOSE_CODES, HEARTBEAT_MS, LINK_PROTOCOL, type AgentMessage, type AgentStatus, type LinkLogLine, type PanelMessage } from "../shared/link.ts";
import type { Link } from "../storage/LinkStore.ts";
import type { AppReporter } from "./AppReporter.ts";
import { EditorServer } from "./editor/EditorServer.ts";
import { Files } from "./files/Files.ts";
import { Terminals } from "./terminal/Terminals.ts";

/** Com alguém olhando o painel, e sem ninguém. */
const LIVE_MS = 2000;
const IDLE_MS = 10_000;
const LOG_MS = 250;
/** Durante uma sincronização, para as etapas aparecerem na hora. */
const PROGRESS_MS = 500;
const MIN_RETRY_MS = 1000;
const MAX_RETRY_MS = 30_000;
/** O painel corta a conexão com mensagens maiores que 16 MB. */
const MAX_OUTPUT = 12 * 1024 * 1024;

const REFUSALS: Record<number, string> = {
  [CLOSE_CODES.badToken]: "O painel recusou o token. Gere outro no painel e rode o pmx link de novo.",
  [CLOSE_CODES.badProtocol]: "O painel usa outra versão do PMX. Atualize os dois.",
  [CLOSE_CODES.replaced]: "Outra conexão assumiu este token. Cada máquina precisa do seu.",
};

/**
 * Mantém a conexão com o painel web. É sempre a máquina que procura o painel, então ela não
 * precisa abrir nenhuma porta.
 */
export class Agent {
  readonly status: AgentStatus;
  private readonly link: Link;
  private readonly version: string;
  private readonly reporter: AppReporter;
  private readonly terminals: Terminals;
  private readonly files: Files;
  private readonly editor: EditorServer;
  private socket: WebSocket | undefined;
  private retryMs = MIN_RETRY_MS;
  private live = false;
  private logs = new Map<string, () => LinkLogLine[]>();
  private stateTimer: NodeJS.Timeout | undefined;
  private logTimer: NodeJS.Timeout | undefined;
  private silenceTimer: NodeJS.Timeout | undefined;
  private progressTimer: NodeJS.Timeout | undefined;

  constructor(link: Link, version: string, reporter: AppReporter) {
    this.link = link;
    this.version = version;
    this.reporter = reporter;
    this.terminals = new Terminals(link.terminal === true, (message) => this.send(message));
    this.files = new Files(link.terminal === true, () => reporter.folders);
    this.editor = new EditorServer(link.terminal === true, link.url);
    this.status = { url: link.url, state: "connecting" };
  }

  connect(): void {
    const socket = new WebSocket(`${this.link.url.replace(/^http/, "ws")}/agent`);
    this.socket = socket;
    this.expectNews();
    socket.addEventListener("open", () => {
      const { token } = this.link;
      this.send({ type: "hello", protocol: LINK_PROTOCOL, token, hostname: os.hostname(), version: this.version });
    });
    socket.addEventListener("message", ({ data }) => {
      this.expectNews();
      this.receive(JSON.parse(String(data)) as PanelMessage).catch(console.error);
    });
    socket.addEventListener("close", ({ code }) => this.onClose(socket, code));
    socket.addEventListener("error", () => {}); // Sempre vem um "close" em seguida.
  }

  private async receive(message: PanelMessage): Promise<void> {
    switch (message.type) {
      case "welcome":
        Object.assign(this.status, { state: "connected", machine: message.machine, problem: undefined });
        this.retryMs = MIN_RETRY_MS;
        console.log(`[${new Date().toISOString()}] conectado como ${message.machine}`);
        this.reporter.restart();
        this.logTimer = setInterval(() => this.sendLogs(), LOG_MS);
        return this.report();
      case "watch": {
        const woke = message.live && !this.live;
        this.live = message.live;
        this.watchLogs(message.logs);
        if (woke) await this.report();
        return;
      }
      case "action": {
        const errors = await this.reporter.act(message.method, message.keys).catch((e: Error) => [e.message]);
        // A situação nova antes da resposta, para o painel não mostrar a antiga por um instante.
        await this.report();
        this.send({ type: "result", id: message.id, errors });
        return;
      }
      case "run": {
        return this.answer(message.id, await this.reporter.run(message.key, message.run).catch((e: Error) => ({ errors: [e.message] })));
      }
      case "manage": {
        const result = await this.reporter.manage(message.key, message.manage).catch((e: Error) => ({ errors: [e.message] }));
        if (!/log/.test(message.manage.type)) await this.report(); // O que mudou, antes da resposta.
        return this.answer(message.id, result);
      }
      case "repo": {
        const result = await this.reporter.repo(message.root, message.request).catch((e: Error) => ({ errors: [e.message] }));
        await this.report();
        return this.answer(message.id, result);
      }
      case "project": {
        const errors = this.link.terminal === true ? await this.reporter.projects.handle(message.request).catch((e: Error) => [e.message]) : ["O acesso não foi liberado neste servidor. Rode nele: pmx link --terminal"];
        await this.report();
        return this.answer(message.id, { errors });
      }
      case "database": {
        const result = this.link.terminal === true ? await this.reporter.databases.handle(message.request).catch((e: Error) => ({ errors: [e.message] })) : { errors: ["O acesso não foi liberado neste servidor. Rode nele: pmx link --terminal"] };
        if (message.request.type !== "overview") await this.report();
        return this.answer(message.id, result);
      }
      case "files": return this.answer(message.id, await this.files.answer(message.request));
      case "editor-start":
        return this.answer(message.id, await this.editor.prepare().then((info) => ({ errors: [], output: JSON.stringify(info) }), (e: Error) => ({ errors: [e.message] })));
      case "editor-tunnel": {
        try {
          this.editor.open(message.secret);
          return this.answer(message.id, { errors: [] });
        } catch (e) {
          return this.answer(message.id, { errors: [(e as Error).message] });
        }
      }
      case "terminal-open":
        return this.answer(message.id, await this.terminals.start(message).then(() => ({ errors: [] }), (e: Error) => ({ errors: [e.message] })));
      case "terminal-attach": {
        try {
          this.terminals.attach(message);
          return this.answer(message.id, { errors: [] });
        } catch (e) {
          return this.answer(message.id, { errors: [(e as Error).message] });
        }
      }
      case "terminal-detach": return this.terminals.detach(message.terminal);
      case "terminal-input": return this.terminals.write(message);
      case "terminal-size": return this.terminals.resize(message);
      case "terminal-read": return this.terminals.read(message);
      case "terminal-close": return this.terminals.close(message.terminal);
    }
  }

  /** O agente vai sair. */
  close(): void {
    this.terminals.closeAll();
    this.files.close();
    this.editor.close();
    this.reporter.databases.close();
  }

  /** Algo mudou antes da próxima leitura. Vários avisos seguidos viram um envio só. */
  progress(): void {
    this.progressTimer ??= setTimeout(() => {
      this.progressTimer = undefined;
      if (this.status.state === "connected") void this.report();
    }, PROGRESS_MS);
  }

  private answer(id: string, result: { errors: string[]; output?: string }): void {
    if (JSON.stringify(result).length > MAX_OUTPUT) this.send({ type: "result", id, errors: ["A resposta é grande demais para enviar ao painel."] });
    else this.send({ type: "result", id, ...result });
  }

  /** Envia a situação e agenda a próxima. */
  private async report(): Promise<void> {
    const socket = this.socket;
    clearTimeout(this.stateTimer);
    try {
      this.send({ ...(await this.reporter.state()), terminal: this.terminals.info });
    } catch (e) {
      console.error(e); // A próxima leitura tenta de novo.
    }
    if (socket !== this.socket || this.status.state !== "connected") return;
    clearTimeout(this.stateTimer);
    this.stateTimer = setTimeout(() => void this.report(), this.live ? LIVE_MS : IDLE_MS);
  }

  private watchLogs(keys: string[]): void {
    for (const key of this.logs.keys()) if (!keys.includes(key)) this.logs.delete(key);
    for (const key of keys) {
      const log = this.logs.has(key) ? undefined : this.reporter.openLog(key);
      if (!log) continue;
      this.send({ type: "log", key, reset: true, lines: log.old });
      this.logs.set(key, log.readNew);
    }
  }

  private sendLogs(): void {
    for (const [key, readNew] of this.logs) {
      const lines = readNew();
      if (lines.length) this.send({ type: "log", key, reset: false, lines });
    }
  }

  private send(message: AgentMessage): void {
    if (this.socket?.readyState === WebSocket.OPEN) this.socket.send(JSON.stringify(message));
  }

  /** Uma rede que some não avisa: sem o sinal de vida do painel, desiste e reconecta. */
  private expectNews(): void {
    clearTimeout(this.silenceTimer);
    const socket = this.socket!;
    this.silenceTimer = setTimeout(() => {
      socket.close();
      this.onClose(socket, 0); // O close() de uma conexão morta pode demorar a confirmar.
    }, HEARTBEAT_MS * 2.5);
  }

  private onClose(socket: WebSocket, code: number): void {
    if (socket !== this.socket) return;
    this.socket = undefined;
    clearTimeout(this.stateTimer);
    clearTimeout(this.silenceTimer);
    clearInterval(this.logTimer);
    this.logs.clear();
    this.live = false;
    this.terminals.detachAll();
    const refusal = REFUSALS[code];
    const problem = refusal ?? "Sem resposta do painel. Tentando de novo.";
    if (this.status.problem !== problem) console.log(`[${new Date().toISOString()}] ${problem}`);
    Object.assign(this.status, { state: refusal ? "refused" : "connecting", problem });
    if (refusal) return; // Insistir não resolve, e com dois agentes viraria uma disputa.
    // O sorteio evita que várias máquinas voltem todas juntas depois de uma queda do painel.
    setTimeout(() => this.connect(), this.retryMs * (0.5 + Math.random() / 2));
    this.retryMs = Math.min(MAX_RETRY_MS, this.retryMs * 2);
  }
}
