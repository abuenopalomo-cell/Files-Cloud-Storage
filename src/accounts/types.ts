import type { PlanId } from "../plans.js";

export interface AccountRecord {
  id: string;
  email: string;
  plan: PlanId;
  usedBytes: bigint;
  reservedBytes: bigint;
  encryptedKeyBundle: Record<string, unknown>;
  createdAt: string;
}

export interface NewAccountInput {
  id: string;
  email: string;
  tokenHash: string;
  encryptedKeyBundle: Record<string, unknown>;
}

export interface QuotaReservation {
  id: string;
  bytes: bigint;
  expiresAt: string;
}

export interface EncryptedObjectRecord {
  id: string;
  encryptedMetadata: Record<string, unknown>;
  ciphertextBytes: bigint;
  state: "pending" | "ready";
  createdAt: string;
}

export interface NewEncryptedObjectInput {
  accountId: string;
  reservationId: string;
  encryptedMetadata: Record<string, unknown>;
  ciphertextBytes: bigint;
}

export interface AccountRepository {
  createAccount(input: NewAccountInput): Promise<AccountRecord>;
  findAccountByTokenHash(tokenHash: string): Promise<AccountRecord | null>;
  rotateToken(accountId: string, currentTokenHash: string, newTokenHash: string): Promise<boolean>;
  revokeToken(accountId: string, tokenHash: string): Promise<boolean>;
  updateEncryptedKeyBundle(accountId: string, bundle: Record<string, unknown>): Promise<void>;
  getUsage(accountId: string): Promise<AccountRecord | null>;
  reserveQuota(accountId: string, bytes: bigint, ttlSeconds: number): Promise<QuotaReservation | null>;
  releaseQuota(accountId: string, reservationId: string): Promise<boolean>;
  createPendingObject(input: NewEncryptedObjectInput): Promise<EncryptedObjectRecord | null>;
  listObjects(accountId: string): Promise<EncryptedObjectRecord[]>;
  getObject(accountId: string, objectId: string): Promise<EncryptedObjectRecord | null>;
  deleteObject(accountId: string, objectId: string): Promise<boolean>;
}
