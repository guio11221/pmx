import assert from "node:assert/strict";
import { test } from "node:test";
import type { MachineInfo } from "@web/api.ts";
import { liveTotals } from "../src/charts/live.ts";

const machine = (now: number, ...apps: Array<Array<[age: number, cpu: number]>>) =>
  ({ now, apps: apps.map((samples) => ({ samples: samples.map(([age, cpuPercent]) => ({ at: now - age, cpuPercent, memoryBytes: 10 })) })) }) as unknown as MachineInfo;

test("consumo somado: junta apps medidos em instantes e relógios diferentes", () => {
  const { cpu, memory } = liveTotals([machine(1_000_000, [[6000, 10], [1000, 30]], [[7000, 20], [2000, 20]]), machine(9_000_000, [[3000, 50]])]);
  assert.deepEqual(cpu, [{ at: -5000, value: 15 }, { at: 0, value: 50 }], "a média das duas máquinas");
  assert.deepEqual(memory.at(-1), { at: 0, value: 30 });
});

test("consumo somado: uma medição velha não vale como atual", () => {
  assert.deepEqual(liveTotals([machine(1_000_000, [[20_000, 10]])]).cpu.map((p) => p.at), [-20_000, -15_000, -10_000]);
  assert.deepEqual(liveTotals([]), { cpu: [], memory: [] });
});
