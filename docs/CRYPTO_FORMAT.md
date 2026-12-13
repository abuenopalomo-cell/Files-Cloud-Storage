# Client cryptographic format (v1)

## Status

This milestone provides client-side authenticated chunk encryption, password-derived key-encryption keys, and an account master-key bundle with independent password and recovery wraps. It is an implementation foundation, **not a complete account/key-management system**. Upload endpoints remain disabled.

## Algorithms and data

- Account ID and file ID: 16 random opaque bytes; never derive them from names or email addresses.
- Account master key and per-file content key: independent random 32-byte secrets.
- Content encryption and key wrapping: Web Crypto AES-256-GCM with a 128-bit authentication tag and fresh 12-byte random nonces.
- Chunk associated data: versioned domain-separation label, file ID, and 64-bit big-endian chunk index.
- Master-key associated data: a separate versioned label and account ID.
- Password KDF: libsodium Argon2id v1.3, using the interactive baseline parameters exposed by the pinned libsodium build, a fresh 16-byte salt, and a 32-byte output.
- Recovery secret: independent random 32-byte key, exportable as a LYX-REC1 URL-safe Base64 code.

The account key bundle contains the public account ID, KDF descriptor (version, algorithm, ops limit, memory limit, and salt), and two encrypted copies of the master key: one unlocked by the password-derived key and one by the recovery secret. The recovery secret itself is returned separately and must never be uploaded.

The KDF descriptor must be stored with the encrypted key envelope. The salt is public, not secret. The password, derived key, master key, recovery secret, and file content keys must remain on the client.

The libsodium password KDF call is synchronous after initialization and may block its caller. Web clients must run it in a Web Worker. The current module validates that persisted parameters match the supported v1 profile; changing the profile requires a versioned migration.

## Required invariants

1. Generate a new random master key for each account and a new random content key for every file.
2. Never reuse a nonce with the same AES-GCM key. If a network retry is needed, resend the already-produced ciphertext; do not re-encrypt different content under the same key.
3. Keep the password-derived key, recovery key, master key, and file keys separate.
4. Never send plaintext, passwords, derived keys, master keys, recovery secrets, or file keys to the API.
5. Authenticate ordering and identity: decrypt with the same file/account ID and chunk index used during encryption.
6. Treat any authentication failure as a hard failure; never return partially trusted plaintext.
7. Do not silently change KDF parameters or lose the descriptor needed to reproduce a key.
8. Show the recovery code once and require the user to save it offline. If it is lost and the password is unavailable, the master key and files cannot be recovered.

## Not implemented yet

- Secure persistence and platform keystore integration for unlocked master keys.
- Recovery confirmation UX and safe device-to-device migration.
- Key rotation, device enrollment/revocation, and authenticated sharing.
- Streaming file/chunk orchestration, manifest format, resumable upload protocol, and independent cryptographic review.

Do not expose password login or production uploads until the missing account controls, key lifecycle, and security review are complete.
