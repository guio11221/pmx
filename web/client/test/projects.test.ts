import assert from "node:assert/strict";
import { test } from "node:test";
import type { MachineInfo } from "@web/api.ts";
import "./aliases.ts";

const { groupProjects } = await import("../src/pages/projects/groupProjects.ts");
const app = (key: string, status: string, more: object = {}) => ({ key, status, ports: [], cpuPercent: 10, memoryBytes: 100, ...more });
const machine = (id: string, ...apps: object[]) => ({ id, name: id, apps }) as unknown as MachineInfo;

test("projetos: separa por servidor, resume cada um e põe os com falha antes", () => {
  const groups = groupProjects([
    machine("a", app("loja/api", "online", { ports: [3000] }), app("loja/site", "stopped"), app("blog/blog", "online"), app("velho/velho", "stopped")),
    machine("b", app("loja/api", "errored"), app("loja/site", "online"), app("fora/fora", "online", { off: true })),
  ], [{ machineId: "a", key: "loja/api" }] as never);
  assert.deepEqual(groups.map(({ id, kind, label, running }) => [id, kind, label, running]), [
    ["b loja", "bad", "1 app com falha", 1],
    ["a loja", "wait", "parcialmente no ar", 1],
    ["a blog", "ok", "no ar", 1],
    ["b fora", "off", "desligado", 0],
    ["a velho", "off", "parado", 0],
  ]);
  const shop = groups[1]!;
  assert.deepEqual([shop.cpu, shop.memory, shop.ports, shop.issues], [10, 100, [3000], 1], "só conta o consumo do que roda");
});
