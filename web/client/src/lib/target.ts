import type { LogTarget, MachineInfo } from "@web/api.ts";
import type { LinkApp } from "@pmx/link.ts";
import { splitKey } from "./format.ts";

/** Um app e a máquina onde ele está. O mesmo app pode existir em várias. */
export interface PlacedApp {
  machine: MachineInfo;
  app: LinkApp;
}

export const targetId = ({ machineId, key }: LogTarget): string => `${machineId} ${key}`;
export const targetOf = ({ machine, app }: PlacedApp): LogTarget => ({ machineId: machine.id, key: app.key });
export const placedApps = (machines: MachineInfo[]): PlacedApp[] => machines.flatMap((machine) => machine.apps.map((app) => ({ machine, app })));
export const isInProject = (key: string, project: string): boolean => splitKey(key).project === project;
