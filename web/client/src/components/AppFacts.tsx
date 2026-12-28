import type { ReactNode } from "react";
import type { LinkApp } from "@pmx/link.ts";
import { megabytes } from "@/lib/format.ts";
import { Facts } from "./Facts.tsx";

const HEALTH = { starting: "iniciando", healthy: "respondendo", unhealthy: "sem resposta" };

/** Como o app está configurado e onde está rodando. */
export function AppFacts({ app }: { app: LinkApp }): ReactNode {
  return (
    <Facts items={[
      ["Id", app.id],
      ["Portas", app.ports.join(", ")],
      ["Saúde", app.health && HEALTH[app.health]],
      ["Processos", app.processes.map((p) => p.pid).join(", ")],
      ["Pico de memória", app.peakMemoryBytes > 0 && megabytes(app.peakMemoryBytes)],
      ["Limite de memória", app.maxMemoryBytes !== undefined && megabytes(app.maxMemoryBytes)],
      ["Comando", app.command && <code>{app.command}</code>],
      ["Pasta", app.cwd && <code>{app.cwd}</code>],
    ]} />
  );
}
