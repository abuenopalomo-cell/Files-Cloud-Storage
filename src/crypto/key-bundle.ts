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
