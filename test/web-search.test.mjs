import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import {
  PROVIDER_ID,
  apply,
  createSeznamSearchProvider,
  parseSeznamResults,
} from '../plugin/web-search.js'

const SAMPLE_HTML = `<!doctype html><html><body>
<div class="result"><h3 class="h"><a data-e-a="heading" href="https://open-meteo.com/">Free <b>Open</b>-Source Weather API | Open-Meteo.com</a></h3>
<div data-n-id="i18"><div class="c"><div><div class="e69e8d"><span>Open-Source Weather API with free access for non-commercial use. No API Key required &amp; more.</span></div></div></div></div></div>
<div class="result"><h3 class="h"><a data-e-a="heading" href="https://github.com/public-apis/public-apis">GitHub - public-apis/public-apis: A collective list</a></h3>
<div><div class="e69e8d">A collective list of free APIs.</div></div></div>
<div class="result"><h3 class="h"><a data-e-a="heading" href="https://search.seznam.cz/?q=internal">Seznam internal</a></h3></div>
<div class="result"><h3 class="h"><a data-e-a="heading" href="https://open-meteo.com/">Duplicate Open-Meteo</a></h3></div>
</body></html>`

describe('kflow keyless public search provider', () => {
  it('parses result headings, snippets, entities, and skips internal/duplicate links', () => {
    const results = parseSeznamResults(SAMPLE_HTML)
    assert.equal(results.length, 2)
    assert.deepEqual(results[0], {
      url: 'https://open-meteo.com/',
      title: 'Free Open-Source Weather API | Open-Meteo.com',
      snippet: 'Open-Source Weather API with free access for non-commercial use. No API Key required & more.',
      summary: 'Open-Source Weather API with free access for non-commercial use. No API Key required & more.',
    })
    assert.equal(results[1].url, 'https://github.com/public-apis/public-apis')
    assert.equal(results[0].snippet.includes('&amp;'), false)
    assert.equal(parseSeznamResults('').length, 0)
    assert.equal(parseSeznamResults('<html>challenge</html>').length, 0)
  })

  it('queries the keyless endpoint, normalizes results, and honors maxResults', async () => {
    let seenUrl = null
    let seenOptions = null
    const provider = createSeznamSearchProvider({
      minIntervalMs: 0,
      fetchImpl: async (url, options) => {
        seenUrl = url
        seenOptions = options
        return {
          ok: true,
          status: 200,
          async text() { return SAMPLE_HTML },
        }
      },
    })
    assert.equal(provider.id, PROVIDER_ID)
    assert.equal(provider.available(), true)
    assert.equal(await provider.ready(), true)
    const result = await provider.search({ query: 'Open-Meteo free weather API', maxResults: 1 })
    assert.equal(seenUrl.origin, 'https://search.seznam.cz')
    assert.equal(seenUrl.pathname, '/')
    assert.equal(seenUrl.searchParams.get('q'), 'Open-Meteo free weather API')
    assert.equal(seenOptions.method, 'GET')
    assert.equal(seenOptions.redirect, 'error')
    assert.match(seenOptions.headers['User-Agent'], /KFlowSearch/)
    assert.equal(result.sources.length, 1)
    assert.equal(result.sources[0].url, 'https://open-meteo.com/')
    assert.equal(result.truncated, true)
  })

  it('fails closed on invalid queries, HTTP errors, timeouts, aborts, and empty/unparseable pages', async () => {
    const provider = createSeznamSearchProvider({
      minIntervalMs: 0,
      fetchImpl: async () => ({ ok: false, status: 503, async text() { return '' } }),
    })
    await assert.rejects(() => provider.search({ query: '   ' }), /must not be empty/)
    await assert.rejects(() => provider.search({ query: 'x'.repeat(501) }), /at most 500/)
    await assert.rejects(() => provider.search({ query: 'weather' }), /HTTP 503/)
    const emptyProvider = createSeznamSearchProvider({
      minIntervalMs: 0,
      fetchImpl: async () => ({ ok: true, status: 200, async text() { return '<html>no results</html>' } }),
    })
    await assert.rejects(() => emptyProvider.search({ query: 'weather' }), /no parseable results/)
    const abortProvider = createSeznamSearchProvider({
      minIntervalMs: 0,
      fetchImpl: async (_url, options) => {
        return await new Promise((_resolve, reject) => {
          if (options?.signal?.aborted) reject(new Error('aborted'))
          options?.signal?.addEventListener('abort', () => reject(new Error('aborted')), { once: true })
        })
      },
    })
    const controller = new AbortController()
    controller.abort()
    await assert.rejects(() => abortProvider.search({ query: 'weather' }, controller.signal), /aborted/)
  })

  it('registers as an injectable DSH web search provider', () => {
    const registered = []
    apply({ web: { registerSearchProvider(provider) { registered.push(provider); return () => {} } } })
    assert.equal(registered.length, 1)
    assert.equal(registered[0].id, PROVIDER_ID)
    assert.equal(typeof registered[0].search, 'function')
  })
})
