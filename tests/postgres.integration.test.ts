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
