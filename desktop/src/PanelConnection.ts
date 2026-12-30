import { generateKeyPairSync, randomUUID, sign, type KeyObject } from "node:crypto";
import type { FileRequest } from "../../src/shared/link.ts";
import type { LiveMessage, MachineInfo, PageMessage, SessionInfo, UserInfo } from "../../web/shared/api.ts";
import type { IdeAccess } from "../../web/shared/ide.ts";

const WAIT_MS = 15_000;
const RETRY_MS = 2000;

export type Connected = "on" | "retrying" | "ended";
export interface Result {
  errors: string[];
  output?: string;
}

/** O painel respondeu que não. As outras falhas são da rede. */
class Refused extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

/**
 * O acesso de uma janela a um projeto, dado por um link do painel. O cookie e a chave ficam só na memória
 * deste processo: a página da janela não os vê, e fechar a janela encerra o acesso.
 */
export class PanelConnection {
  readonly panel: string;
  user!: UserInfo;
  folder = "";
  machine!: MachineInfo;
  status: Connected = "retrying";
  /** Algo do que está acima mudou. */
  onChange: () => void = () => {};

  private machineId = "";
  private cookie = "";
  private key: string | undefined;
  private readonly agent: string;
  private readonly privateKey: KeyObject;
  private readonly publicKey: string;
  private socket: WebSocket | undefined;
  private retry: NodeJS.Timeout | undefined;
  private goodbye: Promise<void> | undefined;
  private readonly pending = new Map<string, (result: Result) => void>();

  private constructor(panel: string, agent: string) {
    this.panel = panel;
    this.agent = agent;
    const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
    this.privateKey = privateKey;
    this.publicKey = publicKey.export({ type: "spki", format: "der" }).toString("base64");
  }

  /** Troca o código do link pelo acesso e espera a situação do servidor. Falha com um motivo que pode ser mostrado. */
  static async open(panel: string, code: string, agent: string): Promise<PanelConnection> {
    const connection = new PanelConnection(panel, agent);
    try {
      const access = await connection.request<IdeAccess>("POST", "/api/ide/enter", { code, deviceKey: connection.publicKey });
      Object.assign(connection, { user: access.user, key: access.key, folder: access.folder, machineId: access.machineId });
      await connection.firstState();
      return connection;
    } catch (e) {
      void connection.close();
      if (e instanceof Refused && e.status === 404) throw new Error("O painel é de uma versão anterior e ainda não abre a IDE. Atualize-o.");
      throw e;
    }
  }

  files(request: FileRequest): Promise<Result> {
    return new Promise((resolve) => {
      const id = randomUUID();
      const message: PageMessage = { type: "files", id, machineId: this.machineId, request };
      if (this.socket?.readyState !== WebSocket.OPEN) return resolve({ errors: [this.status === "ended" ? "O acesso ao painel terminou." : "Sem conexão com o painel."] });
      this.pending.set(id, resolve);
      this.socket.send(JSON.stringify(message));
    });
  }

  /** Confirma a senha, depois de muito tempo sem uso. */
  async unlock({ password, code }: { password: string; code?: string }): Promise<void> {
    await this.enter();
    await this.request("POST", "/api/terminal/unlock", { password, ...(code && { code }) });
  }

  /** Encerra o acesso no painel também. */
  close(): Promise<void> {
    return (this.goodbye ??= this.leave());
  }

  private get closed(): boolean {
    return this.goodbye !== undefined;
  }

  private async leave(): Promise<void> {
    clearTimeout(this.retry);
    this.socket?.close();
    this.settlePending("A janela foi fechada.");
    if (this.cookie) await this.request("POST", "/api/logout", {}).catch(() => {});
  }

