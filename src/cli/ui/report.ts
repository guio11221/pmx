import { styleText } from "node:util";
import { splitKey } from "../../config/names.ts";
import type { AppStatus, AppView, DaemonReply } from "../../shared/protocol.ts";
import { formatDuration, formatMegabytes } from "./format.ts";
import { Table, type Column } from "./Table.ts";

const COLUMNS: Column[] = [
  { title: "id", align: "right" },
  { title: "projeto" },
  { title: "app" },
  { title: "status" },
  { title: "portas" },
  { title: "cpu", align: "right" },
  { title: "ram", align: "right" },
  { title: "tempo", align: "right" },
  { title: "↺", align: "right" },
];

const STATUS_STYLE: Record<AppStatus, { label: string; color: "green" | "yellow" | "gray" | "red" }> = {
  online: { label: "rodando", color: "green" },
  restarting: { label: "reiniciando", color: "yellow" },
  stopped: { label: "parado", color: "gray" },
  finished: { label: "concluído", color: "gray" },
  errored: { label: "erro", color: "red" },
};

/** Mostra a resposta do daemon e, se algo falhou, faz a CLI sair com código 1. */
export function printReply(reply: DaemonReply): void {
  printApps(reply.apps);
  // O erro de um app pode vir também na lista geral; não repete.
  const alreadyShown = new Set(reply.apps.map(errorLine));
  for (const error of reply.errors) {
    if (!alreadyShown.has(error)) printError(error);
  }
  if (reply.errors.length) process.exitCode = 1;
}

export function printError(message: string): void {
  console.error(styleText("red", message));
}

function printApps(apps: AppView[]): void {
  if (!apps.length) return;
  const table = new Table(COLUMNS);
  for (const app of apps) table.add(toRow(app));
  console.log(table.toString());
  for (const app of apps) if (app.error) printError(errorLine(app));
}

function toRow(app: AppView): string[] {
  const { project, app: name } = splitKey(app.key);
  const { label, color } = STATUS_STYLE[app.status];
  const online = app.status === "online";
  return [
    String(app.id),
    project,
    styleText("bold", name),
    styleText(color, label),
    app.ports.join(", ") || "-",
    online ? `${app.cpuPercent.toFixed(1)}%` : "-",
    online ? formatMegabytes(app.memoryBytes) : "-",
    app.startedAt ? formatDuration(Date.now() - app.startedAt) : "-",
    String(app.restarts),
  ];
}

function errorLine(app: AppView): string {
  return `${app.key}: ${app.error}`;
}
