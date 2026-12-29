import { IdRegistry } from "../config/IdRegistry.ts";
import { ProjectRepository } from "../config/ProjectRepository.ts";
import { EventLog } from "../storage/EventLog.ts";
import { LogCleaner } from "../storage/LogCleaner.ts";
import { logLimits } from "../storage/logLimits.ts";
import { paths } from "../storage/paths.ts";
import { openPortScanner, openProcessReader } from "../system/platform.ts";
import { AppLauncher } from "./AppLauncher.ts";
import { AppManager } from "./AppManager.ts";
import { DaemonServer } from "./DaemonServer.ts";
import { ModuleServer } from "./ModuleServer.ts";
import { RequestHandler } from "./RequestHandler.ts";
import { StateStore } from "./StateStore.ts";

// Ponto de entrada do daemon: monta as peças e abre o canal com a CLI.
// Tudo o que for para o console vai para o daemon.log.

/** Tempo para a última resposta chegar à CLI antes de sair. */
const EXIT_DELAY_MS = 200;

const projects = new ProjectRepository(paths.config);
const manager = new AppManager({
  projects,
  state: new StateStore(paths.state),
  events: new EventLog(paths.events),
  reader: await openProcessReader(),
  ports: await openPortScanner(),
  launcher: new AppLauncher(),
});
const modules = new ModuleServer(paths.modulePipe);
const handler = new RequestHandler(projects, new IdRegistry(paths.ids), manager, modules);

// Um erro inesperado em um app não pode derrubar o daemon, que cuida de todos os outros.
process.on("uncaughtException", (e) => console.error(e));
process.on("unhandledRejection", (e) => console.error(e));
// Se o daemon sumir sem esta linha no log, foi outro programa que o encerrou.
process.on("exit", (code) => console.log(`[${new Date().toISOString()}] daemon saiu com código ${code}`));

const loaded = Promise.withResolvers<void>();
const server = new DaemonServer(paths.pipe, async (request) => {
  await loaded.promise; // Antes de retomar os apps, responderíamos que nada está rodando.
  const reply = await handler.handle(request);
  if (request.method === "kill") exitSoon(0);
  return reply;
});

function exitSoon(code: number): void {
  setTimeout(() => process.exit(code), EXIT_DELAY_MS);
}

try {
  // Abre o canal antes de tudo: é ele que garante um único daemon.
  if (!(await server.listen())) process.exit(0);
  console.log(`[${new Date().toISOString()}] daemon iniciado, PID ${process.pid}`);
  modules.listen();
  new LogCleaner({ folder: paths.logs, own: [paths.daemonLog, paths.agentLog], limitsOf: logLimits.rotation }).start();
  manager.load().then(loaded.resolve, (e) => {
    console.error("Falha ao carregar o estado:", e);
    loaded.reject(e);
    exitSoon(1); // A próxima chamada da CLI abre outro daemon e tenta de novo.
  });
} catch (e) {
  console.error(e);
  process.exit(1);
}
