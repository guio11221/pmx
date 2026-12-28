import path from "node:path";

const system32 = path.join(process.env.SystemRoot ?? "C:\\Windows", "System32");

/** Caminho completo de um executável do Windows, para não depender do PATH. */
export function system32Path(...parts: string[]): string {
  return path.join(system32, ...parts);
}
