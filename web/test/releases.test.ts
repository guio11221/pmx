import assert from "node:assert/strict";
import { after, before, beforeEach, describe, test } from "node:test";
import type { LinkIssue, LinkRepo } from "../../src/shared/link.ts";
import type { EventType } from "../../src/shared/protocol.ts";
import { IssueStore } from "../server/live/IssueStore.ts";
import { Recorder } from "../server/live/Recorder.ts";
import { ReleaseWatcher } from "../server/live/ReleaseWatcher.ts";
import { RELEASE_WATCH_MS } from "../shared/api.ts";
import { skip, TestPanel } from "./TestPanel.ts";

const HOUR = 60 * 60_000;
const KEY = "loja/api";

describe("acompanhamento de uma atualização", { skip }, () => {
  const panel = new TestPanel();
  const at = Date.now() - 2 * HOUR;
  const end = at + RELEASE_WATCH_MS + 1000;
  let recorder: Recorder;
  let issues: IssueStore;
  let watcher: ReleaseWatcher;
  let userId = "";
  let machineId = "";
  const repo = (time = at): LinkRepo => ({
    root: "/loja", apps: [KEY], branch: "master", url: "", ahead: 0, behind: 0, changed: 0, incoming: [], outgoing: [], user: "ana", savedAnswers: false, unfinished: false,
    release: { from: { id: "a1", title: "boa", author: "Ana", at: 1 }, to: { id: "b2", title: "nova", author: "Ana", at: 2 }, at: time, done: true, held: false },
  });
  const errors = (count: number): LinkIssue[] => [{ app: KEY, count, title: "Falhou", stack: "", before: [] }];
  const fall = (type: EventType, times: number[]) => recorder.addEvents(machineId, times.map((time) => ({ app: KEY, type, at: time })));
  const check = (now: number, found: LinkIssue[] = []) => watcher.check(machineId, [repo()], [], found, now);
  const status = () => watcher.current(machineId)[0]!.status;

  before(async () => {
    await panel.open();
    await panel.signUp();
    userId = (await panel.db.user.findFirstOrThrow()).id;
    recorder = new Recorder(panel.db, assert.ifError);
    issues = new IssueStore(panel.db, recorder);
  });
  after(async () => {
    await recorder?.close();
    await panel.close();
  });
  beforeEach(async () => {
    machineId = (await panel.db.machine.create({ data: { userId, name: "Servidor", tokenHash: crypto.randomUUID() } })).id;
    watcher = new ReleaseWatcher(panel.db);
  });

  test("sem nada de errado até o fim do período, deu certo", async () => {
    assert.equal((await check(at + 1000)).changed, true);
    assert.equal(status(), "watching");
    await fall("crashed", [end + 5000]);
    await check(end + 10_000);
    assert.equal(status(), "good", "uma queda bem depois não é da atualização");
  });

  test("uma queda em um app que não caía é piora, e o aviso sai uma vez só", async () => {
    await fall("crashed", [at + 5000]);
    const { worse } = await check(at + 10_000);
    assert.deepEqual(worse.map((r) => r.reasons), [["loja/api caiu 1 vez"]]);
    await fall("gave-up", [at + 40_000]);
    const next = await check(at + 50_000);
    assert.deepEqual([next.changed, next.worse, watcher.current(machineId)[0]!.reasons], [true, [], ["loja/api caiu demais e ficou parado"]]);
  });

  test("um app que já caía e já errava nesse ritmo não piorou", async () => {
    await fall("crashed", Array.from({ length: 200 }, (_, i) => at - 60_000 * (i + 1)));
    await issues.addErrors(machineId, errors(1440), at - 3 * HOUR);
    await fall("crashed", [at + 1000, at + 2000]);
    await check(at + 5000, errors(12));
    await check(end);
    assert.equal(status(), "good");
  });

  test("muitos erros a mais são piora, contados mesmo se o painel reiniciar no meio", async () => {
    await check(at + 1000, errors(3));
    assert.equal(status(), "watching", "poucos erros não bastam");
    watcher = new ReleaseWatcher(panel.db);
    assert.match((await check(at + 20_000, errors(4))).worse[0]!.reasons[0]!, /^7 erros nos logs, quando o normal nesse tempo seriam 0$/);
    const { id } = watcher.current(machineId)[0]!;
    assert.equal(await watcher.dismiss({ accountId: crypto.randomUUID(), owner: true, grants: [] }, id), false, "só quem é dono dispensa");
    assert.equal(await watcher.dismiss({ accountId: userId, owner: true, grants: [] }, id), true);
    await check(at + 60_000, errors(50));
    assert.equal(status(), "dismissed");
  });

  test("uma atualização nova toma o lugar da anterior", async () => {
    await check(at + 1000);
    await watcher.check(machineId, [repo(at + 60_000)], [], [], at + 61_000);
    assert.deepEqual(watcher.current(machineId).map((r) => [r.at, r.status]), [[at + 60_000, "watching"]]);
    assert.equal(await panel.db.release.count({ where: { machineId, status: "dismissed" } }), 1);
  });
});
