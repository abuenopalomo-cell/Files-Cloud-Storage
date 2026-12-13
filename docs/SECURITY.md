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

- src/crypto/file-crypto.ts uses Web Crypto AES-256-GCM for client-side chunk encryption, metadata encryption, and authenticated key wrapping.
- Each file uses a random 256-bit content key and opaque 128-bit file ID.
- Each chunk and metadata envelope receives a fresh 96-bit nonce. Associated data uses distinct versioned labels and includes the file ID and, for chunks, the chunk index.
- src/crypto/password-kdf.ts derives a 256-bit key-encryption key with libsodium Argon2id using the interactive baseline parameters and a fresh 16-byte salt.
- src/crypto/key-bundle.ts wraps the account master key independently under the password-derived key and a random 256-bit recovery secret.
- Recovery secrets can be exported as a versioned URL-safe Base64 code. The code is secret and must never be uploaded or logged.
- Fastify account routes authenticate with random 256-bit bearer tokens. Only SHA-256 token hashes are stored in PostgreSQL.
- PostgreSQL migrations define accounts, token hashes, quota reservations, and encrypted-object metadata.
- Quota reservation/release operations use transactions and account-row locks. Reservation IDs and metadata operations are scoped to their owning account.
- CI runs PostgreSQL 16 and tests concurrent reservations against the actual database.

## Important limits

- Email addresses are stored in plaintext by the API.
- Development account registration is disabled automatically when NODE_ENV=production. Do not enable production registration until verified enrollment, abuse controls, token rotation/revocation, rate limits, HTTPS deployment, and incident handling exist.
- API bearer tokens are authentication credentials, not E2EE keys. The raw token is returned once and only its SHA-256 hash is stored. Clients must store it in secure OS-backed storage.
- The encrypted key-bundle JSON must contain ciphertext and public KDF metadata only. Never include a raw recovery secret, password, or master key.
- The metadata API accepts only a versioned base64url AES-GCM envelope containing an opaque 128-bit file ID, 96-bit nonce, and ciphertext+tag. It cannot prove the client encrypted the data; this is a client/server contract.
- Metadata records remain pending and do not mean file bytes have been uploaded or quota consumed.

## Not implemented — blocks production uploads

- Secure persistence and platform keystore integration for unlocked master keys and API tokens.
- Recovery confirmation UX, account enrollment, and device-to-device migration.
- Token rotation/revocation, verified email/passkey enrollment, rate limiting, and abuse prevention.
- Key rotation, device enrollment/revocation, and authenticated sharing.
- Client streaming/manifest format and resumable upload orchestration.
- Object storage upload/download endpoints, quota commit/reconciliation, and storage lifecycle controls.
- Independent security review and documented backup/restore drills.

The API must never receive passwords or key material. Do not expose production upload endpoints until the missing controls and review are complete.

## Operational controls required before production

- HTTPS only in production.
- Strict account-level authorization on every object operation.
- Upload size limits, rate limits, and atomic quota reservations.
- No public object listing or public write access to storage.
- Secrets only in a secret manager; never in Git.
- Backups and tested restore procedures.
- Security incident and account deletion procedures.

Until these controls and the missing key-management components are complete, keep uploads disabled and do not store personal or sensitive files in this project.
