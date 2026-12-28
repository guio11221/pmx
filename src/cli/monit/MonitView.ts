import { stripVTControlCharacters, styleText } from "node:util";
import type { AppDetails } from "../../shared/protocol.ts";
import type { LogLine } from "../logs/AppLogStream.ts";
import { formatDuration, formatMegabytes } from "../ui/format.ts";
import { sparkline } from "../ui/sparkline.ts";
import { healthText, statusText } from "../ui/status.ts";

export interface MonitState {
  apps: AppDetails[];
  /** Chave do app em destaque. */
  selected?: string;
  /** Últimas linhas do log do app em destaque. */
  log: LogLine[];
  /** Aviso no rodapé, como o resultado de uma ação. */
  message?: string;
}

const KEYS = "↑↓ escolher   r reiniciar   s iniciar/parar   q sair";
const COLUMN_WIDTHS = [4, 32, 13, 14, 8, 9, 9];
const MIN_CPU_SCALE = 5;
/** Título, cabeçalho, três divisórias, cpu, ram e rodapé. */
const FIXED_LINES = 8;

/**
 * Desenha o monit: só transforma o estado em linhas de texto, sem mexer no terminal.
 * Devolve exatamente `rows` linhas, nenhuma mais larga que `columns`.
 */
export function renderMonit(state: MonitState, columns: number, rows: number): string[] {
  const selected = state.apps.find((a) => a.key === state.selected);
  const online = state.apps.filter((a) => a.status === "online").length;
  // A lista cede espaço para o log, mas a linha em destaque fica sempre visível.
  const listHeight = Math.max(1, Math.min(state.apps.length, Math.floor((rows - FIXED_LINES) / 2)));
  const index = Math.max(0, state.apps.findIndex((a) => a.key === state.selected));
  const first = Math.max(0, Math.min(index - listHeight + 1, state.apps.length - listHeight));

  const lines = [
    `${styleText(["bold", "cyan"], "PMX")}  ${online} de ${state.apps.length} rodando`,
    styleText("gray", row(["id", "app", "status", "saúde", "cpu", "ram", "tempo"])),
    ...state.apps.slice(first, first + listHeight).map((app) => appLine(app, app === selected)),
    divider(selected ? selected.key : "", columns),
    ...(selected ? charts(selected, columns) : ["Nenhum app cadastrado.", ""]),
    divider("log", columns),
  ];
  const logHeight = Math.max(0, rows - lines.length - 2);
  const log = logHeight ? state.log.slice(-logHeight).map((line) => logLine(line, columns)) : [];
  lines.push(...log, ...Array<string>(logHeight - log.length).fill(""));
  lines.push(divider("", columns), state.message ? styleText("yellow", plain(state.message)) : styleText("gray", KEYS));
  return lines.slice(0, rows).map((line) => truncate(line, columns));
}

function appLine(app: AppDetails, selected: boolean): string {
  const online = app.status === "online";
  const text = row([
    String(app.id),
    app.key,
    statusText(app.status),
    healthText(app.health),
    online ? `${app.cpuPercent.toFixed(1)}%` : "-",
    online ? formatMegabytes(app.memoryBytes) : "-",
    app.startedAt ? formatDuration(Date.now() - app.startedAt) : "-",
  ]);
  return selected ? styleText("inverse", stripVTControlCharacters(text)) : text;
}

function charts(app: AppDetails, columns: number): string[] {
  const width = Math.max(0, columns - 24);
  const cpu = app.samples.map((s) => s.cpuPercent);
  const memory = app.samples.map((s) => s.memoryBytes);
  if (app.status !== "online") return [app.error ? styleText("red", app.error) : "Não está rodando.", ""];
  return [
    `cpu  ${`${app.cpuPercent.toFixed(1)}%`.padEnd(9)} ${styleText("green", sparkline(cpu, width, MIN_CPU_SCALE))}`,
    `ram  ${formatMegabytes(app.memoryBytes).padEnd(9)} ${styleText("cyan", sparkline(memory, width))}`,
  ];
}

function row(cells: string[]): string {
  return cells
    .map((cell, i) => {
      const width = COLUMN_WIDTHS[i]!;
      const text = truncate(cell, width - 1);
      return text + " ".repeat(width - stripVTControlCharacters(text).length);
    })
    .join("");
}

function divider(title: string, columns: number): string {
  const text = title ? `── ${title} ` : "";
  return styleText("gray", text + "─".repeat(Math.max(0, columns - text.length)));
}

/** Erros em vermelho. Corta antes de pintar, para a cor não se perder. */
function logLine({ source, text }: LogLine, columns: number): string {
  const line = truncate(plain(text), columns);
  return source === "error" ? styleText("red", line) : line;
}

/** O log pode ter cores e movimentos de cursor, que bagunçariam a tela. */
function plain(line: string): string {
  return stripVTControlCharacters(line).replaceAll("\t", "  ").replace(/\p{Cc}/gu, "");
}

/** Corta pela largura visível. Perde as cores só da linha que não coube. */
function truncate(line: string, width: number): string {
  const visible = stripVTControlCharacters(line);
  return visible.length <= width ? line : visible.slice(0, Math.max(0, width - 1)) + "…";
}
