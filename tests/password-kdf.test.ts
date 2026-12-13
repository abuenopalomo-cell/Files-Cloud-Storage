import { describe, expect, it } from "vitest";
import {
  createPasswordKdfDescriptor,
  deriveKeyEncryptionKey,
} from "../src/crypto/password-kdf.js";

describe("Argon2id password key derivation", () => {
  it("derives a repeatable 256-bit key for the same password and salt", async () => {
    const descriptor = await createPasswordKdfDescriptor();
    expect(descriptor.algorithm).toBe("argon2id13");
    expect(descriptor.salt.byteLength).toBe(16);

    const first = await deriveKeyEncryptionKey("correct horse battery staple", descriptor);
    const second = await deriveKeyEncryptionKey("correct horse battery staple", descriptor);
    const wrong = await deriveKeyEncryptionKey("a different passphrase", descriptor);

    expect(first.byteLength).toBe(32);
    expect(second).toEqual(first);
    expect(wrong).not.toEqual(first);
  }, 30000);

  it("rejects empty passwords and altered KDF parameters", async () => {
    const descriptor = await createPasswordKdfDescriptor();
    await expect(deriveKeyEncryptionKey("", descriptor)).rejects.toThrow(/empty/);
    await expect(deriveKeyEncryptionKey("some password", {
      ...descriptor,
      memLimitBytes: descriptor.memLimitBytes / 2,
    })).rejects.toThrow(/descriptor/);
  });
});
