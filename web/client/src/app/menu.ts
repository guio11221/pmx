import type { IconName } from "@/components/Icon.tsx";
import type { MachineInfo, UserInfo } from "@web/api.ts";
import { hasWholeServer } from "@/lib/access.ts";
import type { GlobalPage } from "@/lib/route.ts";

interface MenuItem {
  page: GlobalPage;
  icon: IconName;
  label: string;
  /** Quem usa. Sem isto, todos. */
  only?: "owner" | "server";
}

/** Primeiro o que se acompanha, depois o que se investiga e, no fim, o que se opera e configura. */
const GROUPS: Array<{ title?: string; items: MenuItem[] }> = [
  { items: [
    { page: "servers", icon: "servers", label: "Processos" },
    { page: "overview", icon: "overview", label: "Visão geral" },
    { page: "apps", icon: "apps", label: "Apps" },
  ] },
  { title: "Investigar", items: [
    { page: "issues", icon: "issues", label: "Problemas" },
    { page: "logs", icon: "logs", label: "Logs" },
    { page: "events", icon: "events", label: "Eventos" },
  ] },
  { title: "Operar", items: [
    { page: "databases", icon: "database", label: "Bancos de dados", only: "server" },
    { page: "files", icon: "folder", label: "Arquivos", only: "server" },
    { page: "terminal", icon: "terminal", label: "Terminal", only: "server" },
    { page: "alerts", icon: "alerts", label: "Avisos", only: "owner" },
    { page: "team", icon: "users", label: "Equipe", only: "owner" },
  ] },
];

/** Só as telas em que a pessoa tem o que fazer. */
export function menuFor({ user, machines }: { user: UserInfo; machines: MachineInfo[] }): typeof GROUPS {
  const shows = ({ only }: MenuItem) => user.owner || only === undefined || (only === "server" && hasWholeServer(machines));
  return GROUPS.map((group) => ({ ...group, items: group.items.filter(shows) })).filter(({ items }) => items.length > 0);
}
