import { styleText } from "node:util";
import { EventLog } from "../../storage/EventLog.ts";
import { paths } from "../../storage/paths.ts";
import type { AppDetails, HttpUsage } from "../../shared/protocol.ts";
import type { Command, CommandContext } from "../Command.ts";
import { parseTargets } from "../targetArgs.ts";
import { formatEvent } from "../ui/events.ts";
import { formatDuration, formatMegabytes } from "../ui/format.ts";
import { printReply } from "../ui/report.ts";
import { sparkline } from "../ui/sparkline.ts";
import { healthText, statusText } from "../ui/status.ts";

const RECENT_EVENTS = 8;
const CHART_WIDTH = 40;
/** Abaixo disso, a barra ficaria cheia com um uso irrisório. */
const MIN_CPU_SCALE = 5;

export class DescribeCommand implements Command {
  readonly name = "describe";
  readonly aliases = ["show", "info", "desc"];
  readonly help = [["pmx describe <alvo...>", "mostra tudo sobre um app"]] as const;

  async run({ args, cwd, client }: CommandContext): Promise<void> {
    const query = parseTargets(args, cwd);
    if (!query.targets.length) throw new Error("Informe o app: pmx describe <alvo...>");
    const reply = await client.request({ method: "describe", ...query });
    printReply(reply);
    console.log((reply.details ?? []).map(describe).join("\n\n"));
  }
}

function httpText({ perMinute, failuresPerMinute, p95Ms }: HttpUsage): string {
  const time = p95Ms === undefined ? "" : `, p95 ${Math.round(p95Ms)} ms`;
  return `${perMinute} por minuto${time}${failuresPerMinute ? `, ${failuresPerMinute} com erro` : ""}`;
}

function describe(app: AppDetails): string {
  const online = app.status === "online";
  const cpu = app.samples.map((s) => s.cpuPercent);
  const memory = app.samples.map((s) => s.memoryBytes);
  const limit = app.config?.maxMemory ? ` de ${app.config.maxMemory}` : "";

  // Só entram as linhas que têm o que mostrar.
  const fields: Array<[string, string | undefined | false]> = [
    ["status", statusText(app.status)],
    ["erro", app.error && styleText("red", app.error)],
    ["saúde", app.healthUrl && `${healthText(app.health)}  ${app.healthUrl}`],
    ["comando", app.config?.command ?? "(fora da configuração)"],
    ["pasta", app.cwd],
    ["portas", app.ports.join(", ")],
    ["tempo", app.startedAt !== undefined && formatDuration(Date.now() - app.startedAt)],
    ["reinícios", String(app.restarts)],
    ["reinício diário", app.config?.restartAt],
    ["cpu", online && `${app.cpuPercent.toFixed(1)}%  ${sparkline(cpu, CHART_WIDTH, MIN_CPU_SCALE)}`],
    ["ram", online && `${formatMegabytes(app.memoryBytes)}${limit}  ${sparkline(memory, CHART_WIDTH)}`],
    ["pico de ram", online && formatMegabytes(app.peakMemoryBytes)],
    ["heap", online && app.inside && `${formatMegabytes(app.inside.heapUsedBytes)} de ${formatMegabytes(app.inside.heapTotalBytes)}`],
    ["event loop", online && app.inside && `${app.inside.loopDelayMs.toFixed(1)} ms de atraso, p95 ${app.inside.loopDelayP95Ms.toFixed(1)} ms`],
    ["http", online && app.inside?.http && httpText(app.inside.http)],
    ["métricas", online && app.inside?.metrics.map((m) => `${m.name}: ${m.value}${m.unit ? ` ${m.unit}` : ""}`).join("\n")],
    ["ações", online && app.inside?.actions.join(", ")],
    ["processos", app.processes.map((p) => `${p.name} (PID ${p.pid}, ${formatMegabytes(p.memoryBytes)})`).join("\n")],
    ["log normal", app.outLogPath],
    ["log de erros", app.errorLogPath],
  ];
  const width = Math.max(...fields.map(([label]) => label.length)) + 2;
  const lines = fields.flatMap(([label, value]) =>
    value ? [`  ${styleText("cyan", label.padEnd(width))}${value.replaceAll("\n", `\n${" ".repeat(width + 2)}`)}`] : [],
  );
  const events = new EventLog(paths.events).recent([app.key], RECENT_EVENTS).map((e) => `  ${formatEvent(e, false)}`);
  return [
    styleText("bold", `${app.key} (id ${app.id})`),
    ...lines,
    ...(events.length ? ["", styleText("bold", "Últimos eventos"), ...events] : []),
  ].join("\n");
}
