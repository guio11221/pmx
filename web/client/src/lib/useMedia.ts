import { useSyncExternalStore } from "react";

/** Se a tela atende a uma condição do CSS, para quando o que muda não é só a aparência. */
export function useMedia(query: string): boolean {
  return useSyncExternalStore((notify) => {
    const media = matchMedia(query);
    media.addEventListener("change", notify);
    return () => media.removeEventListener("change", notify);
  }, () => matchMedia(query).matches);
}
