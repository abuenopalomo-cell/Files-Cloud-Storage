import { describe, expect, it } from "vitest";
import {
  createAccountKeyBundle,
  decodeRecoveryKey,
  encodeRecoveryKey,
  unlockAccountWithPassword,
  unlockAccountWithRecoveryKey,
  type StoredAccountKeyBundleV1,
} from "../src/crypto/key-bundle.js";

describe("account master-key bundle", () => {
  it("supports password unlock and independent recovery unlock", async () => {
    const created = await createAccountKeyBundle("a long test passphrase");
    const stored: StoredAccountKeyBundleV1 = {
      version: created.version,
      accountId: created.accountId,
      passwordKdf: created.passwordKdf,
      passwordWrappedMasterKey: created.passwordWrappedMasterKey,
      recoveryWrappedMasterKey: created.recoveryWrappedMasterKey,
    };

    const byPassword = await unlockAccountWithPassword("a long test passphrase", stored);
    const recoveryCode = await encodeRecoveryKey(created.recoveryKey);
    const importedRecoveryKey = await decodeRecoveryKey(recoveryCode);
    const byRecovery = await unlockAccountWithRecoveryKey(importedRecoveryKey, stored);
    expect(byPassword).toEqual(byRecovery);
    expect(byPassword.byteLength).toBe(32);
    expect(recoveryCode.startsWith("LYX-REC1-")).toBe(true);
    await expect(decodeRecoveryKey("not-a-recovery-code")).rejects.toThrow();
  }, 30000);

  it("rejects an incorrect password or recovery secret", async () => {
    const created = await createAccountKeyBundle("another long test passphrase");
    const stored: StoredAccountKeyBundleV1 = {
      version: created.version,
      accountId: created.accountId,
      passwordKdf: created.passwordKdf,
      passwordWrappedMasterKey: created.passwordWrappedMasterKey,
      recoveryWrappedMasterKey: created.recoveryWrappedMasterKey,
    };

    await expect(unlockAccountWithPassword("incorrect passphrase", stored)).rejects.toThrow();
    await expect(
      unlockAccountWithRecoveryKey(new Uint8Array(32), stored),
    ).rejects.toThrow();
  }, 30000);
});
