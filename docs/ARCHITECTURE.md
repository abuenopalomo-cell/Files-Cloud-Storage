# Architecture

## Design goals

1. End-to-end encryption is mandatory, not an optional premium feature.
2. Storage providers are replaceable without changing the client cryptography format.
3. The server stores ciphertext and minimal operational metadata only.
4. Quotas are enforced server-side using integer byte counts.
5. The local provider is for development and tests, not public production hosting.

## Components

- Web and Android clients: authenticate, encrypt, decrypt, and manage user-held keys.
- Client crypto foundation: Web Crypto AES-256-GCM chunk encryption, libsodium Argon2id key derivation, account master-key wrapping, and password/recovery unlock primitives. See CRYPTO_FORMAT.md.
- API: account authorization, object metadata, quota reservations, and signed upload/download coordination. These endpoints are not implemented yet.
- StorageProvider: opaque byte storage. Initial adapter: local filesystem. Planned adapters: S3-compatible and self-hosted.
- Database: account, object IDs, ciphertext sizes, plan, and quota usage. Filenames and directory structures should be encrypted client-side.
- Lunyx Automaton: code-generation and maintenance assistant, isolated from production credentials and user plaintext.

## Account key lifecycle (client-side foundation)

1. Client generates a random 256-bit account master key and opaque account ID.
2. Client derives a key-encryption key from the user's password with Argon2id and a random salt.
3. Client wraps the master key under the password-derived key.
4. Client generates an independent random recovery secret and wraps the same master key under it.
5. Client stores only the KDF descriptor and encrypted master-key envelopes remotely; the recovery secret stays with the user.
6. On unlock, the client unwraps the master key locally. The server never receives it.

The repository implements the cryptographic primitives and a key-bundle helper. Secure OS keystore persistence, recovery confirmation UX, device lifecycle, and a complete account authentication system remain unimplemented.

## Upload lifecycle (planned; uploads remain disabled)

1. Client generates a random per-file content key and opaque file ID.
2. Client encrypts file data in authenticated chunks.
3. Client wraps the content key under a key derived from the unlocked account master key.
4. API authorizes the account and reserves quota.
5. Client uploads ciphertext to the selected provider.
6. API commits object metadata and final byte usage.
7. Client verifies the completed object.

The API must never receive plaintext files, passwords, private decryption keys, master keys, or recovery material.

## Portability

All providers implement StorageProvider. Object IDs are opaque and provider-independent. A migration tool will copy ciphertext and verify byte counts and hashes before switching providers.

## Current implementation boundary

The repository has crypto primitives and tests, quota logic, a health-only API, and a local opaque-object adapter. It does not yet have secure key persistence, account authentication, database persistence, authenticated upload/download endpoints, web UI, or Android client. Do not treat this foundation as a deployable cloud storage service.
