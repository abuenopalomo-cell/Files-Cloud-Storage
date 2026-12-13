# Security requirements

## Non-negotiable E2EE rules

- Encryption and decryption happen on trusted client devices.
- The server must never receive plaintext file contents, content keys, recovery keys, passwords, or private identity keys.
- Filenames, folder names, previews, and sensitive metadata must be encrypted client-side.
- Use reviewed cryptographic primitives and authenticated encryption; do not design custom cryptography.
- Use independent random per-file content keys and a documented key-wrapping hierarchy.
- Provide a recovery mechanism that remains under user control. If all recovery material is lost, the service cannot restore plaintext.
- Shared links must carry decryption material in a URL fragment or another channel that is not sent to the server.
- Avoid logging tokens, filenames, keys, or file contents.

## Implemented foundation

- src/crypto/file-crypto.ts uses Web Crypto AES-256-GCM for client-side chunk encryption.
- Each file uses a random 256-bit content key and opaque 128-bit file ID.
- Each chunk receives a fresh 96-bit nonce; the file ID and chunk index are authenticated as associated data.
- File-key wrapping is supported with a separate 256-bit key-encryption key and domain-separated associated data.
- src/crypto/password-kdf.ts derives a 256-bit key-encryption key with libsodium Argon2id using the interactive baseline parameters and a fresh 16-byte salt.
- KDF descriptors retain the algorithm and cost parameters needed to reproduce the derived key.
- Automated tests cover chunk round trips, empty chunks, nonce freshness, ciphertext tampering, wrong keys, context binding, KDF determinism, and local storage path validation.

This is only a cryptographic primitive layer. It is not yet a complete E2EE product or an audited implementation. The Argon2id wrapper is synchronous after initialization; web clients must run it in a Worker to avoid blocking the UI.

## Not implemented — blocks production uploads

- Master-key hierarchy and secure root-key storage.
- Recovery codes/keys, recovery flow, key rotation, device enrollment/revocation, and authenticated sharing.
- Client streaming/manifest format and resumable upload orchestration.
- Account authentication, object authorization, quota reservation/commit, and abuse controls.
- Independent security review and documented recovery/restore drills.

The key-wrapping function accepts an already-derived key-encryption key. It does not derive keys from passwords itself. Do not send passwords or key material to the API.

## Operational controls required before production

- HTTPS only in production.
- Strict account-level authorization on every object operation.
- Upload size limits, rate limits, and atomic quota reservations.
- No public object listing or public write access to storage.
- Secrets only in a secret manager; never in Git.
- Backups and tested restore procedures.
- Security incident and account deletion procedures.

Until these controls and the missing key-management components are complete, keep upload endpoints disabled and do not store personal or sensitive files in this project.
