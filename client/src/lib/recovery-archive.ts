import { decryptBackupBytes, encryptBackupText } from "./backup-encryption.ts";
import {
  type Bytes,
  checkFile,
  ensure,
  type Entry,
  openIndex,
  scope,
  type SourceFile,
  type Ticket,
  unseal,
} from "../../../supabase/functions/school-recovery/archive.ts";

const magic = "QOSBK002";
export function isV2(prefix: Bytes) {
  return new TextDecoder().decode(prefix) === magic;
}
function frame(bytes: Bytes) {
  const size = new Uint8Array(4);
  new DataView(size.buffer).setUint32(0, bytes.byteLength);
  return new Blob([size, bytes]);
}

type Reader = (index: number) => Promise<Bytes>;
async function verifyParts(
  ticket: Ticket,
  read: Reader,
  consume?: (file: SourceFile, entry: Entry, bytes: Bytes) => Promise<void>,
) {
  const { source, key, manifest } = await openIndex(ticket, await read(0));
  for (const [index, entry] of manifest.files.entries()) {
    ensure(!entry.missing, "recovery_partial");
    const raw = await read(index + 1);
    const bytes = await unseal(key, scope(ticket, index + 1), raw);
    const file = source.objects[index];
    await checkFile(file, bytes, entry);
    await consume?.(file, entry, bytes);
  }
  return { manifest, source };
}

// Wrap only the random snapshot key with the local password. Every payload part
// already has its own authenticated encryption and tenant/snapshot/index binding.
export async function pack(ticket: Ticket, password: string, read: Reader) {
  const parts: BlobPart[] = [magic, frame(await encryptBackupText(JSON.stringify(ticket), password))];
  await verifyParts(ticket, async (index) => {
    const bytes = await read(index);
    parts.push(frame(bytes));
    return bytes;
  });
  return new Blob(parts, { type: "application/octet-stream" });
}
export async function unpack(
  file: Blob,
  password: string,
  school: string,
  consume?: (f: SourceFile, e: Entry, b: Bytes) => Promise<void>,
) {
  ensure(isV2(new Uint8Array(await file.slice(0, 8).arrayBuffer())));
  let cursor = 8;
  async function next(max: number) {
    ensure(cursor + 4 <= file.size);
    const size = new DataView(await file.slice(cursor, cursor + 4).arrayBuffer()).getUint32(0);
    cursor += 4;
    ensure(size > 0 && size <= max && cursor + size <= file.size);
    const chunk = new Uint8Array(await file.slice(cursor, cursor + size).arrayBuffer());
    cursor += size;
    return chunk;
  }
  const ticket = JSON.parse(await decryptBackupBytes(await next(2048), password)) as Ticket;
  ensure(ticket.school === school, "recovery_scope");
  const data = await verifyParts(
    ticket,
    (n) => next(n === 0 ? 50 * 1048576 : 20 * 1048576 + 28),
    consume,
  );
  ensure(cursor === file.size);
  return { ...data, hash: ticket.hash };
}
