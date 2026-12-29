import type { FastifyInstance } from "fastify";
import type { AlertSettings } from "../../shared/api.ts";
import { requireOwner } from "../auth/Viewer.ts";
import type { Database } from "../database.ts";
import { HttpError } from "../http/HttpError.ts";
import { sendWebhook, type Notifier } from "../live/Notifier.ts";

const boolean = { type: "boolean" };

/** O que avisar, para onde, e o envio de um teste. */
export function alertRoutes(app: FastifyInstance, db: Database, notifier: Notifier): void {
  app.get("/api/alerts", async (request): Promise<AlertSettings> => notifier.settings(requireOwner(request)));

  app.put<{ Body: AlertSettings }>(
    "/api/alerts",
    {
      schema: {
        body: {
          type: "object", required: ["crashed", "gaveUp", "unhealthy", "issue", "offline", "outdated", "release", "offlineSeconds"], additionalProperties: false,
          properties: {
            webhookUrl: { type: "string", maxLength: 2000 }, crashed: boolean, gaveUp: boolean, unhealthy: boolean, issue: boolean, offline: boolean, outdated: boolean, release: boolean,
            offlineSeconds: { type: "integer", minimum: 30, maximum: 86_400 },
          },
        },
      },
    },
    async (request): Promise<AlertSettings> => {
      const { webhookUrl, ...choices } = request.body;
      const data = { ...choices, webhookUrl: webhookUrl ? readUrl(webhookUrl) : null };
      const userId = requireOwner(request);
      await db.alerts.upsert({ where: { userId }, create: { userId, ...data }, update: data });
      return notifier.settings(userId);
    },
  );

  app.post("/api/alerts/test", async (request) => {
    const { webhookUrl } = await notifier.settings(requireOwner(request));
    if (!webhookUrl) throw new HttpError(400, "Salve o endereço do webhook antes de testar.");
    await sendWebhook(webhookUrl, "Teste do PMX: os avisos vão chegar aqui.").catch((e: Error) => {
      throw new HttpError(502, e.message);
    });
    return {};
  });
}

function readUrl(value: string): string {
  const url = URL.canParse(value.trim()) ? new URL(value.trim()) : undefined;
  if (!url || !["http:", "https:"].includes(url.protocol)) throw new HttpError(400, "Endereço do webhook inválido. Ele começa com https://");
  return url.href;
}
