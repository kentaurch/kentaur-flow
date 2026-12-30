/**
 * Shared SVG/image helpers for the generated Kentaur Flow documentation.
 * All visual outputs are transparent and strictly monochrome: ink channels are
 * equal (r = g = b) for every generated diagram, character mark and logo copy.
 */

export const THEMES = Object.freeze({
  light: Object.freeze({
    key: 'light',
    ink: '#141414',
    muted: '#4A4A4A',
    faint: '#7A7A7A',
    line: '#8C8C8C',
    subtle: '#BFBFBF',
    rangeDark: 20,
    rangeLight: 122,
  }),
  dark: Object.freeze({
    key: 'dark',
    ink: '#F5F5F5',
    muted: '#C7C7C7',
    faint: '#8C8C8C',
    line: '#7A7A7A',
    subtle: '#3F3F3F',
    rangeDark: 245,
    rangeLight: 140,
  }),
})

const NEUTRAL_RANGE = Object.freeze({ rangeDark: 122, rangeLight: 168 })
const NAMED_COLORS = Object.freeze({
  black: [0, 0, 0],
  white: [255, 255, 255],
  gray: [128, 128, 128],
  grey: [128, 128, 128],
  silver: [192, 192, 192],
  red: [255, 0, 0],
  green: [0, 128, 0],
  blue: [0, 0, 255],
  yellow: [255, 255, 0],
  orange: [255, 165, 0],
  purple: [128, 0, 128],
  transparent: [0, 0, 0],
})

export function escXml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

export function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function clampByte(value) {
  return Math.max(0, Math.min(255, Math.round(value)))
}

function grayHex(value) {
  const v = clampByte(value)
  const h = v.toString(16).padStart(2, '0')
  return `#${h}${h}${h}`
}

function parseHex(hex) {
  const value = hex.slice(1)
  if (value.length === 3 || value.length === 4) {
    return [parseInt(value[0] + value[0], 16), parseInt(value[1] + value[1], 16), parseInt(value[2] + value[2], 16)]
  }
  return [parseInt(value.slice(0, 2), 16), parseInt(value.slice(2, 4), 16), parseInt(value.slice(4, 6), 16)]
}

function parseColor(value) {
  const raw = String(value ?? '').trim().toLowerCase()
  if (!raw) return null
  if (Object.hasOwn(NAMED_COLORS, raw)) return NAMED_COLORS[raw]
  if (raw.startsWith('#')) {
    if (!/^#(?:[0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(raw)) return null
    return parseHex(raw)
  }
  const rgb = /^rgba?\(([^)]+)\)$/i.exec(raw)
  if (rgb) {
    const parts = rgb[1].split(',').map((part) => part.trim().split('/')[0].trim())
    const nums = parts.slice(0, 3).map((part) => {
      if (part.endsWith('%')) return clampByte((parseFloat(part) / 100) * 255)
      return clampByte(Number(part))
    })
    if (nums.some((n) => Number.isNaN(n))) return null
    return nums
  }
  return null
}

function luminance(rgb) {
  return (0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2]) / 255
}

function isNearWhite(rgb) {
  return rgb[0] >= 242 && rgb[1] >= 242 && rgb[2] >= 242
}

