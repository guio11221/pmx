import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { readDisks } from "../../src/agent/DiskReader.ts";
import { parseStartArgs } from "../../src/cli/commands/StartCommand.ts";
import { RestartPolicy } from "../../src/daemon/RestartPolicy.ts";
import { parseSockets } from "../../src/system/LinuxPortScanner.ts";
import { parentOf, parseStat, type ProcessStat } from "../../src/system/LinuxProcessReader.ts";
import { WindowsPortScanner } from "../../src/system/WindowsPortScanner.ts";

test("netstat: independe do idioma e junta IPv4 com IPv6", () => {
  const output = `
  TCP    0.0.0.0:3000      0.0.0.0:0          OUVINDO        10
  TCP    [::]:3000         [::]:0             LISTENING      10
  TCP    127.0.0.1:5000    127.0.0.1:6000     ESTABLISHED    11
  UDP    0.0.0.0:53        *:*                               12`;
  assert.deepEqual([...WindowsPortScanner.parse(output)], [[10, [3000]]]);
});

test("/proc: lê as portas em escuta e um processo com parênteses no nome", () => {
  const tcp = `  sl  local_address rem_address   st tx_queue rx_queue tr tm->when retrnsmt   uid  timeout inode
   0: 0100007F:0BB8 00000000:0000 0A 00000000:00000000 00:00000000 00000000  1000        0 4242 1 0 100 0 0 10 0
   1: 0100007F:0BB8 0100007F:A000 01 00000000:00000000 00:00000000 00000000  1000        0 4243 1 0 20 4 30 10 -1`;
  assert.deepEqual([...parseSockets(tcp)], [["4242", 3000]]);
  const stat = parseStat("77 (meu (app) x) S 70 70 60 0 -1 4194304 1 2 3 4 150 50 0 0 20 0 11 0 9000 99 256 18446744073709551615");
  assert.deepEqual(stat, { name: "meu (app) x", state: "S", parentPid: 70, session: 60, cpuTicks: 200, startTicks: 9000, memoryPages: 256 });
  assert.equal(parseStat("5 (node-MainThread) S 1 5 5 0 -1 0 0 0 0 0 0 0 0 0 20 0 1 0 1 1 1").name, "node");
});

test("Linux: um órfão continua sendo do app que abriu a sessão", () => {
  const stat = (parentPid: number, session: number) => ({ parentPid, session }) as ProcessStat;
  const stats = new Map([[1, stat(0, 1)], [100, stat(1, 100)], [102, stat(101, 100)], [103, stat(102, 100)], [200, stat(100, 200)]]);
  const parent = (pid: number) => parentOf(pid, stats.get(pid)!, stats);
  assert.equal(parent(102), 100, "o pai, 101, já morreu");
  assert.equal(parent(103), 102);
  assert.equal(parent(100), 1, "quem abriu a sessão tem o pai de verdade");
  assert.equal(parent(200), 100, "e um filho que abriu outra também");
});

test("reinício: a espera dobra, desiste no limite e perdoa após ficar estável", () => {
  const policy = new RestartPolicy();
  const delays = [1, 2, 3, 4, 5, 6].map(() => policy.nextDelay(100));
  assert.deepEqual(delays, [1000, 2000, 4000, 8000, 16000, undefined]);
  assert.equal(policy.nextDelay(60_000), 1000);
});

test("start: distingue app novo de alvo cadastrado", () => {
  const parse = (...args: string[]) => parseStartArgs(args, path.resolve("test"));
  assert.deepEqual(parse(), { targets: [] });
  assert.deepEqual(parse("0", "api"), { targets: ["0", "api"] });
  assert.deepEqual(parse("--all"), { targets: ["all"] });
  assert.deepEqual(parse("npm run dev"), { newApp: { name: "test", project: undefined, app: { command: "npm run dev" } } });
  // Forma do pm2; o PowerShell pode consumir o "--", e o resultado precisa ser o mesmo.
  const expected = { newApp: { name: "web", project: undefined, app: { command: "npm run dev", port: 3000 } } };
  assert.deepEqual(parse("npm", "--name", "web", "--port", "3000", "--", "run", "dev"), expected);
  assert.deepEqual(parse("npm", "--name", "web", "--port", "3000", "run", "dev"), expected);
  assert.throws(() => parse("--name", "web"), /Falta o comando/);
});

test("discos: um item por disco, e uma pasta que não existe não atrapalha as outras", async () => {
  const disks = await readDisks([os.tmpdir(), path.join(os.tmpdir(), "."), path.join(os.tmpdir(), "não-existe")]);
  assert.equal(disks.length, 1);
  assert.ok(path.isAbsolute(disks[0]!.name));
  assert.ok(disks[0]!.usedBytes > 0 && disks[0]!.usedBytes <= disks[0]!.totalBytes);
});
