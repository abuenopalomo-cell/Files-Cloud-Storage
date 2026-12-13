/**
 * Browser/Node WebCrypto primitives for client-side file encryption.
 * The API must only ever receive the output of encryptChunk(), never plaintext.
 */
export interface EncryptedChunk {
  version: 1;
  nonce: Uint8Array;
  ciphertext: Uint8Array;
}

export interface EncryptedMetadataEnvelope {
  version: 1;
  fileId: string;
  nonce: string;
  ciphertext: string;
}

export interface WrappedFileKey {
  version: 1;
  nonce: Uint8Array;
  ciphertext: Uint8Array;
}

export interface WrappedMasterKey {
  version: 1;
  nonce: Uint8Array;
  ciphertext: Uint8Array;
}

const KEY_BYTES = 32;
const FILE_ID_BYTES = 16;
const NONCE_BYTES = 12;
const TAG_BYTES = 16;
const encoder = new TextEncoder();

function assertLength(value: Uint8Array, expected: number, name: string): void {
  if (value.byteLength !== expected) {
    throw new Error(`${name} must be exactly ${expected} bytes`);
  }
}

function assertChunkIndex(index: number): void {
  if (!Number.isSafeInteger(index) || index < 0) {
    throw new Error("Chunk index must be a non-negative safe integer");
  }
}

function toArrayBuffer(value: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(value.byteLength);
  copy.set(value);
  return copy.buffer;
}

function concatBytes(...parts: Uint8Array[]): Uint8Array {
  const total = parts.reduce((sum, part) => sum + part.byteLength, 0);
  const output = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    output.set(part, offset);
    offset += part.byteLength;
  }
  return output;
}

function chunkAad(fileId: Uint8Array, index: number): Uint8Array {
  const encodedIndex = new ArrayBuffer(8);
  new DataView(encodedIndex).setBigUint64(0, BigInt(index), false);
  return concatBytes(
    encoder.encode("Files-Cloud-Storage:v1:chunk\0"),
    fileId,
    new Uint8Array(encodedIndex),
  );
}

function wrapAad(fileId: Uint8Array): Uint8Array {
  return concatBytes(
    encoder.encode("Files-Cloud-Storage:v1:file-key-wrap\0"),
    fileId,
  );
}

function metadataAad(fileId: Uint8Array): Uint8Array {
  return concatBytes(
    encoder.encode("Files-Cloud-Storage:v1:object-metadata\\0"),
    fileId,
  );
}

function encodeBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (let offset = 0; offset < bytes.byteLength; offset += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
  }
  return globalThis.btoa(binary)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

