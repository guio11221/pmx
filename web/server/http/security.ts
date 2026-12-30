import type { FastifyInstance, FastifyRequest } from "fastify";
import type { PageKeys } from "../auth/PageKeys.ts";
import type { OpenSession, Sessions } from "../auth/Sessions.ts";
import type { Config } from "../config.ts";
import { HttpError } from "./HttpError.ts";

declare module "fastify" {
  interface FastifyRequest {
    /** Preenchido em toda rota de /api, menos nas públicas. */
    session?: OpenSession;
  }
}

const PUBLIC_ROUTES = new Set(["/api/session", "/api/setup", "/api/login", "/api/logout", "/api/enter", "/api/invite", "/api/invite/accept", "/api/ide/enter"]);
/** WebSockets de quem já entrou. */
const SOCKETS = new Set(["/live", "/ide/tunnel"]);
const LOCAL_HOSTS = ["localhost", "127.0.0.1"];

/** O que vale para todo pedido: cabeçalhos de proteção, origem, login e a chave da tela. */
export function protect(app: FastifyInstance, sessions: Sessions, keys: PageKeys, config: Config): void {
  app.decorateRequest("session", undefined);
  app.addHook("onRequest", async (request, reply) => {
    reply.headers({
      "X-Content-Type-Options": "nosniff",
      "Cross-Origin-Opener-Policy": "same-origin",
      "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
      "Referrer-Policy": "no-referrer",
      "Content-Security-Policy": "default-src 'self'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
    });
    // Depois da primeira visita, o navegador nem tenta mais o endereço sem https.
    if (config.publicUrl.startsWith("https:")) reply.header("Strict-Transport-Security", "max-age=31536000");
    const route = request.routeOptions.url ?? "";
    // Depois de sair, o botão de voltar não pode trazer dados guardados pelo navegador.
    if (route.startsWith("/api/")) reply.header("Cache-Control", "no-store");
    // O cookie vai junto mesmo quando outro site faz o pedido, então confere quem está pedindo.
    if ((request.method !== "GET" && request.method !== "HEAD") || SOCKETS.has(route)) {
      if (!isOwnOrigin(request.headers.origin, config)) throw new HttpError(403, "Pedido recusado: não veio da página do painel.");
    }
    if (!SOCKETS.has(route) && (!route.startsWith("/api/") || PUBLIC_ROUTES.has(route))) return;
    request.session = await sessions.find(request);
    if (!request.session) throw new HttpError(401, "Entre na sua conta.");
    const key = pageKeyOf(request, route);
    if (keys.isValid(request.session.id, key)) return;
    // Uma tela do painel sempre manda alguma chave, mesmo vencida. Sem nenhuma, é alguém com o cookie na mão.
    if (!key) request.log.warn({ ip: request.ip, route, user: request.session.user.id }, "acesso recusado: sem a chave da tela");
    throw new HttpError(401, "O acesso desta tela venceu. Recarregue a página.");
  });
}

/** Um WebSocket do navegador não leva cabeçalhos próprios, então a chave vai como o segundo protocolo. */
function pageKeyOf({ headers }: FastifyRequest, route: string): string | undefined {
  if (SOCKETS.has(route)) return headers["sec-websocket-protocol"]?.split(",")[1]?.trim() || undefined;
  const key = headers["x-pmx-key"];
  return typeof key === "string" && key ? key : undefined;
}

/** Só com https, ou no próprio computador, o navegador consegue criar a chave dele. */
export function canHaveDeviceKey({ publicUrl }: Config): boolean {
  const { protocol, hostname } = new URL(publicUrl);
  return protocol === "https:" || LOCAL_HOSTS.includes(hostname);
}

function isOwnOrigin(origin: string | undefined, { publicUrl }: Config): boolean {
  if (!origin || !URL.canParse(origin)) return false;
  const [from, own] = [new URL(origin), new URL(publicUrl)];
  if (from.origin === own.origin) return true;
  // No próprio computador, localhost e 127.0.0.1 são o mesmo lugar.
  return LOCAL_HOSTS.includes(from.hostname) && LOCAL_HOSTS.includes(own.hostname) && from.port === own.port && from.protocol === own.protocol;
}
