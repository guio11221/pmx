import type { ReactNode } from "react";
import type { AppUptime, Outage } from "@web/api.ts";
import { UptimeBars } from "@/charts/UptimeBars.tsx";
import { Panel, Waiting } from "@/components/Panel.tsx";
import { Table } from "@/components/Table.tsx";
import { EVENTS, statusOf } from "@/lib/appStatus.ts";
import { dateTime, duration } from "@/lib/format.ts";
import type { PlacedApp } from "@/lib/target.ts";
import { recentHours, shareOf, uptimeText } from "@/lib/uptime.ts";
import { useApi } from "@/lib/useApi.ts";
import { usePanel } from "@/live/PanelContext.ts";

const DAYS = 30;
const PERIODS = [{ label: "24 horas", hours: 24 }, { label: "7 dias", hours: 7 * 24 }, { label: `${DAYS} dias`, hours: DAYS * 24 }];
const MAX_OUTAGES = 8;

/** Quanto tempo o app ficou no ar, e as últimas quedas. */
export function Availability({ machine, app }: PlacedApp): ReactNode {
  const { issuesVersion } = usePanel();
  const target = new URLSearchParams({ machineId: machine.id, key: app.key });
  const { data, problem } = useApi<AppUptime[]>(`/api/uptime?days=${DAYS}&${target}`);
  // Uma queda também é um problema, então a lista muda junto com eles.
  const outages = useApi<Outage[]>(`/api/outages?${target}`, issuesVersion);
  const hours = data?.[0]?.hours ?? [];
  const bad = statusOf(app).kind === "bad" || app.status === "restarting";
  // Só a mais recente pode estar em andamento. Parar um app que já estava em erro não gera evento.
  const lengthOf = ({ from, to }: Outage, i: number) => (to ? duration(to - from) : i === 0 && bad && machine.online ? `${duration(machine.now - from)}, ainda fora` : "–");
  return (
    <Panel title="Disponibilidade" tools={<span className="muted">O tempo parado de propósito não conta</span>}>
      {!data ? <Waiting problem={problem} /> : (
        <>
          <dl className="uptime-periods">
            {PERIODS.map(({ label, hours: amount }) => <div key={label}><dt className="muted">{label}</dt><dd>{uptimeText(shareOf(recentHours(hours, amount)))}</dd></div>)}
          </dl>
          <UptimeBars hours={hours} days={DAYS} />
        </>
      )}
      {!outages.data ? <Waiting problem={outages.problem} /> : (
        <Table titles={["Caiu em", "Fora por", "Motivo"]} empty={`Nenhuma queda nos últimos ${DAYS} dias.`}
          rows={outages.data.slice(0, MAX_OUTAGES).map((outage, i) => [
            <time className="muted">{dateTime(outage.from)}</time>, lengthOf(outage, i), <><span className="bad">{EVENTS[outage.type]?.label ?? outage.type}</span> {outage.detail}</>,
          ])} />
      )}
    </Panel>
  );
}
