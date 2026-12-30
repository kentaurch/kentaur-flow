/**
 * Original monochrome line-art character marks for the eleven Kentaur Flow
 * roles/presets. These are original MIT-licensed artwork (not official
 * third-party logos) drawn for the README and interactive dashboard.
 *
 * Every character uses currentColor so the generator can emit light/dark
 * transparent SVG variants and inline the same geometry in the dashboard.
 */

export const ROLE_CHARACTERS = Object.freeze({
  leader: {
    name: 'Owl Captain',
    title: 'Leader character mark',
    viewBox: '0 0 96 96',
    body: `
      <path d="M36 17 L39 8 L44 12 L48 5 L52 12 L57 8 L60 17"/>
      <path d="M32 23 L27 12 L41 18"/>
      <path d="M64 23 L69 12 L55 18"/>
      <path d="M48 18 C34 18 25 29 26 46 C27 62 34 74 48 77 C62 74 69 62 70 46 C71 29 62 18 48 18 Z"/>
      <path d="M26 49 C18 52 18 62 28 66"/>
      <path d="M70 49 C78 52 78 62 68 66"/>
      <circle cx="40" cy="42" r="8"/>
      <circle cx="56" cy="42" r="8"/>
      <circle cx="40" cy="42" r="2.4" fill="currentColor" stroke="none"/>
      <circle cx="56" cy="42" r="2.4" fill="currentColor" stroke="none"/>
      <path d="M44 49 L48 55 L52 49 Z" fill="currentColor" stroke="none"/>
      <path d="M48 61 L52 68 L48 75 L44 68 Z"/>
      <path d="M48 64 V72" opacity="0.55"/>
      <path d="M40 77 L39 85 M46 77 L46 85 M56 77 L56 85 M50 77 L51 85" opacity="0.75"/>
    `,
  },
  coordinator: {
    name: 'Octopus Relay',
    title: 'Coordinator character mark',
    viewBox: '0 0 96 96',
    body: `
      <path d="M27 47 C27 29 37 19 48 19 C59 19 69 29 69 47 C69 58 64 65 56 67 L40 67 C32 65 27 58 27 47 Z"/>
      <circle cx="39" cy="42" r="5"/>
      <circle cx="57" cy="42" r="5"/>
      <circle cx="39" cy="42" r="1.6" fill="currentColor" stroke="none"/>
      <circle cx="57" cy="42" r="1.6" fill="currentColor" stroke="none"/>
      <path d="M43 52 Q48 56 53 52"/>
      <path d="M31 55 C22 59 19 67 14 72"/>
      <path d="M38 66 C34 73 34 79 29 84"/>
      <path d="M65 55 C74 59 77 67 82 72"/>
      <path d="M58 66 C62 73 62 79 67 84"/>
      <circle cx="12" cy="74" r="3.5"/>
      <circle cx="27" cy="86" r="3.5"/>
      <circle cx="84" cy="74" r="3.5"/>
      <circle cx="69" cy="86" r="3.5"/>
      <path d="M76 28 L88 16" stroke-width="3"/>
      <circle cx="74" cy="30" r="3.5"/>
    `,
  },
  designer: {
    name: 'Fox Atelier',
    title: 'Designer character mark',
    viewBox: '0 0 96 96',
    body: `
      <path d="M31 24 L43 29 C46 28 50 28 53 29 L65 24 L66 39 C72 46 72 57 67 65 C62 73 55 77 48 77 C41 77 34 73 29 65 C24 57 24 46 30 39 Z"/>
      <path d="M29 29 C32 16 55 10 68 19 C73 23 69 30 59 30 L34 32 C30 32 28 31 29 29 Z"/>
      <path d="M58 14 L62 8"/>
      <circle cx="40" cy="48" r="2.2" fill="currentColor" stroke="none"/>
      <circle cx="55" cy="48" r="2.2" fill="currentColor" stroke="none"/>
      <path d="M46 56 L50 56 L48 60 Z" fill="currentColor" stroke="none"/>
      <path d="M42 65 Q48 69 54 65"/>
      <circle cx="68" cy="62" r="5"/>
      <path d="M70 58 L84 82" stroke-width="3"/>
      <path d="M68 54 L72 54 L71 62 L69 62 Z"/>
      <path d="M29 46 L23 44 M29 52 L23 53" opacity="0.55"/>
    `,
  },
  'deep-scan-editor': {
    name: 'Mole Scanner',
    title: 'Deep Scan Editor character mark',
    viewBox: '0 0 96 96',
    body: `
      <circle cx="39" cy="39" r="18"/>
      <circle cx="27" cy="25" r="5"/>
      <circle cx="51" cy="25" r="5"/>
      <path d="M31 39 Q35 35 39 39"/>
      <path d="M47 39 Q51 35 55 39" opacity="0.55"/>
      <circle cx="44" cy="47" r="2.8" fill="currentColor" stroke="none"/>
      <path d="M38 50 L29 48 M38 53 L30 54 M51 50 L58 48" opacity="0.65"/>
      <path d="M30 57 C29 67 32 75 38 78 M47 57 C48 66 45 73 41 77" opacity="0.75"/>
      <circle cx="62" cy="60" r="15"/>
      <path d="M73 71 L87 85" stroke-width="3"/>
      <path d="M58 55 L53 60 L58 65"/>
      <path d="M66 55 L71 60 L66 65"/>
      <path d="M50 63 C53 61 56 60 58 61" opacity="0.55"/>
    `,
  },
  'wide-scan-editor': {
    name: 'Radar Bat',
    title: 'Wide Scan Editor character mark',
    viewBox: '0 0 96 96',
    body: `
      <path d="M41 35 L36 21 L47 30"/>
      <path d="M55 35 L60 21 L49 30"/>
      <circle cx="48" cy="43" r="10"/>
      <circle cx="44" cy="42" r="1.8" fill="currentColor" stroke="none"/>
      <circle cx="52" cy="42" r="1.8" fill="currentColor" stroke="none"/>
      <path d="M45 48 Q48 51 51 48" opacity="0.65"/>
      <path d="M40 43 C31 36 20 36 9 43 C18 45 24 50 27 58 C32 53 38 52 43 56"/>
      <path d="M56 43 C65 36 76 36 87 43 C78 45 72 50 69 58 C64 53 58 52 53 56"/>
      <path d="M45 52 L51 52 L54 65 L48 73 L42 65 Z"/>
      <path d="M48 73 V80" opacity="0.65"/>
      <circle cx="75" cy="23" r="2" fill="currentColor" stroke="none"/>
      <path d="M75 15 A8 8 0 0 1 83 23"/>
      <path d="M75 8 A15 15 0 0 1 90 23"/>
      <path d="M70 80 L65 84 L70 88" opacity="0.65"/>
      <path d="M78 80 L83 84 L78 88" opacity="0.65"/>
    `,
  },
  'qa-egm': {
    name: 'Elephant',
    title: 'QA / EGM Elephant character mark',
    viewBox: '0 0 96 96',
    body: `
      <path d="M29 35 C14 32 8 48 16 60 C21 67 28 64 31 57"/>
      <path d="M59 35 C74 32 80 48 72 60 C67 67 60 64 57 57"/>
      <path d="M30 31 C38 22 55 22 63 32 C70 41 69 55 61 64 C54 71 40 71 33 63 C25 54 25 40 30 31 Z"/>
      <circle cx="38" cy="42" r="2.2" fill="currentColor" stroke="none"/>
      <circle cx="53" cy="42" r="2.2" fill="currentColor" stroke="none"/>
      <path d="M42 54 C42 66 38 76 47 84 C53 89 61 86 62 80"/>
      <path d="M62 80 C62 76 59 75 57 77" opacity="0.65"/>
      <path d="M37 57 C33 61 32 65 34 68"/>
      <circle cx="76" cy="72" r="10"/>
      <path d="M71 72 L75 76 L82 68"/>
    `,
  },
  tester: {
    name: 'Goldfish',
    title: 'Tester Goldfish character mark',
    viewBox: '0 0 96 96',
    body: `
      <path d="M31 49 C33 34 49 26 63 33 C72 38 78 46 78 53 C76 64 64 72 50 70 C38 68 30 60 31 49 Z"/>
      <path d="M31 48 C23 42 15 34 11 26 C22 30 28 36 32 44"/>
      <path d="M31 54 C23 59 17 66 12 75 C22 69 28 63 33 57"/>
      <path d="M44 32 C46 23 53 21 60 27"/>
      <path d="M46 57 C42 63 47 67 53 62"/>
      <circle cx="65" cy="45" r="4"/>
      <circle cx="66" cy="45" r="1.6" fill="currentColor" stroke="none"/>
      <path d="M76 54 Q72 56 70 54"/>
      <path d="M56 39 Q51 49 56 58" opacity="0.65"/>
      <circle cx="84" cy="36" r="3"/>
      <circle cx="87" cy="27" r="1.8"/>
      <circle cx="82" cy="66" r="2.2" opacity="0.55"/>
    `,
  },
  research: {
    name: 'Raccoon Explorer',
    title: 'Researcher character mark',
    viewBox: '0 0 96 96',
    body: `
      <path d="M22 28 L20 14 L33 24"/>
      <path d="M54 24 L67 14 L65 28"/>
      <path d="M26 42 C26 26 62 24 64 42 C66 57 57 68 45 68 C33 68 24 57 26 42 Z"/>
      <path d="M29 40 C33 34 41 35 44 41 C46 45 43 49 38 48 C33 47 29 44 29 40 Z"/>
      <path d="M61 40 C57 34 49 35 46 41 C44 45 47 49 52 48 C57 47 61 44 61 40 Z"/>
      <circle cx="37" cy="42" r="1.8" fill="currentColor" stroke="none"/>
      <circle cx="53" cy="42" r="1.8" fill="currentColor" stroke="none"/>
      <circle cx="45" cy="53" r="2.6" fill="currentColor" stroke="none"/>
      <path d="M39 58 Q45 63 51 58" opacity="0.65"/>
      <path d="M73 58 C64 58 57 65 57 74 C57 83 64 90 73 90 C82 90 89 83 89 74 C89 65 82 58 73 58 Z"/>
      <path d="M57 74 H89"/>
      <path d="M73 58 C67 64 67 84 73 90"/>
      <path d="M73 58 C79 64 79 84 73 90"/>
      <path d="M60 66 C64 69 68 70 73 70" opacity="0.55"/>
      <path d="M86 66 C82 69 78 70 73 70" opacity="0.55"/>
    `,
  },
  keeper: {
    name: 'Tortoise Archivist',
    title: 'Keeper Agent character mark',
    viewBox: '0 0 96 96',
    body: `
      <path d="M16 66 C18 51 33 43 51 43 C67 43 79 51 84 66 Z"/>
      <path d="M14 66 H84"/>
      <path d="M81 61 C88 57 92 61 90 66 C88 70 82 69 78 67"/>
      <circle cx="86" cy="62" r="1.6" fill="currentColor" stroke="none"/>
      <path d="M24 66 L22 79 M39 66 L39 79 M58 66 L58 79 M75 66 L79 79"/>
      <path d="M15 63 L8 68" opacity="0.75"/>
      <path d="M33 34 C39 29 45 29 49 33 C53 29 59 29 65 34 L65 43 C59 39 53 39 49 43 C45 39 39 39 33 43 Z"/>
      <path d="M49 33 V43"/>
      <path d="M37 33 V40 M42 31 V39 M56 31 V39 M61 33 V40" opacity="0.55"/>
      <circle cx="72" cy="74" r="3"/>
      <path d="M72 77 V85 M72 82 H77 M72 85 H76" opacity="0.75"/>
    `,
  },
  pentester: {
    name: 'Fox Guardian',
    title: 'Pentester character mark',
    viewBox: '0 0 96 96',
    body: `
      <path d="M28 22 L38 29 C43 27 53 27 58 29 L68 22 L66 42 C66 51 58 57 48 57 C38 57 30 51 30 42 Z"/>
      <path d="M31 25 L28 17 L37 24" opacity="0.65"/>
      <path d="M65 25 L68 17 L59 24" opacity="0.65"/>
      <circle cx="40" cy="39" r="2" fill="currentColor" stroke="none"/>
      <circle cx="56" cy="39" r="2" fill="currentColor" stroke="none"/>
      <path d="M44 47 L48 51 L52 47 Z" fill="currentColor" stroke="none"/>
      <path d="M48 54 C59 54 67 58 71 61 C71 75 62 86 48 91 C34 86 25 75 25 61 C29 58 37 54 48 54 Z"/>
      <rect x="41" y="69" width="14" height="12" rx="2.5"/>
      <path d="M44 69 V65 C44 58 52 58 52 65 V69"/>
      <circle cx="48" cy="74" r="1.8" fill="currentColor" stroke="none"/>
      <path d="M48 76 V80" opacity="0.75"/>
    `,
  },
  teaching: {
    name: 'Bear Mentor',
    title: 'Trainer character mark',
    viewBox: '0 0 96 96',
    body: `
      <circle cx="29" cy="27" r="7"/>
      <circle cx="67" cy="27" r="7"/>
      <ellipse cx="48" cy="44" rx="25" ry="22"/>
      <path d="M48 43 C41 43 36 48 36 53 C36 59 41 63 48 63 C55 63 60 59 60 53 C60 48 55 43 48 43 Z" opacity="0.55"/>
      <circle cx="40" cy="41" r="2" fill="currentColor" stroke="none"/>
      <circle cx="56" cy="41" r="2" fill="currentColor" stroke="none"/>
      <path d="M45 51 Q48 54 51 51" opacity="0.75"/>
      <path d="M24 25 L48 12 L72 25 L48 33 Z"/>
      <path d="M36 29 V35 C36 39 60 39 60 35 V29"/>
      <path d="M67 23 L74 39"/>
      <circle cx="75" cy="41" r="2.5" fill="currentColor" stroke="none"/>
      <path d="M26 74 C34 70 42 70 48 74 C54 70 62 70 70 74 V88 C62 84 54 84 48 88 C42 84 34 84 26 88 Z"/>
      <path d="M48 74 V88"/>
      <path d="M31 78 C36 76 40 76 44 78 M52 78 C56 76 60 76 65 78" opacity="0.55"/>
    `,
  },
})

export function renderRoleCharacterSvg(roleKey, color, { inline = false } = {}) {
  const art = ROLE_CHARACTERS[roleKey]
  if (!art) throw new Error(`unknown role character: ${roleKey}`)
  const colorAttr = inline ? '' : ` color="${color}"`
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${art.viewBox}" width="96" height="96" role="img" aria-label="${art.title}"${colorAttr}><title>${art.title}</title><g fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">${art.body}\n</g></svg>\n`
}

export function renderRoleCharacterInner(roleKey) {
  const art = ROLE_CHARACTERS[roleKey]
  if (!art) throw new Error(`unknown role character: ${roleKey}`)
  return `<g fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">${art.body}\n</g>`
}
