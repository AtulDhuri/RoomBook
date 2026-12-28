import { Injectable } from "@nestjs/common";
import {
  argon2id,
  hash as argon2Hash,
  needsRehash as argon2NeedsRehash,
  verify as argon2Verify,
} from "argon2";

/** Minimum accepted password length, counted in Unicode code points. */
export const PASSWORD_MIN_CODE_POINTS = 6;

/** Maximum accepted password length, counted in Unicode code points. */
export const PASSWORD_MAX_CODE_POINTS = 128;

/** Argon2id memory cost in KiB. */
export const PASSWORD_MEMORY_COST_KIB = 19456;

/** Argon2id iteration count. */
export const PASSWORD_TIME_COST = 2;

/** Argon2id parallelism. */
export const PASSWORD_PARALLELISM = 1;

/**
 * Parameters used for every new password hash. The argon2 package generates a
 * fresh cryptographically random salt per invocation, so no salt is supplied
 * here and no two encoded hashes share salt material.
 */
export const PASSWORD_HASH_OPTIONS = Object.freeze({
  type: argon2id,
  memoryCost: PASSWORD_MEMORY_COST_KIB,
  timeCost: PASSWORD_TIME_COST,
  parallelism: PASSWORD_PARALLELISM,
});

/**
 * Parameters used to decide whether an existing encoded hash should be
 * replaced after a successful verification.
 */
const PASSWORD_REHASH_OPTIONS = Object.freeze({
  memoryCost: PASSWORD_MEMORY_COST_KIB,
  timeCost: PASSWORD_TIME_COST,
  parallelism: PASSWORD_PARALLELISM,
});

/**
 * Precomputed Argon2id value used when a login identifier is unknown.
 *
 * The preimage was generated from 32 cryptographically random bytes and then
 * discarded, so no usable password verifies against it. Its algorithm,
 * parameters, salt length, and digest length match real password hashes, which
 * keeps unknown-account verification structurally equivalent to a normal one.
 */
export const DUMMY_PASSWORD_HASH =
  "$argon2id$v=19$m=19456,t=2,p=1$GEvog+4OW1C3kWDhxFPVdA$Xw58Ovn8sUxnQsyTRiwDfb3BOvXktg0U3xSMqPraunU";

/** Safe password-policy failure. The message contains no submitted value. */
export class PasswordPolicyError extends Error {
  readonly code = "PASSWORD_LENGTH_OUT_OF_RANGE";

  constructor() {
    super(
      `Password must contain between ${PASSWORD_MIN_CODE_POINTS} and ${PASSWORD_MAX_CODE_POINTS} characters.`,
    );
    this.name = "PasswordPolicyError";
  }
}

/** Safe hashing failure. Underlying details are deliberately not exposed. */
export class PasswordHashingError extends Error {
  readonly code = "PASSWORD_HASHING_FAILED";

  constructor() {
    super("The password could not be processed.");
    this.name = "PasswordHashingError";
  }
}

/**
 * Counts Unicode code points rather than UTF-16 code units, so astral
 * characters such as emoji count as one character.
 */
export function countPasswordCodePoints(value: string): number {
  return Array.from(value).length;
}

/** Returns true when the code-point length is within the inclusive policy. */
export function isPasswordLengthValid(value: string): boolean {
  const length = countPasswordCodePoints(value);
  return (
    length >= PASSWORD_MIN_CODE_POINTS && length <= PASSWORD_MAX_CODE_POINTS
  );
}

/**
 * Throws a secret-free PasswordPolicyError when the password is not a string
 * or its code-point length is outside 6 through 128 inclusive.
 */
export function assertPasswordPolicy(plaintext: string): void {
  if (typeof plaintext !== "string" || !isPasswordLengthValid(plaintext)) {
    throw new PasswordPolicyError();
  }
}

export interface PasswordServiceContract {
  hash(plaintext: string): Promise<string>;
  verify(encodedHash: string, plaintext: string): Promise<boolean>;
  needsRehash(encodedHash: string): boolean;
  verifyDummy(plaintext: string): Promise<void>;
  readonly dummyHash: string;
}

@Injectable()
export class PasswordService implements PasswordServiceContract {
  /** Encoded value to use for unknown-account verification. */
  readonly dummyHash: string = DUMMY_PASSWORD_HASH;

  /**
   * Hashes a password with Argon2id and returns only the encoded value.
   *
   * The plaintext is passed through exactly as supplied: it is never trimmed,
   * normalized, logged, or included in an error.
   */
  async hash(plaintext: string): Promise<string> {
    assertPasswordPolicy(plaintext);

    try {
      return await argon2Hash(plaintext, PASSWORD_HASH_OPTIONS);
    } catch {
      throw new PasswordHashingError();
    }
  }

  /**
   * Verifies a plaintext against an encoded Argon2 hash.
   *
   * Malformed stored values and verification failures produce `false` rather
   * than an error containing hash material. Password policy is intentionally
   * not applied here so existing credentials can be evaluated as submitted.
   */
  async verify(encodedHash: string, plaintext: string): Promise<boolean> {
    if (typeof encodedHash !== "string" || typeof plaintext !== "string") {
      return false;
    }

    try {
      return await argon2Verify(encodedHash, plaintext);
    } catch {
      return false;
    }
  }

  /**
   * Returns true when the encoded value is not an Argon2id v1.3 hash using the
   * configured parameters, or cannot be parsed.
   */
  needsRehash(encodedHash: string): boolean {
    if (
      typeof encodedHash !== "string" ||
      !encodedHash.startsWith("$argon2id$v=19$")
    ) {
      return true;
    }

    try {
      return argon2NeedsRehash(encodedHash, PASSWORD_REHASH_OPTIONS);
    } catch {
      return true;
    }
  }

  /**
   * Performs the same Argon2id work as a normal verification for an unknown
   * account, then discards the result. Callers must treat the account as
   * unknown regardless of the outcome.
   */
  async verifyDummy(plaintext: string): Promise<void> {
    await this.verify(DUMMY_PASSWORD_HASH, plaintext);
  }
}