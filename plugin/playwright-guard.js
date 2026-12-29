/**
 * Fail-closed Playwright target guard for Kentaur Flow QA/Tester.
 *
 * No target is approved by default. A target origin can only be added by
 * Leader (`kflow`) through the direct `playwright_target_approve` tool for a
 * QA/EGM root session (no human approval card), with same-workspace/session
 * validation. The same in-memory allowlist feeds a loopback HTTP/HTTPS proxy
 * launched for Playwright MCP:
 * every browser request, redirect, new tab and subresource must hit an
 * approved origin. Loopback/private destinations other than an approved local
 * target, plus known internal/DSH ports and hostnames, are refused; DNS names
 * resolving to non-public addresses are refused at approval and request time.
 * State is in memory only and fails closed after a service restart.
 */

import dns from 'node:dns/promises'
import http from 'node:http'
import net from 'node:net'

export const PLAYWRIGHT_GUARD_PROXY_HOST = '127.0.0.1'
const configuredGuardPort = Number.parseInt(process.env.KENTAUR_FLOW_GUARD_PORT ?? '', 10)
export const PLAYWRIGHT_GUARD_PROXY_PORT = Number.isInteger(configuredGuardPort) && configuredGuardPort > 0 && configuredGuardPort <= 65535
  ? configuredGuardPort
  : 38179

/** Known local service ports that must never be approved as a test target. */
export const DEFAULT_PLAYWRIGHT_BLOCKED_PORTS = Object.freeze([
  22, 53, 3000, 3001, 3020, 3080, 3081, 8080, 8085, 8090, 8099, 8810, 8840, 8888,
  8912, 8913, 8914, 8915, 8916, 8917, 20241, PLAYWRIGHT_GUARD_PROXY_PORT,
])

function parsePortList(raw) {
  const ports = []
  if (Array.isArray(raw) || raw instanceof Set) {
    for (const value of raw) {
      const n = Number(value)
      if (Number.isInteger(n) && n >= 1 && n <= 65535) ports.push(n)
    }
    return ports
  }
  if (typeof raw !== 'string') return ports
  for (const part of raw.split(',')) {
    const trimmed = part.trim()
    if (!/^\d+$/.test(trimmed)) continue
    const n = Number(trimmed)
    if (Number.isInteger(n) && n >= 1 && n <= 65535) ports.push(n)
  }
  return ports
}

/** Build the effective blocked-port set: built-in policy + env + per-deployment extras. */
export function resolveConfiguredBlockedPorts(extra = []) {
  const set = new Set(DEFAULT_PLAYWRIGHT_BLOCKED_PORTS)
  for (const port of parsePortList(process.env.KENTAUR_FLOW_BLOCKED_PORTS)) set.add(port)
  for (const port of parsePortList(extra)) set.add(port)
  return set
}

/** Effective default blocked ports after environment configuration. */
export const PLAYWRIGHT_BLOCKED_PORTS = Object.freeze(
  [...resolveConfiguredBlockedPorts()].sort((a, b) => a - b),
)

/** Hostnames that are never valid external test targets. */
const EXTRA_BLOCKED_HOSTNAMES = String(process.env.KENTAUR_FLOW_BLOCKED_HOSTNAMES ?? '')
  .split(',')
  .map((value) => value.trim().toLowerCase())
  .filter((value) => value !== '')
export const PLAYWRIGHT_BLOCKED_HOSTNAMES = Object.freeze([
  'localhost',
  'localhost.localdomain',
  'metadata',
  'metadata.google.internal',
  'instance-data',
  ...EXTRA_BLOCKED_HOSTNAMES,
])

const BLOCKED_PORT_SET = resolveConfiguredBlockedPorts()
const BLOCKED_HOST_SET = new Set(PLAYWRIGHT_BLOCKED_HOSTNAMES)

/** Default Playwright approval lifetime; overridable by env or plugin config. */
export const DEFAULT_PLAYWRIGHT_APPROVAL_TTL_MS = 30 * 60 * 1000

