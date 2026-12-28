import { useEffect, useState } from "react";
import type { ApiError } from "../../shared/api.ts";

const REFRESH_MS = 60_000;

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

/** Busca um endereço e o mantém atualizado: a cada minuto e sempre que `version` mudar. */
export function useApi<T>(path: string | undefined, version: unknown = 0): { data?: T; problem?: string } {
  const [result, setResult] = useState<{ path: string; data?: T; problem?: string }>();
  useEffect(() => {
    if (!path) return;
    let stale = false;
    const load = () =>
      api<T>("GET", path).then(
        (data) => !stale && setResult({ path, data }),
        (e: Error) => !stale && setResult((old) => ({ path, data: old?.path === path ? old.data : undefined, problem: e.message })),
      );
    void load();
    const timer = setInterval(load, REFRESH_MS);
    return () => {
      stale = true;
      clearInterval(timer);
    };
  }, [path, version]);
  return path && result?.path === path ? result : {};
}
