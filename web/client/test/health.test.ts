import assert from "node:assert/strict";
import { test } from "node:test";
import type { AppHours, AppUptime, MachineInfo } from "@web/api.ts";
import "./aliases.ts";

const { appsHealth, cellsOf, daysToLoad, previousTotals, projectsHealth, slotsOf } = await import("../src/pages/overview/health.ts");

const HOUR = 60 * 60_000;
const now = new Date(2026, 5, 17, 15, 20);
const hour = new Date(2026, 5, 17, 15).getTime();
const uptime = (key: string, ...hours: Array<[ago: number, up: number, down: number]>): AppUptime => ({ machineId: "m", key, hours: hours.map(([ago, up, down]) => ({ at: hour - ago * HOUR, up, down })) });
const errors = (key: string, ...hours: Array<[ago: number, errors: number]>): AppHours => ({ machineId: "m", key, hours: hours.map(([ago, n]) => ({ at: hour - ago * HOUR, errors: n, cpu: 10, memory: 100 })) });
const machine = (online: boolean, ...apps: Array<[key: string, status: string]>) => ({ id: "m", online, apps: apps.map(([key, status]) => ({ key, status })) }) as unknown as MachineInfo;

test("visão geral: os pedaços do período são seguidos e terminam em agora", () => {
  for (const [period, length] of [["day", 24], ["week", 28], ["month", 30]] as const) {
    const slots = slotsOf(period, now);
    assert.equal(slots.length, length);
    assert.ok(slots.at(-1)!.at <= now.getTime() && slots.at(-1)!.until > now.getTime());
    slots.slice(1).forEach((slot, i) => assert.equal(slot.at, slots[i]!.until));
    assert.ok(slots[0]!.at >= hour - (daysToLoad(period) * 24 - 1) * HOUR, "o servidor manda tudo o que é mostrado");
  }
  assert.equal(new Date(slotsOf("week", now).at(-1)!.at).getHours(), 12);
});

test("visão geral: soma tempo e erros em cada pedaço, sem contar os de fora", () => {
  const cells = cellsOf(slotsOf("day", now), [uptime("a/x", [0, 1000, 0], [1, 3000, 600], [30, 0, 3600])], [errors("a/x", [1, 2], [23, 1], [24, 9])]);
  assert.deepEqual([cells.at(-2)!.up, cells.at(-2)!.down, cells.at(-2)!.errors], [3000, 600, 2]);
  assert.equal(cells.reduce((sum, c) => sum + c.down, 0), 600);
  assert.equal(cells.reduce((sum, c) => sum + c.errors, 0), 3);
});

test("visão geral: só compara com um período anterior que foi medido", () => {
  const slots = slotsOf("day", now);
  const list = [errors("a/x", [30, 4])];
  assert.deepEqual(previousTotals(slots, [uptime("a/x", [2, 3600, 0], [30, 1800, 1800])], list, now.getTime()), { share: 50, down: 1800, errors: 4 });
  assert.equal(previousTotals(slots, [uptime("a/x", [2, 3600, 0], [3, 3600, 0], [30, 1800, 0])], list, now.getTime()), undefined);
  assert.equal(previousTotals(slots, [], list, now.getTime()), undefined);
});

test("visão geral: projetos de mesmo nome em servidores diferentes não se misturam", () => {
  const slots = slotsOf("day", now);
  const other = { ...machine(true, ["loja/x", "errored"]), id: "n" } as MachineInfo;
  const time = [uptime("loja/x", [1, 3600, 0]), { ...uptime("loja/x", [1, 0, 3600]), machineId: "n" }];
  const list = [errors("loja/x", [1, 2]), { ...errors("loja/x", [1, 5]), machineId: "n" }];
  const apps = appsHealth([machine(true, ["loja/x", "online"]), other], slots[0]!.at, time, list);
  assert.deepEqual(projectsHealth(apps, slots, time, list).map((p) => [p.machineId, p.project, p.apps.length, p.errors, p.down]), [["n", "loja", 1, 5, 3600], ["m", "loja", 1, 2, 0]]);
});

test("visão geral: projetos com problema vêm primeiro, e um servidor desconectado usa o histórico", () => {
  const slots = slotsOf("day", now);
  const time = [uptime("bom/x", [1, 3600, 0]), uptime("instavel/x", [1, 3000, 600]), uptime("ruim/x", [1, 3600, 0]), uptime("removido/x", [1, 3600, 0])];
  const live = appsHealth([machine(true, ["bom/x", "online"], ["instavel/x", "online"], ["ruim/x", "errored"])], slots[0]!.at, time, [errors("bom/x", [1, 1], [2, 0])]);
  assert.deepEqual(projectsHealth(live, slots, time, []).map((p) => p.project), ["ruim", "instavel", "bom"]);
  assert.deepEqual([live[0]!.cpu, live[0]!.memory, live[0]!.errors, live[1]!.cpu], [10, 100, 1, undefined]);
  assert.deepEqual(appsHealth([machine(false)], slots[0]!.at, time, []).map((a) => a.key), ["bom/x", "instavel/x", "ruim/x", "removido/x"]);
});