function decodeBase64Url(value: string): Uint8Array {
  if (!/^[A-Za-z0-9_-]+$/.test(value) || value.length % 4 === 1) {
    throw new Error("Invalid base64url data");
  }
  const base64 = value.replace(/-/g, "+").replace(/_/g, "/") +
    "=".repeat((4 - (value.length % 4)) % 4);
  const binary = globalThis.atob(base64);
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

function masterKeyAad(accountId: Uint8Array): Uint8Array {
  return concatBytes(
    encoder.encode("Files-Cloud-Storage:v1:master-key-wrap\0"),
    accountId,
  );
}

async function importAesKey(rawKey: Uint8Array): Promise<CryptoKey> {
  assertLength(rawKey, KEY_BYTES, "AES-256 key");
  return globalThis.crypto.subtle.importKey(
    "raw",
    toArrayBuffer(rawKey),
    { name: "AES-GCM" },
    false,
    ["encrypt", "decrypt"],
  );
}

async function seal(
  key: Uint8Array,
  plaintext: Uint8Array,
  aad: Uint8Array,
): Promise<{ nonce: Uint8Array; ciphertext: Uint8Array }> {
  const nonce = globalThis.crypto.getRandomValues(new Uint8Array(NONCE_BYTES));
  const cryptoKey = await importAesKey(key);
  const encrypted = await globalThis.crypto.subtle.encrypt(
    {
      name: "AES-GCM",
      iv: toArrayBuffer(nonce),
      additionalData: toArrayBuffer(aad),
      tagLength: 128,
    },
    cryptoKey,
    toArrayBuffer(plaintext),
  );
  return { nonce, ciphertext: new Uint8Array(encrypted) };
}

async function open(
  key: Uint8Array,
  nonce: Uint8Array,
  ciphertext: Uint8Array,
  aad: Uint8Array,
): Promise<Uint8Array> {
  assertLength(nonce, NONCE_BYTES, "AES-GCM nonce");
  if (ciphertext.byteLength < TAG_BYTES) {
    throw new Error("Ciphertext is shorter than the authentication tag");
  }
  const cryptoKey = await importAesKey(key);
  const plaintext = await globalThis.crypto.subtle.decrypt(
    {
      name: "AES-GCM",
      iv: toArrayBuffer(nonce),
      additionalData: toArrayBuffer(aad),
      tagLength: 128,
    },
    cryptoKey,
    toArrayBuffer(ciphertext),
  );
  return new Uint8Array(plaintext);
}

/** Generate an independent random 256-bit key for one file. */
export function createFileKey(): Uint8Array {
  return globalThis.crypto.getRandomValues(new Uint8Array(KEY_BYTES));
}

/** Generate a random opaque identifier; do not use filenames as object IDs. */
export function createFileId(): Uint8Array {
  return globalThis.crypto.getRandomValues(new Uint8Array(FILE_ID_BYTES));
}

/** Encrypt one chunk. Use a fresh file key for every file. */
export async function encryptChunk(
  fileKey: Uint8Array,
  fileId: Uint8Array,
  index: number,
  plaintext: Uint8Array,
): Promise<EncryptedChunk> {
  assertLength(fileId, FILE_ID_BYTES, "File ID");
  assertChunkIndex(index);
  const sealed = await seal(fileKey, plaintext, chunkAad(fileId, index));
  return { version: 1, ...sealed };
}

/** Decrypt and authenticate one chunk; tampering or context mismatch rejects. */
export async function decryptChunk(
  fileKey: Uint8Array,
  fileId: Uint8Array,
  index: number,
  chunk: EncryptedChunk,
): Promise<Uint8Array> {
  assertLength(fileId, FILE_ID_BYTES, "File ID");
  assertChunkIndex(index);
  if (chunk.version !== 1) throw new Error("Unsupported encrypted chunk version");
  return open(fileKey, chunk.nonce, chunk.ciphertext, chunkAad(fileId, index));
}

/**
 * Wrap a file key with a separate 256-bit key-encryption key.
 * The wrapping key must be obtained from a reviewed password KDF or device key
 * management layer; this module deliberately does not derive keys from passwords.
 */
export async function wrapFileKey(
  keyEncryptionKey: Uint8Array,
  fileId: Uint8Array,
  fileKey: Uint8Array,
): Promise<WrappedFileKey> {
  assertLength(fileId, FILE_ID_BYTES, "File ID");
  assertLength(fileKey, KEY_BYTES, "File key");
  const sealed = await seal(keyEncryptionKey, fileKey, wrapAad(fileId));
  return { version: 1, ...sealed };
}

export async function unwrapFileKey(
  keyEncryptionKey: Uint8Array,
  fileId: Uint8Array,
  wrapped: WrappedFileKey,
): Promise<Uint8Array> {
  assertLength(fileId, FILE_ID_BYTES, "File ID");
  if (wrapped.version !== 1) throw new Error("Unsupported wrapped-key version");
  const key = await open(
    keyEncryptionKey,
    wrapped.nonce,
    wrapped.ciphertext,
    wrapAad(fileId),
  );
  assertLength(key, KEY_BYTES, "Unwrapped file key");
  return key;
}

/** Wrap the account master key under a password-derived key-encryption key. */
export async function wrapMasterKey(
  keyEncryptionKey: Uint8Array,
  accountId: Uint8Array,
  masterKey: Uint8Array,
): Promise<WrappedMasterKey> {
  assertLength(accountId, FILE_ID_BYTES, "Account ID");
  assertLength(masterKey, KEY_BYTES, "Master key");
  const sealed = await seal(keyEncryptionKey, masterKey, masterKeyAad(accountId));
  return { version: 1, ...sealed };
}

/** Unwrap the account master key; wrong keys or account IDs fail authentication. */
export async function unwrapMasterKey(
  keyEncryptionKey: Uint8Array,
  accountId: Uint8Array,
  wrapped: WrappedMasterKey,
): Promise<Uint8Array> {
  assertLength(accountId, FILE_ID_BYTES, "Account ID");
  if (wrapped.version !== 1) throw new Error("Unsupported wrapped master-key version");
  const key = await open(
    keyEncryptionKey,
    wrapped.nonce,
    wrapped.ciphertext,
    masterKeyAad(accountId),
  );
  assertLength(key, KEY_BYTES, "Unwrapped master key");
  return key;
}

/** Encrypt sensitive filenames and file metadata before sending them to the API. */
export async function encryptObjectMetadata(
  fileKey: Uint8Array,
  fileId: Uint8Array,
  plaintext: Uint8Array,
): Promise<EncryptedMetadataEnvelope> {
  assertLength(fileId, FILE_ID_BYTES, "File ID");
  const sealed = await seal(fileKey, plaintext, metadataAad(fileId));
  return {
    version: 1,
    fileId: encodeBase64Url(fileId),
    nonce: encodeBase64Url(sealed.nonce),
    ciphertext: encodeBase64Url(sealed.ciphertext),
  };
}

/** Decrypt and authenticate client-side metadata; wrong file IDs fail closed. */
export async function decryptObjectMetadata(
  fileKey: Uint8Array,
  fileId: Uint8Array,
  envelope: EncryptedMetadataEnvelope,
): Promise<Uint8Array> {
  assertLength(fileId, FILE_ID_BYTES, "File ID");
  if (envelope.version !== 1) throw new Error("Unsupported metadata version");
  const encodedFileId = decodeBase64Url(envelope.fileId);
  assertLength(encodedFileId, FILE_ID_BYTES, "Metadata file ID");
  if (encodedFileId.some((byte, index) => byte !== fileId[index])) {
    throw new Error("Metadata file ID does not match");
  }
  return open(
    fileKey,
    decodeBase64Url(envelope.nonce),
    decodeBase64Url(envelope.ciphertext),
    metadataAad(fileId),
  );
}
