import type { LogTarget, MachineInfo } from "@web/api.ts";
import { splitKey } from "../../lib/format.ts";
import { targetId } from "../../lib/target.ts";

/** Quantas cores há em tokens.css para os apps. */
const TONES = 6;

/** Como um app aparece no log, quando há mais de um. */
export interface AppLabel {
  name: string;
  /** O número e o nome, como no pm2: "0|loja". */
  text: string;
  tone: number;
}

/** A cor segue o número do app no PMX, então não muda de uma tela para outra. */
function toneOf(machines: MachineInfo[], { machineId, key }: LogTarget): number {
  const machine = machines.findIndex((m) => m.id === machineId);
  const id = machines[machine]?.apps.find((a) => a.key === key)?.id ?? 0;
  return (Math.max(0, machine) + id) % TONES;
}

export function appLabels(machines: MachineInfo[], targets: LogTarget[]): ReadonlyMap<string, AppLabel> {
  return new Map(targets.map((target) => {
    const { machineId, key } = target;
    const machine = machines.find((m) => m.id === machineId);
    const { name: short, project } = splitKey(key);
    // Um app só, em vários servidores: repetir o nome dele em cada linha não diz nada.
    if (targets.length > 1 && machine && targets.every((o) => o.key === key)) return [targetId(target), { name: machine.name, text: machine.name, tone: toneOf(machines, target) }];
    // O mesmo app pode estar em dois servidores, e aí só o nome dele não basta.
    const place = targets.some((o) => o.key === key && o.machineId !== machineId) ? machine?.name : project;
    const name = targets.some((o) => o !== target && splitKey(o.key).name === short) ? `${short} · ${place}` : short;
    const id = machine?.apps.find((a) => a.key === key)?.id;
    return [targetId(target), { name, text: id === undefined ? name : `${id}|${name}`, tone: toneOf(machines, target) }];
  }));
}
