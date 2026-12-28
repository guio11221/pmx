import type { LogTarget, MachineInfo, PanelApp } from "@web/api.ts";
import { splitKey } from "./format.ts";

/** Um app e a máquina onde ele está. O mesmo app pode existir em várias. */
export interface PlacedApp {
  machine: MachineInfo;
  app: PanelApp;
}

export const targetId = ({ machineId, key }: LogTarget): string => `${machineId} ${key}`;
export const targetOf = ({ machine, app }: PlacedApp): LogTarget => ({ machineId: machine.id, key: app.key });
export const placedApps = (machines: MachineInfo[]): PlacedApp[] => machines.flatMap((machine) => machine.apps.map((app) => ({ machine, app })));
export const isInProject = (key: string, project: string): boolean => splitKey(key).project === project;
