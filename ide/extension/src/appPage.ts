import type { MachineInfo, IssueInfo, PanelApp } from "../../../web/shared/api.ts";
import { nameOf, projectOf } from "./apps.ts";
import { describeIssue } from "./issues.ts";
import { EVENTS, isActive, statusOf, type Kind } from "./shared/appStatus.ts";
import { ago, clock, count, dayName, duration, megabytes, percent } from "./shared/format.ts";
import { nodeMetrics, ownMetrics, type MetricItem } from "./shared/metrics.ts";

export interface AppScene {
  key: string;
  machine: MachineInfo | undefined;
  issues: IssueInfo[];
  /** O que foi pedido e ainda não terminou, como "reiniciando". */
  busy?: string;
  /** Por que não há notícias do servidor. */
  problem?: string;
}

/** Uma parte da página. Só as que mudaram são trocadas na tela, para não perder o foco nem a seleção. */
export interface Section {
  id: string;
  html: string;
}

const MAX_EVENTS = 10;
const MAX_ISSUES = 5;
/** Os gráficos começam nesta altura, para uma variação pequena não parecer grande. */
const MIN_PERCENT = 10;
const MB = 1024 * 1024;
const HEALTH = { starting: "iniciando", healthy: "respondendo", unhealthy: "sem resposta" };

/** O que vem do servidor, como o nome de um erro, pode ter qualquer coisa. */
export const escape = (text: unknown): string => String(text).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** A página de um app: o que ele está fazendo, o que deu errado e o que dá para fazer. */
export function appSections({ key, machine, issues, busy, problem }: AppScene): Section[] {
  const app = machine?.apps.find((a) => a.key === key);
  const own = issues.filter((issue) => issue.key === key);
  const notes = [problem, machine && !app && "Este app não existe mais neste servidor.", app?.error].filter((text) => typeof text === "string");
  const sections: Section[] = [
    { id: "head", html: head(key, machine, app, busy) },
    { id: "notes", html: notes.map((text) => `<p class="note">${escape(text)}</p>`).join("") },
  ];
  if (!machine || !app) return sections;
  const { inside } = app;
  const online = app.status === "online" && !app.off;
  return [
    ...sections,
    { id: "stats", html: stats(app, machine, own.length, online) },
    { id: "charts", html: online ? charts(app) : "" },
    { id: "issues", html: own.length ? panel("Erros em aberto", issueList(own, app.cwd)) : "" },
    { id: "inside", html: online && inside ? panel("Por dentro", metricGrid([...ownMetrics(inside), ...nodeMetrics(inside)])) : "" },
    { id: "actions", html: online && inside?.actions.length ? panel("Ações do app", `<div class="buttons">${inside.actions.map((name) => button("run", name, name)).join("")}</div>`) : "" },
    { id: "events", html: panel("O que aconteceu", eventTable(machine, key)) },
    { id: "processes", html: app.processes.length ? panel("Processos", processTable(app, machine.now)) : "" },
    { id: "facts", html: panel("Detalhes", facts(app)) },
  ];
}

const panel = (title: string, html: string): string => `<h2>${title}</h2>${html}`;
const button = (act: string, label: string, value = "", more = ""): string => `<button type="button" data-act="${act}" data-value="${escape(value)}"${more}>${escape(label)}</button>`;
const stateDot = (kind: Kind, label: string): string => `<span class="state" data-kind="${kind}">${escape(label)}</span>`;

function head(key: string, machine: MachineInfo | undefined, app: PanelApp | undefined, busy: string | undefined): string {
  const { kind, label } = busy ? { kind: "wait" as const, label: busy } : app ? statusOf(app) : { kind: "off" as const, label: "" };
  const place = [`Projeto ${projectOf(key)}`, machine && `no servidor ${machine.name}`].filter(Boolean).join(", ");
  const wait = busy ? " disabled" : "";
  const buttons = !app || app.off ? [] : [
    ...(isActive(app) ? [button("restart", "Reiniciar", "", wait), button("stop", "Parar", "", wait)] : [button("start", "Iniciar", "", ` class="primary"${wait}`)]),
    ...(isActive(app) && app.ports.length ? [button("site", "Abrir no navegador")] : []),
  ];
  return `<div><h1>${escape(nameOf(key))} ${label && stateDot(kind, label)}</h1><p class="muted">${escape(place)}</p></div><div class="buttons">${buttons.join("")}${app ? button("log", "Ver o log") : ""}</div>`;
}

function stats(app: PanelApp, machine: MachineInfo, errors: number, online: boolean): string {
  const none = "–";
  const items: Array<[string, string, boolean?]> = [
    ["CPU", online ? percent(app.cpuPercent) : none],
    ["Memória", online ? megabytes(app.memoryBytes) : none],
    ["No ar há", online && app.startedAt ? duration(machine.now - app.startedAt) : none],
    ["Reinícios", app.off ? none : count(app.restarts)],
    ["Erros", count(errors), errors > 0],
  ];
  return items.map(([label, value, bad]) => `<div class="stat"><span class="muted">${label}</span><strong${bad ? ' class="bad"' : ""}>${escape(value)}</strong></div>`).join("");
}

