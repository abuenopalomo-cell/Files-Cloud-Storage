import { randomUUID } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import { quotaFor } from "../plans.js";
import type {
  AccountRecord,
  AccountRepository,
  EncryptedObjectRecord,
  NewAccountInput,
  NewEncryptedObjectInput,
  QuotaReservation,
} from "./types.js";

interface ObjectRow {
  id: string;
  encrypted_metadata: Record<string, unknown>;
  ciphertext_bytes: string;
  state: "pending" | "ready";
  created_at: Date;
}

function mapObject(row: ObjectRow): EncryptedObjectRecord {
  return {
    id: row.id,
    encryptedMetadata: row.encrypted_metadata,
    ciphertextBytes: BigInt(row.ciphertext_bytes),
    state: row.state,
    createdAt: row.created_at.toISOString(),
  };
}

interface AccountRow {
  id: string;
  email: string;
  plan: "free" | "plus" | "plus_max" | "pro";
  used_bytes: string;
  reserved_bytes: string;
  encrypted_key_bundle: Record<string, unknown>;
  created_at: Date;
}

function mapAccount(row: AccountRow): AccountRecord {
  return {
    id: row.id,
    email: row.email,
    plan: row.plan,
    usedBytes: BigInt(row.used_bytes),
    reservedBytes: BigInt(row.reserved_bytes),
    encryptedKeyBundle: row.encrypted_key_bundle,
    createdAt: row.created_at.toISOString(),
  };
}

