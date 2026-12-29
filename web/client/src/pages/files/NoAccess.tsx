import type { ReactNode } from "react";
import type { MachineInfo } from "@web/api.ts";
import { Empty } from "@/components/Panel.tsx";
import { whyNoFiles } from "@/lib/files.ts";

/** O que falta para usar os arquivos deste servidor. */
export function NoAccess({ machine }: { machine: MachineInfo }): ReactNode {
  const reason = whyNoFiles(machine);
  return reason && <Empty><p>{reason.text}</p>{reason.command && <p><code>{reason.command}</code></p>}</Empty>;
}
