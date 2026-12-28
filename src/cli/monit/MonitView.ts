import { styleText } from "node:util";
import { parseMemory } from "../../config/memory.ts";
import { splitKey } from "../../config/names.ts";
import { MAX_SAMPLES, type AppDetails, type AppEvent } from "../../shared/protocol.ts";
import { areaChart } from "../ui/areaChart.ts";
import { formatDuration, formatMegabytes } from "../ui/format.ts";
import { sparkline } from "../ui/sparkline.ts";
import { eventText, healthText, statusIcon, statusText } from "../ui/status.ts";
import { fit, plain, spread, textWidth } from "../ui/text.ts";
import type { LogPane } from "./LogPane.ts";

export interface MonitState {
  /** Os apps de um mesmo projeto vêm juntos. */
  apps: AppDetails[];
  /** Chave do app em destaque. */
  selected?: string;
  /** O log do app em destaque. */
  log: LogPane;
  /** Últimos eventos do app em destaque, do mais antigo para o mais novo. */
  events: AppEvent[];
  /** Aviso no rodapé, como o resultado de uma ação. */
  message?: string;
}

type KeyHelp = readonly [key: string, action: string];
/** Se a largura não der para todas, somem as do fim, menos a última. */
const KEYS: KeyHelp[] = [["↑↓", "escolher"], ["r", "reiniciar"], ["s", "iniciar/parar"], ["o", "navegador"], ["l", "log"], ["/", "buscar"], ["e", "erros"], ["q", "sair"]];
const LOG_KEYS: KeyHelp[] = [["↑↓ PgUp PgDn", "rolar"], ["End", "ao vivo"], ["/", "buscar"], ["e", "erros"], ["Esc", "voltar"], ["q", "sair"]];
const SEARCH_KEYS: KeyHelp[] = [["n", "anterior"], ["N", "próxima"], ["↑↓", "rolar"], ["/", "buscar"], ["e", "erros"], ["Esc", "limpar"], ["q", "sair"]];
/** A partir desta largura, a lista fica ao lado dos detalhes, e não em cima. */
const SIDE_BY_SIDE_COLUMNS = 100;
const CPU_WIDTH = 7;
const MEMORY_WIDTH = 9;
const TREND_WIDTH = 10;
/** Tudo na lista além do nome: bordas, símbolos, id, tendência e consumo. */
const LIST_EXTRA_WIDTH = 13 + TREND_WIDTH + CPU_WIDTH + MEMORY_WIDTH;
const EVENT_AGE_WIDTH = 12;
const EVENT_TYPE_WIDTH = 11;
/** Sem um mínimo, um app parado em 0,1% pareceria ocupado. */
const MIN_CPU_SCALE = 5;

/**
 * Desenha o monit: só transforma o estado em linhas de texto, sem mexer no terminal.
 * Devolve exatamente `rows` linhas, todas com `columns` de largura.
 */
export function renderMonit(state: MonitState, columns: number, rows: number): string[] {
  const height = Math.max(0, rows - 2);
  if (state.log.expanded) {
    const log = logPanel(state.log, `Log de ${state.selected ?? ""}`, columns, height);
    return [header(state.apps, columns), ...log, footer(state, columns)].slice(0, rows);
  }
  const body = columns >= SIDE_BY_SIDE_COLUMNS ? sideBySide(state, columns, height) : stacked(state, columns, height);
  return [header(state.apps, columns), ...body, footer(state, columns)].slice(0, rows);
}

function sideBySide(state: MonitState, columns: number, height: number): string[] {
  // Só o que os nomes pedem, até um terço da tela: o log precisa mais da largura.
  const longest = Math.max(0, ...state.apps.map((a) => splitKey(a.key).app.length));
  const listWidth = Math.min(longest + LIST_EXTRA_WIDTH, Math.floor(columns / 3));
  const list = listPanel(state, listWidth, height);
  const main = mainPanels(state, columns - listWidth, height);
  return list.map((line, i) => line + main[i]);
}

function stacked(state: MonitState, columns: number, height: number): string[] {
  const wanted = listRows(state.apps).length + 2;
  const listHeight = Math.min(height, wanted, Math.max(3, Math.floor(height * 0.4)));
  return [...listPanel(state, columns, listHeight), ...mainPanels(state, columns, height - listHeight)];
}

function header(apps: AppDetails[], columns: number): string {
  const online = apps.filter((a) => a.status === "online");
  const counts = [
    `${statusIcon("online")} ${online.length} de ${apps.length} rodando`,
    count(apps.filter((a) => a.status === "errored").length, "com erro"),
    count(online.filter((a) => a.health === "unhealthy").length, "sem resposta"),
  ].filter(Boolean);
  const { cpu, memory } = totals(apps);
  const usage = `${gray("cpu")} ${cpuText(cpu)}   ${gray("ram")} ${formatMegabytes(memory)} `;
  return spread(` ${styleText(["bold", "cyan"], "PMX")}   ${counts.join("   ")}`, usage, columns);
}