async function inTransaction<T>(pool: Pool, action: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await action(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

export class PgAccountRepository implements AccountRepository {
  constructor(private readonly pool: Pool) {}

  async createAccount(input: NewAccountInput): Promise<AccountRecord> {
    return inTransaction(this.pool, async (client) => {
      const result = await client.query<AccountRow>(
        `INSERT INTO accounts (id, email, encrypted_key_bundle)
         VALUES ($1, $2, $3::jsonb)
         RETURNING id, email, plan, used_bytes::text, reserved_bytes::text,
                   encrypted_key_bundle, created_at`,
        [input.id, input.email, JSON.stringify(input.encryptedKeyBundle)],
      );
      await client.query(
        "INSERT INTO api_tokens (token_hash, account_id) VALUES ($1, $2)",
        [input.tokenHash, input.id],
      );
      const row = result.rows[0];
      if (!row) throw new Error("Account insert returned no row");
      return mapAccount(row);
    });
  }

  async findAccountByTokenHash(tokenHash: string): Promise<AccountRecord | null> {
    const result = await this.pool.query<AccountRow>(
      `SELECT a.id, a.email, a.plan, a.used_bytes::text, a.reserved_bytes::text,
              a.encrypted_key_bundle, a.created_at
       FROM api_tokens t
       JOIN accounts a ON a.id = t.account_id
       WHERE t.token_hash = $1 AND t.revoked_at IS NULL`,
      [tokenHash],
    );
    return result.rows[0] ? mapAccount(result.rows[0]) : null;
  }

  async rotateToken(accountId: string, currentTokenHash: string, newTokenHash: string): Promise<boolean> {
    return inTransaction(this.pool, async (client) => {
      const account = await client.query("SELECT id FROM accounts WHERE id = $1 FOR UPDATE", [accountId]);
      if (account.rowCount === 0) return false;
      const revoked = await client.query(
        `UPDATE api_tokens SET revoked_at = NOW()
         WHERE token_hash = $1 AND account_id = $2 AND revoked_at IS NULL`,
        [currentTokenHash, accountId],
      );
      if ((revoked.rowCount ?? 0) !== 1) return false;
      await client.query(
        "INSERT INTO api_tokens (token_hash, account_id) VALUES ($1, $2)",
        [newTokenHash, accountId],
      );
      return true;
    });
  }

  async revokeToken(accountId: string, tokenHash: string): Promise<boolean> {
    const result = await this.pool.query(
      `UPDATE api_tokens SET revoked_at = NOW()
       WHERE token_hash = $1 AND account_id = $2 AND revoked_at IS NULL`,
      [tokenHash, accountId],
    );
    return (result.rowCount ?? 0) === 1;
  }

  async updateEncryptedKeyBundle(accountId: string, bundle: Record<string, unknown>): Promise<void> {
    await this.pool.query(
      "UPDATE accounts SET encrypted_key_bundle = $2::jsonb, updated_at = NOW() WHERE id = $1",
      [accountId, JSON.stringify(bundle)],
    );
  }

  async getUsage(accountId: string): Promise<AccountRecord | null> {
    return inTransaction(this.pool, async (client) => {
      const row = await client.query<AccountRow>(
        `SELECT id, email, plan, used_bytes::text, reserved_bytes::text,
                encrypted_key_bundle, created_at
         FROM accounts WHERE id = $1 FOR UPDATE`,
        [accountId],
      );
      const account = row.rows[0];
      if (!account) return null;
      await this.expireReservations(client, accountId);
      const refreshed = await client.query<AccountRow>(
        `SELECT id, email, plan, used_bytes::text, reserved_bytes::text,
                encrypted_key_bundle, created_at
         FROM accounts WHERE id = $1`,
        [accountId],
      );
      return refreshed.rows[0] ? mapAccount(refreshed.rows[0]) : null;
    });
  }

  async reserveQuota(accountId: string, bytes: bigint, ttlSeconds: number): Promise<QuotaReservation | null> {
    return inTransaction(this.pool, async (client) => {
      const result = await client.query<AccountRow>(
        `SELECT id, email, plan, used_bytes::text, reserved_bytes::text,
                encrypted_key_bundle, created_at
         FROM accounts WHERE id = $1 FOR UPDATE`,
        [accountId],
      );
      const row = result.rows[0];
      if (!row) return null;
      await this.expireReservations(client, accountId);
      const refreshed = await client.query<{ plan: AccountRow["plan"]; used_bytes: string; reserved_bytes: string }>(
        "SELECT plan, used_bytes::text, reserved_bytes::text FROM accounts WHERE id = $1",
        [accountId],
      );
      const current = refreshed.rows[0];
      if (!current) return null;
      const used = BigInt(current.used_bytes);
      const reserved = BigInt(current.reserved_bytes);
      if (bytes <= 0n || used + reserved + bytes > quotaFor(current.plan)) return null;

      const idResult = await client.query<{ id: string; expires_at: Date }>(
        `INSERT INTO quota_reservations (id, account_id, bytes, expires_at)
         VALUES (gen_random_uuid(), $1, $2, NOW() + ($3 * INTERVAL '1 second'))
         RETURNING id, expires_at`,
        [accountId, bytes.toString(), ttlSeconds],
      );
      const reservation = idResult.rows[0];
      if (!reservation) throw new Error("Reservation insert returned no row");
      await client.query(
        "UPDATE accounts SET reserved_bytes = reserved_bytes + $2, updated_at = NOW() WHERE id = $1",
        [accountId, bytes.toString()],
      );
      return { id: reservation.id, bytes, expiresAt: reservation.expires_at.toISOString() };
    });
  }

  async releaseQuota(accountId: string, reservationId: string): Promise<boolean> {
    return inTransaction(this.pool, async (client) => {
      // Keep lock order consistent with reserveQuota/getUsage to avoid deadlocks.
      const account = await client.query(
        "SELECT id FROM accounts WHERE id = $1 FOR UPDATE",
        [accountId],
      );
      if (account.rowCount === 0) return false;
      const result = await client.query<{ bytes: string }>(
        `UPDATE quota_reservations
         SET status = 'released'
         WHERE id = $1 AND account_id = $2 AND status = 'active'
         RETURNING bytes::text`,
        [reservationId, accountId],
      );
      const row = result.rows[0];
      if (!row) return false;
      await client.query(
        "UPDATE accounts SET reserved_bytes = GREATEST(0, reserved_bytes - $2), updated_at = NOW() WHERE id = $1",
        [accountId, row.bytes],
      );
      return true;
    });
  }

  async createPendingObject(input: NewEncryptedObjectInput): Promise<EncryptedObjectRecord | null> {
    return inTransaction(this.pool, async (client) => {
      // Lock account first, matching quota reserve/release lock ordering.
      const account = await client.query(
        "SELECT id FROM accounts WHERE id = $1 FOR UPDATE",
        [input.accountId],
      );
      if (account.rowCount === 0 || input.ciphertextBytes <= 0n) return null;

      const reservationResult = await client.query<{ bytes: string }>(
        `SELECT bytes::text
         FROM quota_reservations
         WHERE id = $1 AND account_id = $2
           AND status = 'active' AND expires_at > NOW()
         FOR UPDATE`,
        [input.reservationId, input.accountId],
      );
      const reservation = reservationResult.rows[0];
      if (!reservation || input.ciphertextBytes > BigInt(reservation.bytes)) return null;

      const existingObject = await client.query(
        "SELECT id FROM encrypted_objects WHERE reservation_id = $1",
        [input.reservationId],
      );
      if (existingObject.rowCount !== 0) return null;

      const id = randomUUID();
      const result = await client.query<ObjectRow>(
        `INSERT INTO encrypted_objects
           (id, account_id, reservation_id, encrypted_metadata, ciphertext_bytes, state)
         VALUES ($1, $2, $3, $4::jsonb, $5, 'pending')
         RETURNING id, encrypted_metadata, ciphertext_bytes::text, state, created_at`,
        [
          id,
          input.accountId,
          input.reservationId,
          JSON.stringify(input.encryptedMetadata),
          input.ciphertextBytes.toString(),
        ],
      );
      const row = result.rows[0];
      return row ? mapObject(row) : null;
    });
  }

  async listObjects(accountId: string): Promise<EncryptedObjectRecord[]> {
    const result = await this.pool.query<ObjectRow>(
      `SELECT id, encrypted_metadata, ciphertext_bytes::text, state, created_at
       FROM encrypted_objects
       WHERE account_id = $1 AND state <> 'deleted'
       ORDER BY created_at DESC`,
      [accountId],
    );
    return result.rows.map(mapObject);
  }

  async getObject(accountId: string, objectId: string): Promise<EncryptedObjectRecord | null> {
    const result = await this.pool.query<ObjectRow>(
      `SELECT id, encrypted_metadata, ciphertext_bytes::text, state, created_at
       FROM encrypted_objects
       WHERE account_id = $1 AND id = $2 AND state <> 'deleted'`,
      [accountId, objectId],
    );
    return result.rows[0] ? mapObject(result.rows[0]) : null;
  }

  async deleteObject(accountId: string, objectId: string): Promise<boolean> {
    const result = await this.pool.query(
      `UPDATE encrypted_objects
       SET state = 'deleted', updated_at = NOW()
       WHERE account_id = $1 AND id = $2 AND state <> 'deleted'`,
      [accountId, objectId],
    );
    return (result.rowCount ?? 0) > 0;
  }

  private async expireReservations(client: PoolClient, accountId: string): Promise<void> {
    const expired = await client.query<{ bytes: string }>(
      `UPDATE quota_reservations
       SET status = 'expired'
       WHERE account_id = $1 AND status = 'active' AND expires_at <= NOW()
       RETURNING bytes::text`,
      [accountId],
    );
    const total = expired.rows.reduce((sum, row) => sum + BigInt(row.bytes), 0n);
    if (total > 0n) {
      await client.query(
        "UPDATE accounts SET reserved_bytes = GREATEST(0, reserved_bytes - $2), updated_at = NOW() WHERE id = $1",
        [accountId, total.toString()],
      );
    }
  }
}
