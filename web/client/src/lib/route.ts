import { useSyncExternalStore } from "react";
import type { LogTarget } from "@web/api.ts";
import { splitKey } from "./format.ts";

/** As telas do menu. Todas aparecem nele: não há tela que só se alcance por um link. */
export const GLOBAL_PAGES = ["overview", "projects", "servers", "issues", "logs", "events", "terminal", "files", "databases", "alerts", "team", "account"] as const;
export const APP_PAGES = ["dashboard", "issues", "logs", "actions", "processes", "settings", "events"] as const;
export const PROJECT_PAGES = ["dashboard", "logs", "env"] as const;
export type GlobalPage = (typeof GLOBAL_PAGES)[number];
export type AppPage = (typeof APP_PAGES)[number];
export type ProjectPage = (typeof PROJECT_PAGES)[number];

/** O que está aberto fica no endereço, então dá para guardar o link e usar o botão voltar. */
export type Route =
  | { page: Exclude<GlobalPage, "files" | "databases"> }
  /** Com os dois, um banco. */
  | { page: "databases"; machineId?: string; id?: string }
  /** `folder`: o caminho inteiro. Vazio, a pasta do usuário. `at`: a linha e a coluna, como `12:5`. */
  | { page: "files"; machineId?: string; folder?: string; file?: string; at?: string }
  | { page: "issue" | "server"; id: string }
  /** Um projeto de um servidor. O de mesmo nome em outro servidor é outro projeto. */
  | { page: "project"; machineId: string; project: string; tab: ProjectPage }
  | { page: "app"; machineId: string; key: string; tab: AppPage }
  | { page: "missing" };

const join = (...parts: string[]): string => `/${parts.map(encodeURIComponent).join("/")}`;
const tabOf = (tab: string): string[] => (tab === "dashboard" ? [] : [tab]);

export const pagePath = (page: GlobalPage): string => (page === "overview" ? "/" : `/${page}`);
export const projectPath = (machineId: string, project: string, tab: ProjectPage = "dashboard"): string => join("projects", machineId, project, ...tabOf(tab));
export function appPath(machineId: string, key: string, tab: AppPage = "dashboard"): string {
  const { project, name } = splitKey(key);
  return join("projects", machineId, project, "apps", name, ...tabOf(tab));
}
export const serverPath = (id: string): string => join("servers", id);
/** Sem a pasta, os projetos do servidor, para escolher um. A pasta vai na busca do endereço porque tem barras, e no Windows, dois-pontos. */
export function filesPath(machineId: string, folder?: string, file?: string, at?: { line: number; column?: number }): string {
  const query = new URLSearchParams();
  if (folder !== undefined) query.set("folder", folder);
  if (file !== undefined) query.set("file", file);
  if (file !== undefined && at) query.set("at", `${at.line}${at.column ? `:${at.column}` : ""}`);
  return `${join("files", machineId)}${query.size ? `?${query}` : ""}`;
}
export const databasePath = (machineId: string, id: string): string => join("databases", machineId, id);
export const issuePath = (id: string): string => join("issues", id);

/** Onde ver o log destes apps: na página do app, na do projeto ou, se são de vários projetos ou servidores, na tela Logs. */
export function logsPath(targets: LogTarget[]): string {
  const [first] = targets;
  if (first && targets.length === 1) return appPath(first.machineId, first.key, "logs");
  const together = first && targets.every((t) => t.machineId === first.machineId && splitKey(t.key).project === splitKey(first.key).project);
  return together ? projectPath(first.machineId, splitKey(first.key).project, "logs") : pagePath("logs");
}

/** Um endereço digitado errado não pode derrubar a página. */
function decode(part: string): string {
  try {
    return decodeURIComponent(part);
  } catch {
    return part;
  }
}

