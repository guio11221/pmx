import assert from "node:assert/strict";
import { test } from "node:test";
import { scaleOf } from "../src/charts/scale.ts";

const MB = 1024 ** 2;

test("gráfico: a escala usa valores redondos, e o maior valor sempre cabe", () => {
  assert.deepEqual(scaleOf(70), { top: 80, ticks: [0, 20, 40, 60, 80] });
  assert.deepEqual(scaleOf(1681 * MB).ticks.map((n) => n / MB), [0, 500, 1000, 1500, 2000]);
  for (const max of [0.3, 1, 9.9, 10, 48, 100, 101, 999, 3 * MB, 4096 * MB, 70_000 * MB]) {
    const { top, ticks } = scaleOf(max);
    assert.ok(top >= max * 0.999 && top <= max * 3 && ticks.length <= 6, `${max}: ${ticks}`);
    assert.equal(ticks.at(-1), top);
  }
});

test("gráfico: um limite de verdade é o topo, e sem dados a escala não quebra", () => {
  assert.equal(scaleOf(3800, true).top, 3800);
  assert.deepEqual(scaleOf(0), { top: 1, ticks: [0] });
});
