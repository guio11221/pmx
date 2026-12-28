import { styleText } from "node:util";
import type { TargetQuery } from "../config/TargetResolver.ts";
import type { DaemonClient } from "./DaemonClient.ts";
import { printReply } from "./ui/report.ts";

/** Inicia ou reinicia os apps e mostra como ficaram. */
export async function launch(client: DaemonClient, method: "start" | "restart", query: TargetQuery): Promise<void> {
  const reply = await client.request({ method, ...query, env: process.env as Record<string, string> });
  if (reply.message) console.log(styleText("gray", reply.message));
  printReply(reply);
  if (!reply.apps.length && !reply.errors.length) console.log("Nenhum app para iniciar. Configure os apps do projeto com: pmx init");
  // Para que scripts percebam um app que caiu logo ao iniciar.
  if (reply.apps.some((a) => a.status === "errored" || a.status === "restarting")) process.exitCode = 1;
}
