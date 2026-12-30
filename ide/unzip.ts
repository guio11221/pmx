import fs from "node:fs";
import path from "node:path";
import { inflateRawSync } from "node:zlib";

const END = 0x06054b50;
const ENTRY = 0x02014b50;

/** Extrai de um zip pequeno o que está em `folder`. O "tar" do Linux não abre zip, e nem toda máquina tem o "unzip". */
export function unzip(zip: Buffer, folder: string, target: string): void {
  let end = zip.length - 22;
  while (end >= 0 && zip.readUInt32LE(end) !== END) end--;
  if (end < 0) throw new Error("O arquivo não é um zip.");
  let at = zip.readUInt32LE(end + 16);
  for (let left = zip.readUInt16LE(end + 10); left > 0; left--) {
    if (zip.readUInt32LE(at) !== ENTRY) throw new Error("O zip está estragado.");
    const [method, size, nameLength] = [zip.readUInt16LE(at + 10), zip.readUInt32LE(at + 20), zip.readUInt16LE(at + 28)];
    const start = zip.readUInt32LE(at + 42);
    const name = zip.toString("utf8", at + 46, at + 46 + nameLength);
    at += 46 + nameLength + zip.readUInt16LE(at + 30) + zip.readUInt16LE(at + 32);
    if (!name.startsWith(`${folder}/`) || name.endsWith("/")) continue;
    const file = path.join(target, name.slice(folder.length + 1));
    // Um nome com ".." sairia da pasta.
    if (!file.startsWith(path.resolve(target) + path.sep)) throw new Error("O zip tem um caminho inválido.");
    const from = start + 30 + zip.readUInt16LE(start + 26) + zip.readUInt16LE(start + 28);
    const data = zip.subarray(from, from + size);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, method === 0 ? data : inflateRawSync(data));
  }
}
