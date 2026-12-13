import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { LocalStorageProvider } from "../src/storage/local.js";

describe("local opaque storage provider", () => {
  let root: string;
  let storage: LocalStorageProvider;

  beforeEach(async () => {
    root = await mkdtemp(path.join(tmpdir(), "files-cloud-storage-"));
    storage = new LocalStorageProvider(root);
  });

  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it("stores and returns opaque bytes without changing them", async () => {
    const bytes = new Uint8Array([0, 3, 127, 128, 255]);
    const stored = await storage.put("object_01", bytes);
    expect(stored).toEqual({ key: "object_01", sizeBytes: 5n });
    expect(await storage.get("object_01")).toEqual(bytes);
  });

  it("does not overwrite an existing object", async () => {
    await storage.put("object_02", new Uint8Array([1]));
    await expect(storage.put("object_02", new Uint8Array([2]))).rejects.toThrow();
    expect(await storage.get("object_02")).toEqual(new Uint8Array([1]));
  });

  it("rejects path traversal and path separators", async () => {
    await expect(storage.put("../outside", new Uint8Array([1]))).rejects.toThrow(/Invalid object key/);
    await expect(storage.get("folder/object")).rejects.toThrow(/Invalid object key/);
  });

  it("deletes an object", async () => {
    await storage.put("object_03", new Uint8Array([7]));
    await storage.delete("object_03");
    await expect(storage.get("object_03")).rejects.toThrow();
  });
});
