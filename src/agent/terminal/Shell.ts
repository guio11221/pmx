import { isWindows } from "../../system/platform.ts";

export interface ShellSize {
  cols: number;
  rows: number;
}

/** Um shell rodando em um terminal de verdade, com cores, teclas e programas de tela cheia. */
export interface Shell {
  write(data: string): void;
  resize(size: ShellSize): void;
  /** Segura a saída, e o programa espera, como quando se usa Ctrl+S. */
  pause(): void;
  resume(): void;
  kill(): void;
}

export interface ShellEvents {
  onData: (data: string) => void;
  /** `problem`: por que ele nem chegou a abrir. */
  onExit: (problem?: string) => void;
}

/** O Node não abre terminais, e um módulo nativo precisaria ser compilado em cada servidor. Então usa o que o sistema já tem. */
export async function openShell(cwd: string, size: ShellSize, events: ShellEvents): Promise<Shell> {
  if (isWindows) return (await import("./windowsShell.ts")).openWindowsShell(cwd, size, events);
  return (await import("./linuxShell.ts")).openLinuxShell(cwd, size, events);
}