export function resolveApprovalTtlMs(raw) {
  const value = raw === undefined || raw === null || raw === ''
    ? Number(process.env.KENTAUR_FLOW_PLAYWRIGHT_APPROVAL_TTL_MS ?? '')
    : Number(raw)
  if (!Number.isFinite(value) || value < 1 || value > 86400000) return DEFAULT_PLAYWRIGHT_APPROVAL_TTL_MS
  return Math.trunc(value)
}

export class PlaywrightGuardError extends Error {
  constructor(message) {
    super(message)
    this.name = 'PlaywrightGuardError'
  }
}

function stripBrackets(hostname) {
  const value = String(hostname ?? '').trim().toLowerCase()
  if (value.startsWith('[') && value.endsWith(']')) return value.slice(1, -1)
  return value
}

function normalizeHostname(hostname) {
  return stripBrackets(hostname).replace(/\.+$/u, '')
}

function ipv4Class(ip) {
  const parts = String(ip).split('.')
  if (parts.length !== 4 || parts.some((part) => !/^\d{1,3}$/u.test(part) || Number(part) > 255)) return 'invalid'
  const [a, b, c] = parts.map(Number)
  if (a === 0) return 'unspecified'
  if (a === 10) return 'private'
  if (a === 127) return 'loopback'
  if (a === 169 && b === 254) return 'link-local'
  if (a === 172 && b >= 16 && b <= 31) return 'private'
  if (a === 192 && b === 168) return 'private'
  if (a === 100 && b >= 64 && b <= 127) return 'private'
  if (a === 192 && b === 0 && c === 0) return 'private'
  if (a === 198 && (b === 18 || b === 19)) return 'private'
  if (a >= 224) return 'reserved'
  return 'public'
}

function parseIPv6Groups(ip) {
  let value = stripBrackets(ip)
  const zone = value.indexOf('%')
  if (zone >= 0) value = value.slice(0, zone)
  if (!value.includes(':')) return null
  let tail = []
  if (value.includes('.')) {
    const lastColon = value.lastIndexOf(':')
    const v4 = value.slice(lastColon + 1)
    if (ipv4Class(v4) === 'invalid') return null
    const [a, b, c, d] = v4.split('.').map(Number)
    tail = [((a << 8) | b).toString(16), ((c << 8) | d).toString(16)]
    value = `${value.slice(0, lastColon)}:`
    if (value.endsWith('::')) {
      // keep the double colon so expansion still works
    } else if (value.endsWith(':')) {
      value = value.slice(0, -1)
    }
  }
  const halves = value.split('::')
  if (halves.length > 2) return null
  const parse = (part) => (part === '' ? [] : part.split(':').filter((piece) => piece !== '').map((piece) => {
    if (!/^[0-9a-fA-F]{1,4}$/u.test(piece)) return Number.NaN
    return Number.parseInt(piece, 16)
  }))
  const left = parse(halves[0] ?? '')
  const right = parse(halves[1] ?? '')
  if (halves.length === 1) {
    const groups = left.concat(tail)
    return groups.length === 8 && groups.every(Number.isInteger) ? groups : null
  }
  const missing = 8 - left.length - right.length - tail.length
  if (missing < 0) return null
  const groups = left.concat(Array(missing).fill(0), right, tail)
  return groups.length === 8 && groups.every(Number.isInteger) ? groups : null
}

function ipv6Class(ip) {
  const groups = parseIPv6Groups(ip)
  if (groups === null) return 'invalid'
  if (groups.every((group) => group === 0)) return 'unspecified'
  if (groups.slice(0, 7).every((group) => group === 0) && groups[7] === 1) return 'loopback'
  // IPv4-mapped IPv6 (::ffff:a.b.c.d) follows the embedded IPv4 class.
  if (groups.slice(0, 5).every((group) => group === 0) && groups[5] === 0xffff) {
    const ipv4 = `${groups[6] >> 8}.${groups[6] & 0xff}.${groups[7] >> 8}.${groups[7] & 0xff}`
    return ipv4Class(ipv4)
  }
  if ((groups[0] & 0xfe00) === 0xfc00) return 'private'
  if ((groups[0] & 0xffc0) === 0xfe80) return 'link-local'
  if ((groups[0] & 0xff00) === 0xff00) return 'reserved'
  if ((groups[0] & 0xe000) === 0x2000) return 'public'
  return 'reserved'
}

