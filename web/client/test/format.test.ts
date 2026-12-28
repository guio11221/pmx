import assert from "node:assert/strict";
import { test } from "node:test";
import { dayName, shortKey } from "../src/lib/format.ts";

test("nome do app: não repete o projeto quando os dois são iguais", () => {
  assert.equal(shortKey("loja/loja"), "loja");
  assert.equal(shortKey("loja/fila"), "loja/fila");
});

test("nome do dia: hoje, ontem ou a data, pelo calendário e não por 24 horas", () => {
  const now = new Date(2026, 2, 1, 0, 30).getTime();
  assert.equal(dayName(new Date(2026, 2, 1, 0, 5).getTime(), now), "Hoje");
  assert.equal(dayName(new Date(2026, 1, 28, 23, 50).getTime(), now), "Ontem");
  assert.match(dayName(new Date(2026, 1, 27, 23, 50).getTime(), now), /27 de fevereiro/);
});
