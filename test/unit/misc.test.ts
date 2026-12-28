import assert from "node:assert/strict";
import path from "node:path";
import { test } from "node:test";
import { parseStartArgs } from "../../src/cli/commands/StartCommand.ts";
import { RestartPolicy } from "../../src/daemon/RestartPolicy.ts";
import { PortScanner } from "../../src/system/PortScanner.ts";

test("netstat: independe do idioma e junta IPv4 com IPv6", () => {
  const output = `
  TCP    0.0.0.0:3000      0.0.0.0:0          OUVINDO        10
  TCP    [::]:3000         [::]:0             LISTENING      10
  TCP    127.0.0.1:5000    127.0.0.1:6000     ESTABLISHED    11
  UDP    0.0.0.0:53        *:*                               12`;
  assert.deepEqual([...PortScanner.parse(output)], [[10, [3000]]]);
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
