import fs from "node:fs";
import path from "node:path";
import cookie from "@fastify/cookie";
import fastifyStatic from "@fastify/static";
import websocket from "@fastify/websocket";
import fastify, { type FastifyInstance, type FastifyServerOptions } from "fastify";
import { authRoutes } from "./auth/routes.ts";
import { Sessions, type OpenSession } from "./auth/Sessions.ts";
import type { Config } from "./config.ts";
import { openDatabase } from "./database.ts";
import { HttpError } from "./HttpError.ts";
import { insightRoutes } from "./insights.ts";
import { Hub } from "./live/Hub.ts";
import { IssueStore } from "./live/IssueStore.ts";
import { Notifier } from "./live/Notifier.ts";
import { Recorder } from "./live/Recorder.ts";
import { machineRoutes } from "./machines.ts";

declare module "fastify" {
  interface FastifyRequest {
    /** Preenchido em toda rota de /api, menos nas públicas. */
    session?: OpenSession;
  }
}

/** A página já compilada pelo Vite. */
const PAGE_DIR = path.join(import.meta.dirname, "..", "dist");
const PUBLIC_ROUTES = new Set(["/api/session", "/api/setup", "/api/login", "/api/logout"]);
/** Folga para a primeira mensagem de uma máquina com muitos apps. */
const MAX_MESSAGE_BYTES = 8 * 1024 * 1024;
const LOCAL_HOSTS = ["localhost", "127.0.0.1"];

export async function createServer(config: Config, logger: FastifyServerOptions["logger"] = false): Promise<FastifyInstance> {
  const app = fastify({ logger, trustProxy: config.trustProxy, bodyLimit: 64 * 1024 });
  const db = openDatabase(config.databaseUrl);
  const sessions = new Sessions(db, config.publicUrl.startsWith("https:"));
  const recorder = new Recorder(db, (e) => app.log.error(e));
  const notifier = new Notifier(db, (e) => app.log.warn(e));
  const hub = new Hub(db, sessions, recorder, new IssueStore(db, recorder), notifier, app.log);
  app.addHook("preClose", async () => hub.close());
  app.addHook("onClose", async () => {
    await recorder.close();
    await db.$disconnect();
  });

  await app.register(cookie);
  await app.register(websocket, { options: { maxPayload: MAX_MESSAGE_BYTES } });

  app.decorateRequest("session", undefined);
  app.addHook("onRequest", async (request, reply) => {
    reply.headers({
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
      "Content-Security-Policy": "default-src 'self'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
    });
    const route = request.routeOptions.url ?? "";
    // O cookie vai junto mesmo quando outro site faz o pedido, então confere quem está pedindo.
    if ((request.method !== "GET" && request.method !== "HEAD") || route === "/live") {
      if (!isOwnOrigin(request.headers.origin, config)) throw new HttpError(403, "Pedido recusado: não veio da página do painel.");
    }
    if (route !== "/live" && (!route.startsWith("/api/") || PUBLIC_ROUTES.has(route))) return;
    request.session = await sessions.find(request);
    if (!request.session) throw new HttpError(401, "Entre na sua conta.");
  });

  app.setErrorHandler<Error & { statusCode?: number; validation?: unknown }>((error, request, reply) => {
    const status = error.statusCode ?? 500;
    if (status >= 500) request.log.error(error);
    const message = error.validation ? "Confira os campos preenchidos." : error instanceof HttpError ? error.message : status < 500 ? "Pedido inválido." : "Erro no servidor. Veja o log do painel.";
    return reply.status(status).send({ message });
  });

  authRoutes(app, db, sessions, hub);
  machineRoutes(app, db, hub, recorder, notifier, config.publicUrl);
  insightRoutes(app, db, hub, notifier);
  app.get("/agent", { websocket: true }, (socket) => hub.addAgent(socket));
  app.get("/live", { websocket: true }, (socket, request) => hub.addPage(socket, request.session!));
  if (fs.existsSync(PAGE_DIR)) await app.register(fastifyStatic, { root: PAGE_DIR });
  return app;
}

function isOwnOrigin(origin: string | undefined, { publicUrl }: Config): boolean {
  if (!origin || !URL.canParse(origin)) return false;
  const [from, own] = [new URL(origin), new URL(publicUrl)];
  if (from.origin === own.origin) return true;
  // No próprio computador, localhost e 127.0.0.1 são o mesmo lugar.
  return LOCAL_HOSTS.includes(from.hostname) && LOCAL_HOSTS.includes(own.hostname) && from.port === own.port && from.protocol === own.protocol;
}
