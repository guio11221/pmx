import assert from "node:assert/strict";
import { test } from "node:test";
import { recentHours, shareOf, uptimeDays, uptimeText } from "../src/lib/uptime.ts";

const HOUR = 60 * 60_000;

test("disponibilidade: uma queda curta nunca aparece como 100%, e sem medição não há número", () => {
  assert.equal(uptimeText(shareOf([{ up: 1e6, down: 1 }])), "99,99%");
  assert.equal(uptimeText(shareOf([{ up: 50, down: 0 }])), "100%");
  assert.equal(uptimeText(shareOf([{ up: 30, down: 10 }, { up: 10, down: 0 }])), "80%");
  assert.equal(uptimeText(shareOf([])), "–");
});

test("disponibilidade: soma por dia do calendário e escolhe as últimas horas", () => {
  const now = new Date(2026, 11, 28, 1, 30);
  const today = new Date(2026, 11, 28).getTime();
  const hours = [{ at: today - 24 * HOUR, up: 1, down: 0 }, { at: today - HOUR, up: 2, down: 3 }, { at: today, up: 4, down: 0 }];
  assert.deepEqual(uptimeDays(hours, 3, now).map(({ up, down }) => [up, down]), [[0, 0], [3, 3], [4, 0]]);
  assert.deepEqual(recentHours(hours, 2, now.getTime()), hours.slice(2));
  assert.deepEqual(recentHours(hours, 3, now.getTime()), hours.slice(1));
});
