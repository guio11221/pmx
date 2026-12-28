import type { AppEvent, EventType } from "../../../src/shared/protocol.ts";
import type { Outage } from "../../shared/api.ts";

const BAD: EventType[] = ["crashed", "gave-up", "failed", "unhealthy"];

/**
 * Os períodos em que um app ficou fora do ar, do mais novo para o mais antigo. `events` vem do mais
 * antigo para o mais novo. Várias falhas seguidas, sem voltar no meio, são uma queda só.
 */
export function findOutages(events: AppEvent[]): Outage[] {
  const outages: Outage[] = [];
  let open: Outage | undefined;
  for (const { at, type, detail } of events) {
    const bad = BAD.includes(type);
    if (bad && !open) outages.push((open = { from: at, type, detail }));
    else if (!bad && open) {
      open.to = at;
      open = undefined;
    }
  }
  return outages.reverse();
}
