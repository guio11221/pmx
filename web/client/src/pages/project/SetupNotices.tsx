import type { ReactNode } from "react";
import type { LinkSetup } from "@pmx/link.ts";
import { Icon } from "@/components/Icon.tsx";
import { usePanel } from "@/live/PanelContext.ts";

function describe({ stage, sync }: LinkSetup): string {
  if (sync.question) return "O Git está esperando uma resposta sua";
  if (sync.problem) return "Parou antes de terminar";
  return { clone: "Baixando…", review: "Baixado. Falta conferir e iniciar", install: "Instalando e iniciando…", done: "Pronto" }[stage];
}

/** Os projetos que começaram a ser criados e ainda não terminaram, para voltar a eles. */
export function SetupNotices(): ReactNode {
  const { machines, openNewProject } = usePanel();
  const shown = machines.filter((m) => m.setup && m.setup.stage !== "done");
  if (!shown.length) return null;
  return (
    <ul className="sync-notices" aria-label="Projetos sendo criados">
      {shown.map(({ id, name, setup }) => (
        <li key={id} data-needs={setup!.sync.finishedAt !== undefined || setup!.sync.question !== undefined || undefined}>
          <Icon name="plus" />
          <p><b>Projeto novo</b><span>{describe(setup!)}</span><small>{setup!.url.replace(/^https?:\/\//, "")} · {name}</small></p>
          <button type="button" className="primary" onClick={() => openNewProject(id)}>Continuar</button>
        </li>
      ))}
    </ul>
  );
}