function makePaintMapper(mode, theme) {
  const range = mode === 'neutral' ? NEUTRAL_RANGE : { rangeDark: theme.rangeDark, rangeLight: theme.rangeLight }
  const ink = mode === 'neutral' ? '#5F5F5F' : theme.ink
  const whiteTone = mode === 'neutral' ? '#F0F0F0' : (theme.key === 'dark' ? '#141414' : '#FFFFFF')
  return (value) => {
    const raw = String(value ?? '').trim()
    if (!raw) return value
    if (/^(none|transparent|inherit|initial|unset)$/i.test(raw)) return raw
    if (/^url\(/i.test(raw)) return raw
    if (/^currentcolor$/i.test(raw)) return ink
    const rgb = parseColor(raw)
    if (!rgb) return raw
    if (isNearWhite(rgb)) return whiteTone
    const l = Math.max(0, Math.min(1, luminance(rgb)))
    return grayHex(range.rangeDark + (range.rangeLight - range.rangeDark) * l)
  }
}

function quoteAttr(raw, name) {
  const match = new RegExp(`\\b${name}\\s*=\\s*"([^"]*)"`, 'i').exec(raw)
  return match ? match[1] : null
}

export function parseSvgDocument(raw, label = 'SVG asset') {
  let text = String(raw)
  if (/<\?xml/i.test(text)) text = text.replace(/<\?xml[^>]*\?>\s*/i, '')
  if (/<!DOCTYPE/i.test(text)) text = text.replace(/<!DOCTYPE[^>]*>\s*/i, '')
  text = text.replace(/<!--[\s\S]*?-->/g, '')
  text = text.replace(/<metadata\b[\s\S]*?<\/metadata>\s*/gi, '')
  text = text.replace(/<title\b[\s\S]*?<\/title>\s*/gi, '')
  text = text.replace(/<desc\b[\s\S]*?<\/desc>\s*/gi, '')
  text = text.replace(/<script\b[\s\S]*?<\/script>\s*/gi, '')
  text = text.replace(/<foreignObject\b[\s\S]*?<\/foreignObject>\s*/gi, '')
  text = text.replace(/\son[a-z]+\s*=\s*"[^"]*"/gi, '')
  const start = text.search(/<svg\b/i)
  const end = text.toLowerCase().lastIndexOf('</svg>')
  if (start < 0 || end < 0) throw new Error(`${label}: missing <svg> container`)
  const svgOpen = text.slice(start, text.indexOf('>', start) + 1)
  const inner = text.slice(start + svgOpen.length, end)
  const attrs = svgOpen.replace(/^<svg\b/i, '').replace(/>$/, '')
  const viewBox = quoteAttr(attrs, 'viewBox')
  const widthAttr = parseFloat(quoteAttr(attrs, 'width') ?? '')
  const heightAttr = parseFloat(quoteAttr(attrs, 'height') ?? '')
  let resolvedViewBox = viewBox
  if (!resolvedViewBox) {
    if (Number.isFinite(widthAttr) && Number.isFinite(heightAttr) && widthAttr > 0 && heightAttr > 0) {
      resolvedViewBox = `0 0 ${widthAttr} ${heightAttr}`
    } else {
      throw new Error(`${label}: missing viewBox`)
    }
  }
  const nums = resolvedViewBox.trim().split(/[\s,]+/).map(Number)
  if (nums.length !== 4 || nums.some((n) => !Number.isFinite(n)) || nums[2] <= 0 || nums[3] <= 0) {
    throw new Error(`${label}: invalid viewBox ${resolvedViewBox}`)
  }
  if (/<image\b/i.test(inner)) {
    const error = new Error(`${label}: embedded raster image`)
    error.code = 'EMBEDDED_IMAGE'
    throw error
  }
  if (/(?:xlink:)?href\s*=\s*"(?:https?:|data:)/i.test(inner) || /@import\b/i.test(inner)) {
    throw new Error(`${label}: external or data reference is not allowed`)
  }
  return {
    inner,
    attrs,
    viewBox: nums.join(' '),
    width: Number.isFinite(widthAttr) && widthAttr > 0 ? widthAttr : nums[2],
    height: Number.isFinite(heightAttr) && heightAttr > 0 ? heightAttr : nums[3],
    rootFill: quoteAttr(attrs, 'fill'),
    rootStroke: quoteAttr(attrs, 'stroke'),
  }
}

function mapStyleText(css, mapPaint) {
  return css
    .replace(/(^|[;{]\s*)((?:fill|stroke|stop-color|flood-color|color)\s*:\s*)([^;}]+)/gi, (_m, lead, prop, val) => {
      return `${lead}${prop}${mapPaint(val.trim())}`
    })
    .replace(/(#[0-9a-f]{3,8}\b|rgba?\([^)]*\))/gi, (token) => {
      const mapped = mapPaint(token)
      return mapped
    })
}

function recolorChunk(chunk, mapPaint) {
  let result = chunk.replace(/\b(fill|stroke|stop-color|flood-color)\s*=\s*"([^"]*)"/gi, (_m, name, value) => `${name}="${mapPaint(value)}"`)
  result = result.replace(/\bstyle\s*=\s*"([^"]*)"/gi, (_m, value) => `style="${mapStyleText(value, mapPaint)}"`)
  result = result.replace(/<style\b([^>]*)>([\s\S]*?)<\/style>/gi, (_m, attrs, css) => `<style${attrs}>${mapStyleText(css, mapPaint)}</style>`)
  return result
}

