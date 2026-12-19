// Owner-controlled export. Encryption/decryption happen in the browser; only
// validated plaintext plans are submitted over its existing TLS connection.
const enc = new TextEncoder(),
  dec = new TextDecoder("utf-8", { fatal: true });
const b64 = (bytes) =>
  btoa(
    Array.from({ length: Math.ceil(bytes.length / 8192) }, (_, i) =>
      String.fromCharCode(...bytes.subarray(i * 8192, (i + 1) * 8192)),
    ).join(""),
  );
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const ITERATIONS = 600000,
  AAD = enc.encode("ProofShip plan backup v1");
async function key(pass, salt) {
  if (typeof pass !== "string" || pass.length < 12 || pass.length > 128)
    throw Error("Use a backup passphrase of 12–128 characters.");
  const raw = await crypto.subtle.importKey(
    "raw",
    enc.encode(pass),
    "PBKDF2",
    false,
    ["deriveKey"],
  );
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", salt, iterations: ITERATIONS, hash: "SHA-256" },
    raw,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}
export async function encryptBackup(data, pass) {
  const salt = crypto.getRandomValues(new Uint8Array(16)),
    iv = crypto.getRandomValues(new Uint8Array(12));
  const plain = enc.encode(JSON.stringify(data));
  if (plain.length > 1400000) throw Error("Backup too large.");
  const ciphertext = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: "AES-GCM", iv, additionalData: AAD },
      await key(pass, salt),
      plain,
    ),
  );
  return {
    format: "proofship-encrypted-plan-backup",
    version: 1,
    iterations: ITERATIONS,
    salt: b64(salt),
    iv: b64(iv),
    ciphertext: b64(ciphertext),
  };
}
export async function decryptBackup(data, pass) {
  if (
    !data ||
    data.format !== "proofship-encrypted-plan-backup" ||
    data.version !== 1 ||
    data.iterations !== ITERATIONS ||
    Object.keys(data).length !== 6 ||
    typeof data.ciphertext !== "string" ||
    data.ciphertext.length > 1900000 ||
    typeof data.salt !== "string" ||
    data.salt.length !== 24 ||
    typeof data.iv !== "string" ||
    data.iv.length !== 16
  )
    throw Error("Invalid backup format.");
  try {
    const salt = unb64(data.salt),
      iv = unb64(data.iv);
    if (salt.length !== 16 || iv.length !== 12) throw Error();
    return JSON.parse(
      dec.decode(
        await crypto.subtle.decrypt(
          { name: "AES-GCM", iv, additionalData: AAD },
          await key(pass, salt),
          unb64(data.ciphertext),
        ),
      ),
    );
  } catch {
    throw Error(
      "Backup authentication failed. Check passphrase and file integrity.",
    );
  }
}
