import http from "node:http";
import { text } from "node:stream/consumers";
import type { DaemonReply, DaemonRequest } from "../shared/protocol.ts";

/**
 * Recebe os pedidos da CLI por HTTP em um named pipe.
 *
 * Um pipe, e não uma porta, porque o daemon executa comandos: assim nenhum site aberto no
 * navegador nem outra máquina da rede consegue falar com ele.
 */
export class DaemonServer {
  private readonly pipe: string;
  private readonly server: http.Server;

  constructor(pipe: string, handle: (request: DaemonRequest) => Promise<DaemonReply>) {
    this.pipe = pipe;
    this.server = http.createServer(async (req, res) => {
      try {
        const request = JSON.parse(await text(req)) as DaemonRequest;
        res.end(JSON.stringify(await handle(request)));
      } catch (e) {
        res.statusCode = 400;
        res.end(JSON.stringify({ apps: [], errors: [(e as Error).message] } satisfies DaemonReply));
      }
    });
  }

  /** Devolve `false` se outro daemon já estiver no ar. */
  listen(): Promise<boolean> {
    return new Promise((resolve, reject) => {
      this.server.once("error", (e: NodeJS.ErrnoException) => {
        if (e.code === "EADDRINUSE") resolve(false);
        else reject(e);
      });
      this.server.listen(this.pipe, () => resolve(true));
    });
  }
}
