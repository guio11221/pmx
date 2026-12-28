import assert from "node:assert/strict";
import { test } from "node:test";
import type { Row } from "../src/pages/servers/processes.ts";
import "./aliases.ts";

const { emptyColumns } = await import("../src/pages/servers/processes.ts");
const row = (status: string, inside?: object) => ({ app: { status, inside }, machine: {}, issues: 0 }) as unknown as Row;

test("tabela: esconde só as medidas de Node que nenhum app rodando tem", () => {
  assert.deepEqual(emptyColumns([row("online"), row("stopped")]), ["loop", "requests", "latency"]);
  assert.deepEqual(emptyColumns([row("online"), row("online", { loopDelayMs: 0 })]), ["requests", "latency"]);
  assert.deepEqual(emptyColumns([row("online", { loopDelayMs: 0, http: { perMinute: 0 } })]), ["latency"]);
  assert.deepEqual(emptyColumns([row("errored", { loopDelayMs: 0, http: { perMinute: 1, p95Ms: 5 } })]), ["loop", "requests", "latency"], "um app parado não mostra as medidas antigas");
});
