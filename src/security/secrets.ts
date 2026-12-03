/**
 * Foundational secret redaction helpers.
 *
 * Pattern-based redaction is best-effort only. It can miss secrets that do not
 * match a known shape and can occasionally over-redact harmless values. It must
 * never be treated as a guarantee that no secret is present in a string. Modules
 * should still avoid reading or logging sensitive data in the first place.
 */

interface RedactionRule {
  readonly name: string;
  readonly pattern: RegExp;
  readonly replacement: string;
}

const REDACTION_RULES: readonly RedactionRule[] = [
  {
    name: "authorization-header",
    pattern: /(\bauthorization\b\s*[:=]\s*)(?:(?:bearer|basic|token)\s+)?["']?[^\s"',;]+["']?/gi,
    replacement: "$1[REDACTED]",
  },
  {
    name: "bearer-token",
    pattern: /(\bbearer\s+)[A-Za-z0-9._~+/=-]{6,}/gi,
    replacement: "$1[REDACTED]",
  },
  {
    name: "connection-url-credentials",
    pattern: /(\b[a-z][a-z0-9+.-]*:\/\/)([^\s/@:]+):([^\s/@]+)@/gi,
    replacement: "$1$2:***@",
  },
  {
    name: "aws-access-key",
    pattern: /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/g,
    replacement: "[REDACTED]",
  },
  {
    name: "prefixed-api-key",
    pattern: /\b(?:sk|pk|rk)-[A-Za-z0-9_-]{16,}\b/g,
    replacement: "[REDACTED]",
  },
  {
    name: "github-token",
    pattern: /\bgh[pousr]_[A-Za-z0-9]{20,}\b/g,
    replacement: "[REDACTED]",
  },
  {
    name: "named-secret",
    pattern:
      /((?:api[_-]?key|apikey|client[_-]?secret|access[_-]?token|refresh[_-]?token|auth[_-]?token|secret|token)\s*[:=]\s*)["']?[^\s"',;]{4,}["']?/gi,
    replacement: "$1[REDACTED]",
  },
  {
    name: "named-password",
    pattern: /((?:password|passwd|pwd)\s*[:=]\s*)["']?[^\s"',;]+["']?/gi,
    replacement: "$1[REDACTED]",
  },
];

const SENSITIVE_FIELD_SUFFIXES = [
  "apikey",
  "token",
  "secret",
  "password",
  "passwd",
  "pwd",
  "credential",
  "credentials",
  "privatekey",
] as const;

const SENSITIVE_FIELD_NAMES = new Set(["authorization", "auth", "secretkey"]);

const MAX_REDACTION_DEPTH = 10;

function normalizeFieldName(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]/g, "");
}

function safeString(value: unknown): string {
  try {
    return String(value);
  } catch {
    return "[unserializable value]";
  }
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

/**
 * Detects field names that commonly hold credentials. This is a heuristic for
 * deciding whether a value should be treated as sensitive, not a proof that any
 * non-matching field is safe.
 */
export function isSensitiveFieldName(name: string): boolean {
  const normalized = normalizeFieldName(name);
  if (normalized.length === 0) return false;
  if (SENSITIVE_FIELD_NAMES.has(normalized)) return true;
  return SENSITIVE_FIELD_SUFFIXES.some((suffix) => normalized.endsWith(suffix));
}

/**
 * Redacts recognized secret patterns from a string. Always returns a string and
 * never throws. See the module-level note about the limitations of pattern-based
 * redaction.
 */
export function redactSecrets(input: string): string {
  if (typeof input !== "string") {
    input = safeString(input);
  }

  let output = input;
  for (const rule of REDACTION_RULES) {
    output = output.replace(rule.pattern, rule.replacement);
  }
  return output;
}

function redactValue(value: unknown, seen: WeakSet<object>, depth: number): unknown {
  if (depth >= MAX_REDACTION_DEPTH) return "[REDACTED]";

  if (Array.isArray(value)) {
    if (seen.has(value)) return "[REDACTED]";
    seen.add(value);
    return value.map((item) => redactValue(item, seen, depth + 1));
  }

  if (isPlainRecord(value)) {
    if (seen.has(value)) return "[REDACTED]";
    seen.add(value);
    return redactRecord(value, seen, depth + 1);
  }

  return value;
}

function redactRecord(
  values: Readonly<Record<string, unknown>>,
  seen: WeakSet<object>,
  depth: number,
): Record<string, unknown> {
  const result: Record<string, unknown> = {};

  for (const [key, value] of Object.entries(values)) {
    const redacted = isSensitiveFieldName(key) ? "[REDACTED]" : redactValue(value, seen, depth);
    Object.defineProperty(result, key, {
      value: redacted,
      enumerable: true,
      configurable: true,
      writable: true,
    });
  }

  return result;
}

/**
 * Recursively redacts values whose object keys look like credential fields.
 * Nested plain objects and arrays are traversed with a depth limit, and cyclic
 * structures are replaced with a redaction marker. Non-plain objects such as
 * `Date` instances are preserved as-is.
 */
export function redactSensitiveFields(
  values: Readonly<Record<string, unknown>>,
): Record<string, unknown> {
  const seen = new WeakSet<object>();
  seen.add(values);
  return redactRecord(values, seen, 0);
}
