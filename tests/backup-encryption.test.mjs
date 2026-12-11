import assert from "node:assert/strict";
import test from "node:test";
import { encryptBackupText, decryptBackupBytes, isEncryptedBackup, serializeBackupResponse } from "../client/src/lib/backup-encryption.ts";

test("portable bytes preserve compact server checksum representation",()=>{
  const payload={format:"quranos-school-backup",name:"القرآن",rows:[{id:1}]};
  const server=JSON.stringify(payload);
  assert.equal(serializeBackupResponse(JSON.parse(server)),server);
  assert.equal(serializeBackupResponse(server),server);
});
test("encrypted round trip preserves Arabic and original checksum bytes", async()=>{
  const plain='{"school":"مدرسة","rows":[1,2]}';
  const password="synthetic-test-password";
  const first=await encryptBackupText(plain,password);
  const second=await encryptBackupText(plain,password);
  assert.ok(isEncryptedBackup(first));
  assert.notDeepEqual(first,second);
  assert.equal(await decryptBackupBytes(first,password),plain);
  await assert.rejects(decryptBackupBytes(first,"wrong-password"),/backup_decryption_failed/);
  first[first.length-1]^=1;
  await assert.rejects(decryptBackupBytes(first,password),/backup_decryption_failed/);
});
test("rejects short passwords and unknown envelopes",async()=>{
  await assert.rejects(encryptBackupText("test","short"),/backup_password_invalid/);
  await assert.rejects(decryptBackupBytes(new Uint8Array(100),"synthetic-test-password"),/backup_envelope_invalid/);
});
