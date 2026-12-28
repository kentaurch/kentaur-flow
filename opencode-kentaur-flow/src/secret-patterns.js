/**
 * Shared secret-shape patterns for Kentaur Flow (DSH and OpenCode packages).
 *
 * One rule table is used for containment checks, redaction, and package
 * verification so every role, bridge, Keeper store and adapter agrees on what
 * counts as a secret-shaped literal. Never returns or logs the matched value.
 */

/**
 * Ordered rules. `pattern` is non-global/stateless for `RegExp.test`; redaction
 * compiles a global copy per rule. `replacement` supports capture groups.
 */
export const SECRET_PATTERN_RULES = Object.freeze([
  {
    id: 'private-key-block',
    label: 'private key block',
    pattern: /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/,
    replacement: '[REDACTED]',
  },
  {
    id: 'private-key-header',
    label: 'private key block',
    pattern: /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
    replacement: '[REDACTED]',
  },
  {
    id: 'github-classic-token',
    label: 'github classic token',
    pattern: /\bghp_[A-Za-z0-9]{20,}/,
    replacement: '[REDACTED]',
  },
  {
    id: 'github-fine-grained-token',
    label: 'github fine-grained token',
    pattern: /\bgithub_pat_[A-Za-z0-9_]{20,}/,
    replacement: '[REDACTED]',
  },
  {
    id: 'openai-shaped-key',
    label: 'openai-shaped key',
    pattern: /\bsk-[A-Za-z0-9_-]{16,}/,
    replacement: '[REDACTED]',
  },
  {
    id: 'aws-access-key',
    label: 'aws access key',
    pattern: /\bAKIA[0-9A-Z]{16}\b/,
    replacement: '[REDACTED]',
  },
  {
    id: 'slack-token',
    label: 'slack token',
    pattern: /\bxox[baprs]-[A-Za-z0-9-]{10,}/,
    replacement: '[REDACTED]',
  },
  {
    id: 'jwt-like-token',
    label: 'jwt-like token',
    pattern: /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{5,}/,
    replacement: '[REDACTED]',
  },
  {
    id: 'bearer-token',
    label: 'bearer token assignment',
    pattern: /\b(Bearer\s+)[A-Za-z0-9_\-.]{20,}/,
    replacement: '$1[REDACTED]',
  },
  {
    id: 'user-identifier',
    label: 'user-scoped secret identifier',
    pattern: /\buser_[A-Za-z0-9]{20,}\b/,
    replacement: '[REDACTED]',
  },
  {
    id: 'opencode-secret-key',
    label: 'opencode secret key',
    pattern: /\boc_sk_[A-Za-z0-9_-]{16,}/,
    replacement: '[REDACTED]',
  },
  {
    id: 'credential-assignment',
    label: 'credential assignment',
    pattern: /\b((?:api[_-]?key|secret|password|passwd|token)\s*[:=]\s*["']?)[A-Za-z0-9_\-/.+=]{16,}/i,
    replacement: '$1[REDACTED]',
  },
])

const GLOBAL_RULES = SECRET_PATTERN_RULES.map((rule) => ({
  ...rule,
  global: new RegExp(rule.pattern.source, rule.pattern.flags.includes('g') ? rule.pattern.flags : `${rule.pattern.flags}g`),
}))

/** Return true when text contains a secret-shaped literal; never returns the match. */
export function containsSecretShape(text) {
  if (typeof text !== 'string' || text.length === 0) return false
  return SECRET_PATTERN_RULES.some((rule) => rule.pattern.test(text))
}

/** Replace secret-shaped literals in text with `[REDACTED]`. */
export function redactSecrets(text) {
  if (typeof text !== 'string' || text.length === 0) return ''
  let out = text
  for (const rule of GLOBAL_RULES) {
    out = out.replace(rule.global, rule.replacement)
  }
  return out
}
