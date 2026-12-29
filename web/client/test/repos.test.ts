import assert from "node:assert/strict";
import { test } from "node:test";
import type { LinkRepo } from "@pmx/link.ts";
import type { MachineInfo, ReleaseInfo } from "@web/api.ts";
import "./aliases.ts";

const { defaultOptions, canUndo, describeRepo, needsSync, noticeId, releaseOf, siteOf, stateOf } = await import("../src/lib/repos.ts");
const repo = (more: Partial<LinkRepo> = {}): LinkRepo => ({ root: "/loja", apps: ["loja/api"], branch: "master", url: "https://github.com/ana/loja", ahead: 0, behind: 0, changed: 0, incoming: [], outgoing: [], checkedAt: 1, user: "ana", savedAnswers: false, unfinished: false, ...more });

test("sincronização: diz primeiro o que mais importa", () => {
  const cases: Array<[Partial<LinkRepo>, string, boolean]> = [
    [{}, "synced", false], [{ checkedAt: undefined }, "checking", false], [{ behind: 2 }, "behind", true], [{ ahead: 1 }, "ahead", true], [{ ahead: 1, behind: 2 }, "diverged", true], [{ unfinished: true }, "unfinished", true],
    [{ problem: { kind: "auth", text: "" } }, "login", false], [{ behind: 2, problem: { kind: "auth", text: "" } }, "behind", true], [{ problem: { kind: "network", text: "sem rede" } }, "synced", false], [{ problem: { kind: "other", text: "x" } }, "blocked", true],
    [{ behind: 2, sync: { startedAt: 1, fetchOnly: false, steps: [] } }, "syncing", true],
  ];
  for (const [more, state, needs] of cases) assert.deepEqual([stateOf(repo(more)), needsSync({ machine: { releases: [] } as unknown as MachineInfo, repo: repo(more) })], [state, needs]);
  assert.equal(describeRepo(repo({ behind: 1 })), "1 commit novo no GitHub");
  assert.match(describeRepo(repo({ problem: { kind: "auth", text: "" } })), /sem acesso ao GitHub/);
  assert.equal(siteOf(repo({ url: "C:\\repos\\loja.git" })), "repositório");
});

test("atualização: avisa se piorou, e não insiste no que a pessoa tirou", () => {
  const release = { from: { id: "a1", title: "", author: "", at: 1 }, to: { id: "b2", title: "", author: "", at: 2 }, at: 5, done: true, held: false };
  const placed = (status: string, more: Partial<LinkRepo> = {}) => ({ machine: { releases: [{ root: "/loja", at: 5, status, to: release.to, reasons: ["loja/api caiu 1 vez"] }] } as unknown as MachineInfo, repo: repo({ release, ...more }) });
  const say = (p: ReturnType<typeof placed>) => { const found: ReleaseInfo | undefined = releaseOf(p); return [stateOf(p.repo, found), needsSync(p), canUndo(p.repo)]; };
  assert.deepEqual(say(placed("watching")), ["watching", false, true]);
  assert.deepEqual(say(placed("good")), ["synced", false, true]);
  assert.deepEqual(say(placed("bad", { behind: 1 })), ["worse", true, true]);
  assert.match(describeRepo(repo({ release }), placed("bad").machine.releases[0]), /Piorou .*caiu 1 vez/);
  const undone = { ...release, undoneAt: 9 };
  assert.deepEqual(say(placed("bad", { behind: 1, release: { ...undone, held: true } })), ["held", false, false]);
  assert.deepEqual(say(placed("bad", { behind: 2, release: undone })), ["behind", true, false]);
  assert.deepEqual(say(placed("bad", { behind: 1, unfinished: true, release: { ...undone, done: false } })), ["unfinished", true, true]);
});

test("sincronização: um aviso fechado só volta se algo mudar", () => {
  const id = (more: Partial<LinkRepo>) => noticeId({ machine: { id: "a", releases: [] } as unknown as MachineInfo, repo: repo(more) });
  const commit = (name: string) => ({ id: name, title: "", author: "", at: 1 });
  assert.equal(id({ behind: 1, incoming: [commit("a1")], checkedAt: 1 }), id({ behind: 1, incoming: [commit("a1")], checkedAt: 99 }));
  assert.notEqual(id({ behind: 1, incoming: [commit("a1")] }), id({ behind: 2, incoming: [commit("b2"), commit("a1")] }));
  assert.notEqual(id({ problem: { kind: "other", text: "x" } }), id({ problem: { kind: "other", text: "y" } }));
});

test("sincronização: não compila um app em desenvolvimento, nem envia sem ser o caso", () => {
  const machine = (command: string) => ({ apps: [{ key: "loja/api", command }] }) as unknown as MachineInfo;
  assert.equal(defaultOptions({ machine: machine("npm run dev"), repo: repo() }).build, false);
  assert.equal(defaultOptions({ machine: machine("npm start"), repo: repo() }).build, true);
  assert.equal(defaultOptions({ machine: machine("npm start"), repo: repo({ ahead: 1 }) }).push, true);
  assert.equal(defaultOptions({ machine: machine("npm start"), repo: repo({ ahead: 1, behind: 1 }) }).push, false);
});
