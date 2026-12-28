import { useEffect, useState } from "react";
import { api } from "./api.ts";

const REFRESH_MS = 60_000;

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
