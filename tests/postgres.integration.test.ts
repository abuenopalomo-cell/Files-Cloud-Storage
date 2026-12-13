import { createHash, randomBytes, randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Pool } from "pg";
import { PgAccountRepository } from "../src/accounts/postgres.js";

const databaseUrl = process.env.DATABASE_URL;
const suite = describe.skipIf(!databaseUrl)("PostgreSQL account repository integration", () => {
  let pool: Pool;
  let repository: PgAccountRepository;
  const accountIds: string[] = [];

  beforeAll(() => {
    pool = new Pool({ connectionString: databaseUrl, max: 10 });
    repository = new PgAccountRepository(pool);
  });

  afterAll(async () => {
    if (accountIds.length > 0) {
      await pool.query("DELETE FROM accounts WHERE id = ANY($1::uuid[])", [accountIds]);
    }
    await pool.end();
  });

  it("stores encrypted metadata only under the account that owns its reservation", async () => {
    const id = randomUUID();
    accountIds.push(id);
    const tokenHash = createHash("sha256").update(randomBytes(32)).digest("hex");
    await repository.createAccount({
      id,
      email: `metadata+${id}@example.test`,
      tokenHash,
      encryptedKeyBundle: {
        version: 1,
        accountId: "opaque",
        passwordKdf: { version: 1 },
        passwordWrappedMasterKey: { ciphertext: "opaque" },
        recoveryWrappedMasterKey: { ciphertext: "opaque" },
      },
    });
    const reservation = await repository.reserveQuota(id, 4096n, 900);
    expect(reservation).not.toBeNull();
    const encryptedMetadata = {
      version: 1,
      fileId: "A".repeat(22),
      nonce: "B".repeat(16),
      ciphertext: "C".repeat(22),
    };
    const object = await repository.createPendingObject({
      accountId: id,
      reservationId: reservation!.id,
      encryptedMetadata,
      ciphertextBytes: 2048n,
    });
    expect(object?.state).toBe("pending");
    expect(await repository.createPendingObject({
      accountId: id,
      reservationId: reservation!.id,
      encryptedMetadata,
      ciphertextBytes: 2048n,
    })).toBeNull();
    expect((await repository.listObjects(id))).toHaveLength(1);
    expect((await repository.getObject(id, object!.id))?.encryptedMetadata).toEqual(encryptedMetadata);
    expect(await repository.deleteObject(id, object!.id)).toBe(true);
    expect(await repository.getObject(id, object!.id)).toBeNull();
  }, 30_000);

  it("serializes concurrent quota reservations and releases only reserved bytes", async () => {
    const id = randomUUID();
    accountIds.push(id);
    const tokenHash = createHash("sha256").update(randomBytes(32)).digest("hex");
    const account = await repository.createAccount({
      id,
      email: `integration+${id}@example.test`,
      tokenHash,
      encryptedKeyBundle: {
        version: 1,
        accountId: "opaque",
        passwordKdf: { version: 1 },
        passwordWrappedMasterKey: { ciphertext: "opaque" },
        recoveryWrappedMasterKey: { ciphertext: "opaque" },
      },
    });
    expect(account.plan).toBe("free");

    const attempts = await Promise.all(
      Array.from({ length: 20 }, () => repository.reserveQuota(id, 2_000_000_000n, 900)),
    );
    const successful = attempts.filter((value) => value !== null);
    expect(successful).toHaveLength(15);

    const full = await repository.getUsage(id);
    expect(full?.reservedBytes).toBe(30_000_000_000n);

    await Promise.all(
      successful.map((reservation) =>
        repository.releaseQuota(id, reservation!.id),
      ),
    );
    const empty = await repository.getUsage(id);
    expect(empty?.reservedBytes).toBe(0n);
  }, 30_000);
});
