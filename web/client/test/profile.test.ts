import assert from "node:assert/strict";
import { test } from "node:test";
import { summarizeCpu, summarizeMemory } from "../src/lib/profile.ts";

const frame = (functionName: string, url = "", lineNumber = 0) => ({ functionName, url, lineNumber });

test("perfil de CPU: soma o tempo de cada função e separa o tempo parado", () => {
  const result = summarizeCpu({
    nodes: [
      { id: 1, callFrame: frame("(idle)") },
      { id: 2, callFrame: frame("frete", "file:///C:/loja%20nova/api.js", 9) },
      { id: 3, callFrame: frame("frete", "file:///C:/loja%20nova/api.js", 9) },
      { id: 4, callFrame: frame("(garbage collector)") },
      { id: 5, callFrame: frame("nunca", "file:///C:/x.js") },
    ],
    samples: [1, 2, 3, 4, 1],
    // O V8 às vezes manda um intervalo negativo.
    timeDeltas: [500, 200, 100, 50, -20],
  });
  assert.deepEqual(result, {
    idle: 500, total: 350,
    rows: [{ name: "frete", place: "C:/loja nova/api.js:10", value: 300 }, { name: "Limpeza de memória", place: "", value: 50 }],
  });
});

test("perfil de memória: percorre a árvore inteira", () => {
  const result = summarizeMemory({
    head: { callFrame: frame("(root)"), selfSize: 0, children: [
      { callFrame: frame("ler", "node:fs", 4), selfSize: 10, children: [{ callFrame: frame("", "file:///C:/a.js", 1), selfSize: 90, children: [] }] },
    ] },
  });
  assert.deepEqual(result.rows, [{ name: "(sem nome)", place: "C:/a.js:2", value: 90 }, { name: "ler", place: "node:fs:5", value: 10 }]);
  assert.equal(result.total, 100);
});

test("perfil: um caminho com % solto não derruba a leitura", () => {
  const result = summarizeMemory({ head: { callFrame: frame("a", "webpack://x/100%.js"), selfSize: 1, children: [] } });
  assert.equal(result.rows[0]!.place, "webpack://x/100%.js:1");
});
