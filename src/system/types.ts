/** Um processo do Windows, como lido pelo ProcessReader. */
export interface ProcessInfo {
  pid: number;
  parentPid: number;
  /** Epoch em ms. Junto com o PID identifica o processo, pois o Windows reaproveita PIDs. */
  createdAt: number;
  memoryBytes: number;
  /** Tempo de CPU acumulado desde o início. */
  cpuMs: number;
  name: string;
}

/** Todos os processos da máquina em um dado momento. */
export interface ProcessSnapshot {
  requestedAt: number;
  receivedAt: number;
  processes: ProcessInfo[];
}
