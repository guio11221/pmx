import assert from "node:assert/strict";
import { test } from "node:test";
import { isDeviceKey, PageKeys } from "../server/auth/PageKeys.ts";
import { deviceKey, signChallenge } from "./TestPanel.ts";

test("a chave da tela vence em 15 minutos, e o desafio, em 1", (t) => {
  t.mock.timers.enable({ apis: ["Date"] });
  const keys = new PageKeys();
  const [late, onTime] = [keys.challenge("ana"), keys.challenge("ana")];
  const key = keys.answer("ana", deviceKey, onTime, signChallenge(onTime))!;
  assert.deepEqual([keys.isValid("ana", key), keys.isValid("bia", key), keys.isValid("ana", undefined)], [true, false, false]);
  t.mock.timers.tick(61_000);
  assert.equal(keys.answer("ana", deviceKey, late, signChallenge(late)), undefined);
  t.mock.timers.tick(14 * 60_000);
  assert.equal(keys.isValid("ana", key), false);
});

test("sem https, o login fica sem a chave do navegador, e o desafio de outro não serve", () => {
  const keys = new PageKeys();
  assert.equal(keys.answer("ana", null, keys.challenge("bia")), undefined);
  assert.ok(keys.answer("ana", null, keys.challenge("ana")));
});

test("só uma chave P-256 é aceita como chave do navegador", () => {
  assert.ok(isDeviceKey(deviceKey));
  for (const bad of ["", "abc", deviceKey.slice(4)]) assert.ok(!isDeviceKey(bad));
});
