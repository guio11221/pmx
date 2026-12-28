import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { DaemonClient } from "../cli/DaemonClient.ts";
import { linkStore } from "../storage/LinkStore.ts";
import { paths } from "../storage/paths.ts";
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
const agent = new Agent(link, version, new AppReporter(new DaemonClient()));

// O pipe responde ao "pmx link" e garante um único agente.
const control = http.createServer((req, res) => {
  if (req.method === "DELETE") res.end("{}", () => process.exit(0));
  else res.end(JSON.stringify(agent.status));
});
control.once("error", (e: NodeJS.ErrnoException) => {
  if (e.code !== "EADDRINUSE") console.error(e);
  process.exit(e.code === "EADDRINUSE" ? 0 : 1);
});
control.listen(paths.agentPipe, () => {
  console.log(`[${new Date().toISOString()}] agente iniciado, PID ${process.pid}, painel ${link.url}`);
  agent.connect();
});
