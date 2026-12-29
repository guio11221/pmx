import type { FastifyInstance } from "fastify";
import { HttpError } from "../http/HttpError.ts";
import type { Hub } from "../live/Hub.ts";
import type { ReleaseWatcher } from "../live/ReleaseWatcher.ts";

/** Dispensa o aviso de uma atualização que deu problema. */
export function releaseRoutes(app: FastifyInstance, watcher: ReleaseWatcher, hub: Hub): void {
  app.post<{ Params: { id: string } }>(
    "/api/releases/:id/dismiss",
    { schema: { params: { type: "object", properties: { id: { type: "string", format: "uuid" } } } } },
    async (request) => {
      const { viewer } = request.session!;
      if (!(await watcher.dismiss(viewer, request.params.id))) throw new HttpError(404, "Atualização não encontrada.");
      await hub.refreshPages(viewer.accountId);
      return {};
    },
  );
}
