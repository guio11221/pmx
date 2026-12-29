import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { DaemonClient } from "../cli/DaemonClient.ts";
import { linkStore } from "../storage/LinkStore.ts";
import { paths } from "../storage/paths.ts";
import { listenAlone } from "../system/listenAlone.ts";
import { Agent } from "./Agent.ts";
import { AppReporter } from "./AppReporter.ts";

// Ponto de entrada do agente, que liga esta máquina ao painel web.
//
// É um processo à parte, e não um pedaço do daemon, para que um problema de rede ou uma
// falha aqui não alcance quem cuida dos apps. O console vai para o agent.log.

const link = linkStore.load();
if (!link) process.exit(0);

process.on("uncaughtException", (e) => console.error(e));
process.on("unhandledRejection", (e) => console.error(e));

const manifest = path.join(import.meta.dirname, "..", "..", "package.json");
const { version } = JSON.parse(fs.readFileSync(manifest, "utf8")) as { version: string };
const reporter: AppReporter = new AppReporter(new DaemonClient(), () => agent.progress());
const agent = new Agent(link, version, reporter);

// O canal responde ao "pmx link" e garante um único agente.
const control = http.createServer((req, res) => {
  if (req.method === "DELETE") {
    agent.close();
    res.end("{}", () => process.exit(0));
  }
  else res.end(JSON.stringify(agent.status));
});
try {
  if (!(await listenAlone(control, paths.agentPipe))) process.exit(0);
  console.log(`[${new Date().toISOString()}] agente iniciado, PID ${process.pid}, painel ${link.url}`);
  reporter.databases.start();
  agent.connect();
} catch (e) {
  console.error(e);
  process.exit(1);
}
