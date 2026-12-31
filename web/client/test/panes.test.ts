import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { arrange, even, idsIn, layoutFrom, neighbor, replace, stacked, without, withShare, type Layout } from "../src/lib/panes.ts";

/** "a" à esquerda. À direita, "b" em cima de "c". */
const LAYOUT: Layout = { way: "row", share: 0.6, first: "a", second: { way: "column", share: 0.5, first: "b", second: "c" } };

describe("divisões do terminal", () => {
  test("cada um tem o seu lugar, e cada borda sabe o que divide", () => {
    const { boxes, edges } = arrange(LAYOUT);
    assert.deepEqual(boxes.get("a"), { left: 0, top: 0, width: 0.6, height: 1 });
    assert.deepEqual(boxes.get("c"), { left: 0.6, top: 0.5, width: 0.4, height: 0.5 });
    assert.deepEqual(edges.map(({ path, way }) => [path, way]), [["", "row"], ["2", "column"]]);
    assert.deepEqual(stacked(LAYOUT).get("b"), { left: 0, top: 1 / 3, width: 1, height: 1 / 3 });
  });

  test("divide, tira e troca sem mexer nos outros", () => {
    assert.deepEqual(idsIn(replace(LAYOUT, "b", { way: "row", share: 0.5, first: "b", second: "d" })), ["a", "b", "d", "c"]);
    assert.deepEqual(without(LAYOUT, "b"), { way: "row", share: 0.6, first: "a", second: "c" });
    assert.equal(without("a", "a"), undefined);
  });

  test("a borda arrastada para antes de um lado sumir", () => {
    const { boxes } = arrange(withShare(LAYOUT, "2", 0.99));
    assert.ok(Math.abs(boxes.get("c")!.height - 0.1) < 1e-9);
    assert.equal(boxes.get("a")!.width, 0.6);
  });

  test("iguala os que estão na mesma direção", () => {
    const three: Layout = { way: "row", share: 0.5, first: "a", second: { way: "row", share: 0.8, first: "b", second: "c" } };
    for (const { width } of arrange(even(three)).boxes.values()) assert.ok(Math.abs(width - 1 / 3) < 1e-9);
    assert.equal(arrange(even(LAYOUT)).boxes.get("a")!.width, 0.5);
  });

  test("as setas vão ao que está daquele lado", () => {
    assert.equal(neighbor(LAYOUT, "a", "right"), "b");
    assert.equal(neighbor(LAYOUT, "c", "left"), "a");
    assert.equal(neighbor(LAYOUT, "b", "down"), "c");
    assert.equal(neighbor(LAYOUT, "a", "left"), undefined);
    assert.equal(neighbor(LAYOUT, "a", "down"), undefined);
  });

  test("o que foi guardado só vale para os que ainda existem", () => {
    assert.deepEqual(layoutFrom(LAYOUT, ["a", "b", "c"]), LAYOUT);
    assert.deepEqual(layoutFrom(LAYOUT, ["a", "c"]), { way: "row", share: 0.6, first: "a", second: "c" });
    assert.deepEqual(layoutFrom({ way: "x", share: 7, first: "a", second: "a" }, ["a", "b"]), { way: "row", share: 0.5, first: "a", second: "b" });
    assert.equal(layoutFrom(null, []), undefined);
  });
});
