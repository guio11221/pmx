import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test, type TestContext } from "node:test";
import { crc32, deflateRawSync } from "node:zlib";
import { chooseLanguage, registerLanguage } from "../extension/src/language.ts";
import { unzip } from "../unzip.ts";

function temp(t: TestContext): string {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "pmx-ide-"));
  t.after(() => fs.rmSync(folder, { recursive: true, force: true }));
  return folder;
}

/** Um zip com os arquivos dados, comprimidos. */
function zipOf(files: Record<string, string>): Buffer {
  const [bodies, entries]: [Buffer[], Buffer[]] = [[], []];
  let at = 0;
  for (const [name, text] of Object.entries(files)) {
    const [title, data] = [Buffer.from(name), deflateRawSync(text)];
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(title.length, 26);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE(8, 10);
    entry.writeUInt32LE(crc32(text), 16);
    entry.writeUInt32LE(data.length, 20);
    entry.writeUInt16LE(title.length, 28);
    entry.writeUInt32LE(at, 42);
    entries.push(entry, title);
    bodies.push(local, title, data);
    at += 30 + title.length + data.length;
  }
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(at, 16);
  return Buffer.concat([...bodies, ...entries, end]);
}

test("zip: extrai só a pasta pedida, e recusa um caminho que sai dela", (t) => {
  const target = path.join(temp(t), "saida");
  unzip(zipOf({ "extension/a/b.txt": "olá", "outra.txt": "não" }), "extension", target);
  assert.deepEqual(fs.readdirSync(target, { recursive: true }).map(String).sort(), ["a", path.join("a", "b.txt")]);
  assert.equal(fs.readFileSync(path.join(target, "a", "b.txt"), "utf8"), "olá");
  assert.throws(() => unzip(zipOf({ "extension/../../fora.txt": "x" }), "extension", target), /inválido/);
  assert.throws(() => unzip(Buffer.from("nada"), "extension", target), /não é um zip/);
});

test("língua: começa em português, e fica a que a pessoa escolher", (t) => {
  const file = path.join(temp(t), "pasta", "argv.json");
  chooseLanguage(file);
  assert.deepEqual(JSON.parse(fs.readFileSync(file, "utf8")), { locale: "pt-br" });
  fs.writeFileSync(file, '// { comentário }\n{\n\t// outro\n\t"enable-crash-reporter": false\n}\n');
  chooseLanguage(file);
  assert.equal(fs.readFileSync(file, "utf8"), '// { comentário }\n{\n\t"locale": "pt-br",\n\t// outro\n\t"enable-crash-reporter": false\n}\n');
  fs.writeFileSync(file, '{\n\t"locale": "en"\n}\n');
  chooseLanguage(file);
  assert.equal(fs.readFileSync(file, "utf8"), '{\n\t"locale": "en"\n}\n');
});

test("língua: a tradução entra na lista sem tirar as outras", (t) => {
  const folder = temp(t);
  const pack = path.join(folder, "extensions", "pmx-language-pt-br");
  fs.mkdirSync(pack, { recursive: true });
  fs.writeFileSync(path.join(pack, "package.json"), JSON.stringify({ version: "1.0.0", contributes: { localizations: [{ translations: [{ id: "vscode", path: "./main.json" }] }] } }));
  const list = path.join(folder, "languagepacks.json");
  fs.writeFileSync(list, JSON.stringify({ fr: { hash: "x" } }));
  registerLanguage(folder, folder);
  const known = JSON.parse(fs.readFileSync(list, "utf8")) as Record<string, { translations: Record<string, string> }>;
  assert.deepEqual(Object.keys(known), ["fr", "pt-br"]);
  assert.equal(known["pt-br"]!.translations.vscode, path.join(pack, "main.json"));
});
