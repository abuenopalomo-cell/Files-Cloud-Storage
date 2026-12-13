import { describe, expect, it } from "vitest";
import {
  createFileId,
  createFileKey,
  decryptChunk,
  decryptObjectMetadata,
  encryptChunk,
  encryptObjectMetadata,
  unwrapFileKey,
  wrapFileKey,
} from "../src/crypto/file-crypto.js";

describe("client-side file encryption", () => {
  it("round-trips binary chunks, including an empty chunk", async () => {
    const key = createFileKey();
    const fileId = createFileId();
    const payload = new Uint8Array([0, 1, 2, 127, 128, 255]);
    const encrypted = await encryptChunk(key, fileId, 0, payload);
    expect(encrypted.version).toBe(1);
    expect(encrypted.ciphertext).not.toEqual(payload);
    expect(await decryptChunk(key, fileId, 0, encrypted)).toEqual(payload);

    const empty = await encryptChunk(key, fileId, 1, new Uint8Array());
    expect(await decryptChunk(key, fileId, 1, empty)).toEqual(new Uint8Array());
  });

  it("uses a fresh nonce for each encryption", async () => {
    const key = createFileKey();
    const fileId = createFileId();
    const data = new Uint8Array([1, 2, 3]);
    const a = await encryptChunk(key, fileId, 0, data);
    const b = await encryptChunk(key, fileId, 0, data);
    expect(a.nonce).not.toEqual(b.nonce);
  });

  it("rejects modified ciphertext", async () => {
    const key = createFileKey();
    const fileId = createFileId();
    const encrypted = await encryptChunk(key, fileId, 0, new Uint8Array([4, 5, 6]));
    const altered = { ...encrypted, ciphertext: Uint8Array.from(encrypted.ciphertext) };
    altered.ciphertext[0] = altered.ciphertext[0]! ^ 1;
    await expect(decryptChunk(key, fileId, 0, altered)).rejects.toThrow();
  });

  it("binds ciphertext to its file ID and chunk index", async () => {
    const key = createFileKey();
    const fileId = createFileId();
    const encrypted = await encryptChunk(key, fileId, 7, new Uint8Array([9]));
    await expect(decryptChunk(key, createFileId(), 7, encrypted)).rejects.toThrow();
    await expect(decryptChunk(key, fileId, 8, encrypted)).rejects.toThrow();
  });

  it("rejects the wrong key", async () => {
    const fileKey = createFileKey();
    const fileId = createFileId();
    const encrypted = await encryptChunk(
      fileKey,
      fileId,
      0,
      new Uint8Array([10]),
    );
    await expect(
      decryptChunk(createFileKey(), fileId, 0, encrypted),
    ).rejects.toThrow();
  });

  it("encrypts metadata into a base64url envelope and binds it to the file ID", async () => {
    const fileKey = createFileKey();
    const fileId = createFileId();
    const plaintext = new TextEncoder().encode(JSON.stringify({
      filename: "private-name.txt",
      folder: "private-folder",
    }));
    const encrypted = await encryptObjectMetadata(fileKey, fileId, plaintext);
    expect(encrypted.version).toBe(1);
    expect(encrypted.nonce).toMatch(/^[A-Za-z0-9_-]{16}$/);
    expect(encrypted.ciphertext).toMatch(/^[A-Za-z0-9_-]+$/);
    const decrypted = await decryptObjectMetadata(fileKey, fileId, encrypted);
    expect(new TextDecoder().decode(decrypted)).toBe(new TextDecoder().decode(plaintext));
    await expect(decryptObjectMetadata(fileKey, createFileId(), encrypted)).rejects.toThrow();
    await expect(decryptObjectMetadata(createFileKey(), fileId, encrypted)).rejects.toThrow();
  });

  it("wraps and unwraps a file key with authenticated context", async () => {
    const wrappingKey = createFileKey();
    const fileId = createFileId();
    const fileKey = createFileKey();
    const wrapped = await wrapFileKey(wrappingKey, fileId, fileKey);
    expect(await unwrapFileKey(wrappingKey, fileId, wrapped)).toEqual(fileKey);
    await expect(unwrapFileKey(createFileKey(), fileId, wrapped)).rejects.toThrow();
    await expect(unwrapFileKey(wrappingKey, createFileId(), wrapped)).rejects.toThrow();
  });

  it("rejects malformed inputs and unsupported versions", async () => {
    await expect(encryptChunk(new Uint8Array(31), createFileId(), 0, new Uint8Array()))
      .rejects.toThrow(/exactly 32 bytes/);
    await expect(encryptChunk(createFileKey(), new Uint8Array(4), 0, new Uint8Array()))
      .rejects.toThrow(/exactly 16 bytes/);
    await expect(encryptChunk(createFileKey(), createFileId(), -1, new Uint8Array()))
      .rejects.toThrow(/Chunk index/);
    await expect(decryptChunk(createFileKey(), createFileId(), 0, {
      version: 2,
      nonce: new Uint8Array(12),
      ciphertext: new Uint8Array(16),
    } as never)).rejects.toThrow(/version/);
  });
});
