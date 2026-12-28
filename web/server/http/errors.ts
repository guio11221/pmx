import type { FastifyInstance } from "fastify";
import { HttpError } from "./HttpError.ts";

/** Toda falha vira uma mensagem que pode ser mostrada. Os detalhes ficam só no log. */
export function handleErrors(app: FastifyInstance): void {
  app.setErrorHandler<Error & { statusCode?: number; validation?: unknown }>((error, request, reply) => {
    const status = error.statusCode ?? 500;
    if (status >= 500) request.log.error(error);
    const message = error.validation ? "Confira os campos preenchidos." : error instanceof HttpError ? error.message : status < 500 ? "Pedido inválido." : "Erro no servidor. Veja o log do painel.";
    return reply.status(status).send({ message });
  });
}
