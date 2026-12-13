export interface StoredObject {
  key: string;
  sizeBytes: bigint;
}

export interface StorageProvider {
  /** Store opaque bytes. Callers must encrypt data before it reaches this interface. */
  put(key: string, ciphertext: Uint8Array): Promise<StoredObject>;
  /** Return opaque bytes; decryption belongs on the trusted client device. */
  get(key: string): Promise<Uint8Array>;
  delete(key: string): Promise<void>;
}
