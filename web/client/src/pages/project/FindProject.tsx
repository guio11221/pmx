import { useEffect, type ReactNode } from "react";
import { PageHead } from "@/components/PageHead.tsx";
import { Empty, Panel } from "@/components/Panel.tsx";
import { projectPath } from "@/lib/route.ts";
import { isInProject } from "@/lib/target.ts";
import { usePanel } from "@/live/PanelContext.ts";

/** Um link antigo, só com o nome do projeto. Se ele está em um servidor só, vai para lá. */
export function FindProject({ name }: { name: string }): ReactNode {
  const found = usePanel().machines.filter((m) => m.apps.some((a) => isInProject(a.key, name)));
  const only = found.length === 1 ? projectPath(found[0]!.id, name) : undefined;
  useEffect(() => {
    if (only) location.replace(only);
  }, [only]);
  if (only) return null;
  if (!found.length) return <Panel><Empty>Este projeto não está em nenhum dos seus servidores. <a href="#/servers">Ver servidores</a></Empty></Panel>;
  return (
    <>
      <PageHead title={name} note="Este projeto está em mais de um servidor" />
      <Panel title="Em qual servidor?" flush>
        <ul className="attention">{found.map((m) => <li key={m.id}><a href={projectPath(m.id, name)}><span><b>{m.name}</b><small>{name}</small></span></a></li>)}</ul>
      </Panel>
    </>
  );
}
