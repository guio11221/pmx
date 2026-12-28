/** Um processo, como lido do sistema. */
export interface ProcessInfo {
  pid: number;
  parentPid: number;
  /** Epoch em ms. Junto com o PID identifica o processo, pois o sistema reaproveita PIDs. */
  createdAt: number;
  /** Só no Linux: o início contado pelo kernel, que não muda se o relógio for acertado. */
  startId?: string;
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

/** Lê os processos da máquina. Há um para cada sistema. */
export interface ProcessReader {
  read(): Promise<ProcessSnapshot>;
  close(): void;
}

/** Portas TCP em escuta, por PID. */
export type PortsByPid = Map<number, number[]>;

/** Dono de uma porta que o sistema não deixa ver quem é. */
export const UNKNOWN_PID = 0;

/** Descobre quais processos estão escutando em quais portas. */
export interface PortScanner {
  scan(): Promise<PortsByPid>;
}
