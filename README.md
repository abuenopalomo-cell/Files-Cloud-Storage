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

**Milestone 0.1 — development foundation.** The repository contains a health-only Fastify API, plan/quota model, local opaque-object storage adapter, browser-compatible AES-256-GCM chunk encryption, libsodium Argon2id key derivation, account master-key wrapping, and password/recovery unlock primitives.

This is not a production cloud service. There are no account or upload/download endpoints, no secure platform key storage or complete device/recovery UX, no database, and no web/Android client yet. Do not upload personal or sensitive files.

End-to-end encryption (E2EE) is mandatory. The API must only receive ciphertext; the remaining client key lifecycle, account controls, and independent security review are release blockers.

## Development

Requirements: Node.js 22+ and npm 10+.

```bash
npm install
npm run typecheck
npm run build
npm test
npm run dev
```

The API currently exposes only GET /health. It does not expose public upload, download, account, or billing endpoints.

## Architecture

- API: Fastify + TypeScript.
- Quota model: plan limits enforced in bytes.
- Storage: provider interface; local adapter for development.
- Future providers: S3-compatible object storage and self-hosted storage.
- E2EE: Web Crypto AES-256-GCM, libsodium Argon2id, and a two-path account key bundle; see [CRYPTO_FORMAT.md](docs/CRYPTO_FORMAT.md) and [SECURITY.md](docs/SECURITY.md).
- Automation: Lunyx Automaton may propose code changes and run tests, but releases and infrastructure changes require human approval.

See [ARCHITECTURE.md](docs/ARCHITECTURE.md), [SECURITY.md](docs/SECURITY.md), and [ROADMAP.md](docs/ROADMAP.md).