export function recolorSvg(raw, mode = 'neutral', theme = THEMES.light, label = 'SVG asset') {
  const parsed = parseSvgDocument(raw, label)
  const mapPaint = makePaintMapper(mode, theme)
  const mapMaskPaint = (value) => {
    const rawValue = String(value ?? '').trim()
    const rgb = parseColor(rawValue)
    if (!rgb) return mapPaint(value)
    if (isNearWhite(rgb)) return '#FFFFFF'
    if (rgb[0] === 0 && rgb[1] === 0 && rgb[2] === 0) return '#000000'
    return mapPaint(value)
  }
  const protectedBlocks = []
  let inner = parsed.inner.replace(/<(mask|clipPath)\b[\s\S]*?<\/\1>/gi, (block) => {
    const index = protectedBlocks.length
    protectedBlocks.push(recolorChunk(block, mapMaskPaint))
    return `__MASKBLOCK_${index}__`
  })
  inner = recolorChunk(inner, mapPaint)
  inner = inner.replace(/__MASKBLOCK_(\d+)__/g, (_match, index) => protectedBlocks[Number(index)] ?? '')
  const rootFill = mapPaint(parsed.rootFill ?? 'black')
  const rootStroke = parsed.rootStroke ? mapPaint(parsed.rootStroke) : null
  const wrapperAttrs = [`fill="${rootFill}"`, rootStroke ? `stroke="${rootStroke}"` : ''].filter(Boolean).join(' ')
  return {
    ...parsed,
    inner: `<g ${wrapperAttrs}>${inner}</g>`,
  }
}

export function buildStandaloneMonoSvg(raw, { mode = 'neutral', theme = THEMES.light, label = 'Logo', color = null } = {}) {
  const recolored = recolorSvg(raw, mode, theme, label)
  const paint = color ?? (mode === 'neutral' ? '#7A7A7A' : theme.ink)
  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${Math.max(1, Math.round(recolored.width))}" height="${Math.max(1, Math.round(recolored.height))}" viewBox="${recolored.viewBox}" preserveAspectRatio="xMidYMid meet" role="img" aria-label="${escXml(label)}" data-mono-ink="${paint}"><title>${escXml(label)}</title>${recolored.inner}</svg>\n`
}

export function buildInlineLogoSymbol(raw, { theme, slug, label = 'Logo' }) {
  let recolored
  try {
    recolored = recolorSvg(raw, 'theme', theme, label)
  } catch (error) {
    if (error?.code === 'EMBEDDED_IMAGE') throw new Error(`${label}: invalid inline logo: embedded raster image`)
    throw error
  }
  if (/<style\b/i.test(recolored.inner)) throw new Error(`${label}: inline logo must not contain <style>`)
  let inner = recolored.inner
  const ids = [...inner.matchAll(/\bid="([^"]+)"/g)].map((match) => match[1])
  for (const id of ids) {
    const escaped = escapeRegExp(id)
    const replacement = `logo-${slug}-${id}`
    inner = inner.replace(new RegExp(`id="${escaped}"`, 'g'), `id="${replacement}"`)
    inner = inner.replace(new RegExp(`#${escaped}`, 'g'), `#${replacement}`)
  }
  return {
    viewBox: recolored.viewBox,
    inner: inner.trim(),
    symbolId: `logo-${slug}`,
    symbol: `<symbol id="logo-${slug}" viewBox="${recolored.viewBox}" preserveAspectRatio="xMidYMid meet">${inner.trim()}</symbol>`,
  }
}

export function fileNameSlug(value) {
  return String(value).toLowerCase().replace(/\.svg$/i, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
}

export function isGrayscaleColor(value) {
  const raw = String(value ?? '').trim().toLowerCase()
  if (!raw.startsWith('#')) return false
  const rgb = parseHex(raw)
  return rgb[0] === rgb[1] && rgb[1] === rgb[2]
}
