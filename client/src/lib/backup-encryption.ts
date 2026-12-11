// Versioned local encryption envelope: magic, 16-byte salt, 12-byte IV, ciphertext+tag.
// The fixed header is authenticated; the password never leaves this module's caller.
const MAGIC = new TextEncoder().encode("QOSBK001");
const HEADER_BYTES = 36;
export const MAX_PLAIN_BACKUP_BYTES = 50 * 1024 * 1024;
export const MAX_ENCRYPTED_BACKUP_BYTES = MAX_PLAIN_BACKUP_BYTES + HEADER_BYTES + 16;

export function serializeBackupResponse(data: unknown): string {
  // The Edge function registers SHA-256 over compact JSON.stringify, not pretty JSON.
  return typeof data === "string" ? data : JSON.stringify(data);
}

export function isEncryptedBackup(bytes: Uint8Array): boolean {
  return bytes.length >= MAGIC.length && MAGIC.every((value,i) => bytes[i] === value);
}

function requirePassword(password: string, creating: boolean) {
  if (!password || password.length > 1024 || (creating && password.length < 12)) {
    throw new Error("backup_password_invalid");
  }
}

async function derive(password: string, salt: Uint8Array<ArrayBuffer>): Promise<CryptoKey> {
  const material = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", salt, iterations: 600000, hash: "SHA-256" },
    material, { name: "AES-GCM", length: 256 }, false, ["encrypt","decrypt"]
  );
}

export async function encryptBackupText(text: string, password: string): Promise<Uint8Array<ArrayBuffer>> {
  requirePassword(password, true);
  const plain = new TextEncoder().encode(text);
  if (!plain.length || plain.length > MAX_PLAIN_BACKUP_BYTES) throw new Error("backup_size_limit");
  const header = new Uint8Array(HEADER_BYTES);
  header.set(MAGIC);
  header.set(crypto.getRandomValues(new Uint8Array(16)), 8);
  header.set(crypto.getRandomValues(new Uint8Array(12)), 24);
  const key = await derive(password, header.slice(8,24));
  const ciphertext = new Uint8Array(await crypto.subtle.encrypt(
    { name:"AES-GCM", iv:header.slice(24,36), additionalData:header, tagLength:128 }, key, plain));
  const output = new Uint8Array(header.length+ciphertext.length);
  output.set(header); output.set(ciphertext, header.length);
  return output;
}

export async function decryptBackupBytes(bytes: Uint8Array<ArrayBuffer>, password: string): Promise<string> {
  requirePassword(password, false);
  if (!isEncryptedBackup(bytes) || bytes.length <= HEADER_BYTES+16 || bytes.length > MAX_ENCRYPTED_BACKUP_BYTES) throw new Error("backup_envelope_invalid");
  const header = bytes.slice(0, HEADER_BYTES);
  const key = await derive(password, header.slice(8,24));
  try {
    const plain = await crypto.subtle.decrypt(
      { name:"AES-GCM", iv:header.slice(24,36), additionalData:header, tagLength:128 }, key, bytes.slice(HEADER_BYTES));
    return new TextDecoder("utf-8", {fatal:true}).decode(plain);
  } catch { throw new Error("backup_decryption_failed"); }
}
