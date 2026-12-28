import { execFile, spawn } from "node:child_process";
import os from "node:os";
import { StringDecoder } from "node:string_decoder";
import { shellEnvironment } from "./environment.ts";
import type { Shell, ShellEvents, ShellSize } from "./Shell.ts";

const KILL_AFTER_MS = 2000;
const quote = (text: string): string => `'${text.replaceAll("'", `'\\''`)}'`;

/** O `script`, que vem com o sistema, cria o terminal e repassa o que entra e o que sai. */
export function openLinuxShell(cwd: string, { cols, rows }: ShellSize, { onData, onExit }: ShellEvents): Shell {
  const { username, homedir, shell } = os.userInfo();
  const program = shell || "/bin/bash";
  // A primeira linha diz o PID do shell e o nome do terminal, para poder fechar um e mudar o tamanho do outro.
  const start = `echo "$$ $(tty)"; stty sane cols ${cols} rows ${rows}; exec ${quote(program)} -l`;
  const child = spawn("script", ["-qfc", start, "/dev/null"], {
    cwd,
    env: { LANG: "C.UTF-8", ...shellEnvironment(), HOME: homedir, USER: username, LOGNAME: username, SHELL: "/bin/sh" },
    stdio: ["pipe", "pipe", "ignore"],
  });
  const decoder = new StringDecoder("utf8");
  let pid = 0;
  let tty: string | undefined;
  let head = "";
  let problem: string | undefined;
  let next: ShellSize | undefined;

  const resize = (size: ShellSize) => {
    next = size;
    if (tty) execFile("stty", ["-F", tty, "cols", String(size.cols), "rows", String(size.rows)], () => {}); // Falha se o shell acabou de sair.
  };
  child.stdout.on("data", (chunk: Buffer) => {
    const text = decoder.write(chunk);
    if (tty !== undefined) return onData(text);
    head += text;
    const end = head.indexOf("\n");
    if (end < 0) return;
    const [id, name] = head.slice(0, end).trim().split(" ");
    pid = Number(id);
    tty = name ?? "";
    if (next) resize(next);
    if (head.length > end + 1) onData(head.slice(end + 1));
  });
  child.on("error", (e: NodeJS.ErrnoException) => {
    problem = e.code === "ENOENT" ? "Este servidor não tem o comando script, que abre o terminal. Instale o pacote util-linux." : e.message;
  });
  child.on("close", () => onExit(problem));
  child.stdin.on("error", () => {}); // O shell pode sair com algo ainda por escrever.

  return {
    write: (data) => void child.stdin.write(data),
    resize,
    pause: () => void child.stdout.pause(),
    resume: () => void child.stdout.resume(),
    kill() {
      // O mesmo aviso de uma janela que fecha: o shell o repassa ao que está rodando nele.
      try {
        if (pid) process.kill(pid, "SIGHUP");
        else child.kill();
      } catch {} // Já saiu.
      child.stdout.resume();
      setTimeout(() => child.kill("SIGKILL"), KILL_AFTER_MS).unref();
    },
  };
}
