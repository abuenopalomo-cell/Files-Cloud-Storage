import { createHash, randomUUID } from "node:crypto";
import { afterEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { buildServer } from "../src/server.js";
import { quotaFor } from "../src/plans.js";
import type {
  AccountRecord,
  AccountRepository,
  NewAccountInput,
  NewEncryptedObjectInput,
  EncryptedObjectRecord,
  QuotaReservation,
} from "../src/accounts/types.js";

const bundle = {
  version: 1,
  accountId: "opaque-client-id",
  passwordKdf: { version: 1, algorithm: "argon2id13" },
  passwordWrappedMasterKey: { version: 1, nonce: "ciphertext-only", ciphertext: "opaque" },
  recoveryWrappedMasterKey: { version: 1, nonce: "ciphertext-only", ciphertext: "opaque" },
};

class FakeAccountRepository implements AccountRepository {
  readonly accounts = new Map<string, AccountRecord>();
  readonly tokenHashes = new Map<string, string>();
  readonly reservations = new Map<string, { accountId: string; bytes: bigint; active: boolean }>();
  readonly objects = new Map<string, EncryptedObjectRecord & { accountId: string }>();

  async createAccount(input: NewAccountInput): Promise<AccountRecord> {
    if ([...this.accounts.values()].some((account) => account.email === input.email)) {
      throw Object.assign(new Error("duplicate email"), { code: "23505" });
    }
    const account: AccountRecord = {
      id: input.id,
      email: input.email,
      plan: "free",
      usedBytes: 0n,
      reservedBytes: 0n,
      encryptedKeyBundle: input.encryptedKeyBundle,
      createdAt: new Date().toISOString(),
    };
    this.accounts.set(account.id, account);
    this.tokenHashes.set(input.tokenHash, account.id);
    return account;
  }

  async findAccountByTokenHash(tokenHash: string): Promise<AccountRecord | null> {
    const id = this.tokenHashes.get(tokenHash);
    return id ? this.accounts.get(id) ?? null : null;
  }

  async rotateToken(accountId: string, currentTokenHash: string, newTokenHash: string): Promise<boolean> {
    if (this.tokenHashes.get(currentTokenHash) !== accountId) return false;
    this.tokenHashes.delete(currentTokenHash);
    this.tokenHashes.set(newTokenHash, accountId);
    return true;
  }

  async revokeToken(accountId: string, tokenHash: string): Promise<boolean> {
    if (this.tokenHashes.get(tokenHash) !== accountId) return false;
    this.tokenHashes.delete(tokenHash);
    return true;
  }

  async updateEncryptedKeyBundle(accountId: string, value: Record<string, unknown>): Promise<void> {
    const account = this.accounts.get(accountId);
    if (account) account.encryptedKeyBundle = value;
  }

  async getUsage(accountId: string): Promise<AccountRecord | null> {
    return this.accounts.get(accountId) ?? null;
  }

  async reserveQuota(accountId: string, bytes: bigint, _ttlSeconds: number): Promise<QuotaReservation | null> {
    const account = this.accounts.get(accountId);
    if (!account || bytes <= 0n ||
        account.usedBytes + account.reservedBytes + bytes > quotaFor(account.plan)) return null;
    const id = randomUUID();
    account.reservedBytes += bytes;
    const expiresAt = new Date(Date.now() + 900_000).toISOString();
    this.reservations.set(id, { accountId, bytes, active: true });
    return { id, bytes, expiresAt };
  }

  async createPendingObject(input: NewEncryptedObjectInput): Promise<EncryptedObjectRecord | null> {
    const reservation = this.reservations.get(input.reservationId);
    if (!reservation || !reservation.active || reservation.accountId !== input.accountId ||
        input.ciphertextBytes <= 0n || input.ciphertextBytes > reservation.bytes) return null;
    const object: EncryptedObjectRecord & { accountId: string } = {
      id: randomUUID(),
      accountId: input.accountId,
      encryptedMetadata: input.encryptedMetadata,
      ciphertextBytes: input.ciphertextBytes,
      state: "pending",
      createdAt: new Date().toISOString(),
    };
    this.objects.set(object.id, object);
    return object;
  }

  async listObjects(accountId: string): Promise<EncryptedObjectRecord[]> {
    return [...this.objects.values()]
      .filter((object) => object.accountId === accountId)
      .map(({ accountId: _accountId, ...object }) => object);
  }

  async getObject(accountId: string, objectId: string): Promise<EncryptedObjectRecord | null> {
    const object = this.objects.get(objectId);
    if (!object || object.accountId !== accountId) return null;
    const { accountId: _accountId, ...record } = object;
    return record;
  }

  async deleteObject(accountId: string, objectId: string): Promise<boolean> {
    const object = this.objects.get(objectId);
    if (!object || object.accountId !== accountId) return false;
    this.objects.delete(objectId);
    return true;
  }

  async releaseQuota(accountId: string, reservationId: string): Promise<boolean> {
    const reservation = this.reservations.get(reservationId);
    const account = this.accounts.get(accountId);
    if (!reservation || !account || reservation.accountId !== accountId || !reservation.active) return false;
    reservation.active = false;
    account.reservedBytes -= reservation.bytes;
    return true;
  }
}

describe("account and quota API", () => {
  let app: FastifyInstance | undefined;
  const repository = new FakeAccountRepository();

  afterEach(async () => {
    await app?.close();
    app = undefined;
  });

  async function register(email = "test@example.com") {
    const response = await app!.inject({
      method: "POST",
      url: "/v1/accounts",
      payload: { email, encryptedKeyBundle: bundle },
    });
    return response;
  }

  async function tokenHash(token: string): Promise<string> {
    return createHash("sha256").update(token).digest("hex");
  }

  it("creates an account and returns a one-time random API token", async () => {
    app = buildServer({ repository, allowRegistration: true });
    const response = await register();
    expect(response.statusCode).toBe(201);
    const body = response.json();
    expect(body.account.plan).toBe("free");
    expect(body.account.quotaBytes).toBe("30000000000");
    expect(body.apiToken).toMatch(/^lyx_[A-Za-z0-9_-]{43}$/);
    expect(repository.tokenHashes.has(await tokenHash(body.apiToken))).toBe(true);
    expect(response.headers["cache-control"]).toBe("no-store");
  });

  it("rejects malformed or plaintext key bundles", async () => {
    app = buildServer({ repository, allowRegistration: true });
    const malformed = await app.inject({
      method: "POST", url: "/v1/accounts",
      payload: { email: "bad@example.com", encryptedKeyBundle: { version: 1, recoveryKey: "secret" } },
    });
    expect(malformed.statusCode).toBe(400);
  });

  it("disables self-service registration when configured for production", async () => {
    app = buildServer({ repository, allowRegistration: false });
    expect((await register("closed@example.com")).statusCode).toBe(403);
  });

  it("requires a bearer token and returns account data only to its owner", async () => {
    app = buildServer({ repository, allowRegistration: true });
    const created = await register("owner@example.com");
    const token = created.json().apiToken as string;
    const denied = await app.inject({ method: "GET", url: "/v1/account" });
    expect(denied.statusCode).toBe(401);
    const accepted = await app.inject({
      method: "GET", url: "/v1/account",
      headers: { authorization: `Bearer ${token}` },
    });
    expect(accepted.statusCode).toBe(200);
    expect(accepted.json().account.email).toBe("owner@example.com");
  });

  it("rotates the bearer token and immediately invalidates the previous token", async () => {
    app = buildServer({ repository, allowRegistration: true });
    const created = await register("rotate@example.com");
    const oldToken = created.json().apiToken as string;
    const rotated = await app.inject({
      method: "POST", url: "/v1/account/tokens/rotate",
      headers: { authorization: `Bearer ${oldToken}` },
    });
    expect(rotated.statusCode).toBe(200);
    const newToken = rotated.json().apiToken as string;
    expect(newToken).toMatch(/^lyx_[A-Za-z0-9_-]{43}$/);
    const oldAccess = await app.inject({
      method: "GET", url: "/v1/account",
      headers: { authorization: `Bearer ${oldToken}` },
    });
    expect(oldAccess.statusCode).toBe(401);
    const newAccess = await app.inject({
      method: "GET", url: "/v1/account",
      headers: { authorization: `Bearer ${newToken}` },
    });
    expect(newAccess.statusCode).toBe(200);
  });

  it("allows an account to revoke its current token", async () => {
    app = buildServer({ repository, allowRegistration: true });
    const created = await register("revoke@example.com");
    const token = created.json().apiToken as string;
    const revoked = await app.inject({
      method: "DELETE", url: "/v1/account/tokens/current",
      headers: { authorization: `Bearer ${token}` },
    });
    expect(revoked.statusCode).toBe(204);
    const denied = await app.inject({
      method: "GET", url: "/v1/account",
      headers: { authorization: `Bearer ${token}` },
    });
    expect(denied.statusCode).toBe(401);
  });

  it("reserves quota atomically and prevents exceeding the free plan", async () => {
    app = buildServer({ repository, allowRegistration: true });
    const created = await register("quota@example.com");
    const token = created.json().apiToken as string;
    const headers = { authorization: `Bearer ${token}` };
    const accepted = await app.inject({
      method: "POST", url: "/v1/quota/reservations", headers,
      payload: { bytes: "29999999999" },
    });
    expect(accepted.statusCode).toBe(201);
    const denied = await app.inject({
      method: "POST", url: "/v1/quota/reservations", headers,
      payload: { bytes: "2" },
    });
    expect(denied.statusCode).toBe(409);
    const usage = await app.inject({ method: "GET", url: "/v1/account/usage", headers });
    expect(usage.json().reservedBytes).toBe("29999999999");
  });

  it("stores only opaque metadata and scopes object records to their owner", async () => {
    app = buildServer({ repository, allowRegistration: true });
    const first = await register("metadata-owner@example.com");
    const second = await register("metadata-other@example.com");
    const firstToken = first.json().apiToken as string;
    const secondToken = second.json().apiToken as string;
    const firstHeaders = { authorization: `Bearer ${firstToken}` };
    const secondHeaders = { authorization: `Bearer ${secondToken}` };

    const reservation = await app.inject({
      method: "POST", url: "/v1/quota/reservations", headers: firstHeaders,
      payload: { bytes: "4096" },
    });
    const created = await app.inject({
      method: "POST", url: "/v1/objects/metadata", headers: firstHeaders,
      payload: {
        reservationId: reservation.json().reservationId,
        ciphertextBytes: "2048",
        encryptedMetadata: { version: 1, fileId: "C".repeat(22), nonce: "A".repeat(16), ciphertext: "B".repeat(22) },
      },
    });
    expect(created.statusCode).toBe(201);
    expect(created.json().state).toBe("pending");
    const objectId = created.json().id as string;

    const denied = await app.inject({
      method: "GET", url: `/v1/objects/metadata/${objectId}`, headers: secondHeaders,
    });
    expect(denied.statusCode).toBe(404);

    const listed = await app.inject({
      method: "GET", url: "/v1/objects/metadata", headers: firstHeaders,
    });
    expect(listed.json().objects).toHaveLength(1);
    expect(listed.json().objects[0].encryptedMetadata.ciphertext).toBe("B".repeat(22));

    const deleted = await app.inject({
      method: "DELETE", url: `/v1/objects/metadata/${objectId}`, headers: firstHeaders,
    });
    expect(deleted.statusCode).toBe(204);
  });

  it("allows only the owning account to release a reservation", async () => {
    app = buildServer({ repository, allowRegistration: true });
    const first = await register("first@example.com");
    const second = await register("second@example.com");
    const firstToken = first.json().apiToken as string;
    const secondToken = second.json().apiToken as string;
    const created = await app.inject({
      method: "POST", url: "/v1/quota/reservations",
      headers: { authorization: `Bearer ${firstToken}` },
      payload: { bytes: "1234" },
    });
    const id = created.json().reservationId as string;
    const denied = await app.inject({
      method: "DELETE", url: `/v1/quota/reservations/${id}`,
      headers: { authorization: `Bearer ${secondToken}` },
    });
    expect(denied.statusCode).toBe(404);
    const released = await app.inject({
      method: "DELETE", url: `/v1/quota/reservations/${id}`,
      headers: { authorization: `Bearer ${firstToken}` },
    });
    expect(released.statusCode).toBe(204);
  });
});
