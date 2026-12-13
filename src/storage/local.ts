import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import type { StorageProvider, StoredObject } from "./provider.js";

const SAFE_KEY = /^[a-zA-Z0-9_-]{1,160}$/;

export class LocalStorageProvider implements StorageProvider {
  private readonly root: string;

  constructor(root: string) {
    this.root = path.resolve(root);
  }

  private resolveKey(key: string): string {
    if (!SAFE_KEY.test(key)) throw new Error("Invalid object key");
    const target = path.resolve(this.root, key);
    if (!target.startsWith(this.root + path.sep)) throw new Error("Invalid object path");
    return target;
  }

  async put(key: string, ciphertext: Uint8Array): Promise<StoredObject> {
    const target = this.resolveKey(key);
    await mkdir(this.root, { recursive: true });
    await writeFile(target, ciphertext, { flag: "wx", mode: 0o600 });
    return { key, sizeBytes: BigInt(ciphertext.byteLength) };
  }

  async get(key: string): Promise<Uint8Array> {
    return new Uint8Array(await readFile(this.resolveKey(key)));
  }

  async delete(key: string): Promise<void> {
    await rm(this.resolveKey(key), { force: true });
  }
}
