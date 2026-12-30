import { stripVTControlCharacters } from "node:util";
import type { LinkLogLine } from "../../../src/shared/link.ts";
import type { AppEvent } from "../../../src/shared/protocol.ts";
import type { MachineInfo, PanelApp } from "../../../web/shared/api.ts";
import { ownPlace, type Place } from "./codePlaces.ts";
import { toUriPath } from "./link.ts";

export type Kind = "ok" | "wait" | "bad" | "off";

export interface Project {
  name: string;
  apps: PanelApp[];
  /** É o projeto aberto nesta janela. */
  isOpen: boolean;
}

/** A mesma situação que o painel mostra. Um teste confere se as duas continuam iguais. */
export function statusOf(app: PanelApp): { kind: Kind; label: string } {
  if (app.off) return { kind: "off", label: "desligado" };
  if (app.status === "errored") return { kind: "bad", label: "erro" };
  if (app.status === "restarting") return { kind: "wait", label: "reiniciando" };
  if (app.status === "stopped") return { kind: "off", label: "parado" };
  if (app.status === "finished") return { kind: "off", label: "concluído" };
  if (app.health === "unhealthy") return { kind: "bad", label: "sem resposta" };
  if (app.health === "starting") return { kind: "wait", label: "iniciando" };
  return { kind: "ok", label: "rodando" };
}

export const isActive = ({ status }: PanelApp): boolean => status === "online" || status === "restarting";

/** De "loja/api", "api". */
export const nameOf = (key: string): string => key.slice(key.indexOf("/") + 1);

/** Os apps por projeto, com o da janela primeiro. `folder` é o caminho aberto, como o VS Code o escreve. */
export function groupApps({ apps, projects }: Pick<MachineInfo, "apps" | "projects">, folder: string | undefined): Project[] {
  const same = (path: string) => folder !== undefined && toUriPath(path).toLowerCase() === folder.toLowerCase();
  const groups = new Map<string, PanelApp[]>();
  for (const app of apps) {
    const name = app.key.slice(0, app.key.indexOf("/"));
    groups.set(name, [...(groups.get(name) ?? []), app]);
  }
  return [...groups]
    .map(([name, own]) => ({ name, apps: own, isOpen: projects.some((p) => p.name === name && same(p.folder)) }))
    .sort((a, b) => Number(b.isOpen) - Number(a.isOpen) || a.name.localeCompare(b.name));
}

/** O que aparece ao lado do nome. */
export function describeApp(app: PanelApp): string {
  const { label } = statusOf(app);
  if (app.off || app.status !== "online") return [label, app.error].filter(Boolean).join(" · ");
  const memory = `${Math.round(app.memoryBytes / 1024 / 1024).toLocaleString("pt-BR")} MB`;
  return [label, `${Math.round(app.cpuPercent)}%`, memory, ...app.ports.map((port) => `:${port}`)].join(" · ");
}

/** Sem as cores do terminal, que o painel Saída mostraria como letras soltas. */
export function formatLog(lines: LinkLogLine[], now?: number): string {
  // Os erros vêm de outro arquivo, em um bloco só. As linhas sem hora são as mais antigas.
  return lines
    .toSorted((a, b) => (a.at ?? 0) - (b.at ?? 0))
    .map(({ source, text, at = now }) => {
      const time = at === undefined ? "" : `${new Date(at).toLocaleTimeString("pt-BR")} `;
      return `${time}${source === "error" ? "[erro] " : ""}${stripVTControlCharacters(text)}\n`;
    })
    .join("");
}

/** Ao reconectar chegam eventos antigos, que já não são notícia. */
const NEWS_MS = 10 * 60_000;
/** O erro sai no log junto da queda, e não na mesma hora exata. */
const NEAR_MS = 5000;
const LAST_LINES = 40;
const PROBLEMS: Partial<Record<AppEvent["type"], string>> = { crashed: "caiu e será reiniciado", "gave-up": "caiu demais e ficou parado", failed: "não iniciou", unhealthy: "parou de responder" };

export interface Problem {
  event: AppEvent;
  text: string;
}

/** O que deu errado depois de `since`, só o mais novo de cada app. Quem para um app de propósito não gera nenhum. */
export function newProblems({ events, now }: Pick<MachineInfo, "events" | "now">, since: number): Problem[] {
  const found = new Map<string, Problem>();
  for (const event of events) {
    const what = PROBLEMS[event.type];
    if (what && event.at > since && event.at > now - NEWS_MS) found.set(event.app, { event, text: `${event.app} ${what}${event.detail ? `: ${event.detail}` : ""}` });
  }
  return [...found.values()];
}

/** O ponto do código que derrubou o app, se o log o cita. */
export function crashPlace(lines: LinkLogLine[], at: number, cwd: string | undefined): Place | undefined {
  const errors = lines.filter(({ source }) => source === "error");
  // Com as horas, um erro antigo não passa pelo motivo desta queda.
  const near = errors.some((line) => line.at !== undefined) ? errors.filter((line) => line.at !== undefined && Math.abs(line.at - at) < NEAR_MS) : errors.slice(-LAST_LINES);
  return lastPlace(near.map(({ text }) => stripVTControlCharacters(text)), cwd);
}

const isFrame = (line = ""): boolean => /^\s+at /.test(line);

/** Um app pode registrar outros erros logo antes de cair. O que o derruba é o último. */
function lastPlace(lines: string[], cwd: string | undefined): Place | undefined {
  // No Python, os pontos da pilha não têm uma marca, mas ela tem um título.
  const python = lines.findLastIndex((line) => line.includes("Traceback (most recent call last)"));
  const end = lines.findLastIndex(isFrame);
  let start = end;
  while (isFrame(lines[start - 1])) start--;
  const trace = python > end ? lines.slice(python) : lines.slice(Math.max(start, 0), end + 1);
  return ownPlace(trace.join("\n"), cwd) ?? lines.map((line) => ownPlace(line, cwd)).findLast(Boolean);
}
