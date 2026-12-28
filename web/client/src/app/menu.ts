import type { IconName } from "@/components/Icon.tsx";
import type { GlobalPage } from "@/lib/route.ts";

interface MenuEntry {
  page: GlobalPage;
  icon: IconName;
  label: string;
}

export const MENU_GROUPS: Array<{ title: string; items: MenuEntry[] }> = [
  { title: "Monitorar", items: [
    { page: "servers", icon: "servers", label: "Processos" },
    { page: "overview", icon: "overview", label: "Visão geral" },
    { page: "apps", icon: "apps", label: "Apps" },
  ] },
  { title: "Investigar", items: [
    { page: "issues", icon: "issues", label: "Problemas" },
    { page: "logs", icon: "logs", label: "Logs" },
    { page: "events", icon: "events", label: "Eventos" },
  ] },
  { title: "Operar", items: [{ page: "terminal", icon: "terminal", label: "Terminal" }] },
  { title: "Configurar", items: [{ page: "alerts", icon: "alerts", label: "Avisos" }] },
];

export const MENU: MenuEntry[] = MENU_GROUPS.flatMap((group) => group.items);
