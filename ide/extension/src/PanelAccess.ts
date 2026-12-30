import { createPrivateKey, generateKeyPairSync, sign } from "node:crypto";
import type { LinkEditor } from "../../../src/shared/link.ts";
import type { SessionInfo } from "../../../web/shared/api.ts";
import type { IdeAccess, IdePlace } from "../../../web/shared/ide.ts";

const WAIT_MS = 15_000;

/** O que abre o painel de novo. Fica no cofre de senhas do sistema, que o VS Code usa. */
export interface SavedAccess {
  panel: string;
  machineId: string;
  machineName: string;
  cookie: string;
  privateKey: string;
}

/** O painel respondeu que não. As outras falhas são da rede. */
export class Refused extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

/** Fala com o painel em nome de quem clicou em "Abrir na IDE". */
export class PanelAccess {
  readonly saved: SavedAccess;
  private readonly agent: string;
  private key: string | undefined;
  /** A conta usa a verificação em duas etapas. */
  needsCode = false;
  /** De quem é o acesso. Só se sabe depois de falar com o painel. */
  userEmail: string | undefined;

  constructor(saved: SavedAccess, agent: string) {
    this.saved = saved;
    this.agent = agent;
  }

  /** Troca o código do link por um acesso só desta IDE. */
  static async open(panel: string, code: string, agent: string): Promise<{ access: PanelAccess; folder: string; place?: IdePlace }> {
    const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
    const saved = { panel, machineId: "", machineName: "", cookie: "", privateKey: privateKey.export({ type: "pkcs8", format: "pem" }).toString() };
    const access = new PanelAccess(saved, agent);
    const { user, machineId, machineName, folder, place } = await access.request<IdeAccess>("POST", "/api/ide/enter", { code, deviceKey: publicKey.export({ type: "spki", format: "der" }).toString("base64") });
    Object.assign(saved, { machineId, machineName });
    access.userEmail = user.email;
    return { access, folder, place };
  }

  /** Pede ao servidor que ligue a parte dele. */
  async server(): Promise<LinkEditor> {
    await this.enter();
    return this.request("POST", "/api/ide/server", { machineId: this.saved.machineId });
  }

  /** Confirma a senha, depois de muito tempo sem uso. */
  async unlock(fields: { password: string; code?: string }): Promise<void> {
    await this.enter();
    await this.request("POST", "/api/terminal/unlock", fields);
  }

  /** Um pedido qualquer ao painel. */
  async ask<T>(method: "GET" | "POST", route: string, body?: object): Promise<T> {
    await this.enter();
    return this.request<T>(method, route, body);
  }

  /** Abre uma conexão com o servidor. */
  tunnel(): Promise<WebSocket> {
    return this.socket(`/ide/tunnel?machineId=${this.saved.machineId}`);
  }

  /** Abre a conexão por onde chegam a situação e os logs dos apps. */
  live(): Promise<WebSocket> {
    return this.socket("/live");
  }

  private async socket(route: string): Promise<WebSocket> {
    await this.enter();
    const { panel, cookie } = this.saved;
    const options = { protocols: ["pmx", this.key!], headers: { Origin: panel, Cookie: cookie, "User-Agent": this.agent } };
    // O WebSocket do Node aceita cabeçalhos, mas o tipo dele só conhece o que existe em um navegador.
    const socket = new WebSocket(`${panel.replace(/^http/, "ws")}${route}`, options as unknown as string[]);
    socket.binaryType = "arraybuffer";
    await new Promise<void>((resolve, reject) => {
      socket.addEventListener("open", () => resolve(), { once: true });
      socket.addEventListener("close", () => reject(new Error(`O painel ${panel} não abriu a conexão.`)), { once: true });
    });
    return socket;
  }

  /** Se ainda abre o servidor, sem pedir a senha, em nome desta pessoa. */
  async serves(userEmail: string | undefined): Promise<boolean> {
    return this.server().then(() => this.userEmail === userEmail, () => false);
  }

  /** Falso só se o painel disser que o acesso terminou. Sem resposta, ele pode estar apenas fora do ar. */
  async isOpen(): Promise<boolean> {
    const session = await this.request<SessionInfo>("GET", "/api/session").catch(() => undefined);
    return !session || session.challenge !== undefined;
  }

  async close(): Promise<void> {
    await this.request("POST", "/api/logout", {}).catch(() => {});
  }

  /** A chave dura pouco, então cada uso pede outra. */
  private async enter(): Promise<void> {
    const { challenge } = await this.request<SessionInfo>("GET", "/api/session");
    if (!challenge) throw new Refused(401, "O acesso ao painel terminou.");
    const signature = sign("sha256", Buffer.from(`pmx-enter:${challenge}`), { key: createPrivateKey(this.saved.privateKey), dsaEncoding: "ieee-p1363" }).toString("base64");
    const { key, user } = await this.request<SessionInfo>("POST", "/api/enter", { challenge, signature });
    this.key = key;
    this.needsCode = user?.twoFactor === true;
    this.userEmail = user?.email;
  }

  private async request<T>(method: string, route: string, body?: object): Promise<T> {
    const { panel, cookie } = this.saved;
    let response: Response;
    try {
      response = await fetch(panel + route, {
        method,
        // Um redirecionamento levaria o código do link a outro endereço.
        redirect: "error",
        headers: { Origin: panel, "User-Agent": this.agent, ...(cookie && { Cookie: cookie }), ...(this.key && { "X-PMX-Key": this.key }), ...(body && { "Content-Type": "application/json" }) },
        body: body && JSON.stringify(body),
        signal: AbortSignal.timeout(WAIT_MS),
      });
    } catch {
      throw new Error(`Sem resposta de ${panel}. Confira se este computador chega ao painel.`);
    }
    const data = (await response.json().catch(() => ({}))) as T & { message?: string };
    if (!response.ok) throw new Refused(response.status, data.message ?? `O painel respondeu com o erro ${response.status}.`);
    const session = response.headers.getSetCookie().map((c) => c.split(";")[0]!).find((c) => c.startsWith("pmx_session="));
    if (session) this.saved.cookie = session;
    return data;
  }
}
