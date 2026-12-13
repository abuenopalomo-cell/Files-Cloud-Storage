import Fastify, { type FastifyReply, type FastifyRequest } from "fastify";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { quotaFor } from "./plans.js";
import type { AccountRecord, AccountRepository } from "./accounts/types.js";

const MAX_ENVELOPE_BYTES = 16 * 1024;
const RESERVATION_TTL_SECONDS = 15 * 60;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

interface ServerOptions {
  repository?: AccountRepository;
  allowRegistration?: boolean;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseEncryptedBundle(value: unknown): Record<string, unknown> | null {
  if (!isRecord(value) || value.version !== 1) return null;
  if (!("passwordKdf" in value) ||
      !("passwordWrappedMasterKey" in value) ||
      !("recoveryWrappedMasterKey" in value) ||
      !("accountId" in value)) return null;
  // A raw recovery secret or plaintext key must never be sent to this API.
  if ("recoveryKey" in value || "masterKey" in value || "plaintext" in value) return null;
  if (Buffer.byteLength(JSON.stringify(value), "utf8") > MAX_ENVELOPE_BYTES) return null;
  return value;
}

function parseEncryptedMetadata(value: unknown): Record<string, unknown> | null {
  if (!isRecord(value) || value.version !== 1 ||
      typeof value.fileId !== "string" ||
      typeof value.nonce !== "string" || typeof value.ciphertext !== "string") return null;
  // Opaque 128-bit file ID, 96-bit AES-GCM nonce, and ciphertext+tag are base64url.
  if (!/^[A-Za-z0-9_-]{22}$/.test(value.fileId) ||
      !/^[A-Za-z0-9_-]{16}$/.test(value.nonce) ||
      !/^[A-Za-z0-9_-]{22,20000}$/.test(value.ciphertext)) return null;
  if (Buffer.byteLength(JSON.stringify(value), "utf8") > MAX_ENVELOPE_BYTES) return null;
  return value;
}

function hashToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

function bearerToken(request: FastifyRequest): string | null {
  const header = request.headers.authorization;
  if (typeof header !== "string") return null;
  const match = /^Bearer (lyx_[A-Za-z0-9_-]{40,})$/.exec(header);
  return match?.[1] ?? null;
}

function setNoStore(reply: FastifyReply): void {
  reply.header("cache-control", "no-store");
  reply.header("pragma", "no-cache");
}

function accountView(account: AccountRecord) {
  return {
    id: account.id,
    email: account.email,
    plan: account.plan,
    quotaBytes: quotaFor(account.plan).toString(),
    usedBytes: account.usedBytes.toString(),
    reservedBytes: account.reservedBytes.toString(),
    encryptedKeyBundle: account.encryptedKeyBundle,
    createdAt: account.createdAt,
  };
}

export function buildServer(options: ServerOptions = {}) {
  const app = Fastify({ logger: true, bodyLimit: MAX_ENVELOPE_BYTES + 4096 });
  const repository = options.repository;
  const allowRegistration = options.allowRegistration ?? process.env.NODE_ENV !== "production";

  app.get("/health", async () => ({
    status: "ok",
    service: "files-cloud-storage",
    milestone: "0.2-accounts-postgres",
    databaseConfigured: Boolean(repository),
  }));

  async function requireAccount(request: FastifyRequest, reply: FastifyReply): Promise<AccountRecord | null> {
    if (!repository) {
      setNoStore(reply);
      reply.code(503).send({ error: "account_service_unavailable" });
      return null;
    }
    const token = bearerToken(request);
    if (!token) {
      setNoStore(reply);
      reply.code(401).send({ error: "unauthorized" });
      return null;
    }
    const account = await repository.findAccountByTokenHash(hashToken(token));
    if (!account) {
      setNoStore(reply);
      reply.code(401).send({ error: "unauthorized" });
      return null;
    }
    return account;
  }

  app.post("/v1/accounts", async (request, reply) => {
    setNoStore(reply);
    if (!repository) return reply.code(503).send({ error: "account_service_unavailable" });
    if (!allowRegistration) return reply.code(403).send({ error: "registration_disabled" });

    const body = request.body;
    if (!isRecord(body) || typeof body.email !== "string") {
      return reply.code(400).send({ error: "invalid_request" });
    }
    const email = body.email.trim().toLowerCase();
    if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return reply.code(400).send({ error: "invalid_email" });
    }
    const encryptedKeyBundle = parseEncryptedBundle(body.encryptedKeyBundle);
    if (!encryptedKeyBundle) {
      return reply.code(400).send({ error: "invalid_encrypted_key_bundle" });
    }

    const token = `lyx_${randomBytes(32).toString("base64url")}`;
    try {
      const account = await repository.createAccount({
        id: randomUUID(),
        email,
        tokenHash: hashToken(token),
        encryptedKeyBundle,
      });
      return reply.code(201).send({
        account: accountView(account),
        apiToken: token,
        tokenWarning: "This token is shown once. Store it in secure device storage; it cannot be recovered by the server.",
      });
    } catch (error) {
      if (isRecord(error) && error.code === "23505") {
        return reply.code(409).send({ error: "email_already_registered" });
      }
      request.log.error({ err: error }, "account creation failed");
      return reply.code(500).send({ error: "internal_error" });
    }
  });

