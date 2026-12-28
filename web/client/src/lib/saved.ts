import { useState } from "react";

/** Um estado que continua igual na próxima visita, só neste navegador. */
export function useSaved<T>(name: string, initial: T, valid: (value: unknown) => value is T): [T, (value: T) => void] {
  const [value, setValue] = useState<T>(() => {
    try {
      const saved: unknown = JSON.parse(localStorage.getItem(name) ?? "null");
      return valid(saved) ? saved : initial;
    } catch {
      return initial;
    }
  });
  return [value, (next) => {
    localStorage.setItem(name, JSON.stringify(next));
    setValue(next);
  }];
}
