// Gera as imagens de docs/imagens rodando o PMX de verdade em um projeto de exemplo.
// Uso: npm run docs:images (leva cerca de um minuto, para os gráficos terem o que mostrar).
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { terminalSvg } from "./terminalSvg.ts";

const CLI = path.resolve("src/cli/main.ts");
const IMAGES = path.resolve("docs/imagens");
const CHART_SECONDS = 45;
const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), "pmx-docs-")));
const project = path.join(root, "loja");
const home = path.join(root, "home");

// Precisa vir antes dos imports abaixo: a pasta de dados e as cores são decididas ao carregar.
process.env.PMX_HOME = home;
process.env.FORCE_COLOR = "1";
const { DaemonClient } = await import("../../src/cli/DaemonClient.ts");
const { AppLogStream } = await import("../../src/cli/logs/AppLogStream.ts");
const { renderMonit } = await import("../../src/cli/monit/MonitView.ts");

const API = `const http = require("http");
http.createServer((req, res) => res.end("ok")).listen(process.env.PORT, () => console.log("API no ar na porta " + process.env.PORT));
const routes = ["GET /produtos 200", "GET /pedidos 200", "POST /pedidos 201", "GET /clientes/42 200"];
let n = 0;
setInterval(() => {
  n++;
  if (n % 5 === 0) console.error("Aviso: consulta lenta em /pedidos (" + (800 + n) + " ms)");
  else console.log(routes[n % routes.length] + " " + (12 + (n * 7) % 40) + " ms");
}, 700);
// Uso de CPU que sobe e desce, para o gráfico.
setInterval(() => { const until = Date.now() + 450 * (1 + Math.sin(Date.now() / 6000)); while (Date.now() < until); }, 1000);`;
const WEB = `const http = require("http");
http.createServer((req, res) => res.end("ok")).listen(process.env.PORT, () => console.log("Site pronto na porta " + process.env.PORT));`;
const WORKER = `console.log("Conectando na fila..."); setTimeout(() => { console.error("Erro: fila indisponível"); process.exit(1); }, 300);`;

function createProject(): void {
  const apps: Record<string, { code: string; port?: number }> = {
    api: { code: API, port: 4300 },
    web: { code: WEB, port: 4301 },
    worker: { code: WORKER },
  };
  for (const [name, { code, port }] of Object.entries(apps)) {
    const folder = path.join(project, name);
    fs.mkdirSync(folder, { recursive: true });
    fs.writeFileSync(path.join(folder, "index.js"), code);
    fs.writeFileSync(path.join(folder, "package.json"), JSON.stringify({ scripts: { dev: "node index.js" } }));
    if (port) fs.writeFileSync(path.join(folder, ".env"), `PORT=${port}\n`);
  }
}

/** Roda a CLI e devolve o que ela mostrou. Com `ms`, interrompe depois desse tempo. */
function pmx(args: string[], ms?: number): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [CLI, ...args], { cwd: project, env: process.env });
    let output = "";
    for (const stream of [child.stdout, child.stderr]) {
      stream.setEncoding("utf8").on("data", (chunk: string) => (output += chunk));
    }
    child.on("error", reject).on("close", () => resolve(output));
    if (ms) setTimeout(() => child.kill(), ms);
  });
}

function save(name: string, command: string, output: string): void {
  // As pastas temporárias desta máquina não interessam a quem lê.
  const text = output.replaceAll(project, "D:\\projetos\\loja").replaceAll(home, "C:\\Users\\voce\\.pmx");
  fs.writeFileSync(path.join(IMAGES, `${name}.svg`), terminalSvg(command, text));
  console.log(`docs/imagens/${name}.svg`);
}

async function monitFrame(): Promise<string> {
  const reply = await new DaemonClient().request({ method: "describe", cwd: project, targets: ["all"] });
  const log = new AppLogStream("loja/api").tail(6).flatMap(({ source, lines }) => lines.map((text) => ({ source, text })));
  return renderMonit({ apps: reply.details ?? [], selected: "loja/api", log }, 96, 22).join("\n");
}

fs.mkdirSync(IMAGES, { recursive: true });
createProject();
try {
  save("init", "pmx init", await pmx(["init"]));

  // O que a pessoa ajustaria no arquivo gerado.
  const file = path.join(project, "pmx.json");
  const config = JSON.parse(fs.readFileSync(file, "utf8"));
  config.apps.api.health = "/";
  config.apps.api.maxMemory = "500M";
  config.apps.worker.autorestart = false;
  fs.writeFileSync(file, JSON.stringify(config, null, 2));

  save("start", "pmx start", await pmx(["start"]));
  await sleep(CHART_SECONDS * 1000);
  save("list", "pmx list", await pmx(["list"]));
  save("describe", "pmx describe api", await pmx(["describe", "api"]));
  save("monit", "pmx monit", await monitFrame());
  save("logs", "pmx logs api --lines 3", await pmx(["logs", "api", "--lines", "3"], 6000));
  await pmx(["restart", "api"]);
  save("history", "pmx history", await pmx(["history"]));
} finally {
  await pmx(["kill"]);
  fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
}
