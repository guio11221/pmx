import type { IconName } from "@/components/Icon.tsx";
import type { GlobalPage } from "@/lib/route.ts";

export const MENU: Array<{ page: GlobalPage; icon: IconName; label: string }> = [
  { page: "overview", icon: "overview", label: "Visão geral" },
  { page: "servers", icon: "servers", label: "Servidores" },
  { page: "apps", icon: "apps", label: "Apps" },
  { page: "issues", icon: "issues", label: "Problemas" },
  { page: "logs", icon: "logs", label: "Logs" },
  { page: "events", icon: "events", label: "Eventos" },
  { page: "alerts", icon: "alerts", label: "Avisos" },
];
