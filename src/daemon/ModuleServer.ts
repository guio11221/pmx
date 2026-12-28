import net from "node:net";
import { randomUUID } from "node:crypto";
import { listenAlone } from "../system/listenAlone.ts";
import { MAX_SAMPLES, type AppInside, type CustomMetric, type HttpUsage, type InsideRequest, type InsideSample } from "../shared/protocol.ts";

const RUN_TIMEOUT_MS = 50_000;
const RETRY_MS = 1000;
/** Um perfil grande ainda cabe. Mais que isso é defeito, e encheria a memória do daemon. */
const MAX_LINE = 32 * 1024 * 1024;

/** O que o módulo envia a cada 5 segundos. */
type Report = Omit<AppInside, "pid" | "node" | "samples">;

type ModuleMessage =
  | { type: "hello"; app: string; pid: number; node: string }
  | ({ type: "report" } & Report)
  | { type: "result"; id: string; output?: string; error?: string };

interface Peer {
  socket: net.Socket;
  app: string;
  pid: number;
  node: string;
  report?: Report;
}

/** Conversa com o módulo que roda dentro dos apps Node (src/module/pmx.cjs). */
export class ModuleServer {
  private readonly pipe: string;
  private readonly peers = new Set<Peer>();
  private readonly samples = new Map<string, InsideSample[]>();
  private readonly pending = new Map<string, { peer: Peer; done: (message: { output?: string; error?: string }) => void }>();

  constructor(pipe: string) {
    this.pipe = pipe;
  }

  /** Sem ele, os apps seguem normais, só que sem estas métricas: uma falha aqui não derruba nada. */
  listen(): void {
    const server = net.createServer((socket) => this.accept(socket));
    const retry = () => setTimeout(() => this.listen(), RETRY_MS);
    listenAlone(server, this.pipe).then(
      (alone) => alone || retry(), // Um daemon que acabou de sair pode ainda segurar o canal.
      (e) => {
        console.error(e);
        retry();
      },
    );
  }

  /** Junta o que os processos de um app informaram. */
  read(app: string): AppInside | undefined {
    const peers = this.peersOf(app);
    const main = mainOf(peers);
    if (!main) return undefined;
    const reports = peers.map((p) => p.report!);
    const metrics = new Map<string, CustomMetric>(reports.flatMap((r) => r.metrics).map((m) => [m.name, m]));
    return {
      ...main.report!,
      pid: main.pid,
      node: main.node,
      http: joinHttp(reports.flatMap((r) => r.http ?? [])),
      metrics: [...metrics.values()],
      actions: [...new Set(reports.flatMap((r) => r.actions))],
      samples: this.samples.get(app) ?? [],
    };
  }

  /** Executa no app e devolve o que ele respondeu. */
  run(app: string, request: InsideRequest): Promise<string> {
    const peers = this.peersOf(app);
    const peer = request.type === "action" ? peers.find((p) => p.report!.actions.includes(request.name)) : mainOf(peers);
    if (!peer) throw new Error(peers.length ? "O app não tem esta ação." : "O app não está rodando com o módulo do PMX.");
    const id = randomUUID();
    return new Promise((resolve, reject) => {
      const done = ({ output, error }: { output?: string; error?: string }): void => {
        clearTimeout(timer);
        this.pending.delete(id);
        if (error === undefined) resolve(output ?? "");
        else reject(new Error(error));
      };
      const timer = setTimeout(done, RUN_TIMEOUT_MS, { error: "O app não respondeu a tempo." });
      this.pending.set(id, { peer, done });
      peer.socket.write(JSON.stringify({ ...request, id }) + "\n");
    });
  }

  private accept(socket: net.Socket): void {
    let peer: Peer | undefined;
    let parts: string[] = [];
    let size = 0;
    socket.setEncoding("utf8");
    socket.on("data", (data: string) => {
      const [first, ...rest] = data.split("\n");
      parts.push(first!);
      size += first!.length;
      if (size > MAX_LINE) return void socket.destroy();
      for (const next of rest) {
        const line = parts.join("");
        parts = [next];
        size = next.length;
        try {
          peer = this.receive(socket, peer, JSON.parse(line) as ModuleMessage);
        } catch (e) {
          console.error(e);
          socket.destroy();
          return;
        }
      }
    });
    socket.on("error", () => {}); // Um app que cai corta a conexão.
    socket.on("close", () => peer && this.remove(peer));
  }

  private receive(socket: net.Socket, peer: Peer | undefined, message: ModuleMessage): Peer {
    if (!peer) {
      if (message.type !== "hello") throw new Error("Módulo sem apresentação");
      const added = { socket, app: message.app, pid: message.pid, node: message.node };
      this.peers.add(added);
      return added;
    }
    if (message.type === "result") this.pending.get(message.id)?.done(message);
    if (message.type === "report") {
      const { type: _, ...report } = message;
      peer.report = report;
      if (mainOf(this.peersOf(peer.app)) === peer) this.addSample(peer.app);
    }
    return peer;
  }

  private addSample(app: string): void {
    const { heapUsedBytes, loopDelayMs, http } = this.read(app)!;
    const samples = this.samples.get(app) ?? [];
    samples.push({ at: Date.now(), heapUsedBytes, loopDelayMs, perMinute: http?.perMinute, p95Ms: http?.p95Ms });
    if (samples.length > MAX_SAMPLES) samples.shift();
    this.samples.set(app, samples);
  }

  private remove(peer: Peer): void {
    this.peers.delete(peer);
    for (const { peer: owner, done } of [...this.pending.values()]) if (owner === peer) done({ error: "O app parou antes de responder." });
    if (![...this.peers].some((p) => p.app === peer.app)) this.samples.delete(peer.app);
  }

  private peersOf(app: string): Peer[] {
    return [...this.peers].filter((p) => p.app === app && p.report);
  }
}

/** Um app tem vários processos, como o "nest start" e o servidor. O principal é quem atende; sem nenhum, o mais novo. */
function mainOf(peers: Peer[]): Peer | undefined {
  const score = ({ report }: Peer): number => (report!.http ? 2 : 0) + (report!.metrics.length || report!.actions.length ? 1 : 0);
  return peers.reduce<Peer | undefined>((best, p) => (!best || score(p) >= score(best) ? p : best), undefined);
}

/** Vários processos podem dividir os pedidos. Os tempos não se somam, então vale o pior. */
function joinHttp(all: HttpUsage[]): HttpUsage | undefined {
  if (!all.length) return undefined;
  const sum = (read: (h: HttpUsage) => number): number => all.reduce((total, h) => total + read(h), 0);
  const worst = (read: (h: HttpUsage) => number | undefined): number | undefined => {
    const values = all.flatMap((h) => read(h) ?? []);
    return values.length ? Math.max(...values) : undefined;
  };
  return { perMinute: sum((h) => h.perMinute), failuresPerMinute: sum((h) => h.failuresPerMinute), p50Ms: worst((h) => h.p50Ms), p95Ms: worst((h) => h.p95Ms) };
}
