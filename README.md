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

**Milestone 0.1 — foundation in progress.** This repository currently contains the initial API, plan/quota model, local opaque-object storage adapter, tests, and design documents. It is not a production cloud service and must not be used for real user files yet.

End-to-end encryption (E2EE) is a release requirement. The server must only receive ciphertext; client-side key management and authenticated encryption must be implemented and independently tested before uploads are exposed.

## Development

Requirements: Node.js 22+ and npm 10+.

```bash
npm install
npm run typecheck
npm test
npm run dev
```

The API currently exposes only `GET /health`. It does not expose public upload, download, account, or billing endpoints.

## Architecture

- API: Fastify + TypeScript.
- Quota model: plan limits enforced in bytes.
- Storage: provider interface; local adapter for development.
- Future providers: S3-compatible object storage and self-hosted storage.
- E2EE: client-side encryption only; see [SECURITY.md](docs/SECURITY.md).
- Automation: Lunyx Automaton may propose code changes and run tests, but releases and infrastructure changes require human approval.

See [ARCHITECTURE.md](docs/ARCHITECTURE.md), [SECURITY.md](docs/SECURITY.md), and [ROADMAP.md](docs/ROADMAP.md).
