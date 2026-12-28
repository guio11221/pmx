import { execFile, spawn } from "node:child_process";
import path from "node:path";
import { stripVTControlCharacters } from "node:util";
import { isWindows } from "../../system/platform.ts";
import { system32Path } from "../../system/system32.ts";

/** O final da saída já diz o que houve, e ela vai inteira ao painel a cada envio. */
const MAX_OUTPUT = 8000;
/** O que o git lista, como os commits, precisa vir inteiro. */
const MAX_STDOUT = 1024 * 1024;

export interface RunOptions {
  cwd: string;
  timeoutMs: number;
  env?: Record<string, string | undefined>;
  /** Recebe o final da saída a cada novidade. */
  onOutput?: (output: string) => void;
}

export interface RunResult {
  ok: boolean;
  stdout: string;
  /** O final do que saiu nos dois canais, como em um terminal. */
  output: string;
}

/** Executa um programa sem terminal: quem quiser perguntar algo falha, em vez de esperar para sempre. */
export function run(command: string, args: string[] | undefined, { cwd, timeoutMs, env, onOutput }: RunOptions): Promise<RunResult> {
  return new Promise((resolve) => {
    let stdout = "";
    let output = "";
    const child = spawn(command, args ?? [], {
      cwd,
      shell: args === undefined,
      windowsHide: true,
      detached: !isWindows, // Um grupo só dele, para dar para encerrar os filhos junto.
      env: { ...withNodePath(process.env), ...env },
      stdio: ["ignore", "pipe", "pipe"],
    });
    const add = (text: string) => {
      output = tidy(output + text);
      onOutput?.(output);
    };
    child.stdout.setEncoding("utf8").on("data", (text: string) => {
      if (stdout.length < MAX_STDOUT) stdout += text;
      add(text);
    });
    child.stderr.setEncoding("utf8").on("data", add);
    const timer = setTimeout(() => {
      add(`\nInterrompido: passou de ${Math.round(timeoutMs / 1000)} segundos.`);
      killTree(child.pid);
    }, timeoutMs);
    const finish = (ok: boolean) => {
      clearTimeout(timer);
      resolve({ ok, stdout, output: output.trim() });
    };
    child.on("error", (e) => {
      add(e.message);
      finish(false);
    });
    child.on("close", (code) => finish(code === 0));
  });
}

/** Sem cores, só com o final e, nas linhas que se reescrevem, só o último texto. */
function tidy(text: string): string {
  return stripVTControlCharacters(text).replace(/\r\n/g, "\n").replace(/[^\n]*\r(?=[^\n])/g, "").slice(-MAX_OUTPUT);
}

/** O npm fica ao lado do Node, que pode não estar no PATH de quem abriu o PMX. */
function withNodePath(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const name = Object.keys(env).find((key) => key.toUpperCase() === "PATH") ?? "PATH";
  return { ...env, [name]: [env[name], path.dirname(process.execPath)].filter(Boolean).join(path.delimiter) };
}

function killTree(pid: number | undefined): void {
  if (pid === undefined) return;
  if (isWindows) return void execFile(system32Path("taskkill.exe"), ["/T", "/F", "/PID", String(pid)], { windowsHide: true }, () => {});
  try {
    process.kill(-pid, "SIGKILL");
  } catch {
    // Já terminou.
  }
}
