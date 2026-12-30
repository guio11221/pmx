import fs from "node:fs";
import path from "node:path";
import { IDE_FEED } from "../web/shared/ide.ts";

// Junta a notícia de cada sistema em uma só: node joinNews.ts <pasta com os instaladores>

const folder = process.argv[2]!;
const parts = fs.readdirSync(folder).filter((name) => /^(win32|linux)-\w+\.json$/.test(name));
const news = parts.map((name) => JSON.parse(fs.readFileSync(path.join(folder, name), "utf8")) as { version: string; files: object });
const [version, ...others] = new Set(news.map((part) => part.version));
if (!version || others.length) throw new Error("Os instaladores não são todos da mesma versão.");
fs.writeFileSync(path.join(folder, IDE_FEED), JSON.stringify({ version, files: Object.assign({}, ...news.map(({ files }) => files)) }, null, 2));
for (const name of parts) fs.rmSync(path.join(folder, name));
