# Architecture

## Design goals

1. End-to-end encryption is mandatory, not an optional premium feature.
2. Storage providers are replaceable without changing the client cryptography format.
3. The server stores ciphertext and minimal operational metadata only.
4. Quotas are enforced transactionally using integer byte counts.
5. The local provider is for development and tests, not public production hosting.

## Components

- Web and Android clients: authenticate, encrypt, decrypt, and manage user-held keys.
- Client crypto foundation: Web Crypto AES-256-GCM chunk encryption, libsodium Argon2id key derivation, account master-key wrapping, encrypted metadata, and password/recovery unlock primitives.
- API: Fastify account endpoints, bearer-token authentication, encrypted key-bundle storage, encrypted metadata CRUD, usage reporting, and quota reservation/release.
- PostgreSQL: accounts, token hashes, quota reservations, and encrypted-object metadata.
- StorageProvider: opaque byte storage. Initial adapter: local filesystem. Planned adapters: S3-compatible and self-hosted.
- Lunyx Automaton: code-generation and maintenance assistant, isolated from production credentials and user plaintext.

## Account authentication boundary

The current development API issues a random 256-bit bearer token once at account creation and stores only its SHA-256 hash. The client must store the token in secure OS-backed storage. The bearer token authenticates API requests; it is not an E2EE password or a decryption key.

The API stores account email in plaintext. The encrypted key bundle is opaque JSON and must contain only ciphertext and public KDF metadata. The server must never receive the password, raw master key, recovery secret, or file keys.

Self-service registration is disabled automatically in production. Verified email/passkey enrollment, token rotation/revocation, abuse controls, and a mature session/device lifecycle are still required.

## Encrypted metadata

Clients encrypt filenames and other sensitive metadata with AES-256-GCM before sending it to the API. The metadata envelope carries a version, an opaque 128-bit file ID, a fresh 96-bit nonce, and base64url-encoded ciphertext plus authentication tag. Associated data uses a domain-separated label and the opaque file ID, so a record cannot be moved to another file ID and still decrypt.

The API validates the envelope's outer shape and stores it as opaque JSON. It cannot verify the encrypted content and never receives plaintext filenames or folder names. Metadata CRUD is scoped to the authenticated account. Metadata records are pending and tied to an active quota reservation; they do not represent a completed upload.

## Account key lifecycle (client-side foundation)

1. Client generates a random 256-bit account master key and opaque account ID.
2. Client derives a key-encryption key from the user's password with Argon2id and a random salt.
3. Client wraps the master key under the password-derived key.
4. Client generates an independent random recovery secret and wraps the same master key under it.
5. Client sends only the encrypted master-key envelopes and public KDF descriptor to the API; the recovery secret stays with the user.
6. On unlock, the client unwraps the master key locally.

Secure OS keystore persistence, recovery confirmation UX, device lifecycle, and a complete production account authentication system remain unimplemented.

## Quota reservation lifecycle

1. Authenticated client requests a reservation using a decimal byte-count string.
2. PostgreSQL locks the account row and expires stale reservations.
3. The transaction checks used + reserved + requested bytes against the account plan.
4. If capacity is available, a 15-minute reservation is created and reserved bytes are incremented atomically.
5. The owning account can release its active reservation. Reservations cannot be released across accounts.
6. A later upload service must commit actual ciphertext bytes and reconcile the reservation; this step is not implemented.

Reservations do not imply that a file has been uploaded. There is deliberately no upload/download route in this milestone.

## Planned upload lifecycle (uploads remain disabled)

1. Client generates a random per-file content key and opaque file ID.
2. Client encrypts file data and sensitive metadata in authenticated chunks.
3. Client wraps the content key under a key derived from the unlocked account master key.
4. API authorizes the account and reserves quota.
5. Client uploads ciphertext to the selected provider.
6. API commits object metadata and final byte usage.
7. Client verifies the completed object.

The API must never receive plaintext files, passwords, private decryption keys, master keys, or recovery material.

## Portability

All providers implement StorageProvider. Object IDs are opaque and provider-independent. A migration tool will copy ciphertext and verify byte counts and hashes before switching providers.

## Current implementation boundary

The repository has crypto primitives and tests, a health endpoint, PostgreSQL account and quota services, hashed bearer-token authentication, account-scoped encrypted metadata CRUD, and a local opaque-object adapter. It does not yet have verified production enrollment, token revocation, secure key persistence, object upload/download endpoints, a web UI, or an Android client. Do not treat this foundation as a deployable cloud storage service.
