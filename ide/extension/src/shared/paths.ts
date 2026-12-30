import { splitKey } from "./format.ts";

/** Os endereços das telas do painel, que a IDE também abre. */
export const APP_PAGES = ["dashboard", "issues", "logs", "actions", "processes", "settings", "events"] as const;
export const PROJECT_PAGES = ["dashboard", "logs", "env"] as const;
export type AppPage = (typeof APP_PAGES)[number];
export type ProjectPage = (typeof PROJECT_PAGES)[number];

const join = (...parts: string[]): string => `/${parts.map(encodeURIComponent).join("/")}`;
const tabOf = (tab: string): string[] => (tab === "dashboard" ? [] : [tab]);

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
