# Client cryptographic format (v1)

## Status

This milestone adds authenticated client-side chunk encryption and file-key wrapping primitives using the Web Crypto API. It is an implementation foundation, **not a complete account/key-management system**. Upload endpoints remain disabled.

## Algorithms and data

- File content key: 32 random bytes generated on the client for each file.
- File ID: 16 random opaque bytes; never derive it from a filename.
- Content encryption: AES-256-GCM with a 128-bit authentication tag.
- Nonce: 12 fresh random bytes per encrypted chunk.
- Associated data: a versioned domain-separation label, file ID, and 64-bit big-endian chunk index.
- File-key wrapping: AES-256-GCM under a separate 32-byte key-encryption key, with a different associated-data label and the file ID.

The ciphertext stored or transmitted is the encrypted payload including the GCM authentication tag. The nonce and format version must be stored beside each chunk. The file ID and chunk index are authenticated context and must be retained for decryption.

## Required invariants

1. Generate a new random content key for every file.
2. Never reuse a nonce with the same AES-GCM key. The implementation generates a fresh 96-bit nonce for every encryption call. If a network retry is needed, resend the already-produced ciphertext; do not re-encrypt different content under the same key.
3. Keep the key-encryption key separate from the file content key.
4. Never send plaintext, file keys, wrapping keys, passwords, or recovery material to the API.
5. Authenticate ordering and identity: decrypt with the same file ID and chunk index used during encryption.
6. Treat any authentication failure as a hard failure; never return partially trusted plaintext.

## Not implemented yet

- Password key derivation (must use Argon2id with reviewed parameters and a maintained implementation; do not substitute a fast hash or invent parameters).
- Master-key hierarchy, recovery codes, key rotation, device enrollment/revocation, and sharing.
- Streaming file/chunk orchestration, manifest format, resumable upload protocol, and independent cryptographic review.

The wrapping API accepts an already-derived key-encryption key. It does **not** derive a key from a password. Do not expose password login or production uploads until the missing key-management work is complete.