  app.get("/v1/account", async (request, reply) => {
    setNoStore(reply);
    const account = await requireAccount(request, reply);
    if (!account) return;
    return { account: accountView(account) };
  });

  app.post("/v1/account/tokens/rotate", async (request, reply) => {
    setNoStore(reply);
    const account = await requireAccount(request, reply);
    if (!account || !repository) return;
    const currentToken = bearerToken(request);
    if (!currentToken) return reply.code(401).send({ error: "unauthorized" });
    const newToken = `lyx_${randomBytes(32).toString("base64url")}`;
    const rotated = await repository.rotateToken(account.id, hashToken(currentToken), hashToken(newToken));
    if (!rotated) return reply.code(401).send({ error: "token_rotation_failed" });
    return reply.code(200).send({
      apiToken: newToken,
      tokenWarning: "The previous token has been revoked. Store this token in secure device storage; it is shown once.",
    });
  });

  app.delete("/v1/account/tokens/current", async (request, reply) => {
    setNoStore(reply);
    const account = await requireAccount(request, reply);
    if (!account || !repository) return;
    const currentToken = bearerToken(request);
    if (!currentToken) return reply.code(401).send({ error: "unauthorized" });
    const revoked = await repository.revokeToken(account.id, hashToken(currentToken));
    if (!revoked) return reply.code(401).send({ error: "token_revocation_failed" });
    return reply.code(204).send();
  });

  app.put("/v1/account/crypto-envelope", async (request, reply) => {
    setNoStore(reply);
    const account = await requireAccount(request, reply);
    if (!account || !repository) return;
    if (!isRecord(request.body)) return reply.code(400).send({ error: "invalid_request" });
    const encryptedKeyBundle = parseEncryptedBundle(request.body.encryptedKeyBundle);
    if (!encryptedKeyBundle) return reply.code(400).send({ error: "invalid_encrypted_key_bundle" });
    await repository.updateEncryptedKeyBundle(account.id, encryptedKeyBundle);
    return reply.code(204).send();
  });

  app.get("/v1/account/usage", async (request, reply) => {
    setNoStore(reply);
    const account = await requireAccount(request, reply);
    if (!account || !repository) return;
    const current = await repository.getUsage(account.id);
    if (!current) return reply.code(404).send({ error: "account_not_found" });
    return {
      plan: current.plan,
      quotaBytes: quotaFor(current.plan).toString(),
      usedBytes: current.usedBytes.toString(),
      reservedBytes: current.reservedBytes.toString(),
      availableBytes: (quotaFor(current.plan) - current.usedBytes - current.reservedBytes).toString(),
    };
  });

  app.post("/v1/quota/reservations", async (request, reply) => {
    setNoStore(reply);
    const account = await requireAccount(request, reply);
    if (!account || !repository) return;
    if (!isRecord(request.body) || typeof request.body.bytes !== "string" ||
        !/^[1-9][0-9]{0,14}$/.test(request.body.bytes)) {
      return reply.code(400).send({ error: "invalid_reservation_size" });
    }
    const bytes = BigInt(request.body.bytes);
    const reservation = await repository.reserveQuota(
      account.id,
      bytes,
      RESERVATION_TTL_SECONDS,
    );
    if (!reservation) {
      return reply.code(409).send({ error: "quota_exceeded_or_account_missing" });
    }
    return reply.code(201).send({
      reservationId: reservation.id,
      bytes: reservation.bytes.toString(),
      expiresAt: reservation.expiresAt,
      status: "reserved",
    });
  });