function charts({ samples, maxMemoryBytes }: PanelApp): string {
  if (samples.length < 2) return `<p class="muted">Os gráficos aparecem depois de alguns segundos no ar.</p>`;
  return [
    chart("CPU", samples.map(({ at, cpuPercent }) => ({ at, value: cpuPercent })), percent, MIN_PERCENT),
    chart(maxMemoryBytes ? `Memória, com limite de ${megabytes(maxMemoryBytes)}` : "Memória", samples.map(({ at, memoryBytes }) => ({ at, value: memoryBytes })), megabytes, MB),
  ].join("");
}

/** Uma medida só por gráfico: CPU e memória não cabem na mesma escala. */
function chart(title: string, points: Array<{ at: number; value: number }>, format: (value: number) => string, least: number): string {
  const values = points.map(({ value }) => value);
  const highest = Math.max(...values);
  const top = Math.max(least, highest * 1.15);
  const [from, to] = [points[0]!.at, points.at(-1)!.at];
  const spots = points.map(({ at, value }) => [((at - from) / Math.max(1, to - from)) * 100, 100 - (value / top) * 100].map((n) => Number(n.toFixed(2))));
  const line = spots.map(([x, y]) => `${x},${y}`).join(" ");
  const tips = points.map(({ at, value }, i) => [...spots[i]!, `${clock(at)}: ${format(value)}`]);
  return `<figure><figcaption>${escape(title)}<span class="muted">pico de ${escape(format(highest))}</span></figcaption>
<div class="plot" data-tips="${escape(JSON.stringify(tips))}"><svg viewBox="0 0 100 100" preserveAspectRatio="none" role="img" aria-label="${escape(`${title}: agora ${format(values.at(-1)!)}, pico de ${format(highest)}`)}"><polygon points="0,100 ${line} 100,100"/><polyline points="${line}"/></svg></div>
<div class="axis muted"><span>há ${duration(to - from)}</span><span>agora</span></div></figure>`;
}

function issueList(issues: IssueInfo[], cwd: string | undefined): string {
  const rows = issues.slice(0, MAX_ISSUES).map((issue) => `<li><div><button type="button" class="link" data-act="issue" data-value="${escape(issue.id)}">${escape(issue.title)}</button><p class="muted">${escape(describeIssue(issue, cwd))} · ${escape(ago(issue.lastSeenAt))}</p></div>${button("resolve", "Resolvido", issue.id, ` aria-label="${escape(`Marcar como resolvido: ${issue.title}`)}"`)}</li>`);
  const rest = issues.length - MAX_ISSUES;
  return `<ul class="list">${rows.join("")}</ul>${rest > 0 ? `<p class="muted">E mais ${rest} na lista Erros, na aba do PMX.</p>` : ""}`;
}

const metricGrid = (items: MetricItem[]): string => `<dl class="grid">${items.map(({ name, value, title }) => `<div${title ? ` title="${escape(title)}"` : ""}><dt>${escape(name)}</dt><dd>${escape(value)}</dd></div>`).join("")}</dl>`;

function table(titles: string[], rows: string[][]): string {
  return `<table><thead><tr>${titles.map((title) => `<th scope="col">${title}</th>`).join("")}</tr></thead><tbody>${rows.map((cells) => `<tr>${cells.map((cell) => `<td>${cell}</td>`).join("")}</tr>`).join("")}</tbody></table>`;
}

function eventTable({ events }: MachineInfo, key: string): string {
  const own = events.filter(({ app }) => app === key).slice(-MAX_EVENTS).reverse();
  if (!own.length) return `<p class="muted">Nada aconteceu ainda.</p>`;
  return table(["Quando", "O quê", "Detalhe"], own.map(({ at, type, detail = "" }) => {
    // Um PMX mais novo pode ter eventos que esta IDE não conhece.
    const { kind, label } = EVENTS[type] ?? { kind: "off", label: type };
    return [`<span class="muted">${escape(dayName(at))}, ${clock(at)}</span>`, stateDot(kind, label), escape(detail)];
  }));
}

function processTable({ processes }: PanelApp, now: number): string {
  return table(["Processo", "Número", "CPU", "Memória", "No ar há"], processes.map(({ name, pid, cpuPercent, memoryBytes, startedAt }) => [
    escape(name), String(Number(pid)), cpuPercent === undefined ? "–" : percent(cpuPercent), megabytes(memoryBytes), startedAt ? duration(now - startedAt) : "–",
  ]));
}

function facts(app: PanelApp): string {
  const { command, cwd, ports, health, peakMemoryBytes, maxMemoryBytes, settings } = app;
  const items: Array<[string, string | undefined | false]> = [
    ["Comando", command],
    ["Pasta", cwd],
    ["Portas", ports.join(", ")],
    ["Saúde", health && HEALTH[health]],
    ["Pico de memória", peakMemoryBytes > 0 && megabytes(peakMemoryBytes)],
    ["Limite de memória", maxMemoryBytes !== undefined && megabytes(maxMemoryBytes)],
    ["Se cair", settings && (settings.autorestart ? "reinicia sozinho" : "fica parado")],
    ["Reinício diário", settings?.restartAt],
  ];
  return `<dl class="facts">${items.filter(([, value]) => value).map(([name, value]) => `<dt>${name}</dt><dd>${escape(value)}</dd>`).join("")}</dl>`;
}
