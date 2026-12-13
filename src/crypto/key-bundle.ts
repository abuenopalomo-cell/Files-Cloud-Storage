import sodium from "libsodium-wrappers-sumo";
import {
  createFileId,
  createFileKey,
  unwrapMasterKey,
  wrapMasterKey,
  type WrappedMasterKey,
} from "./file-crypto.js";
import {
  createPasswordKdfDescriptor,
  deriveKeyEncryptionKey,
  type PasswordKdfDescriptorV1,
} from "./password-kdf.js";

export interface StoredAccountKeyBundleV1 {
  version: 1;
  accountId: Uint8Array;
  passwordKdf: PasswordKdfDescriptorV1;
  passwordWrappedMasterKey: WrappedMasterKey;
  recoveryWrappedMasterKey: WrappedMasterKey;
}

export interface NewAccountKeyBundleV1 extends StoredAccountKeyBundleV1 {
  /** High-entropy recovery secret. Keep it on the client and show it only once. */
  recoveryKey: Uint8Array;
}

/**
 * Create a random account master key and two independent wraps:
 * one unlocked by the password-derived key and one by the recovery secret.
 * The recovery secret is returned separately and must never be uploaded.
 */
export async function createAccountKeyBundle(
  password: string,
): Promise<NewAccountKeyBundleV1> {
  const accountId = createFileId();
  const masterKey = createFileKey();
  const recoveryKey = createFileKey();
  let passwordKey: Uint8Array | undefined;
  let completed = false;

  try {
    const passwordKdf = await createPasswordKdfDescriptor();
    passwordKey = await deriveKeyEncryptionKey(password, passwordKdf);
    const passwordWrappedMasterKey = await wrapMasterKey(
      passwordKey,
      accountId,
      masterKey,
    );
    const recoveryWrappedMasterKey = await wrapMasterKey(
      recoveryKey,
      accountId,
      masterKey,
    );
    completed = true;
    return {
      version: 1,
      accountId,
      passwordKdf,
      passwordWrappedMasterKey,
      recoveryWrappedMasterKey,
      recoveryKey,
    };
  } finally {
    passwordKey?.fill(0);
    masterKey.fill(0);
    if (!completed) recoveryKey.fill(0);
  }
}

/** Unlock the same account master key using the user's password. */
export async function unlockAccountWithPassword(
  password: string,
  bundle: StoredAccountKeyBundleV1,
): Promise<Uint8Array> {
  if (bundle.version !== 1) throw new Error("Unsupported account key-bundle version");
  const passwordKey = await deriveKeyEncryptionKey(password, bundle.passwordKdf);
  try {
    return await unwrapMasterKey(
      passwordKey,
      bundle.accountId,
      bundle.passwordWrappedMasterKey,
    );
  } finally {
    passwordKey.fill(0);
  }
}

/** Recover the account master key using the separately stored recovery secret. */
export async function unlockAccountWithRecoveryKey(
  recoveryKey: Uint8Array,
  bundle: StoredAccountKeyBundleV1,
): Promise<Uint8Array> {
  if (bundle.version !== 1) throw new Error("Unsupported account key-bundle version");
  return unwrapMasterKey(
    recoveryKey,
    bundle.accountId,
    bundle.recoveryWrappedMasterKey,
  );
}

const RECOVERY_CODE_PREFIX = "LYX-REC1-";

/** Encode a 256-bit recovery secret for one-time display and offline backup. */
export async function encodeRecoveryKey(recoveryKey: Uint8Array): Promise<string> {
  if (recoveryKey.byteLength !== 32) throw new Error("Recovery key must be exactly 32 bytes");
  await sodium.ready;
  return RECOVERY_CODE_PREFIX + sodium.to_base64(
    recoveryKey,
    sodium.base64_variants.URLSAFE_NO_PADDING,
  );
}

/** Parse a recovery code. Authentication is still verified when unwrapping the master key. */
export async function decodeRecoveryKey(recoveryCode: string): Promise<Uint8Array> {
  if (!recoveryCode.startsWith(RECOVERY_CODE_PREFIX)) {
    throw new Error("Unsupported recovery-code format");
  }
  await sodium.ready;
  const key = sodium.from_base64(
    recoveryCode.slice(RECOVERY_CODE_PREFIX.length),
    sodium.base64_variants.URLSAFE_NO_PADDING,
  );
  if (key.byteLength !== 32) throw new Error("Invalid recovery-key length");
  return key;
}
