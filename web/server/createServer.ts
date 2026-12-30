import fs from "node:fs";
import path from "node:path";
import cookie from "@fastify/cookie";
import fastifyStatic from "@fastify/static";
import websocket from "@fastify/websocket";
import fastify, { type FastifyInstance, type FastifyServerOptions } from "fastify";
import { PageKeys } from "./auth/PageKeys.ts";
import { Sessions } from "./auth/Sessions.ts";
import type { Config } from "./config.ts";
import { openDatabase } from "./database.ts";
import { handleErrors } from "./http/errors.ts";
import { canHaveDeviceKey, protect } from "./http/security.ts";
import { Hub } from "./live/Hub.ts";
import { IssueStore } from "./live/IssueStore.ts";
import { LimitWatcher } from "./live/LimitWatcher.ts";
import { Notifier } from "./live/Notifier.ts";
import { Recorder } from "./live/Recorder.ts";
import { ReleaseWatcher } from "./live/ReleaseWatcher.ts";
import { UptimeStore } from "./live/UptimeStore.ts";
import { activityRoutes } from "./routes/activity.ts";
import { alertRoutes } from "./routes/alerts.ts";
import { authRoutes } from "./routes/auth.ts";
import { historyRoutes } from "./routes/history.ts";
import { hourRoutes } from "./routes/hours.ts";
import { ideRoutes } from "./routes/ide.ts";
import { issueRoutes } from "./routes/issues.ts";
import { limitRoutes } from "./routes/limits.ts";
import { machineRoutes } from "./routes/machines.ts";
import { releaseRoutes } from "./routes/releases.ts";
import { teamRoutes } from "./routes/team.ts";
import { uptimeRoutes } from "./routes/uptime.ts";

/** A página já compilada pelo Vite. */
const PAGE_DIR = path.join(import.meta.dirname, "..", "dist");
/** Folga para um perfil de CPU ou de memória. */
const MAX_MESSAGE_BYTES = 16 * 1024 * 1024;

export async function createServer(config: Config, logger: FastifyServerOptions["logger"] = false): Promise<FastifyInstance> {
  const app = fastify({ logger, trustProxy: config.trustProxy, bodyLimit: 64 * 1024 });
  const db = openDatabase(config.databaseUrl);
  const sessions = new Sessions(db, config.publicUrl.startsWith("https:"));
  const keys = new PageKeys();
  const recorder = new Recorder(db, (e) => app.log.error(e));
  const notifier = new Notifier(db, (e) => app.log.warn(e));
  const uptime = new UptimeStore(db, recorder, (e) => app.log.error(e));
  const limits = new LimitWatcher(db);
  const releases = new ReleaseWatcher(db);
  const hub = new Hub(db, sessions, { recorder, issues: new IssueStore(db, recorder), uptime, limits, releases, notifier }, app.log);
  app.addHook("preClose", async () => hub.close());
  app.addHook("onClose", async () => {
    await uptime.close();
    await recorder.close();
    await db.$disconnect();
  });

  await app.register(cookie);
  await app.register(websocket, { options: { maxPayload: MAX_MESSAGE_BYTES } });

  protect(app, sessions, keys, config);
  handleErrors(app);

  authRoutes(app, db, { sessions, keys, needsDeviceKey: canHaveDeviceKey(config) }, hub);
  ideRoutes(app, db, { sessions, keys }, hub, config.publicUrl);
  machineRoutes(app, db, hub, { recorder, uptime, limits, notifier }, config.publicUrl);
  historyRoutes(app, db);
  hourRoutes(app, db);
  uptimeRoutes(app, db);
  issueRoutes(app, db, hub);
  activityRoutes(app, db);
  alertRoutes(app, db, notifier);
  limitRoutes(app, db, limits);
  teamRoutes(app, db, hub, config.publicUrl);
  releaseRoutes(app, releases, hub);
  app.get("/agent", { websocket: true }, (socket, request) => hub.addAgent(socket, request.ip));
  app.get("/agent/tunnel", { websocket: true }, (socket) => hub.tunnels.meet(socket));
  app.get("/live", { websocket: true }, (socket, request) => hub.addPage(socket, request.session!));
  if (fs.existsSync(PAGE_DIR)) await servePage(app);
  return app;
}

/** Os arquivos da página. Cada tela tem o próprio endereço, como /projects, e é a página que sabe qual mostrar. */
async function servePage(app: FastifyInstance): Promise<void> {
  await app.register(fastifyStatic, { root: PAGE_DIR });
  app.setNotFoundHandler((request, reply) => {
    const isScreen = request.method === "GET" && !/^\/(?:api|assets|pdf|agent|live|ide)(?:[/?]|$)/.test(request.url) && request.headers.accept?.includes("text/html");
    if (!isScreen) return reply.status(404).send({ message: "Este endereço não existe." });
    return reply.header("Cache-Control", "no-cache").sendFile("index.html");
  });
}
