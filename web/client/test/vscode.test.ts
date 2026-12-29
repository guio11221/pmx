import assert from "node:assert/strict";
import { test } from "node:test";
import "./aliases.ts";

const { editorCommand, editorLink, guessSsh, LOCAL, parseSsh, seemsLocal } = await import("../src/lib/vscode.ts");
const hex = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("hex");

test("VS Code: lê o endereço SSH e recusa o que poderia virar outra coisa", () => {
  assert.deepEqual(parseSsh(" root@192.168.0.5:2222 "), { host: "192.168.0.5", user: "root", port: 2222 });
  assert.deepEqual(parseSsh("loja"), { host: "loja" });
  for (const bad of ["", "root@", "-oProxyCommand=x", "root@-x", "a b", "root@host:0", "root@host:70000", "host/pasta", "host?x=1", 'host"', "a@b@c"]) assert.equal(parseSsh(bad), undefined, bad);
});

test("VS Code: o link abre a pasta, e com a linha abre o arquivo", () => {
  assert.equal(editorLink("vscode", "loja", "/srv/minha loja"), "vscode://vscode-remote/ssh-remote+loja/srv/minha%20loja");
  assert.equal(editorLink("cursor", "root@10.0.0.1", "/srv/a#b.ts", 12), `cursor://vscode-remote/ssh-remote+${hex({ hostName: "10.0.0.1", user: "root" })}/srv/a%23b.ts:12`);
  assert.equal(editorLink("vscode", "Loja:22", "C:\\apps\\loja"), `vscode://vscode-remote/ssh-remote+${hex({ hostName: "Loja", port: 22 })}/C:/apps/loja`);
  assert.equal(editorLink("vscode", LOCAL, "C:\\apps\\loja\\a.ts", 3), "vscode://file/C:/apps/loja/a.ts:3");
  assert.equal(editorLink("vscode", "a b", "/srv"), undefined);
});

test("VS Code: o comando abre a mesma pasta, sem nada que o terminal interprete", () => {
  assert.equal(editorCommand("vscode", "loja", "/srv/loja"), 'code --folder-uri "vscode-remote://ssh-remote+loja/srv/loja"');
  assert.equal(editorCommand("vscode", LOCAL, "/srv/loja"), 'code --folder-uri "file:///srv/loja"');
  assert.doesNotMatch(editorCommand("vscode", "loja", '/srv/$(x)`"%PATH%')!.slice(19, -1), /[$`"]/);
});

test("VS Code: o palpite do endereço", () => {
  assert.equal(guessSsh("root", "srv", "192.168.0.5", 1), "root@192.168.0.5");
  assert.equal(guessSsh("root", "srv", "192.168.0.5", 2), "root@srv");
  assert.equal(guessSsh("PC\\ana", "PC", "localhost", 1), "ana@PC");
  assert.equal(guessSsh("root", undefined, "localhost", 1), "");
});

test("VS Code: reconhece o projeto que está no próprio computador", () => {
  assert.equal(seemsLocal("D:\\apps\\loja", true, "192.168.0.5", 3), true);
  assert.equal(seemsLocal("/srv/loja", true, "192.168.0.5", 1), false);
  assert.equal(seemsLocal("D:\\apps\\loja", false, "localhost", 1), false);
  assert.equal(seemsLocal("/home/ana/loja", false, "localhost", 1), true);
  assert.equal(seemsLocal("/srv/loja", false, "192.168.0.5", 1), false);
});
