// E2EE helpers using ECDH P-256 + AES-GCM (Web Crypto API)
// Private key stays in IndexedDB. Public key is published to profile.

const DB_NAME = "airhub-keys";
const STORE = "keys";

function openDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function idbGet(key: string): Promise<unknown> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, "readonly").objectStore(STORE).get(key);
    tx.onsuccess = () => resolve(tx.result);
    tx.onerror = () => reject(tx.error);
  });
}
async function idbSet(key: string, value: unknown) {
  const db = await openDB();
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, "readwrite").objectStore(STORE).put(value, key);
    tx.onsuccess = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

const b64 = {
  enc: (buf: ArrayBuffer | Uint8Array) => {
    const u8 = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
    let s = "";
    for (let i = 0; i < u8.length; i++) s += String.fromCharCode(u8[i]);
    return btoa(s);
  },
  dec: (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0)),
};

export async function ensureKeyPair(userId: string): Promise<string> {
  const existing = (await idbGet(`kp:${userId}`)) as CryptoKeyPair | undefined;
  if (existing) {
    const pub = await crypto.subtle.exportKey("raw", existing.publicKey);
    return b64.enc(pub);
  }
  // extractable=true so users can back up keys
  const kp = await crypto.subtle.generateKey(
    { name: "ECDH", namedCurve: "P-256" },
    true,
    ["deriveKey"]
  );
  await idbSet(`kp:${userId}`, kp);
  const pub = await crypto.subtle.exportKey("raw", kp.publicKey);
  return b64.enc(pub);
}

async function getPrivateKey(userId: string): Promise<CryptoKey> {
  const kp = (await idbGet(`kp:${userId}`)) as CryptoKeyPair | undefined;
  if (!kp) throw new Error("No keypair on this device. Import your key backup or sign up again.");
  return kp.privateKey;
}

async function importPub(b64Pub: string): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    "raw",
    b64.dec(b64Pub),
    { name: "ECDH", namedCurve: "P-256" },
    true,
    []
  );
}

async function deriveAes(myUserId: string, theirPubB64: string): Promise<CryptoKey> {
  const priv = await getPrivateKey(myUserId);
  const pub = await importPub(theirPubB64);
  return crypto.subtle.deriveKey(
    { name: "ECDH", public: pub },
    priv,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"]
  );
}

export type EncryptedPayload = Record<string, { ct: string; iv: string }>;

export async function encryptForRecipients(
  myUserId: string,
  plaintext: string,
  recipients: { userId: string; publicKey: string }[]
): Promise<EncryptedPayload> {
  const enc = new TextEncoder().encode(plaintext);
  const out: EncryptedPayload = {};
  for (const r of recipients) {
    const key = await deriveAes(myUserId, r.publicKey);
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, enc);
    out[r.userId] = { ct: b64.enc(ct), iv: b64.enc(iv.buffer) };
  }
  return out;
}

export async function decryptFromSender(
  myUserId: string,
  senderPublicKey: string,
  payload: EncryptedPayload
): Promise<string> {
  const mine = payload[myUserId];
  if (!mine) throw new Error("No ciphertext for this user");
  const key = await deriveAes(myUserId, senderPublicKey);
  const pt = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: b64.dec(mine.iv) },
    key,
    b64.dec(mine.ct)
  );
  return new TextDecoder().decode(pt);
}

/** Encrypt arbitrary bytes (for files) using a per-recipient derived key.
 *  For 1:1 we encrypt once with the shared key (sender↔recipient).
 *  Returns ciphertext bytes + iv (per recipient). For self decrypt we also
 *  derive sender↔self (which equals deriveAes(self, ownPub)). To keep simple
 *  we encrypt one ciphertext per recipient (incl. self). */
export async function encryptBytesForRecipients(
  myUserId: string,
  data: Uint8Array,
  recipients: { userId: string; publicKey: string }[]
): Promise<{ ciphertexts: Record<string, Uint8Array>; ivs: Record<string, string> }> {
  const ciphertexts: Record<string, Uint8Array> = {};
  const ivs: Record<string, string> = {};
  for (const r of recipients) {
    const key = await deriveAes(myUserId, r.publicKey);
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, data as BufferSource);
    ciphertexts[r.userId] = new Uint8Array(ct);
    ivs[r.userId] = b64.enc(iv.buffer);
  }
  return { ciphertexts, ivs };
}

export async function decryptBytes(
  myUserId: string,
  senderPublicKey: string,
  data: Uint8Array,
  ivB64: string
): Promise<Uint8Array> {
  const key = await deriveAes(myUserId, senderPublicKey);
  const pt = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: b64.dec(ivB64) },
    key,
    data as BufferSource
  );
  return new Uint8Array(pt);
}

/** Export keypair as JSON for user-controlled backup. */
export async function exportKeyBackup(userId: string): Promise<string> {
  const kp = (await idbGet(`kp:${userId}`)) as CryptoKeyPair | undefined;
  if (!kp) throw new Error("No keypair to export");
  const pub = await crypto.subtle.exportKey("jwk", kp.publicKey);
  const priv = await crypto.subtle.exportKey("jwk", kp.privateKey);
  return JSON.stringify({ v: 1, userId, pub, priv }, null, 2);
}

/** Import a key backup JSON for this user (overwrites local key). */
export async function importKeyBackup(userId: string, json: string): Promise<string> {
  const parsed = JSON.parse(json);
  if (parsed.userId && parsed.userId !== userId) {
    throw new Error("Backup belongs to a different account");
  }
  const pubKey = await crypto.subtle.importKey(
    "jwk", parsed.pub, { name: "ECDH", namedCurve: "P-256" }, true, []
  );
  const privKey = await crypto.subtle.importKey(
    "jwk", parsed.priv, { name: "ECDH", namedCurve: "P-256" }, true, ["deriveKey"]
  );
  await idbSet(`kp:${userId}`, { publicKey: pubKey, privateKey: privKey } as CryptoKeyPair);
  const raw = await crypto.subtle.exportKey("raw", pubKey);
  return b64.enc(raw);
}
