import sodium from "libsodium-wrappers-sumo";

export interface PasswordKdfDescriptorV1 {
  version: 1;
  algorithm: "argon2id13";
  opsLimit: number;
  memLimitBytes: number;
  salt: Uint8Array;
  outputBytes: 32;
}

const OUTPUT_BYTES = 32;
const MAX_PASSWORD_BYTES = 1024;

/**
 * Creates public KDF metadata. The salt is not secret and must be saved with
 * the encrypted key envelope. The password and derived key must stay client-side.
 */
export async function createPasswordKdfDescriptor(): Promise<PasswordKdfDescriptorV1> {
  await sodium.ready;
  return {
    version: 1,
    algorithm: "argon2id13",
    opsLimit: sodium.crypto_pwhash_OPSLIMIT_INTERACTIVE,
    memLimitBytes: sodium.crypto_pwhash_MEMLIMIT_INTERACTIVE,
    salt: sodium.randombytes_buf(sodium.crypto_pwhash_SALTBYTES),
    outputBytes: OUTPUT_BYTES,
  };
}

/**
 * Derives a 256-bit key-encryption key with libsodium Argon2id.
 * Run this function in a Web Worker on web clients: the current wrapper API is
 * synchronous once initialized and its memory-hard work can block the caller.
 */
export async function deriveKeyEncryptionKey(
  password: string,
  descriptor: PasswordKdfDescriptorV1,
): Promise<Uint8Array> {
  if (typeof password !== "string" || password.length === 0) {
    throw new Error("Password must not be empty");
  }

  await sodium.ready;

  if (
    descriptor.version !== 1 ||
    descriptor.algorithm !== "argon2id13" ||
    descriptor.outputBytes !== OUTPUT_BYTES ||
    descriptor.opsLimit !== sodium.crypto_pwhash_OPSLIMIT_INTERACTIVE ||
    descriptor.memLimitBytes !== sodium.crypto_pwhash_MEMLIMIT_INTERACTIVE ||
    descriptor.salt.byteLength !== sodium.crypto_pwhash_SALTBYTES
  ) {
    throw new Error("Unsupported or invalid password KDF descriptor");
  }

  const passwordBytes = new TextEncoder().encode(password);
  if (passwordBytes.byteLength > MAX_PASSWORD_BYTES) {
    sodium.memzero(passwordBytes);
    throw new Error("Password is too long");
  }

  try {
    return sodium.crypto_pwhash(
      OUTPUT_BYTES,
      passwordBytes,
      descriptor.salt,
      descriptor.opsLimit,
      descriptor.memLimitBytes,
      sodium.crypto_pwhash_ALG_ARGON2ID13,
    );
  } finally {
    sodium.memzero(passwordBytes);
  }
}
