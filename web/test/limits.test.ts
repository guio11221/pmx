import assert from "node:assert/strict";
import { test } from "node:test";
import type { LinkIssue } from "../../src/shared/link.ts";
import type { AppEvent, EventType } from "../../src/shared/protocol.ts";
import type { Database } from "../server/database.ts";
import { LimitWatcher } from "../server/live/LimitWatcher.ts";
import { findOutages } from "../server/live/outages.ts";
import { readApps } from "../server/live/readState.ts";
import type { LimitRule } from "../shared/api.ts";

const MINUTE = 60_000;
const START = 1_800_000_000_000;

/** Uma máquina de mentira, com um app só, que envia uma leitura por minuto. */
class Simulation {
  minute = 0;
  readonly watcher: LimitWatcher;

  constructor(rules: LimitRule[]) {
    this.watcher = new LimitWatcher({ limitRule: { findMany: async () => rules } } as unknown as Database);
  }

  /** Devolve o que mudou no fim do minuto: "+cpu" passou do limite, "-cpu" voltou. */
  async next(app: { cpuPercent?: number; memoryBytes?: number; p95Ms?: number; status?: string; errors?: number }): Promise<string[]> {
    const { errors, p95Ms, ...rest } = app;
    const inside = p95Ms === undefined ? undefined : { http: { perMinute: 1, failuresPerMinute: 0, p95Ms } };
    const issues = errors ? [{ app: "loja/api", count: errors } as LinkIssue] : [];
    this.watcher.add("m", readApps([{ key: "loja/api", status: "online", inside, ...rest }]), issues, START + this.minute * MINUTE);
    this.minute++;
    const { passed, cleared } = await this.watcher.check("m", "u", START + this.minute * MINUTE);
    return [...passed.map((o) => `+${o.metric}`), ...cleared.map((o) => `-${o.metric}`)];
  }
}

test("limites: avisa pela média do período, uma vez só, e de novo quando volta ao normal", async () => {
  const app = new Simulation([{ metric: "cpu", max: 80, minutes: 3 }]);
  assert.deepEqual(await app.next({ cpuPercent: 99 }), []);
  assert.deepEqual(await app.next({ cpuPercent: 99 }), [], "ainda não completou o período");
  assert.deepEqual(await app.next({ cpuPercent: 60 }), ["+cpu"], "a média é 86, mesmo com um minuto calmo");
  assert.equal(app.watcher.current("m")[0]!.value, 86);
  assert.deepEqual(await app.next({ cpuPercent: 90 }), []);
  assert.deepEqual(await app.next({ cpuPercent: 80 }), [], "76,7: abaixo do limite, mas perto demais dele");
  assert.equal(app.watcher.current("m").length, 1);
  assert.deepEqual(await app.next({ cpuPercent: 10 }), ["-cpu"]);
  assert.deepEqual(app.watcher.current("m"), []);
});

test("limites: um app que para sai da lista sem dizer que voltou ao normal", async () => {
  const app = new Simulation([{ metric: "memory", max: 100, minutes: 1 }]);
  assert.deepEqual(await app.next({ memoryBytes: 200 * 1024 ** 2 }), ["+memory"]);
  assert.deepEqual(await app.next({ status: "stopped" }), []);
  assert.deepEqual(app.watcher.current("m"), []);
});

test("limites: os erros são somados, e a resposta lenta precisa de pedidos em boa parte do período", async () => {
  const errors = new Simulation([{ metric: "errors", max: 10, minutes: 5 }]);
  assert.deepEqual(await errors.next({ errors: 6 }), []);
  assert.deepEqual(await errors.next({ errors: 6, status: "errored" }), ["+errors"], "não espera o período inteiro");
  const slow = new Simulation([{ metric: "latency", max: 500, minutes: 4 }]);
  assert.deepEqual(await slow.next({ p95Ms: 9000 }), []);
  assert.deepEqual(await slow.next({}), []);
  assert.deepEqual(await slow.next({}), []);
  assert.deepEqual(await slow.next({}), [], "um pedido lento sozinho não basta");
  await slow.next({ p95Ms: 900 });
  assert.deepEqual(await slow.next({ p95Ms: 900 }), ["+latency"]);
});

test("limites: o do próprio app vale no lugar do geral", async () => {
  const general: LimitRule = { metric: "cpu", max: 10, minutes: 1 };
  const own = { ...general, max: 90, machineId: "m", key: "loja/api" };
  assert.deepEqual(await new Simulation([own, general]).next({ cpuPercent: 50 }), []);
  assert.deepEqual(await new Simulation([{ ...own, key: "loja/web" }, general]).next({ cpuPercent: 50 }), ["+cpu"]);
  assert.deepEqual(await new Simulation([]).next({ cpuPercent: 100 }), []);
});

test("quedas: falhas seguidas são uma só, e a última pode estar aberta", () => {
  const events = (...types: EventType[]): AppEvent[] => types.map((type, i) => ({ app: "loja/api", at: i, type }));
  const read = (...types: EventType[]) => findOutages(events(...types)).map(({ from, to, type }) => [from, to, type]);
  assert.deepEqual(read("started", "crashed", "gave-up", "started", "stopped", "started"), [[1, 3, "crashed"]]);
  assert.deepEqual(read("unhealthy", "healthy", "crashed"), [[2, undefined, "crashed"], [0, 1, "unhealthy"]]);
  assert.deepEqual(read("started", "stopped", "finished"), []);
});
