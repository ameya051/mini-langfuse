import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

export function generateKeyPair() {
  return {
    publicKey: `pk-lf-${randomBytes(16).toString("hex")}`,
    secretKey: `sk-lf-${randomBytes(24).toString("hex")}`,
  };
}

export function hashSecret(secret: string): string {
  return createHash("sha256").update(secret).digest("hex");
}

/** Constant-time check of a secret against its stored sha256 hex. */
export function verifySecret(secret: string, storedHash: string): boolean {
  const a = Buffer.from(hashSecret(secret), "hex");
  const b = Buffer.from(storedHash, "hex");
  return a.length === b.length && timingSafeEqual(a, b);
}