  private firstState(): Promise<void> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`O painel ${this.panel} aceitou o link, mas a conexão ao vivo não abriu.`)), WAIT_MS);
      this.onChange = () => {
        if (this.status !== "on" && this.status !== "ended") return;
        clearTimeout(timer);
        this.onChange = () => {};
        if (this.status === "on") resolve();
        else reject(new Error("O painel não deu acesso a este servidor."));
      };
      this.connect();
    });
  }

  private connect(): void {
    // O painel só aceita pedidos da própria página ou de quem se apresenta como ela. O que vale como prova é o cookie com a chave.
    const options = { protocols: ["pmx", this.key!], headers: { Origin: this.panel, Cookie: this.cookie } };
    // O WebSocket do Node aceita cabeçalhos, mas o tipo dele só conhece o que existe em um navegador.
    const socket = new WebSocket(`${this.panel.replace(/^http/, "ws")}/live`, options as unknown as string[]);
    this.socket = socket;
    socket.onmessage = ({ data }) => this.receive(JSON.parse(String(data)) as LiveMessage);
    socket.onclose = () => {
      this.settlePending("A conexão caiu antes da resposta. Confira o arquivo antes de salvar de novo.");
      if (this.closed || this.status === "ended") return;
      this.change("retrying");
      this.retry = setTimeout(() => void this.renew(), RETRY_MS);
    };
  }

  /** A chave pode ter vencido, então pede outra antes de voltar. */
  private async renew(): Promise<void> {
    try {
      await this.enter();
      if (!this.closed) this.connect();
    } catch (e) {
      if (this.closed) return;
      if (e instanceof Refused && e.status === 401) this.change("ended");
      else this.retry = setTimeout(() => void this.renew(), RETRY_MS);
    }
  }

  private async enter(): Promise<void> {
    const { challenge } = await this.request<SessionInfo>("GET", "/api/session");
    if (!challenge) throw new Refused(401, "O acesso ao painel terminou.");
    const signature = sign("sha256", Buffer.from(`pmx-enter:${challenge}`), { key: this.privateKey, dsaEncoding: "ieee-p1363" }).toString("base64");
    this.key = (await this.request<SessionInfo>("POST", "/api/enter", { challenge, signature })).key;
  }

  private receive(message: LiveMessage): void {
    if (message.type === "result") {
      this.pending.get(message.id)?.(message);
      this.pending.delete(message.id);
    } else if (message.type === "machine" && message.machine.id === this.machineId) {
      this.machine = message.machine;
      this.change("on");
    } else if (message.type === "machines") {
      const machine = message.machines.find(({ id }) => id === this.machineId);
      if (machine) this.machine = machine;
      this.change(machine ? "on" : "ended");
    }
  }

  private settlePending(error: string): void {
    for (const resolve of this.pending.values()) resolve({ errors: [error] });
    this.pending.clear();
  }

  private change(status: Connected): void {
    this.status = status;
    if (status === "ended") this.socket?.close();
    this.onChange();
  }

  private async request<T>(method: string, route: string, body?: object): Promise<T> {
    let response: Response;
    try {
      response = await fetch(this.panel + route, {
        method,
        // Um redirecionamento levaria o código do link a outro endereço.
        redirect: "error",
        headers: { Origin: this.panel, "User-Agent": this.agent, ...(this.cookie && { Cookie: this.cookie }), ...(this.key && { "X-PMX-Key": this.key }), ...(body && { "Content-Type": "application/json" }) },
        body: body && JSON.stringify(body),
        signal: AbortSignal.timeout(WAIT_MS),
      });
    } catch (e) {
      const { code } = ((e as Error).cause ?? {}) as { code?: string };
      if (code && /CERT|SIGNED|ALTNAME/.test(code)) throw new Error(`O certificado de segurança de ${this.panel} não é válido, então a IDE não se conectou.`);
      throw new Error(`Sem resposta de ${this.panel}. Confira se este computador chega ao painel.`);
    }
    const data = (await response.json().catch(() => ({}))) as T & { message?: string };
    if (!response.ok) throw new Refused(response.status, data.message ?? `O painel respondeu com o erro ${response.status}.`);
    const session = response.headers.getSetCookie().map((c) => c.split(";")[0]!).find((c) => c.startsWith("pmx_session="));
    if (session) this.cookie = session;
    return data;
  }
}
