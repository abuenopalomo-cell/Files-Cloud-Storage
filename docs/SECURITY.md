# Security requirements

## Non-negotiable E2EE rules

- Encryption and decryption happen on trusted client devices.
- The server must never receive plaintext file contents, content keys, recovery keys, or private identity keys.
- Filenames, folder names, previews, and sensitive metadata must be encrypted client-side.
- Use a reviewed cryptographic library and authenticated encryption; do not design custom cryptography.
- Use per-file random keys and a documented key-wrapping hierarchy.
- Provide a recovery mechanism that remains under user control. If all recovery material is lost, the service cannot restore plaintext.
- Shared links must carry decryption material in a URL fragment or another channel that is not sent to the server.
- Avoid logging tokens, filenames, keys, or file contents.

## Implementation status

E2EE is **not implemented yet** in milestone 0.1. The current API exposes only a health endpoint and the local storage adapter accepts opaque bytes. Do not upload personal or sensitive files.

Before enabling uploads, implement and test:
- client-side authenticated chunk encryption;
- password-based key derivation with a suitable memory-hard KDF;
- key rotation and recovery;
- device enrollment and revocation;
- authenticated sharing;
- tamper, truncation, replay, and wrong-key tests;
- independent security review.

## Operational controls

- HTTPS only in production.
- Strict account-level authorization on every object operation.
- Upload size limits, rate limits, and quota reservations.
- No public object listing.
- No public write access to storage.
- Secrets only in a secret manager; never in Git.
- Backups and restore drills.
- Security incidents and account deletion procedures.
