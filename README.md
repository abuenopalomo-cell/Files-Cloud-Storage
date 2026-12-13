# Files Cloud Storage

Private-by-design cloud storage for the Lunyx ecosystem.

## Product plans

| Plan | Quota |
|---|---:|
| Free | 30 GB |
| Plus | 250 GB |
| Plus Max | 500 GB |
| Pro | 1 TB |

Quotas use decimal gigabytes (1 GB = 1,000,000,000 bytes).

## Current status

**Milestone 0.2 — accounts and quota foundation.** The repository contains client-side AES-256-GCM and Argon2id primitives, account master-key wrapping and recovery helpers, a Fastify API, PostgreSQL account/token/quota schema, hashed bearer-token authentication, encrypted key-bundle storage, and transactional quota reservations.

This is still a development foundation, not a production cloud service. Registration is automatically disabled when `NODE_ENV=production` because verified email/passkey enrollment, abuse controls, token lifecycle management, and operational security are not complete. There are no file upload/download endpoints. Do not upload personal or sensitive files.

The API stores email addresses in plaintext for account identification. It stores only the encrypted client key bundle, never the password, master key, or recovery secret. Object filenames and metadata must be encrypted by clients before any future object API accepts them.

## Development

Requirements: Node.js 22+, npm 10+, and PostgreSQL 16+.

```bash
npm install
cp .env.example .env
# Configure DATABASE_URL for a local PostgreSQL database.
npm run db:migrate
npm run typecheck
npm run build
npm test
npm run dev
```

The API exposes `GET /health`, account creation (development only), authenticated account/key-envelope endpoints, account usage, and quota reservation/release endpoints. A reservation only reserves capacity; it does not upload or store a file.

## API outline

- `POST /v1/accounts`: create a development account using an email and encrypted key bundle. Returns a random API bearer token once. The server stores only its SHA-256 hash.
- `GET /v1/account`: return the authenticated account and encrypted key bundle.
- `PUT /v1/account/crypto-envelope`: replace the encrypted key bundle.
- `GET /v1/account/usage`: return quota, used, reserved, and available bytes.
- `POST /v1/quota/reservations`: atomically reserve a positive byte count for 15 minutes.
- `DELETE /v1/quota/reservations/:reservationId`: release an active reservation owned by the authenticated account.

Send the API token as `Authorization: Bearer <token>`. Store it in secure device storage. It is not the E2EE password or a decryption key.

## Architecture

- API: Fastify + TypeScript.
- Database: PostgreSQL migrations for accounts, hashed API tokens, quota reservations, and future opaque encrypted-object metadata.
- Quota model: plan limits enforced transactionally with integer byte counts and account-row locks.
- Storage: provider interface; local adapter for development.
- Future providers: S3-compatible object storage and self-hosted storage.
- E2EE: Web Crypto AES-256-GCM, libsodium Argon2id, and a two-path account key bundle; see [CRYPTO_FORMAT.md](docs/CRYPTO_FORMAT.md) and [SECURITY.md](docs/SECURITY.md).
- Automation: Lunyx Automaton may propose code changes and run tests, but releases and infrastructure changes require human approval.

See [ARCHITECTURE.md](docs/ARCHITECTURE.md), [SECURITY.md](docs/SECURITY.md), and [ROADMAP.md](docs/ROADMAP.md).
