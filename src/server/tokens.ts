import { randomBytes, createHash } from "node:crypto";

// Random tokens go to the browser or into email links; only their hash is stored.
export function newToken(): string {
  return randomBytes(32).toString("base64url");
}

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}
