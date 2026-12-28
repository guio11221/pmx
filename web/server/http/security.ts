import type { FastifyInstance } from "fastify";
import type { OpenSession, Sessions } from "../auth/Sessions.ts";
import type { Config } from "../config.ts";
import { HttpError } from "./HttpError.ts";

declare module "fastify" {
  interface FastifyRequest {
    /** Preenchido em toda rota de /api, menos nas públicas. */
    session?: OpenSession;
  }
}

const PUBLIC_ROUTES = new Set(["/api/session", "/api/setup", "/api/login", "/api/logout"]);
const LOCAL_HOSTS = ["localhost", "127.0.0.1"];

/** O que vale para todo pedido: cabeçalhos de proteção, origem e login. */
export function protect(app: FastifyInstance, sessions: Sessions, config: Config): void {
  app.decorateRequest("session", undefined);
  app.addHook("onRequest", async (request, reply) => {
    reply.headers({
      "X-Content-Type-Options": "nosniff",
      "Cross-Origin-Opener-Policy": "same-origin",
      "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
      "Referrer-Policy": "no-referrer",
      "Content-Security-Policy": "default-src 'self'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
    });
    const route = request.routeOptions.url ?? "";
    // Depois de sair, o botão de voltar não pode trazer dados guardados pelo navegador.
    if (route.startsWith("/api/")) reply.header("Cache-Control", "no-store");
    // O cookie vai junto mesmo quando outro site faz o pedido, então confere quem está pedindo.
    if ((request.method !== "GET" && request.method !== "HEAD") || route === "/live") {
      if (!isOwnOrigin(request.headers.origin, config)) throw new HttpError(403, "Pedido recusado: não veio da página do painel.");
    }
    if (route !== "/live" && (!route.startsWith("/api/") || PUBLIC_ROUTES.has(route))) return;
    request.session = await sessions.find(request);
    if (!request.session) throw new HttpError(401, "Entre na sua conta.");
  });
}

function isOwnOrigin(origin: string | undefined, { publicUrl }: Config): boolean {
  if (!origin || !URL.canParse(origin)) return false;
  const [from, own] = [new URL(origin), new URL(publicUrl)];
  if (from.origin === own.origin) return true;
  // No próprio computador, localhost e 127.0.0.1 são o mesmo lugar.
  return LOCAL_HOSTS.includes(from.hostname) && LOCAL_HOSTS.includes(own.hostname) && from.port === own.port && from.protocol === own.protocol;
}
