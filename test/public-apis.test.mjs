import assert from 'node:assert/strict'
import { promises as fs } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, it } from 'node:test'

import {
  PUBLIC_API_PROMPT_SECTION,
  createPublicApiTools,
  loadPublicApiCatalog,
  lookupPublicApis,
  resetPublicApiCatalogCacheForTests,
} from '../plugin/tools-public-apis.js'
import { ToolInputError } from '../plugin/constants.js'
import {
  parsePublicApisReadme,
  renderCatalogJson,
} from '../scripts/sync-public-apis.mjs'

const ROOT = fileURLToPath(new URL('..', import.meta.url))

const SOURCE = {
  repo: 'https://github.com/public-apis/public-apis',
  commit: 'a'.repeat(40),
  commitDate: '2026-12-27T07:32:05Z',
  readmeUrl: 'https://example.invalid/README.md',
  readmeSha256: 'b'.repeat(64),
  license: 'MIT',
  fetchedAt: '2026-12-29T00:00:00.000Z',
}

describe('public-apis catalog snapshot', () => {
  it('ships pinned provenance and a substantial keyless HTTPS catalog', async () => {
    resetPublicApiCatalogCacheForTests()
    const catalog = loadPublicApiCatalog()
    assert.equal(catalog.version, 1)
    assert.equal(catalog.source.repo, 'https://github.com/public-apis/public-apis')
    assert.match(catalog.source.commit, /^[0-9a-f]{40}$/u)
    assert.equal(catalog.source.license, 'MIT')
    assert.match(catalog.source.readmeSha256, /^[0-9a-f]{64}$/u)
    assert.equal(Array.isArray(catalog.entries), true)
    assert.equal(catalog.entries.length, catalog.entryCount)
    assert.ok(catalog.entryCount > 2500)
    assert.ok(catalog.categoryCount > 40)
    assert.ok(catalog.categories.includes('Weather'))
    assert.ok(catalog.categories.includes('Development'))
    assert.ok(catalog.authValues.includes('No'))
    assert.ok(catalog.authValues.includes('apiKey'))
    assert.ok(catalog.authValues.includes('OAuth'))
    const keylessHttps = catalog.entries.filter((entry) => entry.auth === 'No' && entry.https === true)
    assert.ok(keylessHttps.length > 1000)
    for (const entry of catalog.entries.slice(0, 50)) {
      assert.equal(typeof entry.name, 'string')
      assert.ok(entry.name.length > 0)
      assert.equal(typeof entry.description, 'string')
      assert.equal(typeof entry.https, 'boolean')
      assert.match(entry.url, /^https?:\/\//u)
      assert.ok(['Yes', 'No', 'Unknown'].includes(entry.cors))
    }
    const raw = await fs.readFile(path.join(ROOT, 'capabilities', 'public-apis-catalog.json'), 'utf8')
    assert.equal(/\/home\/(?:ubuntu|root|kentaursoft-[^/]+)\//u.test(raw), false)
    assert.equal(raw.includes('/var/' + 'lib/' + 'deepseek-harness/'), false)
    const rerendered = renderCatalogJson(catalog)
    assert.equal(rerendered, raw)
  })
})

describe('public-apis parser', () => {
  it('parses API tables, skips sponsored/MCP tables, normalizes flags and strips emoji', () => {
    const markdown = `# Public APIs

### Animals
API | Description | Auth | HTTPS | CORS
|:---|:---|:---|:---|:---|
| [Cat Facts](https://cats.example/) | Daily cat facts 🐱 &amp; more | No | Yes | Yes |
| [Cats](https://docs.cats.example/) | Pictures of [cats](https://cats.example/) | \`apiKey\` | Yes | No |

### Weather
API | Description | Auth | HTTPS | CORS
|:---|:---|:---|:---|:---|
| [No TLS](http://weather.example/) | Forecast | No | No | \`Unknown\` |

## MCP Servers
| Name | Description | Auth | Transport | Install |
|:---|:---|:---|:---|:---|
| [Ignored](https://mcp.example/) | Not a standard API row | No | HTTP | - |
`
    const catalog = parsePublicApisReadme(markdown, { source: SOURCE })
    assert.equal(catalog.entryCount, 3)
    assert.deepEqual(catalog.categories, ['Animals', 'Weather'])
    assert.deepEqual(catalog.authValues, ['apiKey', 'No'])
    assert.equal(catalog.skippedRows, 0)
    assert.deepEqual(catalog.entries[0], {
      name: 'Cat Facts',
      description: 'Daily cat facts & more',
      category: 'Animals',
      auth: 'No',
      https: true,
      cors: 'Yes',
      url: 'https://cats.example/',
    })
    assert.equal(catalog.entries[1].auth, 'apiKey')
    assert.equal(catalog.entries[1].description, 'Pictures of cats')
    assert.equal(catalog.entries[2].https, false)
    assert.equal(catalog.entries[2].cors, 'Unknown')
    assert.equal(renderCatalogJson(catalog).includes('Ignored'), false)
  })

  it('rejects invalid provenance metadata', () => {
    assert.throws(() => parsePublicApisReadme('### A\nAPI | Description | Auth | HTTPS | CORS\n|:---|:---|:---|:---|:---|\n| [X](https://x.example) | d | No | Yes | Yes |\n', { source: { ...SOURCE, commit: 'short' } }), /commit/)
    assert.throws(() => parsePublicApisReadme('', { source: SOURCE }), /empty/)
  })
})

describe('kflow_public_api_lookup tool', () => {
  it('filters keyless HTTPS results and renders provenance plus citations', async () => {
    const tool = createPublicApiTools()[0]
    assert.equal(tool.name, 'kflow_public_api_lookup')
    const result = await tool.execute({ query: 'weather', keylessOnly: true, httpsOnly: true, limit: 3 })
    assert.equal(result.source.repo, 'https://github.com/public-apis/public-apis')
    assert.equal(result.filters.keylessOnly, true)
    assert.equal(result.filters.auth, 'No')
    assert.equal(result.filters.httpsOnly, true)
    assert.equal(result.entries.length, 3)
    assert.ok(result.total >= result.entries.length)
    for (const entry of result.entries) {
      assert.equal(entry.auth, 'No')
      assert.equal(entry.https, true)
      assert.match(entry.url, /^https:\/\//u)
    }
    const rendered = tool.output.render({}, result)[0].text
    assert.match(rendered, /public-apis catalog @/)
    assert.match(rendered, /https:\/\/github\.com\/public-apis\/public-apis/)
    assert.match(rendered, /auth=No; https=yes/)
  })

  it('supports category, auth, CORS, httpsOnly false, pagination and zero-match guidance', async () => {
    const keyed = lookupPublicApis({ category: 'Weather', auth: 'apiKey', limit: 5 })
    assert.ok(keyed.total > 0)
    assert.ok(keyed.entries.every((entry) => entry.auth === 'apiKey'))
    assert.ok(keyed.entries.every((entry) => entry.category === 'Weather'))
    const nonTls = lookupPublicApis({ query: '7Timer', httpsOnly: false, limit: 5 })
    assert.ok(nonTls.entries.some((entry) => entry.https === false))
    const corsYes = lookupPublicApis({ category: 'Weather', cors: 'Yes', auth: 'No', limit: 50 })
    assert.ok(corsYes.entries.every((entry) => entry.cors === 'Yes'))
    const page1 = lookupPublicApis({ query: 'weather', limit: 2, offset: 0 })
    const page2 = lookupPublicApis({ query: 'weather', limit: 2, offset: 2 })
    assert.equal(page1.total, page2.total)
    assert.equal(page1.returned, 2)
    assert.equal(page2.returned, 2)
    assert.equal(page2.offset, 2)
    assert.notDeepEqual(page1.entries.map((entry) => entry.url), page2.entries.map((entry) => entry.url))
    const empty = lookupPublicApis({ query: 'zzzzzz-no-such-api-zzzzzz' })
    assert.equal(empty.total, 0)
    const text = createPublicApiTools()[0].output.render({}, empty)[0].text
    assert.match(text, /No matching public API entries/)
    assert.match(text, /BLOCKED/)
  })

  it('validates arguments and fails closed with clear errors', () => {
    assert.throws(() => lookupPublicApis({ keylessOnly: true, auth: 'apiKey' }), ToolInputError)
    assert.throws(() => lookupPublicApis({ auth: 'nonexistent' }), /auth must be one of/)
    assert.throws(() => lookupPublicApis({ limit: 0 }), /limit must be an integer/)
    assert.throws(() => lookupPublicApis({ limit: true }), /limit must be an integer/)
    assert.throws(() => lookupPublicApis({ cors: 'maybe' }), /cors must be one of/)
    assert.throws(() => lookupPublicApis({ httpsOnly: 'yes' }), /httpsOnly must be a boolean/)
    assert.match(PUBLIC_API_PROMPT_SECTION, /kflow_public_api_lookup/)
    assert.match(PUBLIC_API_PROMPT_SECTION, /Local tools/)
    assert.match(PUBLIC_API_PROMPT_SECTION, /auth "No"/)
  })
})
