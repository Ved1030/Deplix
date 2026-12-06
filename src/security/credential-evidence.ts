import { isSensitiveFieldName } from "./secrets.js";

export function literalCredential(name: string, value: unknown): boolean {
  if (typeof value !== "string") return false;
  const scalar = value.trim().replace(/^(?:"([^"]*)"|'([^']*)')$/u, "$1$2");
  if (
    !scalar ||
    /\$|^<[^>]*>$|^\{\{|^(?:example|sample|dummy|placeholder|change[-_]?me|replace[-_]?me|your[-_]|test[-_])|^(?:password|secret|postgres|root|admin|password123|s3cret|devpassword|testpassword|examplepass)$/iu.test(
      scalar,
    )
  )
    return false;
  if (
    /-----BEGIN (?:[A-Z]+ )?PRIVATE KEY-----|\b(?:AKIA|ASIA)[A-Z0-9]{16}\b|\bgh[pousr]_[A-Za-z0-9]{20,}\b|\bsk-[A-Za-z0-9_-]{20,}\b/u.test(
      scalar,
    )
  )
    return true;
  const secret = /^[a-z][a-z0-9+.-]*:\/\/[^\s/@:]+:([^\s/@]+)@/iu.exec(scalar)?.[1];
  if (secret) {
    try {
      return literalCredential("password", decodeURIComponent(secret));
    } catch {
      return false;
    }
  }
  return (
    !name.endsWith("_FILE") &&
    isSensitiveFieldName(name) &&
    scalar.length >= 12 &&
    /[a-z]/iu.test(scalar) &&
    /\d/u.test(scalar) &&
    /[^A-Za-z0-9]/u.test(scalar)
  );
}
