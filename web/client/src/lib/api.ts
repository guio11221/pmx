import type { ApiError, SessionInfo } from "@web/api.ts";
import { publicKey, sign } from "./deviceKey.ts";

export class RequestError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

type Method = "GET" | "POST" | "PUT" | "DELETE";

/** A chave desta tela. Fica só na memória: some ao fechar ou recarregar, e o servidor a esquece em 15 minutos. */
let pageKey: string | undefined;
let entering: Promise<SessionInfo> | undefined;

/** Prova ao servidor que esta tela está no navegador que fez o login e guarda a chave que ele dá. Sem `user`, falta entrar. */
export function enter(): Promise<SessionInfo> {
  // Vários pedidos podem descobrir juntos que a chave venceu: basta uma nova.
  return (entering ??= askKey().finally(() => (entering = undefined)));
}

async function askKey(): Promise<SessionInfo> {
  const { setup, challenge } = await request<SessionInfo>("GET", "/api/session");
  if (!challenge) return keep({ setup });
  try {
    return keep(await request<SessionInfo>("POST", "/api/enter", { challenge, signature: await sign(challenge) }));
  } catch (e) {
    // O cookie vale, mas o navegador perdeu a chave dele: só entrando de novo.
    if (e instanceof RequestError && e.status === 401) return keep({ setup: false });
    throw e;
  }
}

/** Cria a conta ou entra nela. */
export async function signIn(path: "/api/setup" | "/api/login" | "/api/invite/accept", fields: object): Promise<SessionInfo> {
  return keep(await request<SessionInfo>("POST", path, { ...fields, deviceKey: await publicKey() }));
}

function keep({ key, ...session }: SessionInfo): SessionInfo {
  pageKey = key;
  return session;
}

/** Os protocolos da conexão ao vivo. O navegador não deixa pôr cabeçalhos nela, então a chave vai aqui. */
export function liveProtocols(): string[] {
  return pageKey ? ["pmx", pageKey] : ["pmx"];
}

/** Faz um pedido ao servidor. As falhas viram um erro com uma mensagem que pode ser mostrada. */
export async function api<T>(method: Method, path: string, body?: object): Promise<T> {
  const used = pageKey;
  try {
    return await request<T>(method, path, body);
  } catch (e) {
    if (!(e instanceof RequestError) || e.status !== 401) throw e;
    // A chave venceu ou o painel reiniciou. O servidor recusou antes de fazer qualquer coisa, então repetir é seguro.
    if (pageKey === used) await enter();
    if (!pageKey) throw e;
    return request<T>(method, path, body);
  }
}

async function request<T>(method: Method, path: string, body?: object): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, {
      method,
      headers: { ...(body && { "Content-Type": "application/json" }), ...(pageKey && { "X-PMX-Key": pageKey }) },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new RequestError(0, "Sem conexão com o painel. Confira sua internet e tente de novo.");
  }
  const data = (await response.json().catch(() => ({}))) as T & ApiError;
  if (!response.ok) throw new RequestError(response.status, data.message ?? "O painel não respondeu como esperado. Tente de novo.");
  return data;
}
