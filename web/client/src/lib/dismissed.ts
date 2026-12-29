import { useSyncExternalStore } from "react";

const NAME = "pmx-dismissed";
/** Os mais antigos já não valem: o que eles avisavam mudou. */
const MAX = 100;
const NONE: string[] = [];
const listeners = new Set<() => void>();
let current: string[] | undefined;

function read(): string[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(NAME) ?? "null");
    return Array.isArray(saved) ? saved.filter((id) => typeof id === "string") : NONE;
  } catch {
    return NONE;
  }
}

const subscribe = (notify: () => void) => {
  listeners.add(notify);
  return () => listeners.delete(notify);
};

/** Os avisos que a pessoa fechou neste navegador. O `id` diz também o motivo, então um motivo novo avisa de novo. */
export function useDismissed(): [ReadonlySet<string>, (id: string) => void] {
  const ids = useSyncExternalStore(subscribe, () => (current ??= read()));
  return [new Set(ids), (id) => {
    current = [...ids.filter((old) => old !== id), id].slice(-MAX);
    localStorage.setItem(NAME, JSON.stringify(current));
    for (const notify of listeners) notify();
  }];
}