function count(amount: number, label: string): string {
  return amount ? styleText("red", `× ${amount} ${label}`) : "";
}

function footer({ log, message }: MonitState, columns: number): string {
  if (log.typing) return fit(` ${styleText(["bold", "cyan"], "/")}${log.search}${styleText("inverse", " ")}   ${gray("Enter confirma   Esc cancela")}`, columns);
  if (message) return fit(` ${styleText("yellow", plain(message))}`, columns);
  const keys = [...(!log.expanded ? KEYS : log.search ? SEARCH_KEYS : LOG_KEYS)];
  const text = () => ` ${keys.map(([key, action]) => `${styleText(["bold", "cyan"], key)} ${gray(action)}`).join("   ")}`;
  while (keys.length > 1 && textWidth(text()) > columns) keys.splice(-2, 1);
  return fit(text(), columns);
}

type ListRow = { project: string; apps: AppDetails[] } | { app: AppDetails };

/** Uma linha por projeto, seguida das linhas dos apps dele. */
function listRows(apps: AppDetails[]): ListRow[] {
  return [...Map.groupBy(apps, (app) => splitKey(app.key).project)].flatMap(([project, own]) => [
    { project, apps: own },
    ...own.map((app) => ({ app })),
  ]);
}

function listPanel(state: MonitState, width: number, height: number): string[] {
  const rows = listRows(state.apps);
  const visible = Math.max(0, height - 2);
  // A lista rola só o necessário para o app em destaque aparecer.
  const index = rows.findIndex((row) => "app" in row && row.app.key === state.selected);
  const first = Math.max(0, index - visible + 1);
  const inner = width - 4;
  const lines = rows
    .slice(first, first + visible)
    .map((row) => ("app" in row ? appLine(row.app, row.app.key === state.selected, inner) : projectLine(row.project, row.apps, inner)));
  const position = rows.length > visible ? `${state.apps.findIndex((a) => a.key === state.selected) + 1}/${state.apps.length}` : "";
  return panel("Apps", position, lines, width, height);
}

function projectLine(project: string, apps: AppDetails[], width: number): string {
  const { cpu, memory } = totals(apps);
  const usage = fit(`${cpu.toFixed(1)}%`, CPU_WIDTH, "right") + fit(formatMegabytes(memory), MEMORY_WIDTH, "right");
  return spread(styleText("bold", project), gray(usage), width);
}

function appLine(app: AppDetails, selected: boolean, width: number): string {
  const name = splitKey(app.key).app;
  const label = `${selected ? styleText("cyan", "▌") : " "}${statusIcon(app.status, app.health)} ${selected ? styleText(["bold", "cyan"], name) : name} ${gray(String(app.id))}`;
  if (app.status !== "online") return spread(label, statusText(app.status), width);
  const usage = fit(cpuText(app.cpuPercent), CPU_WIDTH, "right") + fit(memoryText(app), MEMORY_WIDTH, "right");
  const trend = sparkline(app.samples.map((s) => s.cpuPercent), TREND_WIDTH, MIN_CPU_SCALE);
  const withTrend = `${styleText("green", fit(trend, TREND_WIDTH, "right"))}${usage}`;
  // A tendência é a primeira a sair quando falta espaço para o nome.
  return spread(label, textWidth(label) + textWidth(withTrend) < width ? withTrend : usage, width);
}

/** Detalhes e log do app em destaque. Com pouca altura, o log fica com tudo. */
function mainPanels(state: MonitState, width: number, height: number): string[] {
  const app = state.apps.find((a) => a.key === state.selected);
  const inner = height >= 34 ? 12 : height >= 24 ? 9 : height >= 15 ? 6 : height >= 9 ? 3 : 0;
  const detailsHeight = inner ? inner + 2 : 0;
  const lines = app ? details(app, state.events, width - 4, inner) : ["Nenhum app cadastrado."];
  const status = app ? `${statusIcon(app.status, app.health)} ${statusText(app.status)}` : "";
  return [
    ...panel(app?.key ?? "", status, lines, width, detailsHeight),
    ...logPanel(state.log, "Log", width, height - detailsHeight),
  ];
}