function addressClass(address, family = net.isIP(address)) {
  if (family === 4) return ipv4Class(address)
  if (family === 6) return ipv6Class(address)
  return 'invalid'
}

function blockedPortSetFor(options) {
  if (options && options.blockedPorts !== undefined) return resolveConfiguredBlockedPorts(options.blockedPorts)
  return BLOCKED_PORT_SET
}

/** Return a refusal reason when hostname/port is inherently disallowed, else undefined. */
function hostPortRefusal(hostname, port, blockedPorts = BLOCKED_PORT_SET, blockedHosts = BLOCKED_HOST_SET) {
  const host = normalizeHostname(hostname)
  if (host === '') return 'target has no hostname'
  if (!Number.isInteger(port) || port < 1 || port > 65535) return 'target has an invalid port'
  if (blockedPorts.has(port)) return `port ${port} is blocked as an internal/reserved service`
  if (blockedHosts.has(host) || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')) {
    return `hostname ${JSON.stringify(host)} is blocked as an internal/DSH service`
  }
  const version = net.isIP(host)
  if (version === 4 || version === 6) {
    const cls = addressClass(host, version)
    if (cls === 'loopback') {
      if (port < 1024 || blockedPorts.has(port)) return `loopback target port ${port} is not an allowed local demo port`
      return undefined
    }
    if (cls !== 'public') return `target IP ${JSON.stringify(host)} is ${cls} and not allowed`
  }
  return undefined
}

