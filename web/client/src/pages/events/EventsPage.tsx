import { useState, type ReactNode } from "react";
import { ActivityTable } from "@/components/ActivityTable.tsx";
import { EventTable } from "@/components/EventTable.tsx";
import { PageHead } from "@/components/PageHead.tsx";
import { Panel } from "@/components/Panel.tsx";
import { Segmented } from "@/components/Segmented.tsx";

type View = "events" | "activity";
const VIEWS: Record<View, string> = { events: "O que aconteceu", activity: "Feito pelo painel" };
const NOTES: Record<View, string> = { events: "O que iniciou, parou, caiu ou travou, do mais novo para o mais antigo", activity: "Quem iniciou, parou ou mudou o quê, nos últimos 30 dias" };

export function EventsPage(): ReactNode {
  const [view, setView] = useState<View>("events");
  return (
    <>
      <PageHead icon="events" title="Eventos" note={NOTES[view]}><Segmented label="O que ver" options={VIEWS} value={view} onChange={setView} /></PageHead>
      <Panel>{view === "events" ? <EventTable /> : <ActivityTable />}</Panel>
    </>
  );
}