function details(app: AppDetails, events: AppEvent[], width: number, height: number): string[] {
  const info = [
    app.startedAt && ["tempo", formatDuration(Date.now() - app.startedAt)],
    app.ports.length && [app.ports.length > 1 ? "portas" : "porta", app.ports.join(", ")],
    app.health && ["saúde", healthText(app.health)],
    ["reinícios", String(app.restarts)],
    app.processes.length && ["processos", String(app.processes.length)],
  ].filter((item) => Array.isArray(item));
  const lines = [info.map(([label, value]) => `${gray(label!)} ${value}`).join("   ")];
  if (height >= 9) lines.push(gray(plain([app.config?.command, app.cwd].filter(Boolean).join("  ·  "))));
  if (height >= 6) lines.push("");
  if (app.status !== "online") {
    lines.push(app.error ? styleText("red", plain(app.error)) : gray("Não está rodando. Aperte s para iniciar."));
    // Sem gráficos, sobra espaço para entender o que houve.
    return [...lines, ...lastEvents(events, height - lines.length)];
  }
  const eventCount = height >= 12 ? 4 : height >= 9 ? 2 : height >= 6 ? 1 : 0;
  return [...lines, ...charts(app, width, height - lines.length - eventCount), ...lastEvents(events, eventCount)];
}

/** Os mais novos primeiro. */
function lastEvents(events: AppEvent[], count: number): string[] {
  return events
    .slice(events.length - Math.min(count, events.length))
    .reverse()
    .map((e) => `${gray(fit(`há ${formatDuration(Date.now() - e.at)}`, EVENT_AGE_WIDTH))}${fit(eventText(e.type), EVENT_TYPE_WIDTH)}${plain(e.detail ?? "")}`);
}

/** CPU e memória lado a lado, cada um com o título em cima. */
function charts(app: AppDetails, width: number, height: number): string[] {
  const gap = 3;
  const left = Math.floor((width - gap) / 2);
  const right = width - gap - left;
  const cpu = app.samples.map((s) => s.cpuPercent);
  const memory = app.samples.map((s) => s.memoryBytes);
  const limit = memoryLimit(app);
  const cpuPeak = Math.max(app.cpuPercent, ...cpu);
  const memoryNote = limit ? `limite ${formatMegabytes(limit)}` : `pico ${formatMegabytes(app.peakMemoryBytes)}`;
  const cpuLines = [
    spread(`${styleText("bold", "CPU")} ${cpuText(app.cpuPercent)}`, gray(`pico ${cpuPeak.toFixed(1)}%`), left),
    ...areaChart(cpu, MAX_SAMPLES, left, height - 1, MIN_CPU_SCALE).map((line) => styleText("green", line)),
  ];
  const memoryLines = [
    spread(`${styleText("bold", "RAM")} ${memoryText(app)}`, gray(memoryNote), right),
    // A folga em cima evita que um uso estável vire um bloco cheio.
    ...areaChart(memory, MAX_SAMPLES, right, height - 1, limit ?? app.peakMemoryBytes * 1.25).map((line) => styleText("cyan", line)),
  ];
  return cpuLines.map((line, i) => line + " ".repeat(gap) + memoryLines[i]);
}

function logPanel(log: LogPane, title: string, width: number, height: number): string[] {
  const lines = log.render(width - 4, height - 2);
  return panel(title, log.note(), lines, width, height);
}

/** Caixa com título à esquerda e uma nota à direita. Sem altura para o conteúdo, sobram linhas vazias. */
function panel(title: string, note: string, lines: string[], width: number, height: number): string[] {
  if (height < 3 || width < 5) return Array<string>(Math.max(0, height)).fill(fit("", width));
  const inner = width - 4;
  const name = title ? ` ${styleText("bold", fit(title, Math.min(textWidth(title), inner - 2)))} ` : "";
  const right = note && textWidth(name) + textWidth(note) + 5 <= width - 2 ? ` ${note} ` : "";
  const line = "─".repeat(Math.max(0, width - 4 - textWidth(name) - textWidth(right)));
  const wall = gray("│");
  return [
    `${gray("╭─")}${name}${gray(line)}${right}${gray("─╮")}`,
    ...Array.from({ length: height - 2 }, (_, i) => `${wall} ${fit(lines[i] ?? "", inner)} ${wall}`),
    gray(`╰${"─".repeat(width - 2)}╯`),
  ];
}

function totals(apps: AppDetails[]): { cpu: number; memory: number } {
  const online = apps.filter((a) => a.status === "online");
  return {
    cpu: online.reduce((sum, a) => sum + a.cpuPercent, 0),
    memory: online.reduce((sum, a) => sum + a.memoryBytes, 0),
  };
}

function memoryLimit(app: AppDetails): number | undefined {
  return app.config?.maxMemory ? parseMemory(app.config.maxMemory) : undefined;
}

function cpuText(percent: number): string {
  return alert(`${percent.toFixed(1)}%`, percent / 100);
}

/** Muda de cor perto do limite, porque ao passar dele o app é reiniciado. */
function memoryText(app: AppDetails): string {
  return alert(formatMegabytes(app.memoryBytes), app.memoryBytes / (memoryLimit(app) ?? Infinity));
}

function alert(text: string, usage: number): string {
  if (usage >= 0.9) return styleText("red", text);
  return usage >= 0.7 ? styleText("yellow", text) : text;
}

function gray(text: string): string {
  return styleText("gray", text);
}
