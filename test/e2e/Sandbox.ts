import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

export const CLI = path.join(import.meta.dirname, "..", "..", "src", "cli", "main.ts");

/** Servidor que cria um filho, como fazem as ferramentas de dev. */
const SERVER = `const { spawn } = require("child_process");
spawn(process.execPath, ["neto.js"], { stdio: "inherit" });
require("fs").writeFileSync("server.pid", String(process.pid));
require("http").createServer((q, r) => r.end("ok")).listen(process.env.PORT, () => console.log("no ar: ação"));`;
const GRANDCHILD = `require("fs").writeFileSync("neto.pid", String(process.pid));
setInterval(() => console.log("tique"), 300);`;

/**
 * Um projeto e uma pasta PMX_HOME temporários, com daemon próprio. Cada arquivo de teste
 * cria o seu, e por isso eles podem rodar ao mesmo tempo.
 */
export class Sandbox {
  readonly root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), "pmx-e2e-")));
  readonly home = path.join(this.root, "home");
  readonly project = path.join(this.root, "Loja Virtual");
  port = 0;

  async open(): Promise<void> {
    fs.mkdirSync(this.project, { recursive: true });
    this.port = await freePort();
    const files = {
      "package.json": `{"scripts":{"dev":"node server.js"}}`,
      "server.js": SERVER,
      "neto.js": GRANDCHILD,
      "cai.js": `console.error("quebrei"); process.exit(3);`,
    };
    for (const [name, content] of Object.entries(files)) fs.writeFileSync(path.join(this.project, name), content);
  }

  async close(): Promise<void> {
    await this.pmx("kill");
    fs.rmSync(this.root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }

  /** Roda a CLI de verdade na pasta do projeto. */
  pmx(...args: string[]): Promise<{ code: number; out: string }> {
    const env = { ...process.env, PMX_HOME: this.home, NO_COLOR: "1" };
    return new Promise((resolve) => {
      execFile(process.execPath, [CLI, ...args], { cwd: this.project, env, timeout: 60_000 }, (e, stdout, stderr) =>
        resolve({ code: e ? Number(e.code ?? 1) : 0, out: stdout + stderr }),
      );
    });
  }

  /** Cadastra o app "api" e o deixa parado. */
  async addApi(): Promise<void> {
    const add = await this.pmx("start", "npm run dev", "--name", "api", "--port", String(this.port));
    assert.equal(add.code, 0, add.out);
    assert.equal((await this.pmx("stop", "api")).code, 0);
  }

  /** Inicia o app "api" e espera o PMX conhecer a árvore inteira. Devolve os PIDs. */
  async upApi(): Promise<number[]> {
    for (const f of ["server.pid", "neto.pid"]) fs.rmSync(path.join(this.project, f), { force: true });
    const up = await this.pmx("start", "api");
    assert.equal(up.code, 0, up.out);
    await until(
      "árvore registrada",
      () => fs.existsSync(path.join(this.project, "neto.pid")) && this.appPids().every((pid) => this.isTracked(pid)),
    );
    return this.appPids();
  }

  /** Cadastra e inicia o app "api" de uma vez. */
  async upApiFresh(): Promise<number[]> {
    await this.addApi();
    return this.upApi();
  }

  /** Derruba o daemon à força, simulando uma queda. */
  killDaemon(): void {
    process.kill(Number(this.daemonLog().match(/PID (\d+)\s*$/)![1]));
  }

  readPid(name: string): number {
    return Number(fs.readFileSync(path.join(this.project, name), "utf8"));
  }

  appPids(): number[] {
    return [this.readPid("server.pid"), this.readPid("neto.pid")];
  }

  appLog(app: string, source: "out" | "error" = "out"): string {
    return fs.readFileSync(path.join(this.home, "logs", "loja-virtual", `${app}-${source}.log`), "utf8");
  }

  daemonLog(): string {
    return fs.readFileSync(path.join(this.home, "daemon.log"), "utf8");
  }

  private isTracked(pid: number): boolean {
    const state = JSON.parse(fs.readFileSync(path.join(this.home, "state.json"), "utf8"));
    return state.apps["loja-virtual/api"].processes.some((p: { pid: number }) => p.pid === pid);
  }
}

export function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

export async function until(what: string, condition: () => boolean | Promise<boolean>, ms = 20_000): Promise<void> {
  const deadline = Date.now() + ms;
  while (!(await condition())) {
    if (Date.now() > deadline) throw new Error(`Tempo esgotado: ${what}`);
    await sleep(200);
  }
}

async function freePort(): Promise<number> {
  const probe = net.createServer().listen(0);
  await new Promise((r) => probe.once("listening", r));
  const { port } = probe.address() as net.AddressInfo;
  await new Promise((r) => probe.close(r));
  return port;
}
