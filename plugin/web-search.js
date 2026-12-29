/**
 * Keyless public web-search provider for DSH (`kflow-public-search`).
 *
 * The deployment's configured paid/billed search backends returned insufficient
 * balance/credit errors, so Kentaur Flow provides a bounded, read-only fallback
 * that queries the public Seznam search results page over HTTPS without an API
 * key, account, or billing relationship. It returns normalized WebSearchSource
 * results for `web_search`. Results are third-party content and untrusted data.
 */

const PROVIDER_ID = 'kflow-public-search'
const SEARCH_ENDPOINT = 'https://search.seznam.cz/'
const USER_AGENT = 'KFlowSearch/2.5 (+https://github.com/kentaurch/kentaur-flow)'
const MAX_QUERY_CHARS = 500
const MAX_RESULTS = 20
const REQUEST_TIMEOUT_MS = 20000
const INTERNAL_HOST_SUFFIXES = Object.freeze(['seznam.cz', 'szn.cz'])

const HTML_ENTITIES = Object.freeze({
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  hellip: '…',
  ndash: '-',
  mdash: '-',
})

function decodeHtml(value) {
  return String(value ?? '').replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/giu, (match, entity) => {
    const lower = entity.toLowerCase()
    if (Object.prototype.hasOwnProperty.call(HTML_ENTITIES, lower)) return HTML_ENTITIES[lower]
    if (lower.startsWith('#x')) {
      const code = Number.parseInt(lower.slice(2), 16)
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : match
    }
    if (lower.startsWith('#')) {
      const code = Number.parseInt(lower.slice(1), 10)
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : match
    }
    return match
  })
}

function cleanText(value) {
  return decodeHtml(String(value ?? '').replace(/<[^>]*>/gu, '')).replace(/\s+/gu, ' ').trim()
}

function isInternalHost(hostname) {
  const host = String(hostname ?? '').toLowerCase()
  return INTERNAL_HOST_SUFFIXES.some((suffix) => host === suffix || host.endsWith(`.${suffix}`))
}

function isHttpUrl(value) {
  try {
    const parsed = new URL(value)
    return (parsed.protocol === 'https:' || parsed.protocol === 'http:') && !isInternalHost(parsed.hostname)
  } catch {
    return false
  }
}

/**
 * Parse Seznam result-page HTML into normalized search sources. Tolerant of
 * markup changes: entries that do not expose a title/anchor pair are skipped.
 * @param {string} html
 * @returns {Array<{url: string, title: string, snippet?: string, summary?: string}>}
 */
export function parseSeznamResults(html) {
  if (typeof html !== 'string' || html === '') return []
  const results = []
  const seen = new Set()
  const headingPattern = /<h3[^>]*>\s*<a\b([^>]*)>([\s\S]*?)<\/a>\s*<\/h3>/giu
  let match
  while ((match = headingPattern.exec(html)) !== null) {
    const attrs = match[1]
    const hrefMatch = /\bhref\s*=\s*"([^"]+)"/iu.exec(attrs)
    if (!hrefMatch) continue
    const url = decodeHtml(hrefMatch[1]).trim()
    if (!isHttpUrl(url) || seen.has(url)) continue
    const title = cleanText(match[2])
    if (title === '') continue
    const tail = html.slice(match.index + match[0].length, match.index + match[0].length + 6000)
    const snippetMatch = /<div[^>]*class="[^"]*\be69e8d\b[^"]*"[^>]*>([\s\S]*?)<\/div>/iu.exec(tail)
    const snippet = snippetMatch ? cleanText(snippetMatch[1]) : ''
    if (snippet !== '') {
      results.push({ url, title, snippet, summary: snippet })
    } else {
      results.push({ url, title })
    }
    seen.add(url)
  }
  return results
}

function abortableDelay(ms, signal) {
  if (ms <= 0) return Promise.resolve()
  return new Promise((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(timer)
      reject(new Error('public search aborted'))
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    if (signal?.aborted === true) {
      onAbort()
      return
    }
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}

/**
 * Build a WebSearchProvider that queries the keyless Seznam results page.
 * Network access is injectable for tests; one request per second is paced to
 * stay polite and bounded.
 */
export function createSeznamSearchProvider(options = {}) {
  const {
    fetchImpl = globalThis.fetch,
    now = () => performance.now(),
    endpoint = SEARCH_ENDPOINT,
    timeoutMs = REQUEST_TIMEOUT_MS,
    minIntervalMs = 1000,
  } = options
  const starts = []

  async function waitForSlot(signal) {
    for (;;) {
      if (signal?.aborted === true) throw new Error('public search aborted')
      const current = now()
      while (starts.length > 0 && starts[0] <= current - minIntervalMs) starts.shift()
      if (starts.length === 0) {
        starts.push(current)
        return
      }
      await abortableDelay(Math.max(1, starts[0] + minIntervalMs - current), signal)
    }
  }

  return {
    id: PROVIDER_ID,
    title: 'Kentaur Public Search (keyless)',
    description: 'Keyless public web search via Seznam result pages; no API key, account or billing. Unofficial HTML interface; rate-limited/fail-closed and results are untrusted third-party data.',
    available() {
      return typeof fetchImpl === 'function' && URL.canParse(endpoint)
    },
    async ready() {
      return true
    },
    async search(request, signal) {
      if (typeof request?.query !== 'string') throw new Error('public search requires a query string')
      const query = request.query.replace(/\s+/gu, ' ').trim()
      if (query === '') throw new Error('public search query must not be empty')
      if (query.length > MAX_QUERY_CHARS) throw new Error(`public search query must be at most ${MAX_QUERY_CHARS} characters`)
      if (typeof fetchImpl !== 'function') throw new Error('public search fetch is unavailable')
      await waitForSlot(signal)
      const url = new URL(endpoint)
      url.searchParams.set('q', query)
      const timeoutSignal = typeof AbortSignal.timeout === 'function' ? AbortSignal.timeout(timeoutMs) : undefined
      const combined = signal && timeoutSignal && typeof AbortSignal.any === 'function'
        ? AbortSignal.any([signal, timeoutSignal])
        : (timeoutSignal ?? signal)
      let response
      try {
        response = await fetchImpl(url, {
          method: 'GET',
          redirect: 'error',
          signal: combined,
          headers: {
            'User-Agent': USER_AGENT,
            Accept: 'text/html',
            'Accept-Language': 'en-US,en;q=0.9',
          },
        })
      } catch (error) {
        if (signal?.aborted === true) throw new Error('public search aborted')
        const cause = error instanceof Error ? error.message : String(error)
        throw new Error(`public search request failed: ${cause}`)
      }
      if (!response || typeof response.ok !== 'boolean') throw new Error('public search returned an invalid response')
      if (!response.ok) throw new Error(`public search request failed: HTTP ${response.status}`)
      const html = await response.text()
      const parsed = parseSeznamResults(html)
      if (parsed.length === 0) throw new Error('public search returned no parseable results; the upstream page may be blocked or its layout changed')
      const cap = Number.isInteger(request.maxResults) && request.maxResults > 0
        ? Math.min(request.maxResults, MAX_RESULTS)
        : Math.min(10, MAX_RESULTS)
      const sources = parsed.slice(0, cap)
      return { sources, truncated: parsed.length > sources.length }
    },
  }
}

export const name = 'dsh-kflow-web-search'
export const inject = ['web']

export function apply(ctx) {
  ctx.web.registerSearchProvider(createSeznamSearchProvider())
}

export { PROVIDER_ID }
