import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { qrCode } from "../src/lib/qr.ts";

test("QR Code: os quadrados são os mesmos que outra biblioteca desenha", () => {
  const print = (text: string) => createHash("sha256").update(qrCode(text)!.map((row) => row.map(Number).join("")).join("\n")).digest("hex").slice(0, 16);
  // Comparado com o qrcode-terminal em todos os tamanhos. Aqui ficam um pequeno, um médio e o maior.
  assert.equal(print("PMX"), "367126454a5ea018");
  assert.equal(print("otpauth://totp/PMX:ana%40teste.dev?secret=GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ&issuer=PMX"), "8834c6429209bd63");
  assert.equal(print("a".repeat(271)), "9a71ade89b10d880");
  assert.equal(qrCode("a".repeat(272)), undefined);
});
