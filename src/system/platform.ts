import type { PortScanner, ProcessReader } from "./types.ts";

export const isWindows = process.platform === "win32";
export const isSupported = isWindows || process.platform === "linux";

// Só carrega o que serve para este sistema.

export async function openProcessReader(): Promise<ProcessReader> {
  if (isWindows) return new (await import("./WindowsProcessReader.ts")).WindowsProcessReader();
  return new (await import("./LinuxProcessReader.ts")).LinuxProcessReader();
}

export async function openPortScanner(): Promise<PortScanner> {
  if (isWindows) return new (await import("./WindowsPortScanner.ts")).WindowsPortScanner();
  return new (await import("./LinuxPortScanner.ts")).LinuxPortScanner();
}
