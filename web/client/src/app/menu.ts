import type { IconName } from "@/components/Icon.tsx";
import type { MachineInfo, UserInfo } from "@web/api.ts";
import { hasWholeServer } from "@/lib/access.ts";
import type { GlobalPage, Route } from "@/lib/route.ts";

interface MenuItem {
  page: GlobalPage;
  icon: IconName;
  label: string;
  /** Quem usa. Sem isto, todos. */
  only?: "owner" | "server";
}

/** Todas as telas do painel, uma vez cada. Primeiro o que se acompanha, depois o que se investiga, o que se opera e o que se configura. */
const GROUPS: Array<{ title: string; items: MenuItem[] }> = [
  { title: "Gestão", items: [
    { page: "overview", icon: "overview", label: "Visão geral" },
    { page: "projects", icon: "apps", label: "Projetos" },
    { page: "servers", icon: "servers", label: "Servidores" },
  ] },
  { title: "Investigar", items: [
    { page: "issues", icon: "issues", label: "Problemas" },
    { page: "logs", icon: "logs", label: "Logs" },
    { page: "events", icon: "events", label: "Eventos" },
  ] },
  { title: "Operar", items: [
    { page: "terminal", icon: "terminal", label: "Terminal", only: "server" },
    { page: "files", icon: "folder", label: "Arquivos", only: "server" },
    { page: "databases", icon: "database", label: "Bancos de dados", only: "server" },
  ] },
  { title: "Administrar", items: [
    { page: "alerts", icon: "alerts", label: "Avisos", only: "owner" },
    { page: "team", icon: "users", label: "Equipe", only: "owner" },
    { page: "account", icon: "user", label: "Minha conta" },
  ] },
];

/** Só as telas em que a pessoa tem o que fazer. */
export function menuFor({ user, machines }: { user: UserInfo; machines: MachineInfo[] }): typeof GROUPS {
  const shows = ({ only }: MenuItem) => user.owner || only === undefined || (only === "server" && hasWholeServer(machines));
  return GROUPS.map((group) => ({ ...group, items: group.items.filter(shows) })).filter(({ items }) => items.length > 0);
}

/** O item do menu em que uma tela está. Um app e um projeto ficam em Projetos. */
export function menuPageOf({ page }: Route): GlobalPage | undefined {
  switch (page) {
    case "app":
    case "project": return "projects";
    case "server": return "servers";
    case "issue": return "issues";
    case "missing": return undefined;
    default: return page;
  }
}
