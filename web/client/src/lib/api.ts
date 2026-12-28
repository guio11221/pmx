import type { ApiError } from "@web/api.ts";

export class RequestError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

/** Faz um pedido ao servidor. As falhas viram um erro com uma mensagem que pode ser mostrada. */
export async function api<T>(method: "GET" | "POST" | "PUT" | "DELETE", path: string, body?: object): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, {
      method,
      headers: body ? { "Content-Type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new RequestError(0, "Sem conexão com o painel. Confira sua internet e tente de novo.");
  }
  const data = (await response.json().catch(() => ({}))) as T & ApiError;
  if (!response.ok) throw new RequestError(response.status, data.message ?? "O painel não respondeu como esperado. Tente de novo.");
  return data;
}