  app.delete("/v1/quota/reservations/:reservationId", async (request, reply) => {
    setNoStore(reply);
    const account = await requireAccount(request, reply);
    if (!account || !repository) return;
    const params = request.params as { reservationId?: string };
    if (!params.reservationId || !UUID_PATTERN.test(params.reservationId)) {
      return reply.code(400).send({ error: "invalid_reservation_id" });
    }
    const released = await repository.releaseQuota(account.id, params.reservationId);
    if (!released) return reply.code(404).send({ error: "reservation_not_found" });
    return reply.code(204).send();
  });

  app.post("/v1/objects/metadata", async (request, reply) => {
    setNoStore(reply);
    const account = await requireAccount(request, reply);
    if (!account || !repository) return;
    if (!isRecord(request.body) ||
        typeof request.body.reservationId !== "string" ||
        !UUID_PATTERN.test(request.body.reservationId) ||
        typeof request.body.ciphertextBytes !== "string" ||
        !/^[1-9][0-9]{0,14}$/.test(request.body.ciphertextBytes)) {
      return reply.code(400).send({ error: "invalid_object_metadata_request" });
    }
    const encryptedMetadata = parseEncryptedMetadata(request.body.encryptedMetadata);
    if (!encryptedMetadata) {
      return reply.code(400).send({ error: "invalid_encrypted_metadata" });
    }
    const object = await repository.createPendingObject({
      accountId: account.id,
      reservationId: request.body.reservationId,
      encryptedMetadata,
      ciphertextBytes: BigInt(request.body.ciphertextBytes),
    });
    if (!object) {
      return reply.code(409).send({ error: "reservation_invalid_or_too_small" });
    }
    return reply.code(201).send({
      id: object.id,
      ciphertextBytes: object.ciphertextBytes.toString(),
      state: object.state,
      createdAt: object.createdAt,
    });
  });

  app.get("/v1/objects/metadata", async (request, reply) => {
    setNoStore(reply);
    const account = await requireAccount(request, reply);
    if (!account || !repository) return;
    const objects = await repository.listObjects(account.id);
    return {
      objects: objects.map((object) => ({
        id: object.id,
        encryptedMetadata: object.encryptedMetadata,
        ciphertextBytes: object.ciphertextBytes.toString(),
        state: object.state,
        createdAt: object.createdAt,
      })),
    };
  });

  app.get("/v1/objects/metadata/:objectId", async (request, reply) => {
    setNoStore(reply);
    const account = await requireAccount(request, reply);
    if (!account || !repository) return;
    const params = request.params as { objectId?: string };
    if (!params.objectId || !UUID_PATTERN.test(params.objectId)) {
      return reply.code(400).send({ error: "invalid_object_id" });
    }
    const object = await repository.getObject(account.id, params.objectId);
    if (!object) return reply.code(404).send({ error: "object_not_found" });
    return {
      id: object.id,
      encryptedMetadata: object.encryptedMetadata,
      ciphertextBytes: object.ciphertextBytes.toString(),
      state: object.state,
      createdAt: object.createdAt,
    };
  });

  app.delete("/v1/objects/metadata/:objectId", async (request, reply) => {
    setNoStore(reply);
    const account = await requireAccount(request, reply);
    if (!account || !repository) return;
    const params = request.params as { objectId?: string };
    if (!params.objectId || !UUID_PATTERN.test(params.objectId)) {
      return reply.code(400).send({ error: "invalid_object_id" });
    }
    const deleted = await repository.deleteObject(account.id, params.objectId);
    if (!deleted) return reply.code(404).send({ error: "object_not_found" });
    return reply.code(204).send();
  });

  return app;
}

if (process.argv[1] !== undefined &&
    import.meta.url === new URL(`file://${process.argv[1]}`).href) {
  const start = async () => {
    const databaseUrl = process.env.DATABASE_URL;
    let pool: import("pg").Pool | undefined;
    let repository: AccountRepository | undefined;
    if (databaseUrl) {
      const { Pool } = await import("pg");
      const { PgAccountRepository } = await import("./accounts/postgres.js");
      pool = new Pool({ connectionString: databaseUrl, max: 5 });
      repository = new PgAccountRepository(pool);
    }
    const app = buildServer(repository ? { repository } : {});
    if (pool) app.addHook("onClose", async () => pool?.end());
    const host = process.env.HOST ?? "127.0.0.1";
    const port = Number(process.env.PORT ?? "8787");
    await app.listen({ host, port });
  };
  start().catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  });
}
