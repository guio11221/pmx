import { spawn, type ChildProcess } from "node:child_process";
import { createInterface } from "node:readline";
import { system32Path } from "./system32.ts";
import type { ProcessInfo, ProcessReader, ProcessSnapshot } from "./types.ts";

const TIMEOUT_MS = 30_000;

/**
 * A cada linha recebida no stdin, escreve um processo por linha e termina com "END",
 * ou responde "ERR <motivo>". Encerra sozinho quando o stdin fecha, ou seja, se o daemon morrer.
 */
const SCRIPT = `
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false
$epoch = [DateTime]::new(1970, 1, 1, 0, 0, 0, [DateTimeKind]::Utc)
while ($null -ne [Console]::In.ReadLine()) {
  try {
    $sb = New-Object System.Text.StringBuilder
    foreach ($p in Get-CimInstance -Query 'SELECT ProcessId,ParentProcessId,CreationDate,WorkingSetSize,KernelModeTime,UserModeTime,Name FROM Win32_Process') {
      if ($null -eq $p.CreationDate) { continue }
      $c = [long][Math]::Floor(($p.CreationDate.ToUniversalTime() - $epoch).TotalMilliseconds)
      $t = [long](($p.KernelModeTime + $p.UserModeTime) / 10000)
      [void]$sb.Append([string]::Join('|', @($p.ProcessId, $p.ParentProcessId, $c, $p.WorkingSetSize, $t, $p.Name))).Append([char]10)
    }
    [Console]::Out.Write($sb.ToString() + "END" + [char]10)
  } catch {
    [Console]::Out.Write("ERR " + ($_.Exception.Message -replace '\\s+', ' ') + [char]10)
  }
  [Console]::Out.Flush()
}
`;

interface PendingRead {
  requestedAt: number;
  resolve: (snapshot: ProcessSnapshot) => void;
  reject: (error: Error) => void;
  timer: NodeJS.Timeout;
}

/**
 * Lê os processos do Windows.
 *
 * Mantém um único PowerShell aberto respondendo às leituras, pois abrir um a cada vez
 * custaria muito mais. Se ele parar, a leitura seguinte abre outro.
 */
export class WindowsProcessReader implements ProcessReader {
  private helper: ChildProcess | undefined;
  /** Leituras em andamento. O PowerShell responde na ordem dos pedidos. */
  private pending: PendingRead[] = [];

  read(): Promise<ProcessSnapshot> {
    const helper = (this.helper ??= this.openHelper());
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => this.discard(helper, "não respondeu"), TIMEOUT_MS);
      this.pending.push({ requestedAt: Date.now(), resolve, reject, timer });
      helper.stdin!.write("\n");
    });
  }

  close(): void {
    if (this.helper) this.discard(this.helper, "PMX encerrado");
  }

  private openHelper(): ChildProcess {
    const helper = spawn(
      system32Path("WindowsPowerShell", "v1.0", "powershell.exe"),
      ["-NoLogo", "-NoProfile", "-NonInteractive", "-Command", SCRIPT],
      { windowsHide: true, stdio: ["pipe", "pipe", "ignore"] },
    );

    let processes: ProcessInfo[] = [];
    createInterface({ input: helper.stdout! }).on("line", (line) => {
      if (line === "END") {
        this.finish(helper, processes);
        processes = [];
      } else if (line.startsWith("ERR ")) {
        this.finish(helper, new Error(`Falha ao ler os processos: ${line.slice(4)}`));
        processes = [];
      } else {
        processes.push(parseLine(line));
      }
    });

    helper.on("error", (e) => this.discard(helper, e.message));
    helper.on("exit", (code) => this.discard(helper, `código ${code}`));
    helper.stdin!.on("error", () => {}); // O evento "exit" já trata a queda.
    return helper;
  }

  /** Entrega o resultado à leitura mais antiga. */
  private finish(helper: ChildProcess, result: ProcessInfo[] | Error): void {
    if (this.helper !== helper) return;
    const read = this.pending.shift();
    if (!read) return;
    clearTimeout(read.timer);
    if (result instanceof Error) read.reject(result);
    else read.resolve({ requestedAt: read.requestedAt, receivedAt: Date.now(), processes: result });
  }

  /** Descarta o PowerShell atual e falha tudo o que esperava por ele. */
  private discard(helper: ChildProcess, reason: string): void {
    if (this.helper !== helper) return;
    this.helper = undefined;
    helper.kill();
    for (const read of this.pending.splice(0)) {
      clearTimeout(read.timer);
      read.reject(new Error(`Leitor de processos parou (${reason})`));
    }
  }
}

function parseLine(line: string): ProcessInfo {
  const [pid, parentPid, createdAt, memoryBytes, cpuMs, ...name] = line.split("|");
  return {
    pid: Number(pid),
    parentPid: Number(parentPid),
    createdAt: Number(createdAt),
    memoryBytes: Number(memoryBytes),
    cpuMs: Number(cpuMs),
    name: name.join("|"),
  };
}
