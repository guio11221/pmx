import type { ReactNode } from "react";
import type { IssueInfo, MachineInfo } from "@web/api.ts";
import { Icon, type IconName } from "@/components/Icon.tsx";
import { Empty } from "@/components/Panel.tsx";
import { StatusLabel } from "@/components/Status.tsx";
import { statusOf } from "@/lib/appStatus.ts";
import { ago, plural, shortKey } from "@/lib/format.ts";
import { describeLimit } from "@/lib/limits.ts";
import { appPath, issuePath } from "@/lib/route.ts";
import { placedApps } from "@/lib/target.ts";

export interface AttentionItem {
  icon: IconName;
  href: string;
  title: string;
  note: string;
  state: string;
}

/** Os problemas mais recentes bastam aqui. O resto está na tela deles. */
const MAX_ISSUES = 5;

/** O mais grave primeiro: servidores fora, apps fora, consumo acima do limite e, por último, erros nos logs. */
export function findAttention(machines: MachineInfo[], issues: IssueInfo[]): AttentionItem[] {
  // O mesmo app pode estar em dois servidores, e o nome dele sozinho não diz qual é.
  const placeOf = (id: string) => (machines.length > 1 ? ` em ${machines.find((m) => m.id === id)?.name ?? "outro servidor"}` : "");
  const servers = machines.filter((m) => !m.online).map((m) => ({
    icon: "servers" as const, href: "#/servers", title: m.name, note: m.lastSeenAt ? `Sem notícia ${ago(m.lastSeenAt)}` : "Nunca se conectou", state: "desconectado",
  }));
  const apps = placedApps(machines).filter(({ app }) => statusOf(app).kind === "bad").map(({ machine, app }) => ({
    icon: "apps" as const, href: appPath(machine.id, app.key), title: `${shortKey(app.key)}${placeOf(machine.id)}`, note: app.error ?? machine.name, state: statusOf(app).label,
  }));
  const limits = machines.flatMap((machine) => machine.overLimits.map((over) => ({
    icon: "cpu" as const, href: appPath(machine.id, over.key), title: `${shortKey(over.key)}${placeOf(machine.id)}`, note: `${describeLimit(over)}, ${ago(over.since)}`, state: "acima do limite",
  })));
  const recent = [...issues].sort((a, b) => b.lastSeenAt - a.lastSeenAt).slice(0, MAX_ISSUES).map((i) => ({
    icon: "issues" as const, href: issuePath(i.id), title: i.title, note: `${shortKey(i.key)}${placeOf(i.machineId)}, ${ago(i.lastSeenAt)}`, state: plural(i.count, "vez", "vezes"),
  }));
  return [...servers, ...apps, ...limits, ...recent];
}

export function Attention({ items, icons }: { items: AttentionItem[]; /** Mostra o que é cada item. */ icons?: boolean }): ReactNode {
  if (!items.length) return <Empty><Icon name="check" />Nenhum app caído ou acima do limite, servidor desconectado ou problema em aberto.</Empty>;
  return (
    <ul className="attention">
      {items.map(({ icon, href, title, note, state }) => (
        <li key={href + title}><a href={href}>{icons && <Icon name={icon} />}<span><b>{title}</b><small>{note}</small></span><StatusLabel kind="bad">{state}</StatusLabel></a></li>
      ))}
    </ul>
  );
}
