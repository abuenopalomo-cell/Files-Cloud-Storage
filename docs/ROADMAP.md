# Roadmap

## 0.1 — Foundation (current)
- [x] Repository structure and development scripts
- [x] Fastify health endpoint
- [x] Plan quota model
- [x] Local opaque-object storage adapter
- [x] Initial tests and CI
- [ ] Run CI and verify on the developer device

## 0.2 — Client cryptography
- [ ] Select and pin a maintained cryptographic library
- [ ] Authenticated chunked file encryption
- [ ] Key hierarchy, recovery, and device enrollment
- [ ] Cross-platform test vectors
- [ ] Security review before any real user data

## 0.3 — Accounts and metadata
- [ ] Authentication and session management
- [ ] Database schema and migrations
- [ ] Encrypted metadata model
- [ ] Quota reservations and concurrent upload safety

## 0.4 — Storage adapters
- [ ] S3-compatible provider
- [ ] Local-to-S3 migration tool
- [ ] Multipart and resumable uploads
- [ ] Integrity verification and lifecycle policies

## 0.5 — Clients
- [ ] Web file manager
- [ ] Android client
- [ ] Sharing and synchronization

## 1.0 — Production readiness
- [ ] Independent security assessment
- [ ] Backups and restore tests
- [ ] Monitoring, abuse prevention, and support process
- [ ] Verified storage and bandwidth economics
- [ ] Adult-supervised legal, privacy, and billing setup
- [ ] Controlled public launch
