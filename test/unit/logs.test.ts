import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test, type TestContext } from "node:test";
import { LogClock } from "../../src/agent/LogClock.ts";
import { LogReader } from "../../src/cli/logs/LogReader.ts";
import { LogCleaner } from "../../src/storage/LogCleaner.ts";
import { LogFile } from "../../src/storage/LogFile.ts";

const DAY_MS = 24 * 60 * 60 * 1000;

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

test("leitor: depois da rotação, completa com o final da última cópia", (t) => {
  const file = tempLog(t);
  fs.writeFileSync(`${file}.1`, "1\n2\n3\n");
  fs.writeFileSync(file, "4\n");
  const reader = new LogReader(file);
  assert.deepEqual(reader.tail(3), ["2", "3", "4"]);
  assert.deepEqual(new LogReader(file).tail(0), []);
  fs.appendFileSync(file, "5\n");
  assert.deepEqual(reader.readNew(), ["5"]);
});

test("limpeza: guarda três meses de um app que escreve pouco e apaga o resto", (t) => {
  const file = tempLog(t);
  const log = new LogFile(file);
  const start = Date.now();
  const written = new Map<string, number>();
  for (let day = 0; day <= 400; day++) {
    const now = start + day * DAY_MS;
    fs.appendFileSync(file, `dia ${day}\n`);
    fs.utimesSync(file, now / 1000, now / 1000);
    written.set(`dia ${day}`, day);
    log.expire(now);
    const kept = fs.readdirSync(path.dirname(file)).flatMap((name) => fs.readFileSync(path.join(path.dirname(file), name), "utf8").split("\n").filter(Boolean)).map((line) => written.get(line)!);
    const oldest = Math.min(...kept);
    assert.equal(kept.length, day - oldest + 1, `sem buracos no dia ${day}`);
    assert.ok(day < 90 ? oldest === 0 : day - oldest >= 90 && day - oldest <= 123, `dia ${day}: a linha mais antiga tem ${day - oldest} dias`);
  }
});

test("limpeza: alcança apps parados, cópias soltas e os logs do PMX, e só mexe em logs", (t) => {
  const dir = path.dirname(tempLog(t));
  const folder = path.join(dir, "logs");
  const old = Date.now() / 1000 - 100 * 24 * 60 * 60;
  const write = (name: string, at?: number) => {
    const file = path.join(dir, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, "linha\n");
    if (at) fs.utimesSync(file, at, at);
    return file;
  };
  const stopped = write("logs/loja/api-out.log", old);
  const loose = write("logs/removido/web-error.log.2", old);
  const recent = write("logs/loja/web-out.log");
  const other = write("logs/loja/notas.txt", old);
  const daemon = write("daemon.log.1", old);
  new LogCleaner({ folder, own: [path.join(dir, "daemon.log")] }).run();
  assert.equal(fs.statSync(stopped).size, 0);
  assert.ok(!fs.existsSync(loose) && !fs.existsSync(daemon));
  assert.equal(fs.readFileSync(recent, "utf8"), "linha\n");
  assert.equal(fs.readFileSync(other, "utf8"), "linha\n");
  new LogCleaner({ folder: path.join(dir, "nao-existe"), own: [] }).run();
});

test("limpeza: cada app guarda o que escolheu, e diminuir apaga as cópias que sobram", (t) => {
  const folder = path.dirname(tempLog(t));
  const write = (name: string, size = 10) => {
    fs.mkdirSync(path.join(folder, "loja"), { recursive: true });
    fs.writeFileSync(path.join(folder, "loja", name), "x".repeat(size));
  };
  for (const app of ["api", "web"]) {
    write(`${app}-out.log`, 100);
    for (let i = 1; i <= 5; i++) write(`${app}-out.log.${i}`);
  }
  const asked: string[] = [];
  new LogCleaner({ folder, own: [], limitsOf: (key) => { asked.push(key); return key === "loja/api" ? { maxBytes: 50, backups: 2, days: 7 } : {}; } }).run();
  assert.deepEqual(asked.sort(), ["loja/api", "loja/web"]);
  const left = (app: string) => fs.readdirSync(path.join(folder, "loja")).filter((name) => name.startsWith(app)).sort();
  assert.deepEqual(left("api"), ["api-out.log", "api-out.log.1", "api-out.log.2"]);
  assert.equal(fs.statSync(path.join(folder, "loja", "api-out.log.1")).size, 100, "passou do limite dele e foi rotacionado");
  assert.equal(left("web").length, 6);
});

test("as linhas antigas ganham o horário em que foram escritas", (t) => {
  const file = tempLog(t);
  const clock = new LogClock();
  const times = () => {
    const reader = new LogReader(file);
    const lines = reader.tail(10);
    return clock.timesOf(file, lines, reader.end, 900);
  };
  fs.writeFileSync(file, "antes\n");
  clock.look([file], 100);
  fs.appendFileSync(file, "não sei\ndois\n");
  clock.look([file], 200);
  clock.look([file], 300);
  fs.appendFileSync(file, "três\npela met");
  clock.look([file], 400);
  assert.deepEqual(times(), [undefined, 200, 200, 400]);
  fs.appendFileSync(file, "ade\n"); // Ainda não vista: acabou de chegar.
  assert.deepEqual(times(), [undefined, 200, 200, 400, 900]);

  assert.equal(new LogFile(file, { maxBytes: 1 }).rotateIfNeeded(), true);
  fs.appendFileSync(file, "nova\n");
  clock.look([file], 500);
  assert.deepEqual(times(), [undefined, undefined, undefined, undefined, undefined, 500]);
});
