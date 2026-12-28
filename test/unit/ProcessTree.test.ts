import assert from "node:assert/strict";
import { test } from "node:test";
import { ProcessTree } from "../../src/system/ProcessTree.ts";
import type { ProcessInfo, ProcessSnapshot } from "../../src/system/types.ts";

const proc = (pid: number, parentPid: number, createdAt: number, cpuMs = 0): ProcessInfo =>
  ({ pid, parentPid, createdAt, cpuMs, memoryBytes: 10, name: "x" });
const snapshot = (at: number, ...processes: ProcessInfo[]): ProcessSnapshot =>
  ({ requestedAt: at, receivedAt: at, processes });
const pids = (tree: ProcessTree) => tree.pids.sort((a, b) => a - b);

test("acha filhos e netos e ignora processos alheios", () => {
  const tree = ProcessTree.startingAt(1, 100);
  tree.update(snapshot(1000, proc(1, 0, 105), proc(2, 1, 110), proc(3, 2, 120), proc(9, 0, 50)));
  assert.deepEqual(pids(tree), [1, 2, 3]);
  assert.equal(tree.memoryBytes, 30);
});

test("mantém os filhos de um pai que morreu", () => {
  const tree = new ProcessTree([{ pid: 1, createdAt: 100 }]);
  tree.update(snapshot(1000, proc(2, 1, 110)));
  assert.deepEqual(tree.toJSON(), [{ pid: 2, createdAt: 110 }]);
});

test("não adota o novo dono de um PID reaproveitado nem os filhos dele", () => {
  const tree = new ProcessTree([{ pid: 1, createdAt: 100 }]);
  tree.update(snapshot(9000, proc(1, 0, 5000), proc(7, 1, 5100)));
  assert.ok(tree.isEmpty);
});

test("ignora filho criado depois da morte do pai", () => {
  const tree = new ProcessTree([{ pid: 1, createdAt: 100 }]);
  const later = snapshot(9000, proc(7, 1, 300));
  tree.expireMissing(later, 200);
  tree.update(later);
  assert.ok(tree.isEmpty);
});

test("ignora filho mais velho que o pai", () => {
  const tree = new ProcessTree([{ pid: 1, createdAt: 1000 }]);
  tree.update(snapshot(9000, proc(1, 0, 1000), proc(2, 1, 500)));
  assert.deepEqual(pids(tree), [1]);
});

test("leitura anterior ao início não descarta o processo", () => {
  const tree = ProcessTree.startingAt(1, 2000);
  tree.update(snapshot(1000));
  assert.equal(tree.isEmpty, false);
});

test("mede CPU entre leituras", () => {
  const tree = new ProcessTree([{ pid: 1, createdAt: 100 }]);
  tree.update(snapshot(1000, proc(1, 0, 100, 50)));
  assert.equal(tree.cpuPercent, 0);
  tree.update(snapshot(2000, proc(1, 0, 100, 550)));
  assert.ok(tree.cpuPercent > 0 && tree.cpuPercent <= 50);
});
