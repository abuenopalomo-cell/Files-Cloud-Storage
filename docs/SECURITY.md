# Security requirements

## Non-negotiable E2EE rules

- Encryption and decryption happen on trusted client devices.
- The server must never receive plaintext file contents, content keys, master keys, recovery keys, passwords, or private identity keys.
- Filenames, folder names, previews, and sensitive metadata must be encrypted client-side.
- Use reviewed cryptographic primitives and authenticated encryption; do not design custom cryptography.
- Use independent random per-account master keys and per-file content keys.
- Recovery material remains under user control. If both the password and recovery material are lost, the service cannot restore plaintext.
- Shared links must carry decryption material in a URL fragment or another channel that is not sent to the server.
- Avoid logging tokens, filenames, keys, passwords, or file contents.

## Implemented foundation

- src/crypto/file-crypto.ts uses Web Crypto AES-256-GCM for client-side chunk encryption and authenticated key wrapping.
- Each file uses a random 256-bit content key and opaque 128-bit file ID.
- Each account uses a random 256-bit master key and opaque 128-bit account ID.
- Each chunk receives a fresh 96-bit nonce; the file ID and chunk index are authenticated as associated data.
- src/crypto/password-kdf.ts derives a 256-bit key-encryption key with libsodium Argon2id using the interactive baseline parameters and a fresh 16-byte salt.
- src/crypto/key-bundle.ts wraps the account master key independently under the password-derived key and a random 256-bit recovery secret.
- Recovery secrets can be exported as a versioned URL-safe Base64 code. The code is secret and must never be uploaded or logged.
- Automated tests cover chunk integrity, key wrapping, KDF determinism, password and recovery unlock, recovery-code encoding, and local storage path validation.

This is only a cryptographic primitive layer. It is not yet a complete E2EE product or an audited implementation. The Argon2id wrapper is synchronous after initialization; web clients must run it in a Worker.

## Not implemented — blocks production uploads

- Secure persistence and platform keystore integration for unlocked master keys.
- Recovery confirmation UX, account enrollment, and device-to-device migration.
- Key rotation, device enrollment/revocation, and authenticated sharing.
- Client streaming/manifest format and resumable upload orchestration.
- Account authentication, object authorization, quota reservation/commit, and abuse controls.
- Independent security review and documented recovery/restore drills.

The API must never receive passwords or key material. Do not expose production upload endpoints until the missing controls and review are complete.

## Operational controls required before production

- HTTPS only in production.
- Strict account-level authorization on every object operation.
- Upload size limits, rate limits, and atomic quota reservations.
- No public object listing or public write access to storage.
- Secrets only in a secret manager; never in Git.
- Backups and tested restore procedures.
- Security incident and account deletion procedures.

Until these controls and the missing key-management components are complete, keep upload endpoints disabled and do not store personal or sensitive files in this project.
