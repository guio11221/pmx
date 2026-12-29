import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { isAnswer, pastedLines } from "../src/lib/terminal.ts";

describe("terminal", () => {
  test("separa o que o emulador responde do que a pessoa digita", () => {
    for (const answer of ["\x1b[12;40R", "\x1b[?1;2c", "\x1b[>0;276;0c", "\x1b[0n", "\x1b[?2026;2$y", "\x1b[I", "\x1b[O", "\x1b]11;rgb:0f/17/20\x07"]) assert.ok(isAnswer(answer), JSON.stringify(answer));
    for (const typed of ["a", "\r", "\x03", "\x1b", "\x1b[A", "\x1b[1;5C", "\x1b[3~", "\x1bOP", "\x1b[200~ls\x1b[201~"]) assert.ok(!isAnswer(typed), JSON.stringify(typed));
  });

  test("só avisa de uma colagem que rodaria mais de um comando", () => {
    assert.deepEqual(pastedLines("ls -la"), []);
    assert.deepEqual(pastedLines("ls -la\n"), []);
    assert.deepEqual(pastedLines("cd /var\r\n\r\nrm x\r\n"), ["cd /var", "rm x"]);
  });
});
