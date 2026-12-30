import path from "node:path";
import { chooseLanguage, registerLanguage } from "./src/language.ts";

// O instalador roda isto, para a IDE já abrir em português na primeira vez. Nada aqui pode impedir a IDE de abrir.
try {
  registerLanguage(path.join(import.meta.dirname, "..", ".."));
  chooseLanguage();
} catch (e) {
  console.error(e);
}
