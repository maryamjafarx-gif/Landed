// Encrypted document storage on local disk (a mounted volume in production).
// Every object is AES-256-GCM encrypted before it touches the disk.
import fs from 'node:fs/promises';
import path from 'node:path';
import { config } from '../config.js';
import { encryptBuffer, decryptBuffer, uuid } from './crypto.js';

const full = key => {
  if (!/^[a-z0-9-]+\/[a-z0-9-]+$/.test(key)) throw new Error('bad storage key');
  return path.join(config.storageDir, key);
};

export async function put(prefix, buf) {
  const key = `${prefix}/${uuid()}`;
  const p = full(key);
  await fs.mkdir(path.dirname(p), { recursive: true, mode: 0o700 });
  await fs.writeFile(p, encryptBuffer(buf), { mode: 0o600 });
  return key;
}
export async function get(key) {
  return decryptBuffer(await fs.readFile(full(key)));
}
export async function del(key) {
  await fs.rm(full(key), { force: true });
}
export async function delPrefix(prefix) {
  if (!/^[a-z0-9-]+$/.test(prefix)) throw new Error('bad prefix');
  await fs.rm(path.join(config.storageDir, prefix), { recursive: true, force: true });
}
