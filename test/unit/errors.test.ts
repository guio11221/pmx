import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { ErrorFinder } from "../../src/agent/ErrorFinder.ts";

function find(text: string) {
  const finder = new ErrorFinder();
  return [...finder.push(text.split("\n")), ...finder.flush()];
}

describe("erros nos logs", () => {
  test("Node: mensagem, lugar no código do app e linhas anteriores", () => {
    const [error, ...rest] = find(`recebendo pedido 7
file:///C:/loja/api.js:12
    throw new TypeError("sem preço");
    ^

TypeError: sem preço
    at Object.get (node:internal/x:1:2)
    at lib (C:\\loja\\node_modules\\lib\\index.js:3:4)
    at total (file:///C:/loja/api.js:12:9) {
  code: 'X'
}

Node.js v24.0.0`);
    assert.equal(rest.length, 0);
    assert.equal(error!.title, "TypeError: sem preço");
    assert.equal(error!.source, "C:/loja/api.js:12");
    assert.ok(error!.before.includes("recebendo pedido 7"));
    assert.match(error!.stack, /^TypeError: sem preço\n[\s\S]*code: 'X'\n}$/);
  });

  test("com um texto antes, com mensagem de várias linhas e em sequência", () => {
    const errors = find(`[10:00] Falha ao salvar: Error: banco fora
    at a (C:\\x\\a.js:1:1)
PrismaClientKnownRequestError: 
Invalid invocation

Unique constraint
    at async b (C:\\x\\b.js:2:2)
tudo certo de novo`);
    assert.deepEqual(errors.map((e) => [e.title, e.source]), [["Error: banco fora", "C:\\x\\a.js:1"], ["PrismaClientKnownRequestError:", "C:\\x\\b.js:2"]]);
  });

  test("Python e .NET", () => {
    const [python] = find(`Traceback (most recent call last):
  File "C:\\x\\main.py", line 3, in <module>
    run()
  File "C:\\x\\job.py", line 9, in run
    raise ValueError("ruim")
ValueError: ruim
fim`);
    assert.deepEqual([python!.title, python!.source], ["ValueError: ruim", "C:\\x\\job.py:9"]);
    const [dotnet] = find(`Unhandled exception. System.InvalidOperationException: nada
   at Loja.Program.Main() in C:\\x\\Program.cs:line 5`);
    assert.deepEqual([dotnet!.title, dotnet!.source], ["System.InvalidOperationException: nada", "C:\\x\\Program.cs:5"]);
  });

  test("uma pilha pode chegar em pedaços, e linhas comuns não são erros", () => {
    const finder = new ErrorFinder();
    assert.deepEqual(finder.push(["Error: a", "    at x (C:\\a.js:1:1)"]), []);
    assert.deepEqual(finder.push(["    at y (C:\\b.js:2:2)"]), []);
    const [error] = finder.push(["ok"]);
    assert.match(error!.stack, /b\.js/);
    assert.deepEqual(find("0 errors\nError count: 0\n  indentado\nError: sem pilha"), []);
  });
});
