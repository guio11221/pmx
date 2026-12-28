import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test, type TestContext } from "node:test";
import { LogReader } from "../../src/cli/logs/LogReader.ts";
import { LogFile } from "../../src/storage/LogFile.ts";

function tempLog(t: TestContext): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pmx-log-"));
  t.after(() => fs.rmSync(dir, { recursive: true }));
  return path.join(dir, "a.log");
}

test("rotação guarda só a quantidade configurada de cópias", (t) => {
  const file = tempLog(t);
  const log = new LogFile(file, { maxBytes: 10, backups: 2 });
  for (const c of ["1", "2", "3", "4"]) {
    fs.writeFileSync(file, c.repeat(20));
    assert.equal(log.rotateIfNeeded(), true);
  }
  assert.equal(log.rotateIfNeeded(), false);
  assert.deepEqual(fs.readdirSync(path.dirname(file)).sort(), ["a.log", "a.log.1", "a.log.2"]);
  assert.match(fs.readFileSync(`${file}.1`, "utf8"), /^4+$/);
});

test("quem escreve com o arquivo aberto continua funcionando após a rotação", (t) => {
  const file = tempLog(t);
  const log = new LogFile(file, { maxBytes: 10 });
  const fd = log.open();
  fs.writeSync(fd, "a".repeat(20));
  log.rotateIfNeeded();
  fs.writeSync(fd, "depois");
  fs.closeSync(fd);
  assert.equal(fs.readFileSync(file, "utf8"), "depois");
});

test("leitor: últimas linhas, novas linhas e acento cortado ao meio", (t) => {
  const file = tempLog(t);
  fs.writeFileSync(file, "1\n2\n3\nincompleta");
  const reader = new LogReader(file);
  assert.deepEqual(reader.tail(2), ["2", "3"]);
  const bytes = Buffer.from(" ação\n");
  fs.appendFileSync(file, bytes.subarray(0, 3));
  assert.deepEqual(reader.readNew(), []);
  fs.appendFileSync(file, bytes.subarray(3));
  assert.deepEqual(reader.readNew(), ["incompleta ação"]);
  fs.writeFileSync(file, "nova\n");
  assert.deepEqual(reader.readNew(), ["nova"]);
  fs.appendFileSync(file, "windows\r\n");
  assert.deepEqual(reader.readNew(), ["windows"]);
});
