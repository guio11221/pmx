import type { ReactNode } from "react";
import { EventTable } from "@/components/EventTable.tsx";
import { PageHead } from "@/components/PageHead.tsx";
import { Panel } from "@/components/Panel.tsx";

export function EventsPage(): ReactNode {
  return (
    <>
      <PageHead title="Eventos" note="O que iniciou, parou, caiu ou travou, do mais novo para o mais antigo" />
      <Panel><EventTable /></Panel>
    </>
  );
}
