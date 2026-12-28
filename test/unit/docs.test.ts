import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { Cli } from "../../src/cli/Cli.ts";

const pages = ["README.md", ...fs.readdirSync("docs", { recursive: true, encoding: "utf8" }).map((f) => path.join("docs", f))]
  .filter((file) => file.endsWith(".md"));
const read = (file: string) => fs.readFileSync(file, "utf8").replaceAll("\r\n", "\n");

/** O mesmo identificador que o GitHub dá a um título. */
const anchor = (title: string) =>
  title.toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, "").trim().replaceAll(" ", "-");
const anchorsOf = (file: string) => [...read(file).matchAll(/^#+ (.+)$/gm)].map((m) => anchor(m[1]!));

test("documentação: todo link interno e imagem existe", () => {
  const broken: string[] = [];
  for (const page of pages) {
    const links = [...read(page).matchAll(/\]\(([^)]+)\)|(?:src|srcset|href)="([^"]+)"/g)].map((m) => (m[1] ?? m[2])!);
    for (const link of links.filter((l) => !/^https?:/.test(l))) {
      const [target, hash] = link.split("#");
      const file = target ? path.join(path.dirname(page), target) : page;
      if (!fs.existsSync(file) || (hash && !anchorsOf(file).includes(hash))) broken.push(`${page}: ${link}`);
    }
  }
  assert.deepEqual(broken, []);
});

test("documentação: toda página pode ser alcançada pelo índice", () => {
  const seen = new Set<string>();
  const visit = (page: string) => {
    if (seen.has(page)) return;
    seen.add(page);
    for (const [, link] of read(page).matchAll(/\]\(([^)#]+\.md)[^)]*\)/g)) {
      if (!/^https?:/.test(link!)) visit(path.join(path.dirname(page), link!));
    }
  };
  visit(path.join("docs", "README.md"));
  assert.deepEqual(pages.filter((p) => p !== "README.md" && !seen.has(p)), []);
});

test("documentação: cobre todos os comandos, apelidos e opções", () => {
  const reference = read("docs/referencia/comandos.md");
  for (const { name, aliases, help } of new Cli().commands) {
    assert.ok(reference.includes(`## pmx ${name}\n`), `falta o comando ${name}`);
    for (const alias of aliases) assert.ok(reference.includes(`\`${alias}\``), `falta o apelido ${alias}`);
    const options = help.flatMap(([usage]) => usage.match(/--[a-z-]+/g) ?? []);
    for (const option of options) assert.ok(reference.includes(option), `falta ${name} ${option}`);
  }
});

test("documentação: cobre todos os campos do pmx.json", () => {
  const schema = JSON.parse(read("schema/pmx.schema.json"));
  const reference = read("docs/referencia/pmx-json.md");
  const fields = [...Object.keys(schema.properties), ...Object.keys(schema.properties.apps.additionalProperties.properties)];
  for (const field of fields) assert.ok(reference.includes(`| \`${field}\` |`), `falta o campo ${field}`);
});

test("documentação: a versão do pacote tem página e é a atual", () => {
  const { version } = JSON.parse(read("package.json"));
  assert.ok(fs.existsSync(`docs/versoes/${version}.md`), `falta docs/versoes/${version}.md`);
  assert.match(read("docs/README.md"), new RegExp(`Versão atual: \\*\\*\\[${version.replaceAll(".", "\\.")}\\]`));
  assert.ok(read("docs/versoes/README.md").includes(`**[${version}](${version}.md)** (atual)`));
});
