const DATABASE = "pmx";
const STORE = "keys";
const ALGORITHM = { name: "ECDSA", namedCurve: "P-256" };

/**
 * A chave deste navegador. A parte privada não pode ser lida nem copiada, nem por esta página: só serve para assinar.
 * Vazia em um endereço sem https, onde o navegador não cria chaves.
 */
async function deviceKey(): Promise<CryptoKeyPair | undefined> {
  if (!globalThis.crypto?.subtle) return undefined;
  const saved = await inStore<CryptoKeyPair | undefined>("readonly", (store) => store.get("device"));
  if (saved) return saved;
  const created = await crypto.subtle.generateKey(ALGORITHM, false, ["sign", "verify"]);
  // Outra aba pode ter criado a dela no mesmo instante: vale a primeira que foi guardada.
  await inStore("readwrite", (store) => store.add(created, "device")).catch(() => {});
  return inStore<CryptoKeyPair>("readonly", (store) => store.get("device"));
}

/** O que o servidor guarda ao entrar, para reconhecer este navegador depois. */
export async function publicKey(): Promise<string | undefined> {
  const key = await deviceKey();
  return key && toBase64(await crypto.subtle.exportKey("spki", key.publicKey));
}

export async function sign(challenge: string): Promise<string | undefined> {
  const key = await deviceKey();
  return key && toBase64(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key.privateKey, new TextEncoder().encode(`pmx-enter:${challenge}`)));
}

function toBase64(data: ArrayBuffer): string {
  return btoa(String.fromCharCode(...new Uint8Array(data)));
}

function inStore<T>(mode: IDBTransactionMode, use: (store: IDBObjectStore) => IDBRequest): Promise<T> {
  return new Promise((resolve, reject) => {
    const opening = indexedDB.open(DATABASE, 1);
    opening.onupgradeneeded = () => opening.result.createObjectStore(STORE);
    opening.onerror = () => reject(opening.error as Error);
    opening.onsuccess = () => {
      const database = opening.result;
      const transaction = database.transaction(STORE, mode);
      const request = use(transaction.objectStore(STORE));
      transaction.oncomplete = () => { database.close(); resolve(request.result as T); };
      transaction.onabort = () => { database.close(); reject(transaction.error as Error); };
    };
  });
}