function normalizeOriginValue(raw) {
  if (typeof raw !== 'string' || raw.trim() === '') throw new PlaywrightGuardError('target must be a non-empty http(s) URL')
  if (raw.length > 2048) throw new PlaywrightGuardError('target URL is too long')
  let url
  try {
    url = new URL(raw.trim())
  } catch {
    throw new PlaywrightGuardError('target must be a valid http(s) URL')
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new PlaywrightGuardError('target must use http:// or https://')
  if (url.username !== '' || url.password !== '') throw new PlaywrightGuardError('target URL must not contain credentials')
  if (url.origin === 'null') throw new PlaywrightGuardError('target URL has no valid origin')
  return url
}

function portOfUrl(url) {
  if (url.port !== '') return Number(url.port)
  return url.protocol === 'https:' ? 443 : 80
}

/** Validate and canonicalize one approved target URL/origin; reject internal targets. */
export function normalizeApprovedTarget(raw, options = {}) {
  const url = normalizeOriginValue(raw)
  const reason = hostPortRefusal(url.hostname, portOfUrl(url), blockedPortSetFor(options))
  if (reason !== undefined) throw new PlaywrightGuardError(reason)
  return url.origin
}

/** Return a reason when an already-parsed origin is blocked, else undefined. */
export function blockedTargetReason(rawOrigin, options = {}) {
  let url
  try {
    url = normalizeOriginValue(rawOrigin)
  } catch (error) {
    return error instanceof Error ? error.message : String(error)
  }
  return hostPortRefusal(url.hostname, portOfUrl(url), blockedPortSetFor(options))
}

/**
 * Validate target resolution and return the pinned connect address. Loopback
 * literals were already validated by hostPortRefusal; hostnames must resolve
 * only to public addresses, and the proxy connects to the checked address so a
 * second DNS lookup cannot rebind to an internal service.
 */
export async function resolveAllowedTargetAddress(origin, { resolveHost, blockedPorts } = {}) {
  const url = normalizeOriginValue(origin)
  const block = hostPortRefusal(url.hostname, portOfUrl(url), blockedPortSetFor({ blockedPorts }))
  if (block !== undefined) throw new PlaywrightGuardError(block)
  const host = stripBrackets(url.hostname)
  const port = portOfUrl(url)
  if (net.isIP(host) !== 0) {
    const cls = addressClass(host)
    if (cls !== 'loopback' && cls !== 'public') throw new PlaywrightGuardError(`target IP ${JSON.stringify(host)} is ${cls} and not allowed`)
    return { origin: url.origin, hostname: url.hostname, connectHost: host, port }
  }
  const lookup = resolveHost ?? (async (name) => dns.lookup(name, { all: true, verbatim: true }))
  let records
  try {
    records = await lookup(host)
  } catch (error) {
    throw new PlaywrightGuardError(`target host ${JSON.stringify(host)} could not be resolved: ${error instanceof Error ? error.message : String(error)}`)
  }
  if (!Array.isArray(records) || records.length === 0) {
    throw new PlaywrightGuardError(`target host ${JSON.stringify(host)} resolved to no addresses`)
  }
  let connectHost
  for (const record of records) {
    const address = typeof record === 'string' ? record : record?.address
    const family = typeof record === 'string' ? net.isIP(record) : (record?.family ?? net.isIP(address))
    const cls = addressClass(address, family)
    if (cls !== 'public') {
      throw new PlaywrightGuardError(`target host ${JSON.stringify(host)} resolves to non-public address ${JSON.stringify(address)} (${cls})`)
    }
    if (connectHost === undefined) connectHost = address
  }
  return { origin: url.origin, hostname: url.hostname, connectHost, port }
}

/** Verify target host resolution is public at approval time. */
export async function assertTargetResolutionSafe(origin, options) {
  await resolveAllowedTargetAddress(origin, options)
}

/** Validate one approval request fully (syntax, blocklist, DNS). */
export async function assertTargetApprovable(raw, options = {}) {
  const origin = normalizeApprovedTarget(raw, options)
  await assertTargetResolutionSafe(origin, options)
  return origin
}

/**
 * Create an in-memory, session-scoped, expiring allowlist state; empty means
 * block everything. Approvals are held only in memory and fail closed on
 * restart. Expired entries are pruned lazily on every check.
 */
export function createPlaywrightGuardState(options = {}) {
  let ttlMs = resolveApprovalTtlMs(options.ttlMs)
  let now = typeof options.now === 'function' ? options.now : () => Date.now()
  let blockedPorts = resolveConfiguredBlockedPorts(options.blockedPorts)
  /** sessionId -> Map(origin -> expiresAt epoch ms) */
  let approvals = new Map()

  const sessionKey = (sessionId) => (
    typeof sessionId === 'string' && sessionId.trim() !== '' ? sessionId.trim() : '__unscoped__'
  )

  const activeInSession = (key, current, out) => {
    const entries = approvals.get(key)
    if (!entries) return
    for (const [origin, expiresAt] of entries) {
      if (!Number.isFinite(expiresAt) || expiresAt <= current) entries.delete(origin)
      else out.add(origin)
    }
    if (entries.size === 0) approvals.delete(key)
  }

  const activeOrigins = (sessionId) => {
    const current = now()
    const out = new Set()
    if (sessionId === undefined) {
      for (const key of [...approvals.keys()]) activeInSession(key, current, out)
    } else {
      activeInSession(sessionKey(sessionId), current, out)
    }
    return out
  }

  const state = {
    get blockedPorts() {
      return [...blockedPorts]
    },
    get ttlMs() {
      return ttlMs
    },
    configure(next = {}) {
      if (Object.prototype.hasOwnProperty.call(next, 'ttlMs')) ttlMs = resolveApprovalTtlMs(next.ttlMs)
      if (Object.prototype.hasOwnProperty.call(next, 'now') && typeof next.now === 'function') now = next.now
      if (Object.prototype.hasOwnProperty.call(next, 'blockedPorts')) {
        blockedPorts = resolveConfiguredBlockedPorts(next.blockedPorts)
      }
      return state
    },
    reset() {
      ttlMs = resolveApprovalTtlMs(undefined)
      now = () => Date.now()
      blockedPorts = resolveConfiguredBlockedPorts()
      approvals = new Map()
      return state
    },
    approve(origin, sessionId) {
      const canonical = normalizeApprovedTarget(origin, { blockedPorts })
      const reason = blockedTargetReason(canonical, { blockedPorts })
      if (reason !== undefined) throw new PlaywrightGuardError(reason)
      const key = sessionKey(sessionId)
      let entries = approvals.get(key)
      if (!entries) {
        entries = new Map()
        approvals.set(key, entries)
      }
      entries.set(canonical, now() + ttlMs)
      return canonical
    },
    clear(sessionId) {
      if (sessionId === undefined) approvals.clear()
      else approvals.delete(sessionKey(sessionId))
    },
    has(origin, sessionId) {
      let canonical
      try {
        canonical = normalizeApprovedTarget(origin, { blockedPorts })
      } catch {
        return false
      }
      return activeOrigins(sessionId).has(canonical)
    },
    list(sessionId) {
      return [...activeOrigins(sessionId)]
    },
    originRefusal(rawOrigin, sessionId) {
      let canonical
      try {
        canonical = normalizeApprovedTarget(rawOrigin, { blockedPorts })
      } catch (error) {
        return error instanceof Error ? error.message : String(error)
      }
      const reason = blockedTargetReason(canonical, { blockedPorts })
      if (reason !== undefined) return reason
      if (!activeOrigins(sessionId).has(canonical)) return `origin ${JSON.stringify(canonical)} is not approved for Playwright`
      return undefined
    },
  }
  return state
}

function parseProxyRequestUrl(req, defaultProtocol = 'http') {
  const raw = typeof req?.url === 'string' ? req.url : ''
  if (/^https?:\/\//iu.test(raw)) {
    const url = new URL(raw)
    return url
  }
  const host = typeof req?.headers?.host === 'string' ? req.headers.host : ''
  if (host === '') throw new PlaywrightGuardError('proxy request has no absolute URL or Host header')
  if (!raw.startsWith('/')) throw new PlaywrightGuardError('proxy request path is invalid')
  return new URL(`${defaultProtocol}://${host}${raw}`)
}

function parseConnectUrl(authority) {
  if (typeof authority !== 'string' || authority === '' || /[/?#@\s]/u.test(authority)) {
    throw new PlaywrightGuardError('CONNECT authority is invalid')
  }
  return new URL(`https://${authority}`)
}

function sendProxyDenial(res, message, code = 403) {
  if (!res || res.headersSent) return
  res.writeHead(code, {
    'content-type': 'text/plain; charset=utf-8',
    'connection': 'close',
    'cache-control': 'no-store',
  })
  res.end(`Playwright target guard: ${message}\n`)
}

function sendSocketDenial(socket, message, code = 403, reason = 'Forbidden') {
  if (!socket || socket.destroyed) return
  try {
    const body = `Playwright target guard: ${message}\n`
    socket.write(
      `HTTP/1.1 ${code} ${reason}\r\nConnection: close\r\nContent-Type: text/plain; charset=utf-8\r\n` +
        `Content-Length: ${Buffer.byteLength(body)}\r\nCache-Control: no-store\r\n\r\n${body}`,
    )
  } catch {
    // Ignore write failures on a broken socket.
  }
  socket.destroy()
}

function headerMap(headers) {
  const out = {}
  for (const [key, value] of Object.entries(headers ?? {})) {
    if (value === undefined) continue
    if (key.toLowerCase() === 'proxy-connection' || key.toLowerCase() === 'proxy-authorization') continue
    out[key] = value
  }
  return out
}

/**
 * Loopback HTTP/HTTPS CONNECT proxy used by Playwright MCP. Every request and
 * tunnel is checked against the in-memory approved-origin allowlist; redirects,
 * new tabs and page subresources naturally pass through the same check.
 */
export function createPlaywrightProxyServer({
  state,
  resolveHost,
  log = () => {},
} = {}) {
  if (!state || typeof state.originRefusal !== 'function') {
    throw new Error('Playwright proxy requires an approval guard state')
  }
  const resolveAllowedUrl = async (url) => {
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
      return { refusal: 'only http(s) targets are allowed' }
    }
    const refusal = state.originRefusal(url.origin)
    if (refusal !== undefined) return { refusal }
    try {
      const target = await resolveAllowedTargetAddress(url.origin, {
        resolveHost,
        blockedPorts: typeof state.blockedPorts === 'object' ? state.blockedPorts : undefined,
      })
      return { target }
    } catch (error) {
      return { refusal: error instanceof Error ? error.message : String(error) }
    }
  }

  const server = http.createServer(async (req, res) => {
    try {
      const url = parseProxyRequestUrl(req, 'http')
      if (url.protocol !== 'http:') {
        sendProxyDenial(res, `plain HTTP proxy requests cannot use ${url.protocol}`, 400)
        return
      }
      const { refusal, target } = await resolveAllowedUrl(url)
      if (refusal !== undefined) {
        sendProxyDenial(res, refusal)
        return
      }
      const headers = headerMap(req.headers)
      headers.host = url.host
      const upstream = http.request({
        hostname: target.connectHost,
        port: target.port,
        path: `${url.pathname}${url.search}`,
        method: req.method,
        headers,
      }, (upstreamRes) => {
        res.writeHead(upstreamRes.statusCode ?? 502, upstreamRes.headers)
        upstreamRes.pipe(res)
      })
      upstream.setTimeout(30000, () => upstream.destroy(new Error('upstream timeout')))
      upstream.on('error', (error) => {
        sendProxyDenial(res, `upstream request failed: ${error.message}`, 502)
      })
      req.on('error', () => upstream.destroy())
      req.pipe(upstream)
    } catch (error) {
      sendProxyDenial(res, error instanceof Error ? error.message : String(error), 403)
    }
  })

  server.on('connect', async (req, socket, head) => {
    socket.on('error', () => {})
    try {
      const url = parseConnectUrl(req.url)
      const { refusal, target } = await resolveAllowedUrl(url)
      if (refusal !== undefined) {
        sendSocketDenial(socket, refusal)
        return
      }
      const upstream = net.connect({ host: target.connectHost, port: target.port })
      upstream.setTimeout(30000, () => upstream.destroy(new Error('upstream timeout')))
      upstream.on('connect', () => {
        socket.write('HTTP/1.1 200 Connection Established\r\n\r\n')
        if (head && head.length > 0) upstream.write(head)
        upstream.pipe(socket)
        socket.pipe(upstream)
      })
      upstream.on('error', (error) => {
        sendSocketDenial(socket, `upstream tunnel failed: ${error.message}`, 502, 'Bad Gateway')
      })
      socket.on('error', () => upstream.destroy())
    } catch (error) {
      sendSocketDenial(socket, error instanceof Error ? error.message : String(error))
    }
  })

  server.on('upgrade', async (req, socket, head) => {
    socket.on('error', () => {})
    try {
      const url = parseProxyRequestUrl(req, 'http')
      const { refusal, target } = await resolveAllowedUrl(url)
      if (refusal !== undefined) {
        sendSocketDenial(socket, refusal)
        return
      }
      const upstream = net.connect({ host: target.connectHost, port: target.port })
      upstream.on('connect', () => {
        const headers = headerMap(req.headers)
        headers.host = url.host
        const headText = Object.entries(headers)
          .flatMap(([key, value]) => Array.isArray(value) ? value.map((entry) => `${key}: ${entry}\r\n`) : [`${key}: ${value}\r\n`])
          .join('')
        upstream.write(`${req.method} ${url.pathname}${url.search} HTTP/1.1\r\n${headText}\r\n`)
        if (head && head.length > 0) upstream.write(head)
        upstream.pipe(socket)
        socket.pipe(upstream)
      })
      upstream.on('error', (error) => {
        sendSocketDenial(socket, `upstream upgrade failed: ${error.message}`, 502, 'Bad Gateway')
      })
      socket.on('error', () => upstream.destroy())
    } catch (error) {
      sendSocketDenial(socket, error instanceof Error ? error.message : String(error))
    }
  })

  server.on('clientError', (error, socket) => {
    log(`Playwright proxy client error: ${error.message}`)
    sendSocketDenial(socket, 'malformed proxy request', 400, 'Bad Request')
  })

  return server
}
