# Client cryptographic format (v1)

## Status

This milestone provides client-side authenticated chunk encryption, file-key wrapping, and password-derived key-encryption keys. It is an implementation foundation, **not a complete account/key-management system**. Upload endpoints remain disabled.

## Algorithms and data

- File content key: 32 random bytes generated on the client for each file.
- File ID: 16 random opaque bytes; never derive it from a filename.
- Content encryption: Web Crypto AES-256-GCM with a 128-bit authentication tag.
- Nonce: 12 fresh random bytes per encrypted chunk.
- Associated data: a versioned domain-separation label, file ID, and 64-bit big-endian chunk index.
- File-key wrapping: AES-256-GCM under a separate 32-byte key-encryption key, with a different associated-data label and the file ID.
- Password KDF: libsodium Argon2id v1.3, using the interactive baseline parameters exposed by the pinned libsodium build, a fresh 16-byte salt, and a 32-byte output.

The KDF descriptor (version, algorithm, ops limit, memory limit, and salt) must be stored with the encrypted key envelope. The salt is public, not secret. The password, derived key, and file content key must remain on the client.

The libsodium password KDF call is synchronous after initialization and may block its caller. Web clients must run it in a Web Worker. The current module validates that persisted parameters match the supported v1 profile; changing the profile requires a versioned migration.

The ciphertext stored or transmitted is the encrypted payload including the GCM authentication tag. The nonce and format version must be stored beside each chunk. The file ID and chunk index are authenticated context and must be retained for decryption.

## Required invariants

1. Generate a new random content key for every file.
2. Never reuse a nonce with the same AES-GCM key. The implementation generates a fresh 96-bit nonce for every encryption call. If a network retry is needed, resend the already-produced ciphertext; do not re-encrypt different content under the same key.
3. Keep the key-encryption key separate from the file content key.
4. Never send plaintext, file keys, wrapping keys, passwords, or recovery material to the API.
5. Authenticate ordering and identity: decrypt with the same file ID and chunk index used during encryption.
6. Treat any authentication failure as a hard failure; never return partially trusted plaintext.
7. Do not silently change KDF parameters or lose the descriptor needed to reproduce a key.

## Not implemented yet

- Master-key hierarchy and secure root-key storage.
- Recovery codes/keys and recovery flow.
- Key rotation, device enrollment/revocation, and authenticated sharing.
- Streaming file/chunk orchestration, manifest format, resumable upload protocol, and independent cryptographic review.

The wrapping API accepts an already-derived key-encryption key. Password derivation is available separately in password-kdf.ts. Do not expose password login or production uploads until the missing key-management work is complete.
