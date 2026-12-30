import { spawn, type ChildProcess } from "node:child_process";
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { EDITOR_SERVERS, EDITOR_VERSION } from "../../shared/editorBase.ts";
import type { LinkEditor } from "../../shared/link.ts";
import { paths } from "../../storage/paths.ts";
import { installArchive } from "../../system/installArchive.ts";

const NOT_ALLOWED = "O acesso não foi liberado neste servidor. Rode nele: pmx link --terminal";
/** Já instalado, ele abre antes disto, e a IDE não precisa perguntar de novo. */
const PATIENCE_MS = 5000;
const START_MS = 30_000;
/** Sem nenhuma IDE ligada, ele fica mais um pouco: a rede pode ter caído com um terminal aberto. */
const ALONE_MS = 15 * 60 * 1000;
/** O que pode ficar esperando a rede antes de o servidor parar de mandar. */
const MAX_WAITING = 4 * 1024 * 1024;

interface Running {
  child: ChildProcess;
  port: number;
  token: string;
}

/**
 * A parte da PMX IDE que roda nesta máquina: arquivos, terminal, Git e extensões. Só escuta aqui dentro,
 * e cada conexão chega pelo painel, sem abrir porta.
 */
export class EditorServer {
  private readonly enabled: boolean;
  private readonly panelUrl: string;
  private running: Running | undefined;
  private starting: Promise<Running> | undefined;
  private problem: string | undefined;
  private percent = 0;
  private readonly tunnels = new Set<WebSocket>();
  private aloneTimer: NodeJS.Timeout | undefined;

  constructor(enabled: boolean, panelUrl: string) {
    this.enabled = enabled;
    this.panelUrl = panelUrl;
  }

  /** Liga o servidor, se preciso. Baixar pode demorar, então responde logo com o andamento, e a IDE pergunta outra vez. */
  async prepare(): Promise<LinkEditor> {
    if (!this.enabled) throw new Error(NOT_ALLOWED);
    if (this.problem) {
      const problem = this.problem;
      this.problem = undefined; // A próxima tentativa começa de novo.
      throw new Error(problem);
    }
    let { running } = this;
    if (!running) {
      this.starting ??= this.start().finally(() => (this.starting = undefined));
      this.starting.catch((e: Error) => (this.problem = e.message));
      running = await Promise.race([this.starting.catch(() => undefined), new Promise<undefined>((resolve) => setTimeout(resolve, PATIENCE_MS))]);
      if (this.problem) return this.prepare();
    }
    return running ? { state: "ready", token: running.token } : { state: "installing", percent: this.percent };
  }

  /** Liga uma conexão da IDE, que espera no painel, ao servidor daqui. */
  open(secret: string): void {
    if (!this.enabled) throw new Error(NOT_ALLOWED);
    if (!this.running) throw new Error("A IDE ainda não foi aberta neste servidor.");
    const local = net.connect({ host: "127.0.0.1", port: this.running.port });
    const panel = new WebSocket(`${this.panelUrl.replace(/^http/, "ws")}/agent/tunnel`);
    panel.binaryType = "arraybuffer";
    this.tunnels.add(panel);
    clearTimeout(this.aloneTimer);
    local.setNoDelay(true);
    local.pause();
    const close = () => {
      local.destroy();
      panel.close();
      if (this.tunnels.delete(panel) && !this.tunnels.size) this.aloneTimer = setTimeout(() => this.close(), ALONE_MS);
    };
    panel.addEventListener("open", () => {
      panel.send(secret);
      local.resume();
    });
    panel.addEventListener("message", ({ data }) => void local.write(Buffer.from(data as ArrayBuffer)));
    panel.addEventListener("close", close);
    panel.addEventListener("error", close);
    local.on("data", (data) => {
      panel.send(data);
      if (panel.bufferedAmount < MAX_WAITING) return;
      local.pause();
      const timer = setInterval(() => {
        if (panel.bufferedAmount >= MAX_WAITING && panel.readyState === WebSocket.OPEN) return;
        clearInterval(timer);
        local.resume();
      }, 10);
    });
    local.on("close", close);
    local.on("error", close);
  }

  close(): void {
    clearTimeout(this.aloneTimer);
    this.running?.child.kill();
    this.running = undefined;
  }

  private async start(): Promise<Running> {
    const system = systemName();
    const archive = EDITOR_SERVERS[system];
    if (!archive) throw new Error(`A PMX IDE ainda não funciona com este servidor (${system}).`);
    const program = path.join(paths.editor, EDITOR_VERSION);
    this.percent = 0;
    await installArchive(archive, program, (percent) => (this.percent = percent));

    const token = randomBytes(32).toString("hex");
    const tokenFile = path.join(paths.editor, "token");
    fs.writeFileSync(tokenFile, token, { mode: 0o600 });
    const node = path.join(program, process.platform === "win32" ? "node.exe" : "node");
    const child = spawn(node, [
      path.join(program, "out", "server-main.js"), "--host", "127.0.0.1", "--port", "0", "--connection-token-file", tokenFile,
      "--server-data-dir", path.join(paths.editor, "data"), "--accept-server-license-terms", "--telemetry-level", "off",
    ], { cwd: os.homedir(), stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
    const port = await portOf(child);
    child.on("exit", () => {
      if (this.running?.child === child) this.running = undefined;
    });
    return (this.running = { child, port, token });
  }
}

/** O servidor diz a porta que escolheu. */
function portOf(child: ChildProcess): Promise<number> {
  return new Promise((resolve, reject) => {
    let said = "";
    const fail = () => {
      child.kill();
      reject(new Error(`A IDE não abriu neste servidor. ${said.trim().slice(-500)}`));
    };
    const timer = setTimeout(fail, START_MS);
    const read = (data: Buffer) => {
      said = (said + String(data)).slice(-4000);
      const port = /listening on (\d+)/.exec(said)?.[1];
      if (!port) return;
      clearTimeout(timer);
      child.off("exit", fail);
      // Continua lendo, para o servidor não parar com a saída cheia, mas não guarda mais nada.
      for (const stream of [child.stdout!, child.stderr!]) stream.off("data", read).resume();
      resolve(Number(port));
    };
    child.stdout!.on("data", read);
    child.stderr!.on("data", read);
    child.on("error", fail);
    child.on("exit", fail);
  });
}

function systemName(): string {
  if (process.platform !== "linux") return `${process.platform}-${process.arch}`;
  const { header } = process.report.getReport() as { header: { glibcVersionRuntime?: string } };
  return `${header.glibcVersionRuntime ? "linux" : "alpine"}-${process.arch}`;
}
