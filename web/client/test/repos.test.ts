import assert from "node:assert/strict";
import { test } from "node:test";
import type { LinkRepo } from "@pmx/link.ts";
import type { MachineInfo } from "@web/api.ts";
import "./aliases.ts";

const { defaultOptions, describeRepo, needsSync, siteOf, stateOf } = await import("../src/lib/repos.ts");
const repo = (more: Partial<LinkRepo> = {}): LinkRepo => ({ root: "/loja", apps: ["loja/api"], branch: "master", url: "https://github.com/ana/loja", ahead: 0, behind: 0, changed: 0, incoming: [], outgoing: [], checkedAt: 1, user: "ana", savedAnswers: false, unfinished: false, ...more });

test("sincronização: diz primeiro o que mais importa", () => {
  const cases: Array<[Partial<LinkRepo>, string, boolean]> = [
    [{}, "synced", false], [{ checkedAt: undefined }, "checking", false], [{ behind: 2 }, "behind", true], [{ ahead: 1 }, "ahead", true], [{ ahead: 1, behind: 2 }, "diverged", true], [{ unfinished: true }, "unfinished", true],
    [{ behind: 2, problem: { kind: "auth", text: "" } }, "login", true], [{ problem: { kind: "network", text: "sem rede" } }, "synced", false], [{ problem: { kind: "other", text: "x" } }, "blocked", true],
    [{ behind: 2, sync: { startedAt: 1, fetchOnly: false, steps: [] } }, "syncing", true],
  ];
  for (const [more, state, needs] of cases) assert.deepEqual([stateOf(repo(more)), needsSync(repo(more))], [state, needs]);
  assert.equal(describeRepo(repo({ behind: 1 })), "1 commit novo no GitHub");
  assert.equal(siteOf(repo({ url: "C:\\repos\\loja.git" })), "repositório");
});

test("sincronização: não compila um app em desenvolvimento, nem envia sem ser o caso", () => {
  const machine = (command: string) => ({ apps: [{ key: "loja/api", command }] }) as unknown as MachineInfo;
  assert.equal(defaultOptions({ machine: machine("npm run dev"), repo: repo() }).build, false);
  assert.equal(defaultOptions({ machine: machine("npm start"), repo: repo() }).build, true);
  assert.equal(defaultOptions({ machine: machine("npm start"), repo: repo({ ahead: 1 }) }).push, true);
  assert.equal(defaultOptions({ machine: machine("npm start"), repo: repo({ ahead: 1, behind: 1 }) }).push, false);
});