/** A tela de um endereço, como "/projects/1/loja/logs". */
export function parseRoute(url: string): Route {
  const [path = "", search = ""] = url.split(/\?(.*)/s);
  const [first, ...rest] = path.split("/").filter(Boolean).map(decode);
  const [id, second, third, name, last] = rest;
  const missing: Route = { page: "missing" };
  if (first === undefined) return { page: "overview" };
  if (first === "projects" && id && second) {
    if (third === "apps" && name) {
      const tab = APP_PAGES.find((t) => t === (last ?? "dashboard"));
      return tab && rest.length <= 5 ? { page: "app", machineId: id, key: `${second}/${name}`, tab } : missing;
    }
    const tab = PROJECT_PAGES.find((t) => t === (third ?? "dashboard"));
    return tab && rest.length <= 3 ? { page: "project", machineId: id, project: second, tab } : missing;
  }
  if (first === "files" && rest.length <= 1) {
    const query = new URLSearchParams(search);
    const [folder, file, at] = ["folder", "file", "at"].map((key) => query.get(key) ?? undefined);
    return { page: "files", machineId: id, folder, file, at };
  }
  if (first === "databases" && (!id || (second && rest.length === 2))) return { page: "databases", machineId: id, id: second };
  if ((first === "issues" || first === "servers") && id && rest.length === 1) return { page: first === "issues" ? "issue" : "server", id };
  const page = GLOBAL_PAGES.find((p) => p === first);
  return page && page !== "overview" && !rest.length ? { page } as Route : missing;
}

/** O endereço novo de um link guardado de quando as telas ficavam depois de "#/". */
export function fromOldLink(hash: string): string | undefined {
  if (!hash.startsWith("#/")) return undefined;
  const [page = "", id, second, third, last] = hash.slice(2).split("/").map(decode);
  if (page === "app" && id && second && third) return appPath(id, `${second}/${third}`, APP_PAGES.find((t) => t === last));
  if (page === "project" && id && second) return projectPath(id, second, PROJECT_PAGES.find((t) => t === third));
  if (page === "server" && id) return serverPath(id);
  if (page === "issue" && id) return issuePath(id);
  if (page === "databases" && id && second) return databasePath(id, second);
  if (page === "files" && id) {
    const [line = NaN, column] = (last ?? "").split(":").map(Number);
    return filesPath(id, second, third, line > 0 ? { line, column } : undefined);
  }
  // As telas de processos e de apps viraram a de projetos.
  if (page === "servers" || page === "apps" || page === "project") return pagePath("projects");
  return pagePath(GLOBAL_PAGES.find((p) => p === page) ?? "overview");
}

const MOVED = "pmx:moved";
/** O segredo de um convite vem depois do "#", que o navegador não manda a ninguém: assim ele não fica no log de um proxy. Aqui ele sai do endereço. */
const INVITE = /^#\/invite\/([\w-]+)$/;
export const currentInvite = (): string | undefined => (location.pathname === "/invite" ? (history.state as { invite?: string } | null)?.invite : undefined);

/** Troca um endereço com "#" pelo de agora. */
export function leaveHash(): void {
  const invite = INVITE.exec(location.hash)?.[1];
  const url = invite ? "/invite" : fromOldLink(location.hash);
  if (!url) return;
  history.replaceState(invite ? { invite } : null, "", url);
  dispatchEvent(new Event(MOVED));
}

export const currentUrl = (): string => location.pathname + location.search;

/** Abre uma tela sem recarregar a página. Com `replace`, o botão voltar pula a atual. */
export function openPage(url: string, replace = false): void {
  if (url === currentUrl() && !location.hash) return;
  history[replace ? "replaceState" : "pushState"](null, "", url);
  dispatchEvent(new Event(MOVED));
}

export function watchUrl(notify: () => void): () => void {
  addEventListener("popstate", notify);
  addEventListener(MOVED, notify);
  return () => {
    removeEventListener("popstate", notify);
    removeEventListener(MOVED, notify);
  };
}

/**
 * Os links do painel trocam de tela sem recarregar. Com Ctrl ou outro botão, o navegador abre outra aba, como em qualquer link.
 * Precisa ser no mesmo elemento em que o React escuta, e depois dele: quem trata o próprio clique já o cancelou.
 */
export function followLinks(root: HTMLElement): void {
  root.addEventListener("click", (event) => {
    if (event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    const link = (event.target as Element).closest<HTMLAnchorElement>("a[href]");
    if (!link || link.target || link.hasAttribute("download") || !/^\/(?!\/|api\/)/.test(link.getAttribute("href")!)) return;
    event.preventDefault();
    openPage(link.getAttribute("href")!);
  });
}

export function useRoute(): Route {
  return parseRoute(useSyncExternalStore(watchUrl, currentUrl));
}
