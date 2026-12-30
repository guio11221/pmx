/**
 * O VSCodium, a base da PMX IDE: o código aberto do VS Code já montado. O programa e a parte que roda no
 * servidor precisam ser da mesma versão. As somas são as que o GitHub mostra em cada arquivo da versão.
 */
export const EDITOR_VERSION = "1.143.17232";

export interface EditorFile {
  name: string;
  /** Ausente se está na versão do VSCodium. */
  url?: string;
  sha256: string;
}

const file = (name: string, sha256: string): EditorFile => ({ name, sha256 });

/** A tradução da Microsoft, publicada na Open VSX com a licença MIT. Não há uma da versão exata da base. */
export const LANGUAGE_PACK: EditorFile = {
  name: "vscode-language-pack-pt-BR-1.148.0.vsix",
  url: "https://open-vsx.org/api/MS-CEINTL/vscode-language-pack-pt-BR/1.148.0/file/MS-CEINTL.vscode-language-pack-pt-BR-1.148.0.vsix",
  sha256: "6b64b560362ec466316148c2b8088170b1b7488f398e5b98999ab6ce5d6f10a3",
};

/** O programa, por sistema e processador. */
export const EDITOR_APPS: Record<string, EditorFile> = {
  "win32-x64": file(`VSCodium-win32-x64-${EDITOR_VERSION}.zip`, "a1090868af8ac0ac04c22d79fdd02246fa115a78daf38a741d8db06df1753c1d"),
  "win32-arm64": file(`VSCodium-win32-arm64-${EDITOR_VERSION}.zip`, "fa90eb32767212403885e01aa1b8b872ed786fa000e6ef96570f95ffbc8bb3eb"),
  "linux-x64": file(`VSCodium-linux-x64-${EDITOR_VERSION}.tar.gz`, "ca1895aa040bd91a09c709d79eac7862d8c1aa0237fdc25b503deeb8bcd87efd"),
  "linux-arm64": file(`VSCodium-linux-arm64-${EDITOR_VERSION}.tar.gz`, "9f270ae242561812acd02be9cf5c13c848da359b356327adfe44b815a9532309"),
};

/** A parte do servidor. "alpine" é o Linux com musl no lugar da glibc. */
export const EDITOR_SERVERS: Record<string, EditorFile> = {
  "win32-x64": file(`vscodium-reh-win32-x64-${EDITOR_VERSION}.tar.gz`, "63b6b364a7ed9a845d6a4d1ef44bad1fc00ce2188b39f044f7475e5ea5c09d72"),
  "linux-x64": file(`vscodium-reh-linux-x64-${EDITOR_VERSION}.tar.gz`, "7ac6cec1343f2734be8ccf34bc8dbf5176e315295cec78ad34712f254d7f40ef"),
  "linux-arm64": file(`vscodium-reh-linux-arm64-${EDITOR_VERSION}.tar.gz`, "d90ce444e4fdc995b087b163e6400a59bf0f522c98cb80ea60963db83ab0d355"),
  "alpine-x64": file(`vscodium-reh-alpine-x64-${EDITOR_VERSION}.tar.gz`, "b3696ccf4a2fdd9eb6b85a4ac94d5b43c1d30f50f3e2c6c5db3323d8c958963e"),
  "alpine-arm64": file(`vscodium-reh-alpine-arm64-${EDITOR_VERSION}.tar.gz`, "9437cc65b34db63980c1bdb700e8c017ea9761eae58f5040673eab4080cce9a7"),
};
