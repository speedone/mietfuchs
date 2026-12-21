// Wächter zur Sichtprüfung der Oberfläche (S1–S12, S16 zu den Verben, S19 zu Formularmustern, S17 und S20 zu Tailwind): Die Gestaltung hängt an wenigen zentralen Regeln
// in index.css. Jede der Ursachen, die die Sichtprüfung gefunden hat, kam dadurch zustande, dass eine
// Seite an diesen Regeln vorbei etwas Eigenes tat. Geprüft wird der Quelltext, denn jsdom rechnet
// kein Layout und keine Farben.
import { Scanner } from '@tailwindcss/oxide'
import { compile } from 'tailwindcss'
import { describe, expect, test } from 'vitest'
import { NAV, PAGE_VIEWS, RENAMED, guideStepTarget, splitTarget } from './nav'
import { GUIDES } from '../../shared/guides.ts'
import { MAINTENANCE_TABS } from './maintenanceView'
import { createButtonLabel } from './propertyView'

const sources = import.meta.glob<string>(['./**/*.tsx', '!./**/*.test.tsx', '!./testing/**'], {
  query: '?raw',
  import: 'default',
  eager: true,
})
// Gelesen mit node:fs wie in printCss.test.ts; ein Import mit `?raw` ergäbe für CSS einen leeren Text.
const fsModule = 'node:fs'
const fs = (await import(/* @vite-ignore */ fsModule)) as { readFileSync: (path: URL, encoding: 'utf8') => string }
const css = fs.readFileSync(new URL('./index.css', import.meta.url), 'utf8')
const twCss = fs.readFileSync(new URL('./tw.css', import.meta.url), 'utf8')
const fieldsCss = fs.readFileSync(new URL('./fields.css', import.meta.url), 'utf8')
// Das Anschreiben (#415) hat eigene Regeln in der Schicht `components`; seine Klassen zählen für S4, S17 und S20 mit.
// Dasselbe gilt für das Ableseformular (#320, reading-sheet.css), die Übersicht „Ergebnis je Mieter“ (#773, tenant-overview.css)
// und die Tabellen mit Sortierung (#1051, tables.css).
const letterCss = ['./letter.css', './reading-sheet.css', './tenant-overview.css', './tables.css'].map((f) => fs.readFileSync(new URL(f, import.meta.url), 'utf8')).join('\n')

// Tailwind (#346) mit dem Theme aus tw.css, ohne index.css und ohne die Einschränkungen der Suche
// (`@source`): Gefragt wird, welche Klassennamen Tailwind als Utility kennt. Ohne die eigenen Regeldateien, auch ohne
// measure.css: Deren Selektoren nennen Klassen aus index.css (`.muted`) und stünden sonst in jeder Ausgabe.
const compileTw = (source: string) => compile(
  source.replace(/@import "\.\/(?:index|fields|letter|reading-sheet|tenant-overview|tables|measure)\.css"[^;]*;/g, '').replace(/@source[^;]*;/g, ''),
  {
    base: '.',
    loadStylesheet: async (id) => ({
      path: id,
      base: '.',
      content: fs.readFileSync(new URL(`../node_modules/${id}`, import.meta.url), 'utf8'),
    }),
  },
)
const tailwind = await compileTw(twCss)
// Derselbe Compiler mit der Standardpalette (ohne `--color-*: initial`): Nur so lässt sich fragen,
// ob ein Wort eine Farbe der Palette wäre; im echten Theme erzeugt `bg-blue-500` nichts.
const tailwindWithPalette = await compileTw(twCss.replace(/--color-\*:\s*initial;/, ''))
/** Die Namen unter `names`, für die Tailwind eine Utility erzeugt. */
const tailwindUtilities = (names: Iterable<string>, compiler = tailwind): Set<string> => {
  const wanted = [...new Set(names)]
  const out = compiler.build(wanted)
  const produced = new Set([...out.matchAll(/\.((?:\\.|[\w-])+)/g)].map((m) => (m[1] ?? '').replace(/\\(.)/g, '$1')))
  return new Set(wanted.filter((n) => produced.has(n)))
}

const files = Object.keys(sources)
const offenders = (pattern: RegExp) =>
  files.flatMap((file) => [...(sources[file] ?? '').matchAll(pattern)].map((m) => `${file}: ${m[0].slice(0, 120)}`))

test('der Wächter sieht die Seiten und Bausteine', () => {
  // Fände das Muster keine Dateien, wäre jeder Test hier grün, ohne etwas zu prüfen.
  expect(files).toContain('./pages/Stammdaten.tsx')
  expect(files).toContain('./components/PropertyCard.tsx')
  expect(css).toContain('--accent-text')
})

// S1: Abstände setzt die Regel für Karten, Drawer, aufklappbare Bereiche und Panels. Ein
// style={{ marginTop }} flickte das Loch an einer Stelle und ließ es an der nächsten offen.
test('S1: keine Abstände als Inline-Stil', () => {
  expect(offenders(/style=\{\{[^}]*\bmargin\w*:/g)).toEqual([])
})

// S3: Steht ein Kästchen als erstes Kind in label.field (einer Spalte), steht es über seiner
// Beschriftung. Kästchen gehören in label.checkline oder in label.field.checkline > span.
test('S3: kein Kontrollkästchen als erstes Kind von label.field', () => {
  expect(offenders(/<label className="field(?![^"]*checkline)[^"]*"[^>]*>\s*<input[^>]*type="(?:checkbox|radio)"/g)).toEqual([])
  expect(offenders(/<label className="field"[^>]*style=\{\{[^}]*flexDirection: 'row'/g)).toEqual([])
})

// Durchsicht von #236: Ein Dateifeld mit `hidden` oder display: none ist per Tab nicht erreichbar.
// Es wird nur visuell versteckt (sr-only), der sichtbare Knopf zeigt den Fokus.
test('Dateifelder bleiben per Tastatur erreichbar', () => {
  expect(offenders(/<input(?=[^>]*type="file")[^>]*(?:\shidden[\s/>]|display: 'none')[^>]*>/g)).toEqual([])
})

// Browserlauf (#340, axe „label“): Ein Dateifeld hinter einer Ablagefläche ist per Tab erreichbar, braucht
// dann aber einen Namen, sonst sagt der Vorleser nur „Datei auswählen“. Es steht in einem <label> oder trägt
// `aria-label`.
test('Dateifelder haben einen Namen', () => {
  const unnamed = files.flatMap((file) => {
    const src = sources[file] ?? ''
    return [...src.matchAll(/<input\b/g)].flatMap((m) => {
      const at = m.index ?? 0
      const tag = src.slice(at, src.indexOf('/>', at) + 2)
      if (!/type="file"/.test(tag) || /aria-label(?:ledby)?=/.test(tag)) return []
      const before = src.slice(0, at)
      return before.lastIndexOf('<label') > before.lastIndexOf('</label>') ? [] : [`${file}: ${tag.replace(/\s+/g, ' ').slice(0, 100)}`]
    })
  })
  expect(unnamed).toEqual([])
})

// Browserlauf (#340, axe „scrollable-region-focusable“): Ein Befehl in <pre> rollt am Handy seitlich und enthält
// nichts Bedienbares; ohne tabIndex erreicht ihn die Tastatur nicht. Tabellen regelt Table.tsx.
test('Befehle in <pre> sind per Tastatur zu rollen', () => {
  expect(offenders(/<pre(?![^>]*tabIndex=\{0\})[^>]*>/g)).toEqual([])
})

// S4: Jede Klasse, die eine Seite oder ein Baustein setzt, hat eine Regel im Stylesheet. Vorher
// setzten neue Bausteine 15 Klassen ohne Regel, und ihre Bereiche standen ungestaltet da.
// Klassen, die nur als Haken für Tests oder Skripte dienen und bewusst keine Gestaltung haben.
const HOOK_CLASSES = new Set(['assessment-review'])

// Nur Selektoren zählen: ohne Kommentare und ohne den Inhalt der Regeln (Werte wie url(x.png)).
const cssSelectors = [...`${css}\n${letterCss}`.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{/g)].map((m) => m[1] ?? '').join(' ')
const definedClasses = new Set([...cssSelectors.matchAll(/\.(-?[_a-zA-Z][\w-]*)/g)].map((m) => m[1] ?? ''))

/** Jedes Wort, das eine Seite oder ein Baustein als Klasse setzt, mit der ersten Datei. */
const classWords = (() => {
  const used = new Map<string, string>()
  const add = (text: string, file: string) => {
    for (const word of text.split(/\s+/)) if (word !== '' && !used.has(word)) used.set(word, file)
  }
  for (const file of files) {
    const src = sources[file] ?? ''
    for (const m of src.matchAll(/className=(?:"([^"]*)"|\{([^}]*(?:\{[^}]*\}[^}]*)*)\})/g)) {
      if (m[1] !== undefined) {
        add(m[1], file)
        continue
      }
      const expr = m[2] ?? ''
      // Zeichenketten im Ausdruck; in Vorlagen nur die festen Teile außerhalb von ${…}
      // Zeichenketten, mit denen nur verglichen wird (`level === 'leer'`), sind keine Klassen.
      for (const s of expr.matchAll(/(?<![=!]==\s*)(?:'([^']*)'|"([^"]*)")(?!\s*[=!]==)/g)) add(s[1] ?? s[2] ?? '', file)
      for (const t of expr.matchAll(/`([^`]*)`/g)) add((t[1] ?? '').replace(/\$\{[^}]*\}/g, ' '), file)
    }
  }
  return used
})()

test('S4: jede verwendete Klasse hat eine Regel in index.css oder ist eine Utility', () => {
  for (const hook of HOOK_CLASSES) expect(definedClasses.has(hook), `${hook} hat eine Regel; dann gehört es nicht in die Ausnahmeliste`).toBe(false)
  const used = [...classWords].filter(([c]) => /^[a-z][\w-]*$/.test(c))
  expect(used.length).toBeGreaterThan(100)
  const unknown = used.filter(([c]) => !definedClasses.has(c) && !HOOK_CLASSES.has(c))
  // Seit #346 hat eine Klasse auch dann eine Regel, wenn Tailwind sie als Utility erzeugt.
  const utilities = tailwindUtilities(unknown.map(([c]) => c))
  const missing = unknown.filter(([c]) => !utilities.has(c)).map(([c, file]) => `${c} (${file})`)
  expect(missing).toEqual([])
})

// S17 (Teil Tailwind, #346): Werte kommen aus den Tokens. Eine Klasse mit beliebigem Wert
// (`p-[13px]`, `bg-[#fff]`, `w-(--x)`) oder aus der Standardpalette (`bg-blue-500`, `text-white`)
// ginge an index.css vorbei und wechselte nicht mit dem dunklen Design. Die Palette ist in tw.css
// abgeschaltet; ohne diesen Test fiele eine solche Klasse nur dadurch auf, dass sie nichts bewirkt.
const PALETTE = 'slate|gray|zinc|neutral|stone|orange|yellow|lime|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|red|green|amber'
// Geprüft wird, was Tailwind selbst findet: jedes Wort in jeder .ts- und .tsx-Datei unter src außer
// Tests (dieselben Quellen wie in tw.css), gelesen mit dem Scanner von Tailwind, nicht nur
// `className=`. Klassen stehen auch in Konstanten und Helfern (Ampel, Variantentabellen).
const twSources = import.meta.glob<string>(['./**/*.{ts,tsx}', '!./**/*.test.{ts,tsx}'], {
  query: '?raw',
  import: 'default',
  eager: true,
})
const twCandidates = (() => {
  const scanner = new Scanner({})
  const found = new Map<string, string>()
  for (const [file, content] of Object.entries(twSources)) {
    const extension = file.endsWith('.tsx') ? 'tsx' : 'ts'
    for (const { candidate } of scanner.getCandidatesWithPositions({ content, extension })) {
      if (!found.has(candidate)) found.set(candidate, file)
    }
  }
  return found
})()
test('S17: keine beliebigen Werte und keine Standardpalette in Klassen', () => {
  expect(Object.keys(twSources)).toContain('./notices.ts')
  expect(twCandidates.size).toBeGreaterThan(1000)
  const withFile = (names: Set<string>) => [...names].map((c) => `${c} (${twCandidates.get(c)})`)
  // Erzeugt Tailwind aus einem Wort eine Utility mit beliebigem Wert, steht sie im gebauten CSS.
  const produced = tailwindUtilities(twCandidates.keys())
  expect(withFile(new Set([...produced].filter((c) => /[[\]()]/.test(c))))).toEqual([])
  // Palette: Unsere Tokens heißen teils wie Farben der Palette (`text-red`, `bg-green-soft`);
  // verboten sind die Stufen (`-500`) und Weiß/Schwarz, und nur, wo Tailwind daraus eine Farbe machte.
  const palette = new RegExp(`(?:^|:)!?-?[a-z-]+-(?:(?:${PALETTE})-\\d{2,3}|white|black)(?:/\\d+)?!?$`)
  const paletteWords = [...twCandidates.keys()].filter((c) => palette.test(c))
  expect(withFile(tailwindUtilities(paletteWords, tailwindWithPalette))).toEqual([])
})

// S17 (Teil Farben, #346 Schritt 4): Farben stehen nur in den Token-Blöcken. Eine Regel mit
// eigenem Farbwert wechselt nicht mit dem dunklen Design und läuft an der Gestaltung vorbei; sie
// nimmt ein Token (`var(--…)`), und eine neue Farbe kommt als Token-Paar hell/dunkel. Token-Blöcke
// sind genau die Regeln mit dem Selektor `:root` oder `:root[data-theme='dark']` (auch in @media);
// `:root .x` ist keiner. Als Farbe gilt ein Hex-Wert, eine Farbfunktion (rgb, hsl, hwb, lab, lch,
// oklab, oklch, color, color-mix) und ein benannter Farbwert; Namen von Variablen zählen nicht.
// Ausnahmen stehen mit Grund in der Liste und dürfen nur weniger werden.
const COLOR_EXCEPTIONS = new Map<string, string>([
  // heute keine
])
const TOKEN_SELECTORS = new Set([':root', ":root[data-theme='dark']"])
const NAMED_COLORS = new RegExp(`(?<![-\\w])(?:${'aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue blueviolet brown burlywood cadetblue chartreuse chocolate coral cornflowerblue cornsilk crimson cyan darkblue darkcyan darkgoldenrod darkgray darkgreen darkgrey darkkhaki darkmagenta darkolivegreen darkorange darkorchid darkred darksalmon darkseagreen darkslateblue darkslategray darkslategrey darkturquoise darkviolet deeppink deepskyblue dimgray dimgrey dodgerblue firebrick floralwhite forestgreen fuchsia gainsboro ghostwhite gold goldenrod gray green greenyellow grey honeydew hotpink indianred indigo ivory khaki lavender lavenderblush lawngreen lemonchiffon lightblue lightcoral lightcyan lightgoldenrodyellow lightgray lightgreen lightgrey lightpink lightsalmon lightseagreen lightskyblue lightslategray lightslategrey lightsteelblue lightyellow lime limegreen linen magenta maroon mediumaquamarine mediumblue mediumorchid mediumpurple mediumseagreen mediumslateblue mediumspringgreen mediumturquoise mediumvioletred midnightblue mintcream mistyrose moccasin navajowhite navy oldlace olive olivedrab orange orangered orchid palegoldenrod palegreen paleturquoise palevioletred papayawhip peachpuff peru pink plum powderblue purple rebeccapurple red rosybrown royalblue saddlebrown salmon sandybrown seagreen seashell sienna silver skyblue slateblue slategray slategrey snow springgreen steelblue tan teal thistle tomato turquoise violet wheat white whitesmoke yellow yellowgreen'.split(' ').join('|')})(?![-\\w])`, 'i')
const colorOffenders = (source: string) =>
  [...source.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]*)\}/g)].flatMap((m) => {
    const selector = (m[1] ?? '').trim().replace(/\s+/g, ' ')
    if (TOKEN_SELECTORS.has(selector)) return []
    return (m[2] ?? '').split(';').flatMap((declaration) => {
      const colon = declaration.indexOf(':')
      if (colon < 0 || declaration.slice(0, colon).trim().startsWith('--')) return []
      const value = declaration.slice(colon + 1).replace(/var\([^()]*\)/g, ' ').replace(/(['"]).*?\1/g, ' ')
      const hit = value.match(/#[0-9a-fA-F]{3,8}\b|\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color|color-mix)\(/) ?? value.match(NAMED_COLORS)
      return hit ? [`${selector}: ${hit[0]}`] : []
    })
  })
test('S17: keine Farbwerte außerhalb der Token-Blöcke', () => {
  // Mutationsprobe: Der Prüfer findet eingeschleuste Farben jeder Schreibweise, auch in einem
  // @media-Block und hinter `:root …`, und lässt Token-Blöcke, Variablennamen und Schriftnamen in Ruhe.
  expect(colorOffenders([
    '.x { color: #123456; }',
    '@media print { .y { background: rgba(0, 0, 0, 0.1); } }',
    ':root .w { color: white; }',
    '.v { border-color: color-mix(in srgb, var(--red) 50%, transparent); }',
    '.u { box-shadow: 0 0 0 2px oklch(0.5 0.1 200); }',
    '.t { color: var(--red); font-family: \'Segoe UI\', sans-serif; --black: 1; }',
    ':root { --z: #fff; }',
    "@media not print { :root[data-theme='dark'] { --z: black; } }",
  ].join('\n'))).toEqual(['.x: #123456', '.y: rgba(', ':root .w: white', '.v: color-mix(', '.u: oklch('])
  expect(css).toContain('--bg: #')
  const found = [...colorOffenders(css), ...colorOffenders(twCss).map((o) => `tw.css ${o}`), ...colorOffenders(letterCss).map((o) => `letter.css ${o}`)]
  expect(found.filter((o) => !COLOR_EXCEPTIONS.has(o))).toEqual([])
  for (const exception of COLOR_EXCEPTIONS.keys()) expect(found, `${exception} kommt nicht mehr vor; aus der Liste streichen`).toContain(exception)
})

// S17 (Teil Schatten): Tailwinds Schatten tragen feste Farben (`rgb(0 0 0 / 0.1)`) und wechselten
// nicht mit dem dunklen Design. tw.css entfernt sie; es gibt nur die Tokens `shadow-1`, `shadow-2`, `shadow-pop`.
test('S17: keine Schatten aus der Standardskala, nur die Tokens', () => {
  const standard = ['shadow', 'shadow-xs', 'shadow-sm', 'shadow-md', 'shadow-lg', 'shadow-xl', 'shadow-2xl', 'inset-shadow-sm', 'drop-shadow-md', 'text-shadow-md']
  expect([...tailwindUtilities(standard)]).toEqual([])
  for (const name of ['shadow-1', 'shadow-2', 'shadow-pop']) {
    const out = tailwind.build([name])
    // build() liefert alles bisher Erzeugte mit; geprüft wird nur die Regel dieser Klasse.
    const rule = out.match(new RegExp(`\\.${name} \\{([^}]*)\\}`))?.[1] ?? ''
    expect(rule, name).toContain(`var(--${name})`)
    expect(rule, name).not.toMatch(/rgb\(|#[0-9a-f]{3,8}\b|oklch\(/i)
  }
})

// M1 der Durchsicht (#346, Schritt 4): Kästchen und Optionsfelder bekamen `box-shadow: none`, und
// die Fokusregel der Felder setzt `outline: none`; damit war ihr Fokus unsichtbar (WCAG 2.4.7).
// Jede Regel, die bei ihnen Schatten oder Umriss auf none setzt, braucht danach eine Fokusregel,
// die beide Arten mit dem Fokusrahmen zeigt.
test('Kästchen und Optionsfelder zeigen den Fokus', () => {
  const rules = [...css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({ selector: (m[1] ?? '').trim(), body: m[2] ?? '' }))
  const box = (sel: string) => /checkbox|radio/.test(sel)
  const hides = rules.flatMap((r, i) => (box(r.selector) && /(?:box-shadow|outline):\s*none/.test(r.body) ? [i] : []))
  expect(hides.length).toBeGreaterThan(0)
  const focus = rules.reduce((last, r, i) => (/checkbox/.test(r.selector) && /radio/.test(r.selector) && /:focus-visible/.test(r.selector) && /box-shadow:\s*var\(--focus-ring\)/.test(r.body) ? i : last), -1)
  expect(focus, 'Fokusregel für Kästchen und Optionsfelder fehlt').toBeGreaterThan(-1)
  expect(focus, 'die Fokusregel muss nach jeder Regel stehen, die den Schatten wegnimmt').toBeGreaterThan(Math.max(...hides))
})

// S5 der Durchsicht: Am Handy und mit Finger hat jedes Bedienelement mindestens --target (44 px)
// Tippfläche. Kleine Knöpfe behalten ihr Aussehen; ihre Tippfläche wächst über ::after.
test('kleine Knöpfe haben am Handy die volle Tippfläche', () => {
  const coarse = [...css.matchAll(/@media \(pointer: coarse\), \(max-width: 640px\) \{([\s\S]*?)\n\}/g)].map((m) => m[1] ?? '').join('\n')
  for (const sel of ['.btn.small', '.drawer-x', '.notice-action']) {
    const rule = [...coarse.matchAll(/([^{}]+)::after\s*\{([^{}]*)\}/g)].find((m) => (m[1] ?? '').includes(sel))
    expect(rule, `${sel}::after fehlt am Handy`).toBeDefined()
    expect(rule?.[2]).toMatch(/var\(--target\)/)
  }
})

// S20 (#346): index.css wird nur kleiner. Eine neue Klasse dort mit dem Namen einer Utility stünde
// zweimal da, in der Schicht legacy und darüber in utilities, und die Utility gewönne still.
// Die heutigen Namensgleichheiten bleiben, weil tw.css sie aus der Suche nimmt (`@source not
// inline`); jede von ihnen steht deshalb auch dort.
const LEGACY_UTILITY_NAMES = new Set(['sr-only', 'grow', 'grow-2'])
const INDEX_CSS_MAX_LINES = 809
test('S20: keine neue Klasse und keine Animation in index.css mit einem Namen aus Tailwind, und index.css wächst nicht', () => {
  expect(definedClasses.size).toBeGreaterThan(100)
  const clashes = tailwindUtilities(definedClasses)
  expect([...clashes].filter((c) => !LEGACY_UTILITY_NAMES.has(c))).toEqual([])
  for (const name of LEGACY_UTILITY_NAMES) {
    expect(clashes.has(name), `${name} ist keine Utility mehr und gehört nicht in die Ausnahmeliste`).toBe(true)
    expect(twCss, `${name} muss in tw.css von der Suche ausgenommen sein`).toMatch(new RegExp(`@source not inline\\("[^"]*\\b${name}(?![\\w-])`))
  }
  // Animationen aus index.css dürfen nicht heißen wie eine aus dem Theme: Tailwind schriebe dessen
  // @keyframes sonst ungeschichtet dazu, und sie gälten statt der eigenen (siehe tw.css).
  const themeCss = fs.readFileSync(new URL('../node_modules/tailwindcss/theme.css', import.meta.url), 'utf8')
  const themeKeyframes = new Set([...themeCss.matchAll(/@keyframes\s+([\w-]+)/g)].map((m) => m[1]))
  expect(themeKeyframes.size).toBeGreaterThan(0)
  const ownKeyframes = [...css.matchAll(/@keyframes\s+([\w-]+)/g)].map((m) => m[1] ?? '')
  expect(ownKeyframes.length).toBeGreaterThan(0)
  expect(ownKeyframes.filter((k) => themeKeyframes.has(k))).toEqual([])
  // Gezählt werden die Regeln, nicht die Tokens: Neue Farben gehören als Token-Paar in die Token-Blöcke
  // (S6, S17), und das soll nicht dazu verleiten, sie in eine bestehende Zeile zu quetschen.
  const ruleLines = css.trimEnd().split('\n').filter((l) => !/^\s*--[\w-]+\s*:/.test(l))
  expect(ruleLines.length, 'index.css wird nur kleiner; nach dem Kürzen die Obergrenze senken').toBeLessThanOrEqual(INDEX_CSS_MAX_LINES)
})

// S5: <Term id="…" /> ohne Text gibt den Titel des Begriffs aus. Hinter einem eigenen Wort
// doppelte das den Wortlaut („CO₂-Kosten CO₂-Kostenaufteilung“). Der Begriff steht als Wort im Satz.
test('S5: kein Begriff ohne eigenen Text hinter einem Wort oder in einer Überschrift', () => {
  expect(offenders(/<h[1-4][^>]*>[^<]*<Term id="[^"]+" \/>/g)).toEqual([])
  expect(offenders(/[\p{L}\p{N})}]\s+<Term id="[^"]+" \/>/gu)).toEqual([])
})

// S6: Schrift in Akzentfarbe erreicht in beiden Designs auf Karte und Akzentfläche mindestens
// 4,5:1 (WCAG 2.1 AA, Fließtext). Vorher 3,1:1 im Dunkelmodus.
describe('S6: Kontrast der Farbtöne', () => {
  const block = (selector: string) => {
    const start = css.indexOf(`${selector} {`)
    if (start < 0) throw new Error(`Block ${selector} fehlt in index.css`)
    return css.slice(start, css.indexOf('}', start))
  }
  const token = (body: string, name: string) => {
    const m = body.match(new RegExp(`--${name}:\\s*(#[0-9a-fA-F]{6})`))
    if (!m?.[1]) throw new Error(`--${name} fehlt`)
    return m[1]
  }
  const luminance = (hex: string) => {
    const n = parseInt(hex.slice(1), 16)
    const [r, g, b] = [n >> 16, (n >> 8) & 255, n & 255].map((v) => {
      const c = v / 255
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
    })
    return 0.2126 * (r ?? 0) + 0.7152 * (g ?? 0) + 0.0722 * (b ?? 0)
  }
  const ratio = (a: string, b: string) => {
    const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p)
    return ((x ?? 0) + 0.05) / ((y ?? 0) + 0.05)
  }
  const light = block(':root')
  const dark = block(":root[data-theme='dark']")
  // Was das dunkle Design nicht neu setzt, gilt wie hell (etwa --primary-text).
  const tokenOr = (body: string, name: string) => (body.includes(`--${name}:`) ? token(body, name) : token(light, name))
  for (const [name, body] of [['hell', light], ['dunkel', dark]] as const) {
    test(`${name}: Akzentschrift auf Karte und Akzentfläche, Weiß auf Akzent, gedämpfte Schrift`, () => {
      expect(ratio(token(body, 'accent-text'), token(body, 'card'))).toBeGreaterThanOrEqual(4.5)
      expect(ratio(token(body, 'accent-text'), token(body, 'accent-soft'))).toBeGreaterThanOrEqual(4.5)
      expect(ratio('#ffffff', token(body, 'accent'))).toBeGreaterThanOrEqual(4.5)
      expect(ratio(token(body, 'muted'), token(body, 'card'))).toBeGreaterThanOrEqual(4.5)
      expect(ratio(token(body, 'muted'), token(body, 'bg'))).toBeGreaterThanOrEqual(4.5)
      expect(ratio(token(body, 'muted'), token(body, 'chip'))).toBeGreaterThanOrEqual(4.5)
      expect(ratio(token(body, 'muted'), token(body, 'accent-soft'))).toBeGreaterThanOrEqual(4.5)
      expect(ratio(token(body, 'text'), token(body, 'accent-soft'))).toBeGreaterThanOrEqual(4.5)
    })
    // Gestaltung „Mittelweg“ (#346, Schritt 4): die Paare, die neu dazukamen.
    test(`${name}: Knöpfe, Links auf der Seite, aktiver Menüpunkt, Schrift auf Hover-Fläche`, () => {
      const t = (n: string) => tokenOr(body, n)
      for (const fill of ['primary', 'primary-hover', 'danger', 'danger-hover']) {
        expect(ratio(t('primary-text'), t(fill)), `Schrift auf --${fill}`).toBeGreaterThanOrEqual(4.5)
      }
      expect(ratio(t('accent-text'), t('bg')), 'Links auf dem Seitengrund').toBeGreaterThanOrEqual(4.5)
      expect(ratio(t('accent-text'), t('hover')), 'Links auf Hover-Fläche').toBeGreaterThanOrEqual(4.5)
      expect(ratio(t('accent-strong'), t('accent-soft')), 'aktiver Menüpunkt, Objekt-Marke').toBeGreaterThanOrEqual(4.5)
      expect(ratio(t('sidebar-text'), t('sidebar')), 'Menüpunkte').toBeGreaterThanOrEqual(4.5)
      expect(ratio(t('sidebar-text'), t('hover')), 'Menüpunkt beim Überfahren').toBeGreaterThanOrEqual(4.5)
      expect(ratio(t('muted'), t('hover')), 'Nebentext auf Hover-Fläche').toBeGreaterThanOrEqual(4.5)
      expect(ratio(t('text'), t('hover')), 'Text auf Summen- und Rechenwegzeilen').toBeGreaterThanOrEqual(4.5)
      expect(ratio(t('text'), t('mark')), 'Fundstelle einer Suche').toBeGreaterThanOrEqual(4.5)
      expect(ratio(t('red'), t('red-soft')), 'Fehlermeldung').toBeGreaterThanOrEqual(4.5)
      expect(ratio(t('amber'), t('amber-soft')), 'Warnung').toBeGreaterThanOrEqual(4.5)
      expect(ratio(t('green'), t('green-soft')), 'Erfolg').toBeGreaterThanOrEqual(4.5)
      expect(ratio(t('brand-text'), t('brand')), 'Update-Knopf').toBeGreaterThanOrEqual(4.5)
    })
    // #341 N11/N13: leere Monatskachel im Mietkonto (Schrift, ohne Abdunkeln) und Vorjahresbalken im
    // Kostenvergleich (grafisches Objekt, WCAG 1.4.11) gegen die Karte.
    test(`${name}: leere Monatskachel und Vorjahresbalken`, () => {
      const t = (n: string) => tokenOr(body, n)
      expect(ratio(t('muted'), t('card')), 'Schrift der leeren Kachel').toBeGreaterThanOrEqual(4.5)
      expect(ratio(t('chart-prev'), t('card')), 'Vorjahresbalken und Legende').toBeGreaterThanOrEqual(3)
      // E29: die Reihen des Grafik-Bausteins (Chart.tsx) als grafische Objekte gegen die Karte
      for (const n of ['chart-1', 'chart-2', 'chart-3', 'chart-4']) expect(ratio(t(n), t('card')), `--${n} auf der Karte`).toBeGreaterThanOrEqual(3)
      expect(css).toMatch(/\.rent-month\.none \{ color: var\(--muted\); \}/)
      expect(css).toMatch(/\.bar\.prev, \.bar-key\.prev \{ background: var\(--chart-prev\); \}/)
    })
    // K6 der Durchsicht: Die Kontur eines Eingabefelds erreicht 3:1 (WCAG 1.4.11) gegen Karte,
    // Seitengrund und Feldgrund.
    test(`${name}: Feldrand gegen Karte, Seite und Feld`, () => {
      const t = (n: string) => tokenOr(body, n)
      for (const ground of ['card', 'bg', 'input-bg']) {
        expect(ratio(t('input-border'), t(ground)), `--input-border auf --${ground}`).toBeGreaterThanOrEqual(3)
      }
    })
  }
  test('Schrift in Akzentfarbe nimmt --accent-text, nicht --accent', () => {
    expect([...css.matchAll(/(?<![-\w])color:\s*var\(--accent\)/g)].length).toBe(0)
  })
})

// S7: Rot heißt Gefahr. Ein Geisterknopf („Abbrechen“, „Ändern“) wird beim Überfahren nicht rot.
test('S7: nur ein Löschknopf wird beim Überfahren rot', () => {
  const ghostHover = css.match(/button\.btn\.ghost:hover \{([^}]*)\}/)?.[1] ?? ''
  expect(ghostHover).not.toBe('')
  expect(ghostHover).not.toContain('--red')
  expect(css).toMatch(/\.danger-ghost:hover \{[^}]*--red/)
})

// S9: Links in Akzentschrift statt Browserblau
test('S9: Links haben eine Regel', () => {
  expect(css).toMatch(/(^|\n)a \{[^}]*color: var\(--accent-text\)/)
})

// Browserlauf (#340, axe „link-in-text-block“, WCAG 1.4.1): Ein Link mitten im Satz unterscheidet sich nicht nur
// durch die Farbe, er ist unterstrichen. Links für sich (Navigation, „Hier beheben →“) bleiben ohne Strich.
test('S9: Links im Fließtext sind unterstrichen', () => {
  expect(css).toMatch(/(^|\n|, ):is\(p, li\) a(:not\(\.btn\))? (, [^{]*)?\{[^}]*text-decoration: underline/)
})

// S11: Der Titel einer Seite heißt wie ihr Eintrag in der Navigation.
test('S11: Seitentitel beginnt mit dem Namen in der Navigation', () => {
  const fileOf: Record<string, string> = {
    cockpit: 'Cockpit', zaehler: 'Zaehler', kosten: 'Kosten', eingang: 'Eingang',
    mietkonto: 'Mietkonto', kontoauszug: 'Kontoauszug', heizkosten: 'Heizkosten', abrechnung: 'Abrechnung', uebersicht: 'Uebersicht', steuer: 'Steuer', auswertungen: 'Auswertungen',
    stammdaten: 'Stammdaten', wartung: 'Wartung', unterlagen: 'Unterlagen', einstellungen: 'Einstellungen', verlauf: 'Verlauf', hilfe: 'Hilfe',
  }
  const wrong = NAV.flatMap((g) => g.items).flatMap((item) => {
    const src = sources[`./pages/${fileOf[item.id] ?? '?'}.tsx`] ?? ''
    const m = src.match(/<PageHeader[\s\S]*?title=(?:"([^"]*)"|\{`([^`]*)`\})/)
    const title = m?.[1] ?? m?.[2] ?? ''
    return title.startsWith(item.label) ? [] : [`${item.id}: „${title}“ statt „${item.label}“`]
  })
  expect(wrong).toEqual([])
})

// #346: Der Druck ist immer hell (index.css setzt die Tokens im Druck auf hell). `dark:` gilt
// deshalb nur am Bildschirm, sonst druckte eine `dark:`-Klasse mit eigenem Wert dunkel.
test('dark: gilt nicht im Druck', () => {
  const out = tailwind.build(['dark:bg-card'])
  const rule = out.slice(out.indexOf('@layer utilities'))
  expect(rule).toContain('[data-theme=dark]')
  expect(rule).toMatch(/@media not print\s*\{\s*\.dark\\:bg-card/)
})

// S12 (Spezifikation Abschnitt 9, #346 Schritt 9): Dialoge (`<dialog>`, `showModal()`, `role="dialog"`
// und `role="alertdialog"`) nur in den Bausteinen, die dafür vorgesehen sind. Ein eigenes Overlay je Seite
// brächte je eigene Regeln für Esc, Fokus und Klick daneben. Heute: das Menüblatt am Handy, das
// Seitenfenster und die Rückfrage (seit Schritt 1 ein `<dialog role="alertdialog">`).
// Popover (`popover`, `showPopover()` …) seit Schritt 5 nur im Baustein popover.tsx (Monatsraster, ab Schritt 6
// auch die Begriffserklärung) und in den Mitteilungen (feedback.tsx, `popover="manual"`); das Popover ist dort
// ein nicht modaler Dialog (`role="dialog"`). popover.tsx nehmen nur die Bausteine, die es brauchen.
// Seit #528 auch der Anmeldedialog (LoginDialog.tsx): ein Formular über der Seite, wenn die Sitzung abgelaufen ist.
// Seit #1060 das Suchfenster (SearchDialog.tsx): Enter schickt dort sein Formular ab, abgefangen wird es nicht (S13).
const DIALOG_FILES = new Set(['./components/MobileNav.tsx', './components/Drawer.tsx', './components/feedback.tsx', './components/LoginDialog.tsx', './components/SearchDialog.tsx'])
const POPOVER_FILES = new Set(['./components/popover.tsx', './components/feedback.tsx'])
const POPOVER_USERS = new Set(['./components/MonthField.tsx', './components/Term.tsx', './components/ActionMenu.tsx', './components/InfoTip.tsx'])
const dialogUses = (src: string) => [...src.matchAll(/<dialog\b|\bshowModal\s*\(|role=["'{`]+(?:alert)?dialog\b/g)].map((m) => m[0])
const popoverUses = (src: string) => [...src.matchAll(/\bpopover(?:=|:\s*['"])|\b(?:show|hide|toggle)Popover\s*\(/g)].map((m) => m[0])
test('S12: Dialoge und Popover nur in den erlaubten Bausteinen', () => {
  // Probe des Prüfers: Er findet alle Schreibweisen.
  expect(dialogUses('<dialog open>…</dialog>; ref.current.showModal(); <div role="dialog"> <div role={"alertdialog"}>'))
    .toEqual(['<dialog', 'showModal(', 'role="dialog', 'role={"alertdialog'])
  expect(popoverUses('<div popover="auto" /> el.showPopover(); el.hidePopover() x.togglePopover() { popover: \'auto\' } :popover-open'))
    .toEqual(['popover=', 'showPopover(', 'hidePopover(', 'togglePopover(', "popover: '"])
  for (const file of DIALOG_FILES) expect(dialogUses(sources[file] ?? ''), `${file} nutzt keinen <dialog> mehr; aus der Liste streichen`).not.toEqual([])
  const dialogAllowed = (file: string) => DIALOG_FILES.has(file) || file === './components/popover.tsx'
  expect(files.filter((file) => !dialogAllowed(file) && dialogUses(sources[file] ?? '').length > 0)).toEqual([])
  for (const file of POPOVER_FILES) expect(popoverUses(twSources[file] ?? ''), `${file} nutzt kein Popover mehr; aus der Liste streichen`).not.toEqual([])
  // Die Nachbildung für jsdom (testing/dialog.ts) baut Popover nach und gehört nicht zur Oberfläche.
  expect(Object.keys(twSources).filter((file) => !POPOVER_FILES.has(file) && !file.startsWith('./testing/') && popoverUses(twSources[file] ?? '').length > 0)).toEqual([])
  const users = Object.keys(twSources).filter((file) => /\busePopover\b/.test(twSources[file] ?? '') && file !== './components/popover.tsx')
  expect(users.sort()).toEqual([...POPOVER_USERS].sort())
})

// S12b (#346 Schritt 2): Jedes Seitenfenster fragt beim Schließen mit Änderungen nach. Dafür nennt jedes
// `<Drawer>` seinen Stand (`value`, im Typ Pflicht; hier zusätzlich: kein fester Wert wie `null` oder `{}`,
// der jede Änderung verschwiege), und keines baut im Fuß einen eigenen Weg zum Schließen, der an der
// Rückfrage vorbeiginge: „Abbrechen“ und der Hinweis auf die Tastenkürzel kommen aus dem Baustein, `footer`
// gibt es nicht mehr, nur `actions`.
/** Die öffnenden Tags `<Drawer …>` einer Datei, mit allen Props (geschweifte Klammern mitgezählt). */
const drawerTags = (src: string): string[] => {
  const out: string[] = []
  for (const m of src.matchAll(/<Drawer\b/g)) {
    let depth = 0
    let i = m.index ?? 0
    for (; i < src.length; i++) {
      const c = src[i]
      if (c === '{') depth++
      else if (c === '}') depth--
      else if (c === '>' && depth === 0 && src[i - 1] !== '=') break
    }
    out.push(src.slice(m.index, i + 1))
  }
  return out
}
/** Der Ausdruck einer Prop `name={…}` im Tag, mit Klammern gezählt; `null`, wenn es sie nicht gibt. */
const propExpr = (tag: string, name: string): string | null => {
  const m = new RegExp(`\\b${name}=\\{`).exec(tag)
  if (!m) return null
  let depth = 1
  let i = m.index + m[0].length
  const start = i
  for (; i < tag.length && depth > 0; i++) {
    if (tag[i] === '{') depth++
    else if (tag[i] === '}') depth--
  }
  return tag.slice(start, i - 1)
}
const drawerProblems = (tag: string): string[] => {
  const problems: string[] = []
  const value = propExpr(tag, 'value')
  if (value === null) problems.push('ohne value')
  else if (/^\s*(?:null|undefined|true|false|\{\s*\}|\[\s*\]|['"`][\s\S]*|-?\d[\d.]*)\s*$/.test(value)) problems.push(`value fest: ${value.trim()}`)
  if (/\bfooter=/.test(tag)) problems.push('footer statt actions')
  const actions = propExpr(tag, 'actions') ?? ''
  // Ein Schließen in `actions` ginge an der Rückfrage vorbei: die Wörter des Bausteins, der Schließer des
  // Aufrufers (ein Name wie `close` oder `onCancel`, als Aufruf oder als Handler) und jedes Leeren eines
  // Formularzustands (`setForm(null)`), gleich mit welcher Beschriftung.
  const onClose = (propExpr(tag, 'onClose') ?? '').trim()
  const closer = /^[A-Za-z_$][\w$.]*$/.test(onClose) ? onClose : null
  const callsCloser = closer !== null && new RegExp(`(?:\\b|\\{)${closer.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*(?:\\(|\\})`).test(actions)
  if (/Abbrechen|Später|drawer-hint|\bonClose\b|btn ghost/.test(actions) || /\bset[A-Z]\w*\(\s*null\s*\)/.test(actions) || callsCloser) {
    problems.push('eigener Weg zum Schließen in actions')
  }
  return problems
}
test('S12b: jedes Seitenfenster nennt seinen Stand und schließt nur über den Baustein', () => {
  // Probe des Prüfers
  expect(drawerProblems(drawerTags('<Drawer open title="x" value={form} onClose={() => setForm(null)} actions={<button onClick={save}>Speichern</button>}>')[0] ?? '')).toEqual([])
  expect(drawerProblems(drawerTags('<Drawer open title="x" onClose={close} footer={<><button className="btn ghost" onClick={close}>Abbrechen</button></>}>')[0] ?? ''))
    .toEqual(['ohne value', 'footer statt actions'])
  expect(drawerProblems(drawerTags('<Drawer open value={null} onClose={close} actions={<button onClick={close}>Abbrechen</button>}>')[0] ?? ''))
    .toEqual(['value fest: null', 'eigener Weg zum Schließen in actions'])
  // Durchsicht S1: ein leeres Objekt und Schließknöpfe ohne Stichwort
  expect(drawerProblems(drawerTags('<Drawer open value={{}} onClose={() => setForm(null)}>')[0] ?? '')).toEqual(['value fest: {}'])
  expect(drawerProblems(drawerTags('<Drawer open value={form} onClose={() => setForm(null)} actions={<><button className="btn secondary" onClick={() => setForm(null)}>Zurück</button><button onClick={save}>Speichern</button></>}>')[0] ?? ''))
    .toEqual(['eigener Weg zum Schließen in actions'])
  expect(drawerProblems(drawerTags('<Drawer open value={form} onClose={close} actions={<button className="btn secondary" onClick={close}>Zurück</button>}>')[0] ?? ''))
    .toEqual(['eigener Weg zum Schließen in actions'])
  expect(drawerProblems(drawerTags('<Drawer open value={form} onClose={close} actions={<button onClick={() => { void save(); close() }}>Fertig</button>}>')[0] ?? ''))
    .toEqual(['eigener Weg zum Schließen in actions'])
  // Ein Name, der nur mit dem Schließer beginnt, ist keiner
  expect(drawerProblems(drawerTags('<Drawer open value={{ form, plant }} onClose={close} actions={<button onClick={closeWithFuel}>Speichern</button>}>')[0] ?? '')).toEqual([])
  const tags = files.filter((file) => file !== './components/Drawer.tsx').flatMap((file) => drawerTags(sources[file] ?? '').map((tag) => ({ file, tag })))
  // Die Seitenfenster heute: Zähler, Zahlung, Kosten, Mietverhältnis, Wohnung, Objekt, Heizung, Kesseltausch, eigene Heizkostenabrechnung
  expect(tags.length).toBeGreaterThanOrEqual(9)
  expect(tags.flatMap(({ file, tag }) => drawerProblems(tag).map((p) => `${file}: ${p}`))).toEqual([])
})

// S16 (#346 Schritt 7, UI-Durchsicht N3, M19): feste Verben. Im Seitenfenster heißt der Primärknopf „Anlegen“ (neu)
// oder „Speichern“ (bearbeiten); „Abbrechen“ kommt aus dem Baustein und ist nie primär. Kein „OK“, „Übernehmen“,
// „Hinzufügen“ oder „Umstellen“ als Primärknopf, nirgends „… hinzufügen“; ein Knopf mit „+“ öffnet ein Fenster
// („+ … anlegen“) oder fügt eine Zeile an („+ weitere …“, „+ … ab Monat …“). Ein Gefahrknopf (rot beim Überfahren)
// trägt „…“, wenn eine Rückfrage folgt, und steht mit Abstand (`ml-auto`) hinter einem „Speichern“ derselben Zeile.
type ButtonUse = { file: string; at: number; className: string; texts: string[]; tag: string }
/** Die Knöpfe einer Quelle mit Klasse und sichtbarem Text (JSX-Text und Zeichenketten in `{…}`, ohne Kommentare). */
const buttonsIn = (file: string, raw: string): ButtonUse[] => {
  const src = raw.replace(/\{\/\*[\s\S]*?\*\/\}/g, (m) => ' '.repeat(m.length))
  return [...src.matchAll(/<button\b/g)].flatMap((m) => {
    const at = m.index ?? 0
    const open = openingTags(src.slice(at), 'button')[0]
    const end = src.indexOf('</button>', at)
    if (!open || end < 0) return []
    const inner = src.slice(at + open.tag.length, end)
    const cls = /className=(?:"([^"]*)"|\{`([^`]*)`\}|\{'([^']*)'\}|\{([^}]*)\})/.exec(open.tag)
    const className = cls ? (cls[1] ?? cls[2] ?? cls[3] ?? cls[4] ?? '') : ''
    const jsxText = inner.replace(/\{[^{}]*(?:\{[^{}]*\}[^{}]*)*\}/g, ' ').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim()
    // Zeichenketten in Ausdrücken, ohne die Seite eines Vergleichs (`editing === 'neu'`): Das ist kein Text.
    const literals = [...inner.matchAll(/\{([^{}]*(?:\{[^{}]*\}[^{}]*)*)\}/g)].flatMap((e) => [...(e[1] ?? '').matchAll(/(!==?|===?)?\s*(?:'([^']*)'|`([^`$]*)`)/g)]
      .filter((l) => l[1] === undefined).map((l) => (l[2] ?? l[3] ?? '').trim()))
    return [{ file, at, className, texts: [jsxText, ...literals].filter((t) => t !== '' && t !== '{\' \'}'), tag: open.tag }]
  })
}
const isPrimary = (b: ButtonUse) => /(^|\s)btn(\s|$)/.test(b.className) && !/secondary|ghost|danger|\?|\$\{/.test(b.className)
const isDangerGhost = (b: ButtonUse) => /danger-ghost/.test(b.className)
const DRAWER_VERBS = /^(?:Anlegen|Speichern)$/
// Ein weiteres Verb für genau ein Seitenfenster, mit Grund (nur diese Datei, nur dieses Wort).
const DRAWER_VERB_EXCEPTIONS = new Map<string, { verb: string | readonly string[]; why: string }>([
  ['./components/AccessCard.tsx', { verb: ['Abmelden', 'Ausschalten'], why: 'die Fenster „Auf allen Geräten abmelden“ und „Anmeldung ausschalten“ (#528) speichern nichts, sie bestätigen mit dem bisherigen Passwort eine Handlung' }],
  ['./components/ArchiveDrawer.tsx', { verb: 'Archivieren', why: 'das Fenster archiviert ein Objekt (#802, Entwurf 15): eine Handlung mit Rückfrage im Fenster, keine Angabe, die gespeichert und weiter bearbeitet wird' }],
  ['./components/ReadingSheetDrawer.tsx', { verb: 'Drucken', why: 'das Fenster speichert nichts, es druckt das Ableseformular (#320)' }],
  ['./components/TenantOverviewDrawer.tsx', { verb: 'Drucken', why: 'das Fenster zeigt die Übersicht „Ergebnis je Mieter“ und druckt sie (#773); gespeichert wird nichts' }],
  ['./components/WasteReportDrawer.tsx', { verb: 'Drucken', why: 'das Fenster zeigt die Müllmeldung und druckt sie (#964); gespeichert wird nichts' }],
  ['./components/SurplusYearsDrawer.tsx', { verb: 'Drucken', why: 'das Fenster zeigt den Überschuss je Jahr und druckt ihn (#1100); gespeichert wird nichts' }],
  ['./components/CostPerAreaDrawer.tsx', { verb: 'Drucken', why: 'das Fenster zeigt die Betriebskosten je m² und druckt sie (#1101); gespeichert wird nichts' }],
  ['./components/RentHistoryDrawer.tsx', { verb: 'Drucken', why: 'das Fenster zeigt die Miete im Verlauf und druckt sie (#1107); gespeichert wird nichts' }],
  ['./components/VacancyDrawer.tsx', { verb: 'Drucken', why: 'das Fenster zeigt Leerstand und Mietausfall und druckt sie (#1108); gespeichert wird nichts' }],
  ['./components/ResultHistoryDrawer.tsx', { verb: 'Drucken', why: 'das Fenster zeigt die Ergebnisse der Abrechnungen über die Jahre und druckt sie (#1109); gespeichert wird nichts' }],
  ['./components/MaintenanceHistoryDrawer.tsx', { verb: 'Drucken', why: 'das Fenster zeigt die Instandhaltung je Objekt und druckt sie (#1110); gespeichert wird nichts' }],
  ['./components/BankImportDrawer.tsx', { verb: 'Einlesen', why: 'das Fenster liest einen Kontoauszug ein (#188); angelegt wird dabei nichts von Hand' }],
  ['./components/ClaimLetterDrawer.tsx', { verb: 'Drucken', why: 'das Fenster druckt ein Schreiben oder eine Zahlungserinnerung zu Forderungen gegen den Mieter (#1071); gespeichert wird nichts' }],
  ['./components/RentLetterDrawer.tsx', { verb: 'Drucken', why: 'das Fenster druckt den Auszug des Mietkontos oder die Zahlungserinnerung zur Miete (#696); gespeichert wird nichts' }],
  ['./components/SettlementReminder.tsx', { verb: 'Drucken', why: 'das Fenster druckt die Zahlungserinnerung zu einer offenen Nachzahlung (#763); gespeichert wird nichts' }],
  ['./components/ReadingImportDrawer.tsx', { verb: 'Einlesen', why: 'das Fenster liest Zählerstände aus einer Tabelle ein (#695), wie der Kontoauszug; angelegt wird dabei nichts von Hand' }],
  ['./components/TenancyImportDrawer.tsx', { verb: 'Einlesen', why: 'das Fenster liest Mietverhältnisse aus einer Tabelle ein (#695), wie die Zählerstände; „Anlegen“ hieße, es entstehe eines von Hand' }],
  ['./pages/Unterlagen.tsx', { verb: 'Verschieben', why: 'das Fenster „Verschieben nach …“ (#802) legt nichts an und bearbeitet nichts, es ändert den Platz eines Dokuments oder Belegs' }],
  ['./components/PeriodCard.tsx', { verb: ['Speichern', 'Entfernen'], why: 'das Fenster „Wechsel ab … entfernen“ (achte Durchsicht, #991) bestätigt mit seiner Handlung wie „Archivieren“; das Fenster „Abrechnungszeitraum ändern“ speichert' }],
  ['./components/PrepaymentStepsCard.tsx', { verb: 'In die Staffel übernehmen', why: 'das Fenster schreibt angekündigte Vorauszahlungen in die Staffel (#317, neunte Durchsicht #991): eine Handlung, wie Knopf, Titel und Rückfrage sagen' }],
  ['./components/VatConvertDrawer.tsx', { verb: 'Auf netto umstellen', why: 'das Fenster stellt die Beträge einer Staffel um (#316, neunte Durchsicht #991): eine Handlung, wie Titel und Mitteilung sagen' }],
  ['./components/PrintDrawer.tsx', { verb: 'Drucken', why: 'das Fenster druckt die Abrechnung; die Druckeinstellungen speichert ihr eigenes „Speichern“ am Entwurf' }],
])
// Primärknöpfe im Seitenfenster, die ihren Text aus einem Ausdruck nehmen, mit Grund.
const DRAWER_LABEL_EXCEPTIONS = new Map<string, string>([
  ['./components/NewPropertyDrawer.tsx', 'createButtonLabel: „Anlegen und zu … wechseln“ nennt die Folge, den Wechsel des Objekts; geprüft unten'],
])
// Gefahrknöpfe ohne Rückfrage (deshalb ohne „…“), mit Grund.
const DANGER_WITHOUT_QUESTION = new Map<string, string>([
  ['./components/LawOverridesCard.tsx|Eintrag entfernen', 'ein selbst eingetragener Wert, sofort neu einzutragen'],
  ['./components/AiSettings.tsx|Schlüssel löschen', 'der Schlüssel des Dienstes, beim Anbieter jederzeit neu zu holen'],
])
const BANNED_PRIMARY = /^(?:OK|Ok|Übernehmen|Hinzufügen|Umstellen|Abbrechen)$/
const verbProblems = (uses: ButtonUse[], src: string, file = 'probe'): string[] => {
  const problems: string[] = []
  for (const b of uses) {
    const where = `${b.file}: ${b.texts.join(' | ').slice(0, 60)}`
    if (isPrimary(b) && b.texts.some((t) => BANNED_PRIMARY.test(t))) problems.push(`${where}: verbotenes Verb als Primärknopf`)
    if (b.texts.some((t) => /hinzufügen/i.test(t))) problems.push(`${where}: „hinzufügen“ statt „anlegen“ bzw. „+ weitere …“`)
    for (const t of b.texts.filter((x) => x.startsWith('+ '))) {
      if (!/ anlegen$|…$|^\+ weiter(?:e|es|er) /.test(t)) problems.push(`${where}: „+ …“ öffnet ein Fenster („+ … anlegen“) oder fügt eine Zeile an („+ weitere …“)`)
    }
    if (isDangerGhost(b)) {
      const label = b.texts[0] ?? ''
      if (!label.endsWith(' …') && !DANGER_WITHOUT_QUESTION.has(`${b.file}|${label}`)) problems.push(`${where}: Gefahrknopf ohne „…“, obwohl er nicht ohne Rückfrage gelistet ist`)
      // Abstand: Steht davor in derselben Zeile ein „Speichern“, schiebt `ml-auto` den Gefahrknopf ab.
      const before = src.slice(Math.max(0, b.at - 400), b.at)
      const lastRow = before.lastIndexOf('className="row')
      if (/Speichern/.test(before.slice(lastRow < 0 ? 0 : lastRow)) && !/\bml-auto\b/.test(b.className)) problems.push(`${where}: Gefahrknopf ohne Abstand zu „Speichern“`)
    }
  }
  for (const { tag } of openingTags(src, 'Drawer')) {
    const actions = propExpr(tag, 'actions') ?? ''
    for (const b of buttonsIn('actions', actions).filter(isPrimary)) {
      if (b.texts.length === 0) problems.push(`Drawer ohne Text am Primärknopf: ${b.tag.slice(0, 60)}`)
      for (const t of b.texts.filter((x) => !/^(?:Speichert|Wird angelegt) …$/.test(x))) {
        const allowed = DRAWER_VERB_EXCEPTIONS.get(file)?.verb
        if (!DRAWER_VERBS.test(t) && !(typeof allowed === 'string' ? allowed === t : allowed?.includes(t))) problems.push(`Primärknopf im Seitenfenster „${t}“ statt „Anlegen“/„Speichern“`)
      }
    }
  }
  return problems
}
test('S16: feste Verben, „Abbrechen“ nie primär, Gefahr mit „…“ und Abstand', () => {
  // Probe des Prüfers
  const probe = (s: string) => verbProblems(buttonsIn('probe', s), s)
  expect(probe('<Drawer open value={f} onClose={c} actions={<button className="btn" onClick={save}>{f.id ? \'Speichern\' : \'Anlegen\'}</button>}>')).toEqual([])
  expect(probe('<Drawer open value={f} onClose={c} actions={<button className="btn" onClick={save}>{f.id ? \'Übernehmen\' : \'Hinzufügen\'}</button>}>')).toHaveLength(4)
  expect(probe('<Drawer open value={f} onClose={c} actions={<button className="btn" onClick={save}>Tausch speichern</button>}>')).toHaveLength(1)
  expect(probe('<button className="btn" onClick={x}>OK</button><button className="btn small" onClick={y}>Abbrechen</button>')).toHaveLength(2)
  expect(probe('<button className="btn secondary" onClick={x}>+ Zähler hinzufügen</button>')).toHaveLength(2)
  expect(probe('<button className="btn secondary" onClick={x}>+ Gerät</button><button className="btn secondary">+ weitere Zeile</button><button className="btn">+ Zähler anlegen</button><button className="btn small">+ Erhöhung ab Monat …</button>')).toHaveLength(1)
  expect(probe('<div className="row"><button className="btn">Speichern</button><button className="btn ghost danger-ghost" onClick={r}>Objekt löschen</button></div>')).toHaveLength(2)
  expect(probe('<div className="row"><button className="btn">Speichern</button><button className="btn ghost danger-ghost ml-auto" onClick={r}>Objekt löschen …</button></div>')).toEqual([])
  expect(probe('<button className="btn secondary">Übernehmen</button>')).toEqual([])
  // „Drucken“ gilt nur im ausgenommenen Fenster, in jedem anderen ist es ein Befund.
  const drucken = '<Drawer open value={f} onClose={c} actions={<button className="btn" onClick={p}>Drucken</button>}>'
  expect(verbProblems(buttonsIn('./components/Anderes.tsx', drucken), drucken, './components/Anderes.tsx')).toHaveLength(1)
  expect(verbProblems(buttonsIn('./components/ReadingSheetDrawer.tsx', drucken), drucken, './components/ReadingSheetDrawer.tsx')).toEqual([])
  expect(verbProblems(buttonsIn('./components/ReadingSheetDrawer.tsx', drucken.replace('Drucken', 'Speichern')), drucken.replace('Drucken', 'Speichern'), './components/ReadingSheetDrawer.tsx')).toEqual([])
  for (const file of DRAWER_VERB_EXCEPTIONS.keys()) expect(sources[file], `${file} fehlt`).toBeTruthy()
  // Der eine Primärknopf mit Ausdruck: Er beginnt immer mit „Anlegen“.
  expect(createButtonLabel('')).toMatch(/^Anlegen /)
  expect(createButtonLabel('Haus B')).toMatch(/^Anlegen /)
  for (const file of DRAWER_LABEL_EXCEPTIONS.keys()) expect(sources[file], `${file} fehlt`).toBeTruthy()
  for (const key of DANGER_WITHOUT_QUESTION.keys()) {
    const [file, label] = key.split('|')
    expect(buttonsIn(file ?? '', sources[file ?? ''] ?? '').some((b) => isDangerGhost(b) && b.texts[0] === label), `${key}: Ausnahme ohne Knopf; streichen`).toBe(true)
  }
  const all = files.filter((f) => f !== './components/feedback.tsx').flatMap((file) => {
    const src = sources[file] ?? ''
    const problems = verbProblems(buttonsIn(file, src), src, file)
    return DRAWER_LABEL_EXCEPTIONS.has(file) ? problems.filter((p) => !p.startsWith('Drawer ohne Text')) : problems.map((p) => (p.startsWith('Primärknopf') || p.startsWith('Drawer') ? `${file}: ${p}` : p))
  })
  expect(all).toEqual([])
  // Der Prüfer sieht die Seitenfenster und die Gefahrknöpfe von heute.
  expect(files.flatMap((f) => openingTags(sources[f] ?? '', 'Drawer')).length).toBeGreaterThanOrEqual(9)
  expect(files.flatMap((f) => buttonsIn(f, sources[f] ?? '')).filter(isDangerGhost).length).toBeGreaterThanOrEqual(8)
})

// S19 (#346 Schritt 7, UI-Durchsicht M18, N8): ein Formular, ein Speichern. Eine Karte trägt höchstens ein Speichern
// (ein Knopf „… speichern“, `type="submit"` oder `DraftActions layout="card"`); was je Zeile einer Liste gespeichert
// wird, ist ein Entwurf am Feld (`DraftActions` ohne `layout="card"`) und zählt nicht. Ein Seitenfenster in der Karte
// hat sein Speichern im eigenen Fuß und zählt nicht mit. Und eine Karte, die ein Seitenfenster öffnet, speichert ihr
// Formular dort und nicht zusätzlich am Fuß der Karte (Ausnahmen mit Grund).
/** Ende eines öffnenden Tags ab `at` (geschweifte Klammern mitgezählt) und ob es sich selbst schließt. */
const tagEnd = (src: string, at: number): { end: number; selfClosing: boolean } => {
  let depth = 0
  for (let i = at; i < src.length; i++) {
    const c = src[i]
    if (c === '{') depth++
    else if (c === '}') depth--
    else if (c === '>' && depth === 0 && src[i - 1] !== '=') return { end: i + 1, selfClosing: src[i - 1] === '/' }
  }
  return { end: src.length, selfClosing: true }
}
/** Bereich [Anfang, Ende) des Elements, das bei `at` mit `<name` beginnt, samt verschachtelter Elemente gleichen Namens. */
const elementRange = (src: string, at: number, name: string): [number, number] => {
  const first = tagEnd(src, at)
  if (first.selfClosing) return [at, first.end]
  let depth = 1
  const re = new RegExp(`<(/?)${name}\\b`, 'g')
  re.lastIndex = first.end
  for (let m = re.exec(src); m; m = re.exec(src)) {
    if (m[1] === '/') {
      depth--
      if (depth === 0) return [at, src.indexOf('>', m.index) + 1]
    } else if (!tagEnd(src, m.index).selfClosing) depth++
  }
  return [at, src.length]
}
const CARD_START = /<(div|section)\b(?=(?:[^>{]|\{[^}]*\})*\bclassName=(?:"|\{`|\{')(?:[^"`']*\s)?card(?=[\s"`']))|<(Card)\b/g
const cardRanges = (src: string): { range: [number, number] }[] =>
  [...src.matchAll(CARD_START)].map((m) => ({ range: elementRange(src, m.index ?? 0, m[1] ?? m[2] ?? 'div') }))
/** Der Text einer Karte ohne verschachtelte Karten und ohne Seitenfenster. */
const ownText = (src: string, [a, b]: [number, number], all: [number, number][]): string => {
  const cut = [...all.filter(([x, y]) => x > a && y <= b), ...[...src.slice(a, b).matchAll(/<Drawer\b/g)].map((m) => elementRange(src, a + (m.index ?? 0), 'Drawer'))]
    .sort((p, q) => p[0] - q[0])
  let out = ''
  let pos = a
  for (const [x, y] of cut) {
    if (x < pos) continue
    out += src.slice(pos, x)
    pos = y
  }
  return out + src.slice(pos, b)
}
const cardSaves = (text: string): string[] => [
  ...[...text.matchAll(/layout="card"/g)].map(() => 'DraftActions layout="card"'),
  ...[...text.matchAll(/type="submit"/g)].map(() => 'type="submit"'),
  // Ein Knopf in einer Schleife (`.map(`) steht je Zeile da, also mehrfach: Das ist ein Entwurf am Feld.
  ...buttonsIn('karte', text).flatMap((b) => (b.texts.some((t) => /(?:^|\s)speichern$/i.test(t))
    ? (insideMap(text, b.at) ? [`Knopf „${b.texts[0] ?? ''}“ je Zeile`, 'je Zeile'] : [`Knopf „${b.texts[0] ?? ''}“`]) : [])),
]
// Ob `pos` im Ausdruck `{… .map(…) …}` einer Schleife liegt. Gezählt werden geschweifte Klammern, nicht runde: In
// JSX-Text stehen oft runde ohne Gegenstück („(§ 9 …“ über zwei Zeilen), geschweifte nicht.
const insideMap = (text: string, pos: number): boolean => [...text.slice(0, pos).matchAll(/\.map\(/g)].some((m) => {
  let depth = 0
  let start = -1
  for (let i = (m.index ?? 0) - 1; i >= 0; i--) {
    if (text[i] === '}') depth++
    else if (text[i] === '{') { if (depth === 0) { start = i; break } depth-- }
  }
  if (start < 0) return false
  depth = 0
  for (let i = start; i < text.length; i++) {
    if (text[i] === '{') depth++
    else if (text[i] === '}' && --depth === 0) return pos < i
  }
  return true
})
const formPatternProblems = (file: string, src: string): string[] => {
  const cards = cardRanges(src)
  const ranges = cards.map((c) => c.range)
  return cards.flatMap(({ range }) => {
    const own = ownText(src, range, ranges)
    const saves = cardSaves(own)
    const where = `${file}: Karte ab Zeile ${src.slice(0, range[0]).split('\n').length}`
    const problems: string[] = []
    if (saves.length > 1) problems.push(`${where}: ${saves.length}× Speichern (${saves.join(', ')})`)
    const opensDrawer = /<Drawer\b/.test(src.slice(range[0], range[1]))
    if (opensDrawer && saves.length > 0 && !DRAWER_AND_CARD_SAVE.has(file)) problems.push(`${where}: Seitenfenster und Speichern am Fuß der Karte`)
    return problems
  })
}
// Karten, die ein Seitenfenster öffnen und daneben ein eigenes Formular mit Speichern haben, mit Grund.
const DRAWER_AND_CARD_SAVE = new Map<string, string>([
  // heute keine; die Karte „Objekt“ bearbeitet seit dem Umbau im Seitenfenster
])
test('S19: eine Karte, ein Speichern; was ein Seitenfenster bearbeitet, speichert dort', () => {
  // Probe des Prüfers
  const probe = (s: string) => formPatternProblems('probe', s)
  expect(probe('<div className="card"><button className="btn">Angaben speichern</button><div className="row"><button className="btn secondary">Fläche speichern</button></div></div>')).toHaveLength(1)
  expect(probe('<section className="card no-print"><DraftActions draft={d} onSave={s} layout="card" /><button className="btn">Speichern</button></section>')).toHaveLength(1)
  expect(probe('<Card title="x"><DraftActions draft={d} onSave={s} layout="card" />{rows.map((r) => <Row key={r} />)}</Card>')).toEqual([])
  // Verschachtelte Karte zählt für sich; ein Seitenfenster in der Karte zählt nicht mit, die Karte darf dann aber nicht selbst speichern.
  expect(probe('<div className="card"><button className="btn">Speichern</button><div className="card inset"><button className="btn">Speichern</button></div></div>')).toEqual([])
  expect(probe('<div className="card"><button className="btn" onClick={open}>+ Lieferung anlegen</button><Drawer open value={f} onClose={c} actions={<button className="btn" onClick={save}>Speichern</button>}><input /></Drawer></div>')).toEqual([])
  expect(probe('<div className="card"><button className="btn">Werte speichern</button><Drawer open value={f} onClose={c} actions={<button className="btn">Anlegen</button>}><input /></Drawer></div>')).toHaveLength(1)
  expect(probe('<div className={`card ${x}`}><button type="submit">Los</button><button className="btn">Speichern</button></div>')).toHaveLength(1)
  expect(probe('<div className="card">{rows.map((r) => (<div key={r}><input /><button className="btn">Speichern</button></div>))}</div>')).toHaveLength(1)
  expect(probe('<div className="card">{rows.map((r) => <Row key={r} />)}<button className="btn">Speichern</button></div>')).toEqual([])
  for (const file of DRAWER_AND_CARD_SAVE.keys()) expect(sources[file], `${file} fehlt`).toBeTruthy()
  // Der Prüfer sieht die Karten von heute.
  expect(files.flatMap((f) => cardRanges(sources[f] ?? '')).length).toBeGreaterThanOrEqual(40)
  expect(files.flatMap((f) => formPatternProblems(f, sources[f] ?? ''))).toEqual([])
})

// S13 (Spezifikation Abschnitt 9, #346 Schritt 1): Kein Dialogbaustein fängt Enter ab. Enter wirkt auf den
// Knopf mit dem Fokus, das tut der Browser selbst; ein eigener Abfänger bestätigte früher auch mit dem
// Fokus auf „Abbrechen“ (UI-Durchsicht H1). Geprüft werden die Bausteine aus S12 und der Tastaturhelfer
// dialogKeys.ts, und zwar ohne Kommentare: Dort steht „Enter“ in deutschen Anführungszeichen.
const DIALOG_KEY_FILES = [...DIALOG_FILES, './components/dialogKeys.ts']
const handlesEnter = (src: string) => /['"`]Enter['"`]|\bkeyCode\s*===?\s*13\b/.test(src.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, ''))
test('S13: kein Dialogbaustein fängt Enter ab', () => {
  // Probe des Prüfers
  expect(handlesEnter("if (e.key === 'Enter') confirm()")).toBe(true)
  expect(handlesEnter('if (e.keyCode == 13) ok()')).toBe(true)
  expect(handlesEnter("// Enter wirkt auf den Knopf: kein 'Enter' hier\nconst x = 1")).toBe(false)
  for (const file of DIALOG_KEY_FILES) expect(twSources[file], `${file} fehlt`).toBeTruthy()
  expect(DIALOG_KEY_FILES.filter((file) => handlesEnter(twSources[file] ?? ''))).toEqual([])
})

// S22 (#346 Schritt 9): Die Navigation steht einmal, in nav.ts. Seitenleiste, Menüblatt und untere
// Leiste lesen sie von dort (navFor, bottomNav); eine zweite Liste mit Kennung und Beschriftung liefe
// auseinander, sobald eine Seite dazukommt oder umbenannt wird.
const TAB_IDS = NAV.flatMap((g) => g.items.map((i) => i.id))
// Ein Objekt mit einer Seitenkennung als `id` und einer Beschriftung oder einem Symbol, in beliebiger Reihenfolge
const navEntry = { test: (src: string) => [...src.matchAll(/\{[^{}]*\}/g)].some((m) =>
  new RegExp(`\\bid:\\s*['"](?:${TAB_IDS.join('|')})['"]`).test(m[0]) && /\b(?:label|short|icon):/.test(m[0])) }
test('S22: Navigationseinträge stehen nur in nav.ts', () => {
  expect(TAB_IDS).toContain('stammdaten')
  // Der Prüfer erkennt die Einträge in nav.ts selbst; sonst wäre er grün, ohne etwas zu finden.
  expect(navEntry.test(twSources['./nav.ts'] ?? '')).toBe(true)
  // Probe des Prüfers: auch mit der Beschriftung vorn
  expect(navEntry.test("const X = [{ label: 'Cockpit', id: 'cockpit' }]")).toBe(true)
  expect(navEntry.test("setTab({ id: 'cockpit' })")).toBe(false)
  expect(Object.keys(twSources).filter((file) => file !== './nav.ts' && navEntry.test(twSources[file] ?? ''))).toEqual([])
  // Die Bausteine der Navigation holen ihre Einträge aus nav.ts
  expect(sources['./App.tsx']).toMatch(/navFor\(/)
  expect(sources['./components/MobileNav.tsx']).toMatch(/bottomNav\(\)/)
})

// S18 (#346 Schritt 8, UI-Durchsicht #341 M13): Objekt und Abrechnungszeitraum wählt nur die Seitenleiste (am
// Handy das Menüblatt, beide aus App.tsx); die Seiten zeigen beides in der Kontextzeile des Seitenkopfs an. Vorher
// hatten fünf Seiten eine eigene Jahresauswahl und der Ordner der Seite Belege eine eigene für Objekt und Jahr. Verboten sind
// deshalb außerhalb von App.tsx die Bausteine der Seitenleiste und jedes `<select>`, das Objekte oder Jahre bzw.
// Zeiträume anbietet oder damit umschaltet. Erlaubt sind andere Größen, jede mit Grund in der Liste:
// - das Kalenderjahr von Mietkonto, Steuer und „Kosten je Wohnung“ (#801, Jahr der Zahlung wie die Steuer) bei
//   abweichendem Zeitraum, nur über `CalendarYearSelect`;
// - die Heizperiode (HeatingPeriodSelect), eine Eigenschaft der Heizanlage und keine Wahl des Zeitraums;
// - die Eigenschaften eines Belegs bzw. einer Position, die unten mit Beschriftung stehen.
// Grenze: Erkannt wird am Quelltext, also an den üblichen Namen; ein `<select>` mit umbenannten Variablen ginge
// hier durch. Das fängt pageContext.test.tsx am Verhalten: Dort darf kein Auswahlfeld im Inhalt einer Seite
// Jahreszahlen, Zeiträume oder Objektnamen anbieten (außer „Kalenderjahr“).
const SIDEBAR_SWITCHERS: Array<[RegExp, Set<string>]> = [
  // Die Musterseite zeigt den Umschalter des Objekts mit „+“ an festen Objekten; gewählt wird dort nichts
  [/<(?:PeriodSelect|PeriodSelectView|PropertySwitcher)\b/, new Set(['./App.tsx', './components/PeriodSelect.tsx', './pages/Muster.tsx'])],
  // Die Musterseite zeigt den Baustein mit festen Wohnungen; sie wählt weder Objekt noch Zeitraum
  [/<Switcher\b/, new Set(['./components/PeriodSelect.tsx', './property.tsx', './pages/Muster.tsx'])],
  [/<CalendarYearSelect\b/, new Set(['./pages/Mietkonto.tsx', './pages/Steuer.tsx', './components/CostsByUnitCard.tsx'])],
]
const PERIOD_OR_PROPERTY = /\bproperties\.map\b|\bpropertyGroups\b|\bswitch(?:Period|Property|Year)\b|\bcalendarYearOptions\b|\byearOptions\b|\byears\.map\b|\b(?:view|period)\.options\b/
const S18_EXCEPTIONS: Array<[file: string, label: string, reason: string]> = [
  ['./components/ReceiptParts.tsx', 'Objekt für', 'Objekt eines Belegs ohne Position im Eingang, eine Eigenschaft des Belegs (Entwurf mit Speichern)'],
  ['./components/ReceiptParts.tsx', '${yearField} für', 'Jahr eines Belegs ohne Position im Eingang, bei abweichendem Rhythmus sein Zeitraum (#1029), eine Eigenschaft des Belegs (Entwurf mit Speichern)'],
  ['./components/AssessmentReview.tsx', 'Jahr der Buchung', 'In welches Jahr eine Auswertung bucht, eine Eigenschaft des Belegs, kein Filter (Spezifikation Abschnitt 2)'],
  ['./components/TaxYearSelect.tsx', 'aria-label={label}', 'Jahr der Zahlung (Steuer) einer Kostenposition'],
  ['./components/CostPeriodFields.tsx', 'value={form.taxYear}', 'Jahr der Zahlung (Steuer) einer Kostenposition im Formular'],
  ['./pages/Unterlagen.tsx', 'value={year}', 'Sicht „Nach Jahr“ der Unterlagen (#802): Jahr des Dokuments als Filter des Archivs über alle Objekte, kein Abrechnungszeitraum'],
  ['./components/SpreadRestField.tsx', 'SPREAD_REST_NONE', 'Jahr des vorzeitigen Endes nach § 82b Abs. 2 EStDV, eine Angabe am Objekt (#262 PR 4), kein Filter'],
]
const periodSelects = (src: string): string[] => [...src.matchAll(/<select\b[\s\S]*?<\/select>/g)].map((m) => m[0]).filter((s) => PERIOD_OR_PROPERTY.test(s))
// Durchsicht zu Schritt 8, S2: Im Modus erzwungener Farben (Windows-Kontrast) entfernt der Browser `box-shadow` und
// setzt die Randfarben; der Fokus des unsichtbaren Auswahlfelds am Text wäre dann nicht zu sehen. Ein Umriss in
// `transparent` zeichnet der Browser dort in der Systemfarbe.
test('der Switcher zeigt seinen Fokus auch bei erzwungenen Farben', () => {
  const block = twCss.match(/@utility switcher \{([\s\S]*?)\n\}/)?.[1] ?? ''
  const focus = block.match(/:focus-within[^{]*\{([^}]*)\}/)?.[1] ?? ''
  expect(focus).toMatch(/box-shadow/)
  expect(focus).toMatch(/outline:\s*2px solid transparent/)
})

// M15 (#341, Spezifikation Abschnitt 2): Der Fuß der Seitenleiste ist Teil der Scrollfläche. Angeheftet lag er bei
// 900 px Höhe über „Einstellungen“, und „Hilfe & Begriffe“ war hinter ihm.
test('M15: der Fuß der Seitenleiste ist nicht angeheftet', () => {
  const foot = cssRules(css).find((r) => r.selector === '.sidebar .foot')
  expect(foot, '.sidebar .foot fehlt').toBeDefined()
  expect(foot?.body).not.toMatch(/position:\s*sticky/)
})

test('S18: Objekt und Abrechnungszeitraum nur in der Seitenleiste', () => {
  // Probe des Prüfers: die frühere Auswahl im Ordner der Seite Belege und die Jahresauswahl, nicht aber ein anderes Feld
  expect(periodSelects('<select value={a} onChange={(e) => setA(e.target.value)}>{properties.map((p) => <option key={p.id} />)}</select>')).toHaveLength(1)
  expect(periodSelects('<select value={view.param} onChange={(e) => void switchPeriod(e.target.value)}>{x}</select>')).toHaveLength(1)
  expect(periodSelects('<select value={form.unitId} onChange={(e) => setForm(e.target.value)}>{units.map((u) => <option key={u.id} />)}</select>')).toEqual([])
  for (const [pattern, allowed] of SIDEBAR_SWITCHERS) {
    const users = files.filter((f) => pattern.test(sources[f] ?? ''))
    expect(users.length, String(pattern)).toBeGreaterThan(0)
    expect(users.filter((f) => !allowed.has(f)), `${pattern}: nur ${[...allowed].join(', ')}`).toEqual([])
  }
  expect(sources['./App.tsx']).toMatch(/<PropertySwitcher\b/)
  expect(sources['./App.tsx']).toMatch(/<PeriodSelect\b/)
  const found = files.filter((f) => f.startsWith('./pages/') || f.startsWith('./components/'))
    .flatMap((f) => periodSelects(sources[f] ?? '').map((s) => ({ f, s })))
  const unexpected = found.filter(({ f, s }) => !S18_EXCEPTIONS.some(([file, label]) => file === f && s.includes(label)))
  expect(unexpected.map(({ f, s }) => `${f}: ${s.slice(0, 120)}`)).toEqual([])
  for (const [file, label] of S18_EXCEPTIONS) {
    expect(found.some(({ f, s }) => f === file && s.includes(label)), `${file} „${label}“ kommt nicht mehr vor; aus der Liste streichen`).toBe(true)
  }
})

// S23 (#346 Schritt 9, Spezifikation Abschnitt 5): Tabellen mit Datensätzen werden am Handy zu Karten
// (`<Table className="stacked">`), und dort steht jede Spalte als Beschriftung an ihrer Zelle
// (`data-label`). Ohne sie stünde ein Wert ohne seine Spalte da. Ausgenommen sind die Aktionen und Zeilen
// mit einer Zelle über mehrere Spalten (Summen, Belegkopf, Ablesungen), die ihre Bedeutung selbst tragen.
// Steuer.tsx seit #262 PR 3: die Werbungskosten je Position, die Einnahmen und der Block der Zeilen 57 bis 72.
const STACKED_PAGES = ['./pages/Stammdaten.tsx', './pages/Zaehler.tsx', './pages/Kosten.tsx', './pages/Mietkonto.tsx', './pages/Steuer.tsx']
/** Der Quelltext ohne die Tabellen, die keine Karten werden (verschachtelte Ablesungen, Zahlenraster). */
const withoutPlainTables = (src: string): string => {
  let out = ''
  let at = 0
  for (;;) {
    const start = src.indexOf('<Table', at)
    if (start < 0) return out + src.slice(at)
    const tag = src.slice(start, src.indexOf('>', start) + 1)
    if (/\bstacked\b/.test(tag)) {
      out += src.slice(at, start + tag.length)
      at = start + tag.length
      continue
    }
    let depth = 0
    let i = start
    for (;;) {
      const open = src.indexOf('<Table', i + 1)
      const close = src.indexOf('</Table>', i + 1)
      if (close < 0) return out + src.slice(at, start)
      if (open >= 0 && open < close) { depth++; i = open; continue }
      if (depth === 0) { i = close + '</Table>'.length; break }
      depth--
      i = close
    }
    out += src.slice(at, start)
    at = i
  }
}
const unlabeledCells = (src: string) => [...withoutPlainTables(src).matchAll(/<tr\b[\s\S]*?<\/tr>/g)].flatMap((row) => {
  const cells = [...row[0].matchAll(/<td\b[^>]*>/g)].map((m) => m[0])
  if (cells.some((c) => /colSpan/.test(c))) return []
  return cells.filter((c) => !/data-label=/.test(c) && !/className="[^"]*\bactions\b/.test(c)).map((c) => c.slice(0, 80))
})
test('S23: Tabellen mit Datensätzen werden am Handy zu Karten, jede Zelle mit ihrer Spalte', () => {
  // Mutationsprobe: eine Zelle ohne Beschriftung fällt auf, eine verschachtelte Tabelle ohne Karten nicht
  expect(unlabeledCells('<Table className="stacked"><tr><td data-label="A">x</td><td>y</td><td className="actions no-print" /></tr></Table>')).toEqual(['<td>'])
  expect(unlabeledCells('<Table className="stacked"><tr><td colSpan={2}><Table><tr><td>z</td></tr></Table></td></tr></Table>')).toEqual([])
  for (const file of STACKED_PAGES) {
    const src = sources[file] ?? ''
    expect(src, `${file} hat keine Tabelle mit Karten`).toMatch(/<Table className="[^"]*\bstacked\b/)
    expect(unlabeledCells(src), file).toEqual([])
  }
})

// S24 (#346 Schritt 9, Nachprüfung): Seit `viewport-fit=cover` (index.html) legt iOS die Seite unter
// Kerbe, Statusleiste und Home-Indikator. Was am Fensterrand steht (fest oder angeheftet an oben/unten),
// hält deshalb die Sicherheitsränder mit `env(safe-area-inset-*)` ein. Eine Fläche über allem (Hintergrund
// eines Overlays) braucht sie selbst nicht, wohl aber das, was darin am Rand steht. Seitenfenster, Rückfrage
// und Menüblatt sind seit #346 Schritt 1, 2 und 9 `<dialog>` im Top-Layer, ihren Hintergrund zeichnet
// `::backdrop`; heute gibt es kein solches Paar mehr.
const OVERLAY_CONTENT = new Map<string, string>()
const cssRules = (source: string) =>
  [...source.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({ selector: (m[1] ?? '').trim().replace(/\s+/g, ' '), body: m[2] ?? '' }))
const atEdge = (body: string) => /position:\s*fixed/.test(body) || (/position:\s*sticky/.test(body) && /(?:^|;)\s*(?:top|bottom):/.test(body))
const unsafeEdges = (source: string) => {
  const rules = cssRules(source)
  return rules.filter((r) => atEdge(r.body) && !/safe-area-inset/.test(r.body)).flatMap((r) => {
    const content = OVERLAY_CONTENT.get(r.selector)
    if (content && rules.some((c) => c.selector === content && /safe-area-inset/.test(c.body))) return []
    return [r.selector]
  })
}
test('S24: was am Fensterrand steht, hält die Sicherheitsränder ein', () => {
  expect(fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8')).toMatch(/viewport-fit=cover/)
  // Probe des Prüfers
  expect(unsafeEdges('.a { position: fixed; bottom: 0; } .b { position: sticky; top: 0; padding-top: env(safe-area-inset-top); } .c { position: sticky; left: 0; }')).toEqual(['.a'])
  expect(unsafeEdges(css)).toEqual([])
  // Dasselbe für Utilities in den Bausteinen: Ein Element mit `fixed` oder `sticky top-0`/`bottom-0` trägt eine
  // Klasse, deren Regel in index.css die Sicherheitsränder setzt.
  const safeClasses = new Set(cssRules(css).filter((r) => /safe-area-inset/.test(r.body)).flatMap((r) => [...r.selector.matchAll(/\.([\w-]+)/g)].map((m) => m[1] ?? '')))
  const fixedElements = files.flatMap((file) => [...(sources[file] ?? '').matchAll(/className="([^"]*)"/g)]
    .map((m) => (m[1] ?? '').split(/\s+/))
    .filter((cls) => cls.includes('fixed') || (cls.includes('sticky') && cls.some((c) => /^(?:top|bottom)-0$/.test(c))))
    .map((cls) => ({ file, cls })))
  expect(fixedElements.length).toBeGreaterThan(0)
  expect(fixedElements.filter(({ cls }) => !cls.some((c) => safeClasses.has(c))).map(({ file, cls }) => `${file}: ${cls.join(' ')}`)).toEqual([])
})

// S15 (#346 Schritt 3, Spezifikation Abschnitt 9): Fehler stehen am Feld und in der Sammelmeldung, nicht in einem
// eigenen roten Kasten je Seite. `className="error"` und `role="alert"` gibt es deshalb nur in den Bausteinen dafür:
// Feld (Field.tsx), Sammelmeldung (ErrorSummary.tsx), Mitteilung und Ansage der Rückfrage (feedback.tsx) und der
// Entwurf am Feld (DraftActions.tsx) und der Ladefehler einer Seite (LoadGate.tsx, #758: sagt ihn Vorlesern an). Gezählt werden die Stellen je Datei; die Liste darunter nennt, was heute noch
// so steht, mit Anzahl, und darf nur kleiner werden (UI-Durchsicht H3, M5).
const ERROR_FILES = new Set(['./components/Field.tsx', './components/ErrorSummary.tsx', './components/feedback.tsx', './components/DraftActions.tsx', './components/LoadGate.tsx'])
const ERROR_EXCEPTIONS = new Map<string, number>([
  // Ladefehler und Befunde einer Vorschau stehen seit #346 Schritt 12 im Baustein Notice (Stufe Fehler). Übrig ist eine
  // Zeile, die je nach Ergebnis rot oder grau steht: abgelaufene Frist, Probe
  ['./components/PeriodCard.tsx', 1],
  ['./components/HeatingPeriodSection.tsx', 1],
  ['./components/Co2Card.tsx', 1],
  // Das Ergebnis des Wiederherstellens (Fehler oder ok) unter dem Knopf
  ['./pages/Einstellungen.tsx', 1],
])
/** Die Stellen einer Datei mit der Klasse `error` oder der Rolle `alert`. */
const errorUses = (src: string): string[] => {
  const out: string[] = []
  for (const m of src.matchAll(/className=(?:"([^"]*)"|'([^']*)'|\{((?:[^{}]|\{(?:[^{}]|\{[^{}]*\})*\})*)\})/g)) {
    const value = m[1] ?? m[2] ?? m[3] ?? ''
    if (/(?:^|[\s'"`])error(?=[\s'"`]|$)/.test(value)) out.push(m[0])
  }
  for (const m of src.matchAll(/role=(?:["']alert["']|\{(?:[^{}]|\{[^{}]*\})*['"`]alert['"`](?:[^{}]|\{[^{}]*\})*\})/g)) out.push(m[0])
  for (const m of src.matchAll(/setAttribute\(\s*['"]role['"][^)]*['"]alert['"]/g)) out.push(m[0])
  return out
}
test('S15: Fehlerkästen und role="alert" nur in den Bausteinen für Fehler', () => {
  // Probe des Prüfers: alle Schreibweisen, und nichts, was nur ähnlich heißt
  expect(errorUses(`<div className="error">x</div> <span className="field-message error small">y</span> <p className={'error'} /> <b className={\`error \${x}\`} />`)).toHaveLength(4)
  expect(errorUses(`<p role="alert" /> <p role={bad ? 'alert' : undefined} /> el.setAttribute('role', kind === 'error' ? 'alert' : 'status')`)).toHaveLength(3)
  expect(errorUses(`<div role="alertdialog" className="error-summary is-error" /> <i className="field-message is-error" /> <u className={ok ? 'ok' : 'warn'} />`)).toEqual([])
  for (const file of ERROR_FILES) expect(sources[file], `${file} fehlt`).toBeTruthy()
  const counts = new Map(files.filter((f) => !ERROR_FILES.has(f)).map((f) => [f, errorUses(sources[f] ?? '').length] as const).filter(([, n]) => n > 0))
  for (const [file, allowed] of ERROR_EXCEPTIONS) {
    const n = counts.get(file) ?? 0
    expect(n, `${file}: mehr Stellen als erlaubt; ein Fehler gehört an <Field> und in die <ErrorSummary>`).toBeLessThanOrEqual(allowed)
    expect(n, `${file}: weniger Stellen als in der Ausnahmeliste; die Zahl dort senken oder den Eintrag streichen`).toBe(allowed)
  }
  expect([...counts].filter(([file]) => !ERROR_EXCEPTIONS.has(file)).map(([file, n]) => `${file}: ${n}`)).toEqual([])
})

// S25 (#346 Schritt 3): Pflichtfelder tragen ein Sternchen, erklärt durch die Legende „* Pflichtangabe“ (WCAG
// 3.3.2). Im Seitenfenster zeigt der Drawer sie von selbst, sobald ein `<Field required>` darin steht; ein
// Pflichtfeld außerhalb eines Seitenfensters (Karte, Ablesung) braucht `<RequiredLegend />` in derselben Datei.
// Dazu: Jedes `<form>` hat `noValidate`, damit die Sprechblase des Browsers unserer Prüfung nicht zuvorkommt, und
// gestaltet wird nie über `:invalid`/`:required` (leere Pflichtfelder dürfen beim Öffnen nicht rot sein).
/** Die öffnenden Tags `<Name …>` einer Datei, mit Props (geschweifte Klammern mitgezählt). */
const openingTags = (src: string, name: string): { at: number; tag: string }[] =>
  [...src.matchAll(new RegExp(`<${name}\\b`, 'g'))].map((m) => {
    let depth = 0
    let i = m.index ?? 0
    for (; i < src.length; i++) {
      const c = src[i]
      if (c === '{') depth++
      else if (c === '}') depth--
      else if (c === '>' && depth === 0 && src[i - 1] !== '=') break
    }
    return { at: m.index ?? 0, tag: src.slice(m.index, i + 1) }
  })
/** Pflichtfelder außerhalb eines `<Drawer>…</Drawer>`. */
const requiredOutsideDrawer = (src: string): string[] => {
  const ranges = [...src.matchAll(/<Drawer\b/g)].map((m) => [m.index ?? 0, src.indexOf('</Drawer>', m.index ?? 0)] as const)
  return [...openingTags(src, 'Field'), ...openingTags(src, 'MonthField'), ...openingTags(src, 'YearField')]
    .filter(({ tag }) => /\srequired(?:\s|>|=\{(?!false\}))/.test(tag))
    .filter(({ at }) => !ranges.some(([a, b]) => at > a && (b < 0 || at < b)))
    .map(({ tag }) => tag.slice(0, 60))
}
// Ein Helfer, der Felder zeichnet, steht außerhalb des `<Drawer>`-Tags, wird aber nur darin aufgerufen; die Legende
// zeigt dann der Drawer. Mit Grund.
const REQUIRED_HELPERS_IN_DRAWER = new Map<string, string>([
  ['./components/CommercialShareFields.tsx', 'Betrag oder Prozentsatz des Vorwegabzugs für Gewerbe, nur im Seitenfenster der Kostenposition (#1015)'],
  ['./components/DeviceKeyFields.tsx', 'Art der Geräte beim Schlüssel nach Geräten, nur im Seitenfenster der Kostenposition (#801)'],
  ['./components/FuelCard.tsx', 'text() zeichnet die Felder der Lieferung, aufgerufen nur im Seitenfenster (#346 Schritt 7)'],
  ['./components/InstallmentDrawer.tsx', 'PlanForm zeichnet die Felder einer Ratenvereinbarung, aufgerufen nur im Seitenfenster (#988)'],
  ['./components/HcaFields.tsx', 'Skala und Bewertungsfaktor eines Heizkostenverteilers, nur im Seitenfenster des Zählers (#723)'],
  ['./components/PropertyFields.tsx', 'die Felder eines Objekts, nur in den Seitenfenstern „Objekt anlegen“ und „Objekt bearbeiten“'],
  ['./components/SmallRepairField.tsx', 'Zuordnung einer Kleinreparatur zum Mieter, nur im Seitenfenster der Kostenposition (#982)'],
  ['./components/RentIncreaseDrawer.tsx', 'LetterInputs zeichnet die Eingaben des Schreibens einer Mieterhöhung, aufgerufen nur im Seitenfenster (#191 PR 3)'],
  ['./components/VatTenancyFields.tsx', 'die Fragen zur Umsatzsteuer, nur im Seitenfenster des Mietverhältnisses (#316)'],
])
const FORM_EXCEPTIONS = new Map<string, string>([
  // heute keine
])
test('S25: Pflichtfelder mit Legende, jedes <form> mit noValidate, keine Gestaltung über :invalid', () => {
  // Probe des Prüfers
  expect(requiredOutsideDrawer('<Drawer open value={x}><Field label="A" required><input /></Field></Drawer><Field label="B" required={isNew}><input /></Field><Field label="C" required={false}><input /></Field>'))
    .toEqual(['<Field label="B" required={isNew}>'])
  const missingLegend = files.filter((f) => f !== './components/Field.tsx' && f !== './components/MonthField.tsx' && f !== './components/YearField.tsx' && !REQUIRED_HELPERS_IN_DRAWER.has(f) && requiredOutsideDrawer(sources[f] ?? '').length > 0 && !/<RequiredLegend\b/.test(sources[f] ?? ''))
  for (const f of REQUIRED_HELPERS_IN_DRAWER.keys()) expect(requiredOutsideDrawer(sources[f] ?? ''), `${f}: Ausnahme ohne Pflichtfeld außerhalb; streichen`).not.toEqual([])
  expect(missingLegend).toEqual([])
  // Die Karte „Objekt“ bearbeitet seit dem Umbau im Seitenfenster; ihre Pflichtfelder liegen darin.
  expect(requiredOutsideDrawer(sources['./components/PropertyCard.tsx'] ?? '')).toEqual([])
  // Die Ablesung der Zähler-Seite steht seit #346 Schritt 7 im Seitenfenster; ihre Pflichtfelder liegen darin.
  expect(requiredOutsideDrawer(sources['./pages/Zaehler.tsx'] ?? '')).toEqual([])
  const forms = files.flatMap((f) => openingTags((sources[f] ?? '').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, ''), 'form').filter(({ tag }) => !/\bnoValidate\b/.test(tag)).map(() => f))
  expect(forms.filter((f) => !FORM_EXCEPTIONS.has(f))).toEqual([])
  expect(openingTags('<form onSubmit={x}><form noValidate>', 'form').filter(({ tag }) => !/\bnoValidate\b/.test(tag))).toHaveLength(1)
  const pseudo = /:(?:invalid|required|user-invalid|-moz-ui-invalid)\b/
  expect(pseudo.test(css.replace(/\/\*[\s\S]*?\*\//g, ''))).toBe(false)
  expect(pseudo.test(twCss.replace(/\/\*[\s\S]*?\*\//g, ''))).toBe(false)
  expect([...twCandidates.keys()].filter((c) => /(?:^|:)(?:invalid|required|user-invalid):/.test(c))).toEqual([])
})

// S14 (#287, #346 Schritt 5): Ein Monat wird nur im Monatsfeld eingegeben (MonthField.tsx, Regel in monthText.ts).
// `<input type="month">` kennen Safari auf dem Mac und Firefox nicht; ein zweites Monatsfeld (etwa wieder zwei
// Auswahllisten für Monat und Jahr) läse dieselbe Eingabe anders. Kein `type="number"`: Es liest „650,00“ je nach
// Browser anders; Geld ist ein Textfeld, gelesen mit `parseEuro`. Die Monatsnamen (ausgeschrieben und kurz, in jeder Art von
// Anführungszeichen) stehen im Client einmal, in
// monthText.ts. Geprüft wird der Quelltext ohne Kommentare.
const withoutComments = (src: string) => src.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '')
const monthInputUses = (src: string) => [...withoutComments(src).matchAll(/type=["'{`]+(?:month|number)\b|type:\s*['"](?:month|number)['"]|['"`>]–\s*Jahr\s*–|:\s*Jahr`|\bfunction\s+Month(?:Picker|Select|Input)\b|["'`](?:Januar|Jan)["'`]\s*,\s*["'`](?:Februar|Feb)["'`]/g)].map((m) => m[0])
test('S14: Monat nur im Monatsfeld, kein type="month" und kein type="number"', () => {
  // Probe des Prüfers
  expect(monthInputUses(`<input type="month" /> <input type="number" /> <input type={'month'} /> { type: 'number' } <option>– Jahr –</option> aria-label={\`\${label}: Jahr\`} function MonthPicker() {} ['Januar', 'Februar']`)).toHaveLength(8)
  // Durchsicht K5: auch doppelte Anführungszeichen und die Kurzformen
  expect(monthInputUses(`["Januar", "Februar"] ['Jan', 'Feb', 'Mär'] ["Jan","Feb"] [\`Januar\`, \`Februar\`]`)).toHaveLength(4)
  expect(monthInputUses("'Jan' 'Januar' { name: 'Februar' }")).toEqual([])
  expect(monthInputUses('// <input type="month"> kennt Safari nicht\nfunction MonthField() {} <input type="date" />')).toEqual([])
  expect(twSources['./components/MonthField.tsx']).toBeTruthy()
  const allowed = new Set(['./monthText.ts'])
  expect(Object.keys(twSources).filter((f) => !allowed.has(f) && !f.startsWith('./testing/') && monthInputUses(twSources[f] ?? '').length > 0)
    .map((f) => `${f}: ${monthInputUses(twSources[f] ?? '').join(', ')}`)).toEqual([])
})

// S26 (#346, Schritt 10, M8): Hinweise stehen in einer Gestalt, Stufe als Zeichen und Wort, Titel, ein Satz und
// „Mehr dazu“. Die Bausteine dafür (Stufenklasse, Stufenwort) nutzt nur components/Notice.tsx; eine Seite, die einen
// Hinweis selbst zusammensetzt, liefe wieder in die Textwand oder die Stufe allein in der Farbe.
test('S26: Hinweise nur über den Baustein Notice', () => {
  expect(sources['./components/Notice.tsx']).toMatch(/noticeClass\(/)
  const own = files.filter((f) => f !== './components/Notice.tsx' && /noticeClass\(|NOTICE_LEVEL_LABELS|notice-level/.test(sources[f] ?? ''))
  expect(own).toEqual([])
})

// S26, zweiter Teil (Durchsicht K3): freie Kästen `className="notice|error|hint"` mit eigenem Text. Was heute so
// steht, nennt die Liste mit Anzahl; sie darf nur kleiner werden, jede Umstellung auf den Baustein streicht ihren
// Teil. Die Bausteine für Fehler (S15) und Notice selbst sind ausgenommen.
// Seit #346 Schritt 12 nur noch Stellen, die kein Hinweis im Sinn des Bausteins sind: eine Zeile, die je nach Ergebnis rot
// oder grau steht (Frist abgelaufen, Probe, Wiederherstellen), die Region „Neues Objekt“ mit Überschrift und Knöpfen und
// der kleine Statustext unter dem Zahlungsdatum.
const BOX_EXCEPTIONS = new Map<string, number>([
  ['./components/Co2Card.tsx', 1], // Ergebnis der Probe, grün oder rot
  ['./components/CostPeriodFields.tsx', 1], // <small role="status"> unter „Bezahlt am“
  ['./components/HeatingPeriodSection.tsx', 1], // Frist je Heizkostenabrechnung, abgelaufen rot
  ['./components/PeriodCard.tsx', 1], // Frist je Abrechnung, abgelaufen rot
  ['./components/PropertyNotice.tsx', 1], // Region „Neues Objekt“
  ['./pages/Einstellungen.tsx', 1], // Ergebnis des Wiederherstellens
])
const boxUses = (src: string): string[] => [...src.matchAll(/className=(?:"([^"]*)"|'([^']*)'|\{((?:[^{}]|\{(?:[^{}]|\{[^{}]*\})*\})*)\})/g)]
  .filter((m) => /(?:^|[\s'"`])(?:notice|error|hint)(?=[\s'"`]|$)/.test(m[1] ?? m[2] ?? m[3] ?? ''))
  .map((m) => m[0])
test('S26: freie Hinweiskästen nur noch, wo die Liste sie nennt, und nie mehr', () => {
  expect(boxUses(`<div className="notice">x</div> <p className="muted hint" /> <b className={ok ? 'error' : ''} /> <i className="notice-item" />`)).toHaveLength(3)
  const counts = new Map(files.filter((f) => !ERROR_FILES.has(f) && f !== './components/Notice.tsx')
    .map((f) => [f, boxUses(sources[f] ?? '').length] as const).filter(([, n]) => n > 0))
  for (const [file, allowed] of BOX_EXCEPTIONS) {
    expect(counts.get(file) ?? 0, `${file}: Hinweiskästen gehören in den Baustein Notice; sinkt die Zahl, die Liste senken`).toBe(allowed)
  }
  expect([...counts].filter(([file]) => !BOX_EXCEPTIONS.has(file)).map(([file, n]) => `${file}: ${n}`)).toEqual([])
})

// S27 (#346 Schritt 7b, Rückmeldung zur Objekt-Karte und zur Zähler-Seite): Neues anlegen steht oben rechts. Eine
// Aktion für die ganze Seite im Seitenkopf (`PageHeader actions`), eine für eine Liste oder Karte im Kartenkopf
// (`Card`/`CardHeader aside`); im Fuß einer Karte stehen nur „Speichern“ und die Gefahrknöpfe. Geprüft wird jeder
// Knopf „+ … anlegen“: Er steht im Ausdruck einer dieser Props. Zeilen anfügen („+ weitere …“, „+ … ab Monat …“) ist
// keine Aktion zum Anlegen und bleibt an seiner Staffel.
const HEAD_SLOTS: readonly (readonly [string, string])[] = [['PageHeader', 'actions'], ['Card', 'aside'], ['CardHeader', 'aside']]
/** Bereiche [Anfang, Ende) der Kopf-Aktionen einer Quelle. */
const headSlots = (src: string): [number, number][] => HEAD_SLOTS.flatMap(([name, prop]) => openingTags(src, name).flatMap(({ at, tag }) => {
  const m = new RegExp(`\\b${prop}=\\{`).exec(tag)
  const expr = propExpr(tag, prop)
  if (!m || expr === null) return []
  const start = at + m.index + m[0].length
  return [[start, start + expr.length] as [number, number]]
}))
const createOutsideHead = (file: string, src: string): string[] => {
  const slots = headSlots(src)
  return buttonsIn(file, src)
    .filter((b) => b.texts.some((t) => /^\+ .+ anlegen$/.test(t)))
    .filter((b) => !slots.some(([from, to]) => b.at >= from && b.at < to))
    .map((b) => `${file}: ${b.texts.join(' | ')}`)
}
// Anlegen außerhalb eines Kopfs, mit Grund.
const CREATE_OUTSIDE_HEAD = new Map<string, string>([
  ['./property.tsx: + Weiteres Objekt anlegen', 'das „+“ neben dem Umschalter in der Seitenleiste, eine Abkürzung ab zwei Objekten; der eigentliche Ort ist „+ Objekt anlegen“ in der Karte „Weitere Objekte“'],
])
test('S27: „+ … anlegen“ steht oben rechts, im Seitenkopf oder im Kartenkopf', () => {
  // Probe des Prüfers: unten in der Karte falsch, im Kopf richtig, ein Zeilen-Knopf zählt nicht
  expect(createOutsideHead('probe', '<div className="card"><h2>Zähler</h2><div className="row"><button className="btn secondary" onClick={n}>+ Zähler anlegen</button></div></div>')).toHaveLength(1)
  expect(createOutsideHead('probe', '<PageHeader title="Zähler" actions={<button className="btn" onClick={n}>+ Zähler anlegen</button>} />')).toEqual([])
  expect(createOutsideHead('probe', '<Card title="Wohnungen" aside={<button className="btn secondary" onClick={() => { a(); b({ x: 1 }) }}>+ Wohnung anlegen</button>}><p /></Card>')).toEqual([])
  expect(createOutsideHead('probe', '<CardHeader level={3} title="Ablesungen" aside={<button className="btn secondary" onClick={n}>+ Ablesung anlegen</button>} />')).toEqual([])
  expect(createOutsideHead('probe', '<Drawer open value={f} onClose={c} actions={<button className="btn">+ Zähler anlegen</button>}>')).toHaveLength(1)
  expect(createOutsideHead('probe', '<button className="btn small secondary">+ Erhöhung ab Monat …</button><button className="btn">+ weitere Teilmenge</button>')).toEqual([])
  const outside = files.flatMap((file) => createOutsideHead(file, sources[file] ?? ''))
  expect(outside.filter((b) => !CREATE_OUTSIDE_HEAD.has(b))).toEqual([])
  // Eine Ausnahme, die es nicht mehr gibt, fliegt aus der Liste.
  expect([...CREATE_OUTSIDE_HEAD.keys()].filter((b) => !outside.includes(b))).toEqual([])
  // Der Prüfer sieht die Knöpfe von heute: Kosten, Zähler, Ablesung, Zahlung, Wohnung, Mietverhältnis, Objekt, Heizanlage, Lieferung
  expect(files.flatMap((f) => buttonsIn(f, sources[f] ?? '')).filter((b) => b.texts.some((t) => /^\+ .+ anlegen$/.test(t))).length).toBeGreaterThanOrEqual(9)
})

// S28 (#346 Schritt 7b): Felder haben eine Breitenstufe statt fester Breiten. `<Field>` leitet die Stufe aus dem
// Eingabefeld ab (`widthOf`), ein Baustein als Funktion (`{(control) => …}`) nennt sie selbst; kein Eingabefeld,
// keine Beschriftung und kein `<Field>` trägt eine Breite als Inline-Stil, und in index.css steht keine Breite in px
// für Eingabefelder (außer dem Kästchen). Die Breiten stehen als Stufen in tw.css (`width-s` … `width-full`, die
// Längen `--field-s` … in den Tokens von index.css).
const fieldWidthProblems = (file: string, src: string): string[] => {
  const problems: string[] = []
  for (const { at, tag } of openingTags(src, 'Field')) {
    if (/\/>$/.test(tag)) continue
    const after = src.slice(at + tag.length).trimStart()
    if (after.startsWith('{(') && !/\bwidth=/.test(tag)) problems.push(`${file}: <Field> mit Funktion ohne width: ${tag.slice(0, 60)}`)
  }
  for (const m of src.matchAll(/<(?:input|select|textarea|label|Field|MonthField|YearField)\b[^>]*?style=\{\{[^}]*\b(?:width|minWidth|maxWidth)\s*:/g)) problems.push(`${file}: feste Breite als Inline-Stil: ${m[0].slice(0, 80)}`)
  return problems
}
test('S28: Felder mit Breitenstufe, keine festen Breiten', () => {
  expect(fieldWidthProblems('probe', '<Field label="Monat">{(c) => <input {...c} />}</Field>')).toHaveLength(1)
  expect(fieldWidthProblems('probe', '<Field label="Monat" width="s">{(c) => <input {...c} />}</Field>')).toEqual([])
  expect(fieldWidthProblems('probe', '<input value={v} style={{ width: 100, textAlign: \'right\' }} />')).toHaveLength(1)
  expect(fieldWidthProblems('probe', '<div className="bar" style={{ width: `${p}%` }} />')).toEqual([])
  expect(files.flatMap((f) => fieldWidthProblems(f, sources[f] ?? ''))).toEqual([])
  // index.css: keine Breite in px an Eingabefeldern oder Feldern, außer Kästchen und Optionsfeld
  const pxWidths = css.split('\n').filter((l) => /(?:input|select|textarea|\.field)\b[^{]*\{[^}]*\b(?:min-|max-)?width:\s*\d+px/.test(l) && !/checkbox|radio/.test(l))
  expect(pxWidths).toEqual([])
  // Die Stufen stehen in tw.css, ebenso die Vorgabe nach Feldart für Beschriftungen von Hand (wie `widthOf` in Field.tsx)
  for (const stage of ['width-s', 'width-m', 'width-l', 'width-full']) expect(twCss).toMatch(new RegExp(`@utility ${stage} \\{`))
  expect(fieldsCss).toMatch(/\.field:has\(> input:is\(\[type='date'\]/)
  expect(fieldsCss).toMatch(/\.field:has\(> textarea\)/)
})

// S29 (N4 aus #341): Ein freistehender Paragraf hat ein Leerzeichen, „§ 556 BGB“, „nach § 35a EStG“; vorher standen
// „§556 BGB“ und „§ 560 BGB“ auf derselben Seite. Zusammensetzungen bleiben, wie sie sind („§35a-Lohn“,
// „§556-Frist“): Es sind Namen von Feldern, die Anleitungen und Meldungen wörtlich zitieren. Kommentare zählen nicht.
const paragraphSpacingProblems = (file: string, source: string): string[] =>
  source.split('\n').flatMap((line, i) => {
    const code = line.replace(/\/\*.*?\*\//g, '').replace(/^\s*(\/\/|\*|\/\*).*$/, '').replace(/\s\/\/\s.*$/, '')
    return [...code.matchAll(/§\d+[a-z]?(?![\w-])/g)].map((m) => `${file}:${i + 1}: „${m[0]}“ ohne Leerzeichen`)
  })
const sharedSources = import.meta.glob<string>(['../../shared/**/*.ts', '!../../shared/**/*.test.ts'], {
  query: '?raw',
  import: 'default',
  eager: true,
})
test('S29: freistehende Paragrafen mit Leerzeichen', () => {
  expect(paragraphSpacingProblems('probe', "text: 'Frist nach §556 BGB'")).toHaveLength(1)
  expect(paragraphSpacingProblems('probe', '<th>§35a €</th>')).toHaveLength(1)
  expect(paragraphSpacingProblems('probe', "label: '§35a-Lohn', text: 'nach § 556 BGB'")).toEqual([])
  expect(paragraphSpacingProblems('probe', '  // nach §556 BGB')).toEqual([])
  // JSX- und Blockkommentare mitten in der Zeile zählen ebenso nicht (Durchsicht des Zweigs, Befund 4)
  expect(paragraphSpacingProblems('probe', '<td>{/* Frist nach §556 BGB */}{x}</td>')).toEqual([])
  expect(paragraphSpacingProblems('probe', 'const a = 1 /* §35a */ + b')).toEqual([])
  const all = { ...twSources, ...sharedSources }
  expect(Object.keys(all).length).toBeGreaterThan(100)
  expect(Object.entries(all).flatMap(([f, s]) => paragraphSpacingProblems(f, s))).toEqual([])
})

// S30 (#346 Schritt 12, aus den Durchsichten): „Kalenderjahr“ auf Mietkonto und Steuer stand in der kleinen, grauen
// Beschriftung der Seitenleiste neben fetten Feldbeschriftungen. Auf einer Seite trägt der Umschalter die Beschriftung
// eines Felds: `switcher-field` setzt die Variablen, aus denen `switcher` seine Beschriftung liest.
test('S30: der Umschalter auf einer Seite ist beschriftet wie ein Feld', () => {
  expect(twSources['./components/PeriodSelect.tsx']).toMatch(/<Switcher label="Kalenderjahr"[^>]*className=\{`switcher-field/)
  expect(twCss).toMatch(/@utility switcher-field \{[^}]*--switcher-label-weight: var\(--weight-strong\)/)
  expect(twCss).toMatch(/font-weight: var\(--switcher-label-weight, var\(--weight-medium\)\)/)
})

// S31 (#346 Schritt 12, aus den Durchsichten): Eine Karte mit Überschrift ist der Baustein `Card` (einheitlicher Kopf,
// höchstens eine Aktion rechts). Vorher setzten rund 20 Karten außerhalb der Seite Heizkosten ihren Kopf selbst. Erkannt
// wird die Klasse `card` auch als Ausdruck, ein JSX-Kommentar davor und ein eigener Kopf als `div` um die Überschrift
// (Durchsicht: so blieben Cockpit, Mietkonto und Posteingang unbemerkt). Ausnahmen mit Grund in CARD_EXCEPTIONS.
const CARD_CLASS = String.raw`(?:"card(?: [\w-]+)*"|\{\s*(?:\`card[^\`]*\`|[^{}]*\?\s*'card[^']*'[^{}]*)\})`
const manualCardHeads = (src: string): string[] => [...src.matchAll(new RegExp(String.raw`<(?:div|section)\s+className=${CARD_CLASS}(?:\s+[a-zA-Z-]+=(?:"[^"]*"|\{(?:[^{}]|\{(?:[^{}]|\{[^{}]*\})*\})*\}))*\s*>(?:\s|\{\/\*[\s\S]*?\*\/\})*(?:<div className="[^"]*">\s*)?<h[23][\s>]`, 'g'))].map((m) => m[0])
const CARD_EXCEPTIONS = new Map<string, string>([
])
test('S31: Karten mit Überschrift nur über den Baustein Card', () => {
  expect(manualCardHeads('<div className="card no-print">\n  <h2>Titel</h2>')).toHaveLength(1)
  expect(manualCardHeads('<section className="card"><h3 className="x">T</h3>')).toHaveLength(1)
  expect(manualCardHeads('<div className="card">\n  {/* Kommentar */}\n  <h2>T</h2>')).toHaveLength(1)
  expect(manualCardHeads("<div className={on ? 'card focus-target' : 'card'} key={id}>\n<div className=\"row baseline\">\n<h2 className=\"grow\">T</h2>")).toHaveLength(1)
  expect(manualCardHeads('<div\n className={`card inbox${over ? \' x\' : \'\'}`}\n onDrop={(e) => { e.preventDefault() }}\n>\n<div className="head">\n<h2>T</h2>')).toHaveLength(1)
  expect(manualCardHeads('<Card title="Titel">')).toEqual([])
  expect(manualCardHeads('<div className="card">\n  <label className="field">')).toEqual([])
  const found = files.filter((f) => f !== './components/Card.tsx').map((f) => [f, manualCardHeads(sources[f] ?? '').length] as const).filter(([, n]) => n > 0)
  expect(found.filter(([f]) => !CARD_EXCEPTIONS.has(f)).map(([f, n]) => `${f}: ${n}`)).toEqual([])
})

// S32 (Durchsicht von #488, S1): Ein Eingabefeld zeigt seinen Fokus über `box-shadow` (input:focus in index.css, Schicht
// legacy). Ein Schatten als Utility (`shadow-2`) steht darüber und nahm dem Suchfeld der Hilfe den Fokusring. Ein Feld
// mit eigenem Schatten braucht deshalb ein Gegenstück für den Fokus (`focus:shadow-…`).
const fieldShadows = (src: string): string[] => [...src.matchAll(/<(?:input|select|textarea)\b[^<]*?className="([^"]*)"/g)]
  .filter((m) => /(?<![\w:-])shadow-/.test(m[1] ?? '') && !/(?<![\w-])focus:shadow-/.test(m[1] ?? ''))
  .map((m) => m[0].slice(0, 120))
test('S32: ein Feld mit eigenem Schatten behält seinen Fokusring', () => {
  expect(fieldShadows('<input value={q} onChange={(e) => set(e)} className="w-full shadow-2" />')).toHaveLength(1)
  expect(fieldShadows('<input className="w-full shadow-2 focus:shadow-pop" />')).toEqual([])
  expect(fieldShadows('<div className="shadow-2"><input className="w-full" /></div>')).toEqual([])
  expect(files.flatMap((f) => fieldShadows(sources[f] ?? '').map((m) => `${f}: ${m}`))).toEqual([])
})

// S33 (Aufklappen einheitlich): Alles, was etwas aufklappt, trägt denselben Pfeil davor, ▸ zu und ▾ offen, gedämpft und
// im Druck weg. Bei <details> zeichnet ihn die Regel für jedes <summary> (der Marker des Browsers ist aus), bei einem Knopf
// dieselbe Regel über `.disclosure`; den Knopf baut nur DisclosureButton, der auch den Text wechselt („Mehr dazu“ →
// „Weniger“). Ein umbrechender Titel steht mit hängendem Einzug neben dem Pfeil (Durchsicht S1).
// Wer `aria-expanded` selbst setzt, mit Grund und Zahl der Stellen; die Liste wird nur kürzer.
const DISCLOSURE_OWNERS = new Map<string, { count: number, why: string }>([
  ['./components/DisclosureButton.tsx', { count: 1, why: 'der Baustein selbst' }],
  ['./components/popover.tsx', { count: 2, why: 'Popover (Begriffe, Menüs) öffnen eine Ebene über der Seite und klappen nichts in ihr auf' }],
  ['./components/MobileNav.tsx', { count: 3, why: 'Menüblatt am Handy, ein <dialog> und kein Aufklapper' }],
  ['./pages/Hilfe.tsx', { count: 1, why: 'Suchfeld als combobox (#488): aria-expanded sagt, ob die Trefferliste offen ist' }],
  ['./components/SearchDialog.tsx', { count: 1, why: 'Feld der globalen Suche als combobox (#1060): aria-expanded sagt, ob die Trefferliste offen ist' }],
  ['./components/ArchiveTree.tsx', { count: 1, why: 'Baum der Unterlagen (#802) nach dem W3C-Muster treeview: aria-expanded gehört an den treeitem; den Pfeil zeichnet .disclosure' }],
])
// Ohne Kommentare: Dort darf vom Pfeil die Rede sein.
const withoutJsxComments = (src: string) => src.replace(/\{\/\*[\s\S]*?\*\/\}/g, '').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/\s\/\/ .*$/gm, '')
const cssNoComments = css.replace(/\/\*[\s\S]*?\*\//g, '')
test('S33: ein Pfeil für alles, was aufklappt; Knöpfe mit aria-expanded nur über DisclosureButton', () => {
  expect(css).toMatch(/details > summary \{[^}]*list-style: none/)
  expect(css).toMatch(/details > summary::-webkit-details-marker \{ display: none; \}/)
  expect(css).toMatch(/:is\(details > summary, \.disclosure\)::before \{ content: '▸'; content: '▸' \/ '';[^}]*color: var\(--muted\)/)
  expect(css).toMatch(/:is\(details\[open\] > summary, \.disclosure\[aria-expanded='true'\]\)::before \{ content: '▾'; content: '▾' \/ ''; \}/)
  expect(css).toMatch(/@media print \{[^@]*:is\(details > summary, \.disclosure\)::before \{ display: none; \}/)
  // Kein zweiter Pfeil und kein Marker des Browsers an einer Sonderregel
  expect(cssNoComments).not.toMatch(/list-style-position/)
  expect(cssNoComments).not.toMatch(/summary::(?:after|marker)/)
  expect([...cssNoComments.matchAll(/content: '▸'/g)]).toHaveLength(2)
  expect([...cssNoComments.matchAll(/content: '▾'/g)]).toHaveLength(2)
  expect([...cssNoComments.matchAll(/summary::before \{ content:/g)]).toHaveLength(0)
  expect([...cssNoComments.matchAll(/\.disclosure[^{,)]*::before \{[^}]*content/g)]).toHaveLength(0)
  expect(sources['./components/DisclosureButton.tsx']).toMatch(/aria-expanded=\{open\}/)
  const owners = files.map((f) => [f, [...withoutJsxComments(sources[f] ?? '').matchAll(/aria-expanded/g)].length] as const).filter(([, n]) => n > 0)
  expect(owners.filter(([f, n]) => DISCLOSURE_OWNERS.get(f)?.count !== n).map(([f, n]) => `${f}: ${n}`)).toEqual([])
  for (const [f] of DISCLOSURE_OWNERS) expect(owners.some(([o]) => o === f), `${f} setzt kein aria-expanded mehr; aus der Liste nehmen`).toBe(true)
  // Ein Knopf, dessen Text an einem Zustand hängt, klappt etwas auf (Durchsicht M1: „Ablesungen (N)“/„Schließen“)
  const stateful = /<button[^>]*>\s*\{\w+ \? ['`]/g
  expect('<button className="btn" onClick={onToggle}>{open ? \'Schließen\' : `Ablesungen (${n})`}</button>').toMatch(stateful)
  expect(offenders(stateful)).toEqual([])
  // Der Pfeil steht nur im CSS, nicht im Text (◀ in Co2Block markiert eine Tabellenzeile und ist kein Aufklapper)
  const arrows = files.flatMap((f) => [...withoutJsxComments(sources[f] ?? '').matchAll(/[▸▾▴▶▼►]/g)].map((m) => `${f}: ${m[0]}`))
  expect(arrows).toEqual([])
})

// Durchsicht M2 und S1: Der Pfeil steht neben der ersten Zeile, auch wenn der Text umbricht. Ein `display: inline` am
// Knopf „Rechenweg“ ließ den Pfeil über dem Text stehen; ein Titel im <summary> umbricht mit hängendem Einzug.
test('S33: der Pfeil steht neben der ersten Zeile, umbrechende Titel mit hängendem Einzug', () => {
  expect(cssNoComments).not.toMatch(/\.calc-toggle[^{]*\{[^}]*display: inline;/)
  expect(cssNoComments).toMatch(/button\.btn\.calc-toggle[^{]*\{[^}]*display: inline-flex; align-items: baseline;/)
  expect(cssNoComments).toMatch(/details > summary \{[^}]*position: relative;[^}]*padding-inline-start: calc\(0\.9em \+ var\(--space-1\)\)/)
  expect(cssNoComments).toMatch(/:is\(details > summary, \.disclosure\)::before \{[^}]*position: absolute; inset-inline-start: 0;[^}]*width: 0\.9em/)
  expect(cssNoComments).toMatch(/:is\(\.receipt-group > summary, \.disclosure\)::before \{ position: static; margin-right: 0; \}/)
  expect(cssNoComments).toMatch(/\.receipt-group > summary \{[^}]*padding-inline-start: 0/)
  expect(cssNoComments).not.toMatch(/summary[^{]*\{[^}]*text-indent/)
})

// S34 (Durchsicht von #488 PR 2, M1): Was unten am Fenster angeheftet ist, verdeckt, was darunter liegt. Ein fokussierter
// Knopf darf dort nicht verschwinden (WCAG 2.4.11). Jede Utility in tw.css mit `position: sticky` und `bottom` hält deshalb ihre Höhe in `scroll-padding-bottom` frei: eine Regel `html:has(.name)`, die `--thread-h`
// (bzw. die gemeldete Höhe) einrechnet, und der Baustein meldet die Höhe. Die untere Leiste am Handy hält das in
// index.css (`--bar-h`) frei; Popover mit `fixed` (Blatt am Handy) liegen im Top-Layer über allem und zählen nicht.
test('S34: was unten angeheftet ist, hält seine Höhe im scroll-padding frei', () => {
  const pinned = [...twCss.matchAll(/@utility ([\w-]+) \{([\s\S]*?)\n\}/g)]
    .filter((m) => /position:\s*sticky/.test(m[2] ?? '') && /(?:^|\n)\s*bottom:/.test(m[2] ?? ''))
    .map((m) => m[1] ?? '')
  expect(pinned).toContain('guide-thread-sticky')
  for (const name of pinned) {
    const rule = new RegExp(`html:has\\(\\.${name}\\)\\s*\\{[^}]*scroll-padding-bottom:[^;}]*var\\(--thread-h`)
    expect(twCss, `${name}: keine Regel html:has(.${name}) mit scroll-padding-bottom`).toMatch(rule)
  }
  expect(sources['./components/GuideThread.tsx'] ?? '').toMatch(/ResizeObserver[\s\S]*--thread-h/)
})

// S35 (#991): Reiter gibt es nur über den Baustein components/Tabs.tsx (Tastatur, wandernder tabIndex, gemerkte Wahl,
// Sprung `seite:reiter`). Eine eigene Reiterleiste liefe auseinander, wie es vor dem Baustein die der Wartung tat.
const tablist = /role=["{']*tablist/
test('S35: Reiter nur über den Baustein', () => {
  // Probe des Prüfers: Er findet die Leiste im Baustein selbst
  expect(tablist.test(sources['./components/Tabs.tsx'] ?? '')).toBe(true)
  expect(tablist.test('<div role="tablist">')).toBe(true)
  expect(tablist.test("role={'tablist'}")).toBe(true)
  expect(files.filter((file) => file !== './components/Tabs.tsx' && tablist.test(sources[file] ?? ''))).toEqual([])
})

// S36 (#991): Jedes Ziel ist gültig, das in einer Anleitung, einer früheren Kennung oder einem Reiter steht; splitTarget
// würfe sonst erst beim Klick.
test('S36: Jedes Ziel ist gültig', () => {
  const steps = Object.entries(GUIDES).flatMap(([gid, g]) => g.steps.map((s, i) => ({ id: `${gid}#${i}`, s })))
  expect(steps.some(({ s }) => s.view !== undefined)).toBe(true)
  for (const { id, s } of steps) expect(() => guideStepTarget(s), id).not.toThrow()
  for (const [from, to] of Object.entries(RENAMED)) {
    expect(() => splitTarget(to), from).not.toThrow()
    expect(() => splitTarget(from), from).not.toThrow()
  }
  // Jeder Reiter in PAGE_VIEWS ist ein Reiter der Seite; sonst nähme splitTarget ihn an und die Seite überginge ihn still.
  expect(Object.keys(PAGE_VIEWS.wartung)).toEqual([...MAINTENANCE_TABS])
  for (const [page, views] of Object.entries(PAGE_VIEWS)) {
    for (const view of Object.keys(views)) expect(splitTarget(`${page}:${view}`)).toEqual({ tab: page, view })
  }
})

// Das Lexikon der Hilfe (#488, Teil 3): schmal steht Liste oder Begriff (`data-pane`), breit beide nebeneinander.
test('Lexikon: schmal blendet tw.css Liste oder Begriff aus, breit zwei Spalten ohne „← Zur Liste“', () => {
  const css = twCss
  const block = css.slice(css.indexOf('@utility lexicon-layout'), css.indexOf('@utility', css.indexOf('@utility lexicon-layout') + 1))
  expect(block).toMatch(/@container \(min-width: 44rem\)/)
  expect(block).toMatch(/grid-template-columns/)
  expect(block).toMatch(/\.lexicon-back \{\s*display: none/)
  expect(block).toMatch(/\[data-pane="term"\][^{]*lexicon-list[^{]*\{\s*display: none/)
  expect(block).toMatch(/\[data-pane="list"\][^{]*lexicon-term[^{]*\{\s*display: none/)
})

// Durchsicht von #488 Teil 3, M1: Schmal (am Handy) steht die Liste im Fluss der Seite. Eine Höhenbegrenzung außerhalb
// der breiten Container-Regel ließ die Einträge aus ihrer Karte laufen, der letzte lag unter der unteren Leiste.
// Jede Höhenbegrenzung und jedes eigene Rollen der Liste steht deshalb in `@container (min-width: 44rem)`.
const declarationsWithContext = (block: string): { prop: string; context: string[] }[] => {
  const out: { prop: string; context: string[] }[] = []
  const stack: string[] = []
  let buf = ''
  for (const ch of block.replace(/\/\*[\s\S]*?\*\//g, '')) {
    if (ch === '{') { stack.push(buf.trim()); buf = '' }
    else if (ch === '}') { stack.pop(); buf = '' }
    else if (ch === ';') {
      const prop = buf.trim().split(':')[0]?.trim() ?? ''
      if (prop) out.push({ prop, context: [...stack] })
      buf = ''
    } else buf += ch
  }
  return out
}
// Integrationsdurchsicht von #488: „Emissionsberichterstattungsverordnung (EBeV 2030)“ wurde breit abgeschnitten, die
// Liste rollte waagerecht. Lange Wörter brechen deshalb um (mit Silbentrennung, `lang="de"` ist gesetzt).
test('Lexikon: lange Begriffe in der Liste brechen um statt abgeschnitten zu werden', () => {
  const start = twCss.indexOf('@utility lexicon-list')
  const block = twCss.slice(start, twCss.indexOf('@utility', start + 1))
  const button = block.slice(block.indexOf('& button {'), block.indexOf('}', block.indexOf('& button {')))
  expect(button).toMatch(/overflow-wrap: anywhere/)
  expect(button).toMatch(/hyphens: auto/)
})

test('Lexikon: die Liste begrenzt ihre Höhe und rollt nur in der breiten Ansicht', () => {
  // Probe des Prüfers
  const probe = declarationsWithContext('@utility x { a: 1; @container (min-width: 44rem) { max-height: 2px; @media screen { max-height: 3px; } } @media screen { max-height: 4px; } }')
  expect(probe.filter((d) => d.prop === 'max-height').map((d) => d.context.some((c) => c === '@container (min-width: 44rem)'))).toEqual([true, true, false])
  const start = twCss.indexOf('@utility lexicon-list')
  expect(start).toBeGreaterThan(0)
  const block = twCss.slice(start, twCss.indexOf('@utility', start + 1))
  const limited = declarationsWithContext(block).filter((d) => /^(max-height|height|overflow(-y)?|position|top)$/.test(d.prop))
  expect(limited.length).toBeGreaterThan(0)
  expect(limited.filter((d) => !d.context.includes('@container (min-width: 44rem)')).map((d) => `${d.prop} in ${d.context.join(' > ')}`)).toEqual([])
})

// #774 Durchsicht: Solange die Anmeldung die Seite verdeckt (`access-covered` an html), druckt Strg+P nur einen Satz
test('verdeckt: Druck nur ein Satz', () => {
  expect(twCss).toMatch(/@media print\s*\{[^}]*html\.access-covered body > \*[^}]*display: none !important/)
  expect(twCss).toMatch(/html\.access-covered body::before\s*\{[^}]*content: "Mietfuchs ist abgemeldet/)
})

// #791: Mitteilungen standen unten links über „Hilfe & Begriffe“ und „Design“ der Seitenleiste. Am Rechner beginnen sie
// rechts neben ihr (dieselbe Breite `--sidebar-w`); nachgemessen in Chromium: links bei 250 px statt 20 px.
test('Mitteilungen stehen am Rechner neben der Seitenleiste, nicht darüber', () => {
  const rule = (selector: string) => css.slice(css.indexOf(`\n${selector} {`), css.indexOf('}', css.indexOf(`\n${selector} {`)))
  expect(rule('.sidebar')).toMatch(/width: var\(--sidebar-w\)/)
  expect(rule('.toast-wrap')).toMatch(/left: calc\(var\(--sidebar-w\) \+ var\(--space-5\)\)/)
})

// #791: Die Sammelmeldung im Fuß eines Seitenfensters belegte am Handy bis zu 40 % der Höhe. Dort höchstens ein Viertel
// (nachgemessen in Chromium, „Mietverhältnis anlegen“ ohne Angaben bei 375 × 667: 167 statt 225 px).
test('die Sammelmeldung im Seitenfenster belegt am Handy höchstens ein Viertel der Höhe', () => {
  const cap = twCss.slice(twCss.indexOf('@utility summary-cap {'), twCss.indexOf('\n}', twCss.indexOf('@utility summary-cap {')))
  expect(cap).toMatch(/max-height: 40dvh;/)
  expect(cap).toMatch(/@media screen and \(max-width: 899px\) \{\s*max-height: 25dvh;/)
})

// Browserprüfung 0.22: „Steckbrief: …“ auf dem Reiter Geräte stand ohne Klasse da und erschien als ungestylter Knopf des
// Browsers. Jeder Aufklapper trägt deshalb Knopfklassen (`btn …`), wie „Mehr“ der Abrechnung.
test('jeder DisclosureButton trägt Knopfklassen', () => {
  const bad = files.flatMap((file) => [...(sources[file] ?? '').matchAll(/<DisclosureButton\b[\s\S]*?\/>/g)]
    .filter((m) => !/className=["{][^"}]*\bbtn\b/.test(m[0]))
    .map((m) => `${file}: ${m[0].slice(0, 120)}`))
  expect(bad).toEqual([])
})

// Browserprüfung 0.22: „Texte des Schreibens“ stand im Fenster der Mieterhöhung in normalem Gewicht, die Felder daneben
// fett. Die Überschriften der Gruppen im Fenster tragen deshalb `field-legend` (oder sind nur für Vorleseprogramme).
// Sichtprüfung vor 0.26.0: ebenso die Kleinreparatur an der Kostenposition und die Karten „Gleiche Raten vorschlagen“ und
// „Raten“ der Ratenvereinbarung (Legende normal und größer, die Felder darunter fett und kleiner).
test('Legenden in Mieterhöhung, Kleinreparatur und Ratenvereinbarung sind wie Feldbeschriftungen ausgezeichnet', () => {
  const bare = ['./components/RentIncreaseDrawer.tsx', './components/SmallRepairField.tsx', './components/InstallmentDrawer.tsx'].flatMap((file) => {
    const src = sources[file] ?? expect.fail(`${file} fehlt`)
    return [...src.matchAll(/<legend(?![^>]*className="(?:field-legend|sr-only)")[^>]*>/g)].map((m) => `${file}: ${m[0]}`)
  })
  expect(bare).toEqual([])
})

// Sichtprüfung vor 0.26.0: `LoadGate` legt seinen Inhalt in ein bloßes `div`, das nicht zum senkrechten Rhythmus (S1)
// gehört; im Fenster der Ratenvereinbarung klebten Absätze und Feldgruppen deshalb aneinander. Stehen in einem
// Seitenfenster mehrere Blöcke im `LoadGate`, stapelt sie ein `div.stack`. Ausnahmen mit Grund.
const LOADGATE_IN_DRAWER_UNSTACKED: Record<string, string> = {
  './components/OccupancyDrawer.tsx': 'je Objekt ein Abschnitt mit eigenem Abstand (`mb-4`)',
  './components/TenancyFileDrawer.tsx': 'genau ein Block: der Leerzustand oder die Liste',
}
// Der Anfang eines `<LoadGate …>` bis zum schließenden `>` außerhalb von `{…}` (ein Prop mit Pfeilfunktion enthält
// selbst ein `>`), und was danach als Erstes kommt: ein Tag oder `{`. Geklammerte Zeichenketten zählen nicht mit.
function loadGateFirstChildren(src: string): string[] {
  const out: string[] = []
  for (const start of src.matchAll(/<LoadGate\b/g)) {
    let depth = 0
    let quote = ''
    let i = start.index + start[0].length
    for (; i < src.length; i++) {
      const c = src[i] ?? ''
      if (quote) { if (c === quote) quote = ''; continue }
      if (c === '"' || (depth > 0 && (c === "'" || c === '`'))) quote = c
      else if (c === '{') depth++
      else if (c === '}') depth--
      else if (c === '>' && depth === 0) break
    }
    out.push(/^\s*(<[^>]*>|\{)/.exec(src.slice(i + 1))?.[1] ?? '')
  }
  return out
}
const unstackedLoadGates = (src: string) => loadGateFirstChildren(src).filter((first) => first !== '<div className="stack">')
test('Seitenfenster: der Wächter für LoadGate liest auch Props mit Pfeilfunktion', () => {
  expect(unstackedLoadGates('<LoadGate render={(x) => x > 1}>\n<p>a</p><p>b</p></LoadGate>')).toEqual(['<p>'])
  expect(unstackedLoadGates('<LoadGate render={(x) => <b>{x}</b>} q={`a>b`}>\n<div className="stack"><p>a</p></div></LoadGate>')).toEqual([])
  expect(unstackedLoadGates('<LoadGate>{rows}</LoadGate>')).toEqual(['{'])
})
test('Seitenfenster: mehrere Blöcke im LoadGate stehen in einem div.stack', () => {
  const bad = files.filter((file) => /<Drawer\b/.test(sources[file] ?? '') && !(file in LOADGATE_IN_DRAWER_UNSTACKED))
    .flatMap((file) => [...(sources[file] ?? '').matchAll(/<Drawer\b[\s\S]*?<\/Drawer>/g)]
      .flatMap((drawer) => unstackedLoadGates(drawer[0]))
      .map((first) => `${file}: ${first}`))
  expect(bad).toEqual([])
  // Die Ausnahmen gibt es noch
  for (const file of Object.keys(LOADGATE_IN_DRAWER_UNSTACKED)) expect(sources[file] ?? '').toMatch(/<Drawer\b[\s\S]*<LoadGate\b/)
})

// Sichtprüfung vor 0.26.0: Gruppen-Legenden standen je Seite anders (nackt, `font-strong`, `field-group-label`). Jede
// `<legend` im Client trägt `field-legend` oder nur für Vorleseprogramme (`sr-only`); Ausnahmen mit Grund.
const LEGEND_EXCEPTIONS: Record<string, { match: RegExp; reason: string }> = {
  './components/AiSettings.tsx': { match: /<legend>\{SLOT_LABELS/, reason: '`.ai-slot > legend` in index.css setzt dieselbe Schrift wie `field-legend`' },
  './components/ServiceImportReview.tsx': { match: /<legend>\s*<label className="checkline">/, reason: 'der Schalter „übernehmen“ sitzt in der Legende; sie ist Beschriftung des Kostenblocks, keine Gruppenüberschrift' },
  './pages/Stammdaten.tsx': { match: /<legend className="field-group-label">/, reason: 'erste Überschrift in einem `.field-group`, gleich den `div.field-group-label` der Staffeln daneben (klein, gedämpft)' },
  './components/UstNachtragen.tsx': { match: /<legend className="field-group-label">/, reason: 'Überschrift je Position in einem `.field-group`, gleich den `div.field-group-label` sonst (klein, gedämpft)' },
}
const LEGEND_OK = /^<legend className="(?:field-legend|sr-only)">/
const bareLegends = (file: string, src: string) => [...src.matchAll(/<legend\b[^>]*>(?:\s*<label className="checkline">)?/g)]
  .filter((m) => !LEGEND_OK.test(m[0]))
  .filter((m) => !LEGEND_EXCEPTIONS[file]?.match.test(src.slice(m.index, m.index + 200)))
  .map((m) => `${file}: ${m[0]}`)
test('jede Legende im Client ist field-legend, sr-only oder eine begründete Ausnahme', () => {
  expect(files.flatMap((file) => bareLegends(file, sources[file] ?? ''))).toEqual([])
  // Die Ausnahmen gibt es noch, und ihr Grund steht da
  for (const [file, { match, reason }] of Object.entries(LEGEND_EXCEPTIONS)) {
    expect(reason).not.toBe('')
    expect(sources[file] ?? '').toMatch(match)
  }
})

// Browserprüfung 0.22: Der Hinweis zum abgeschlossenen Stand hing im Mietkonto nur 10 px über den Kennzahlen (Rand eines
// Hinweises), sonst stehen Blöcke 24 px auseinander. Die Hülle trägt den Abstand der Kennzahlen (`mb-6`).
test('Hinweise zum abgeschlossenen Stand halten den Abstand der Blöcke', () => {
  const wrappers = files.flatMap((file) => [...(sources[file] ?? '').matchAll(/<div className="([^"]*)"><ClosedStandNotesOfYear\b/g)].map((m) => `${file}: ${m[1]}`))
  expect(wrappers.length).toBeGreaterThan(0)
  expect(wrappers.filter((w) => !/\bmb-6\b/.test(w))).toEqual([])
})

// S37 (#991, Konzept Abschnitt 4 und 5, „Einleitung“): Der Satz direkt unter der Überschrift einer Karte ist eine Zeile,
// höchstens INTRO_MAX Zeichen Text (gemessen ohne Ausdrücke in `{…}` und ohne den Inhalt eines ⓘ). Was darüber hinaus
// erklärt, steht hinter ⓘ (InfoTip), aufklappbar oder im Fenster, das der Knopf öffnet; Aufforderung und Folge bleiben offen.
const INTRO_MAX = 140
// Ausdrücke in Klammern bis zur dritten Ebene (`aside={<b onClick={() => { go() }}>}`); `=>` vor allem anderen, sonst
// endete der Tag am `>` des Pfeils (Durchsicht Schritt 7, M1).
const BRACED = String.raw`\{(?:[^{}]|\{(?:[^{}]|\{[^{}]*\})*\})*\}`
const TAG_BODY = String.raw`(?:=>|${BRACED}|[^<>{}])*?`
const INTRO = new RegExp(String.raw`<Card\b${TAG_BODY}>\s*(?:\{\/\*[\s\S]*?\*\/\}\s*)?(?:<ErrorSummary\b${TAG_BODY}\/>\s*)?<p className="[^"]*\bmuted\b[^"]*"[^>]*>([\s\S]*?)<\/p>`, 'g')
export function cardIntros(src: string): { length: number; text: string }[] {
  return [...src.matchAll(INTRO)].map((m) => {
    const text = (m[1] ?? '').replace(/<InfoTip\b[\s\S]*?<\/InfoTip>/g, '').replace(/\{[^{}]*\}/g, '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim()
    return { length: text.length, text }
  })
}
test('S37: die Einleitung einer Karte ist eine Zeile', () => {
  // Probe des Prüfers
  expect(cardIntros('<Card title="T">\n  <p className="muted">Kurz.</p>')).toEqual([{ length: 5, text: 'Kurz.' }])
  expect(cardIntros('<Card title="T" level={3}>\n<p className="muted no-print">Ein <Term id="x">Begriff</Term>{x} hier<InfoTip label="L">langer Text</InfoTip></p>'))
    .toEqual([{ length: 16, text: 'Ein Begriff hier' }])
  // Durchsicht Schritt 7, M2: Fehlerliste davor, verschachtelte Klammern in den Angaben, Ausdruck im Titel
  expect(cardIntros('<Card title="T">\n<ErrorSummary errors={errors} />\n<p className="muted">A</p>')).toHaveLength(1)
  expect(cardIntros('<Card title="T" aside={<button onClick={() => { go() }}>x</button>}>\n<p className="muted">B</p>')).toHaveLength(1)
  expect(cardIntros('<Card title={<>Titel {label}</>}>\n<p className="muted">C</p>')).toHaveLength(1)
  const long = files.flatMap((file) => cardIntros(sources[file] ?? '').filter((i) => i.length > INTRO_MAX).map((i) => `${file}: ${i.length} ${i.text.slice(0, 60)}`))
  expect(long).toEqual([])
})

// S38 (#991, Konzept Abschnitt 4, „title“): Ein `title` an einem Knopf, der gesperrt sein kann, erreicht weder Tastatur
// noch Touch; der Grund steht sichtbar daneben. Ein Knopf mit Symbol ohne Wort trägt seinen Namen als `aria-label`.
export function titledDisabled(src: string): string[] {
  return [...src.matchAll(new RegExp(String.raw`<button\b(${TAG_BODY})>`, 'g'))]
    .filter((m) => /\btitle=/.test(m[1] ?? '') && /\bdisabled\b/.test(m[1] ?? ''))
    .map((m) => (m[0] ?? '').replace(/\s+/g, ' ').slice(0, 120))
}
test('S38: kein title an einem Knopf, der gesperrt sein kann', () => {
  expect(titledDisabled('<button type="button" disabled={busy} title="Beenden">x</button>')).toHaveLength(1)
  expect(titledDisabled('<button type="button" onClick={() => go()} title="Beenden">x</button>')).toEqual([])
  // Durchsicht Schritt 7, M1: ein Pfeil vor `title` und `disabled`
  expect(titledDisabled('<button onClick={() => go()} disabled title="T">x</button>')).toHaveLength(1)
  expect(titledDisabled('<button onClick={() => { if (a) go() }} disabled={busy}\n  title="T">x</button>')).toHaveLength(1)
  expect(files.flatMap((file) => titledDisabled(sources[file] ?? '').map((b) => `${file}: ${b}`))).toEqual([])
})

// S39 (#991, Konzept Abschnitt 4: „Aufforderung, Betrag, Frist und Folge bleiben offen“; Vollständigkeitsdurchsicht):
// Folgen, die beim Kürzen hinter ⓘ gerutscht waren, stehen sichtbar. Je Datei ein Satzteil, der vorkommen muss und
// nicht im Inhalt eines `<InfoTip>` stehen darf. Die Liste wächst, wenn ein Satz dieser Art dazukommt.
const VISIBLE_CONSEQUENCES: Record<string, string[]> = {
  './components/HeatingCard.tsx': ['Messdienst', 'sonst freiwillig'],
  './components/CheapRentCard.tsx': ['Ohne Eintrag prüft Mietfuchs nichts'],
  './components/ServiceImportCard.tsx': ['höchstens die ersten vier Seiten'],
}
export function outsideInfoTips(src: string): string {
  return src.replace(/<InfoTip\b[\s\S]*?<\/InfoTip>/g, '')
}
test('S39: Folgen stehen sichtbar, nicht hinter ⓘ', () => {
  expect(outsideInfoTips('a <InfoTip label="x">b</InfoTip> c')).toBe('a  c')
  const missing = Object.entries(VISIBLE_CONSEQUENCES).flatMap(([file, phrases]) => {
    const src = sources[file]
    if (src === undefined) return [`${file}: Datei fehlt`]
    const shown = outsideInfoTips(src)
    return phrases.filter((p) => !shown.includes(p)).map((p) => `${file}: „${p}“`)
  })
  expect(missing).toEqual([])
})

// S40 (#991, Rückmeldung zu den Reitern): Die Reiterleiste rollt seitlich (`overflow-x-auto`). Ragt ein Reiter mit
// negativem Rand über ihre Unterkante (`-mb-px` für den Strich), rollt sie auch senkrecht, und der Browser zeichnet
// Pfeile daneben. Die Linie der Leiste ist deshalb ein Schatten nach innen, kein Rand, und kein Reiter hat einen negativen Rand.
test('S40: die Reiterleiste rollt nicht senkrecht', () => {
  const tabs = sources['./components/Tabs.tsx'] ?? expect.fail('Tabs.tsx fehlt')
  expect(tabs.match(/className="[^"]*"/g)?.filter((c) => /(^|\s|")-m[a-z]?-/.test(c)) ?? []).toEqual([])
  expect(tabs).not.toMatch(/tab-list[^"]*\bborder-b\b/)
})

// S41 (#991, Rückmeldung „mal ist hier der Anlegen-Knopf, mal dort, mal zweimal“): Die Aktion einer Seite oder eines
// Reiters steht immer oben rechts im Seitenkopf, auch im leeren Zustand. Ein Leerzustand wiederholt keinen Knopf seiner
// Seite; sein Knopf führt nur woandershin (der fehlende Schritt auf einer anderen Seite oder in einem anderen Reiter).
// Erkannt: eine Beschriftung des Leerzustands, die in derselben Datei auch ein Knopf ist, und „+ … anlegen“ (öffnet ein
// Fenster dieser Seite).
export function emptyStateDuplicates(src: string): string[] {
  const empties = [...src.matchAll(/<EmptyState\b([\s\S]*?)>/g)].map((m) => m[1] ?? '')
  const labels = empties.flatMap((body) => [...body.matchAll(/label: '([^']+)'/g)].map((m) => m[1] ?? ''))
  const outside = src.replace(/<EmptyState\b[\s\S]*?<\/EmptyState>/g, '')
  const buttons = new Set([...outside.matchAll(/>([^<>{}]+?)(?:<span className="sr-only">[^<]*<\/span>)?<\/button>/g)].map((m) => (m[1] ?? '').trim()))
  return labels.filter((l) => l.startsWith('+ ') || buttons.has(l))
}
test('S41: ein Leerzustand wiederholt keinen Knopf seiner Seite', () => {
  expect(emptyStateDuplicates(`<button className="btn">Einlesen</button><EmptyState action={{ label: 'Einlesen', onClick: f }}>x</EmptyState>`)).toEqual(['Einlesen'])
  expect(emptyStateDuplicates(`<EmptyState action={{ label: 'Wohnung anlegen', onClick: () => onNavigate('stammdaten') }}>x</EmptyState>`)).toEqual([])
  const found = Object.entries(sources).flatMap(([file, src]) => (file.includes('Muster') ? [] : emptyStateDuplicates(src).map((l) => `${file}: ${l}`)))
  expect(found).toEqual([])
})

// S42 (#991, Rückmeldung zu den Knöpfen): Ein Knopf im Kopf einer Karte (`aside`) gilt nur ihr und sieht überall gleich
// aus: klein und sekundär (`btn small secondary`, eine Gefahr `btn small ghost danger-ghost`). Der Primärknopf einer Seite
// steht oben rechts im Seitenkopf. Der Ausdruck in `aside={…}` wird mit gezählten Klammern gelesen.
export function asideBlocks(src: string): string[] {
  const out: string[] = []
  for (const m of src.matchAll(/\baside=\{/g)) {
    let depth = 0
    const from = (m.index ?? 0) + 'aside='.length
    for (let i = from; i < src.length; i++) {
      if (src[i] === '{') depth++
      else if (src[i] === '}' && --depth === 0) { out.push(src.slice(from, i + 1)); break }
    }
  }
  return out
}
export function offStyleAsideButtons(src: string): string[] {
  return asideBlocks(src).flatMap((block) => [...block.matchAll(/className="(btn\b[^"]*)"/g)].map((m) => m[1] ?? ''))
    .filter((c) => !/\bsmall\b/.test(c) || !(/\bsecondary\b/.test(c) || /\bdanger-ghost\b/.test(c)))
}
test('S42: Knöpfe im Kopf einer Karte sind klein und sekundär', () => {
  expect(offStyleAsideButtons(`aside={<button className="btn secondary">x</button>}`)).toEqual(['btn secondary'])
  expect(offStyleAsideButtons(`aside={(() => { if (a) { return <b className="btn small secondary" /> } })()}`)).toEqual([])
  const found = Object.entries(sources).flatMap(([file, src]) => (file.includes('Muster') ? [] : offStyleAsideButtons(src).map((c) => `${file}: ${c}`)))
  expect(found).toEqual([])
})

// S43 (#991, Rückmeldung zu den Knöpfen; Bedienprüfung: „Zähler: Primärknopf zuletzt, Kosten und Mietkonto zuerst“): Im
// Seitenkopf steht der Primärknopf zuerst, dann die sekundären, höchstens ein Primärknopf. Gelesen wird `actions={…}` im
// Tag `<PageHeader`; ein bedingter Zweig (`a ? x : y`) zählt wie geschrieben, deshalb nur Knöpfe mit `className="btn…"`.
export function headerOrderProblems(src: string): string[] {
  const out: string[] = []
  for (const m of src.matchAll(/<PageHeader\b/g)) {
    const at = src.indexOf('actions={', m.index ?? 0)
    const close = src.indexOf('/>', m.index ?? 0)
    if (at < 0 || (close >= 0 && close < at && !src.slice(m.index ?? 0, at).includes('actions'))) continue
    const block = asideBlocks(`aside=${src.slice(at + 'actions='.length)}`)[0] ?? ''
    const classes = [...block.matchAll(/className=\{?["'`](btn\b[^"'`]*)["'`]/g)].map((x) => x[1] ?? '')
    const primary = (c: string) => !/\b(secondary|ghost)\b/.test(c)
    const firstSecondary = classes.findIndex((c) => !primary(c))
    // Zwei Primärknöpfe schließen sich aus, wenn sie an einer Bedingung hängen (`?` oder je Reiter `tab === …`)
    if (classes.filter(primary).length > 1 && !block.includes('?') && !block.includes('tab === ')) out.push('mehr als ein Primärknopf')
    if (firstSecondary >= 0 && classes.slice(firstSecondary).some(primary) && !block.includes(' ? ')) out.push(`Primärknopf nach ${classes[firstSecondary]}`)
  }
  return out
}
test('S43: im Seitenkopf der Primärknopf zuerst', () => {
  expect(headerOrderProblems(`<PageHeader title="x" actions={<><button className="btn secondary">a</button><button className="btn">b</button></>} />`)).toEqual(['Primärknopf nach btn secondary'])
  expect(headerOrderProblems(`<PageHeader title="x" actions={<><button className="btn">b</button><button className="btn secondary">a</button></>} />`)).toEqual([])
  const found = Object.entries(sources).flatMap(([file, src]) => headerOrderProblems(src).map((p) => `${file}: ${p}`))
  expect(found).toEqual([])
})

// S44 (#991, Durchsicht der Einheitlichkeit): Ein kleiner Knopf steht in einer Zeile, einer Karte oder einer Leiste und
// ist nie der Primärknopf; der eine Primärknopf einer Ansicht steht im Seitenkopf oder im Fuß eines Fensters. Erkannt an
// einer festen Klasse `btn small` ohne `secondary`, `ghost` oder `danger`; Ausdrücke `className={…}` werden mitgelesen.
export function smallPrimaries(src: string): string[] {
  return [...src.matchAll(/(["'`])(btn small(?: [\w-]+)*)\1/g)].map((m) => m[2] ?? '')
    .filter((c) => !/\b(secondary|ghost|danger|danger-ghost|icon-btn)\b/.test(c))
}
test('S44: kein kleiner Primärknopf', () => {
  expect(smallPrimaries(`className="btn small"`)).toEqual(['btn small'])
  expect(smallPrimaries(`className="btn small secondary"`)).toEqual([])
  // Ausnahmen mit Grund: der Faden der Anleitung ist eine eigene Leiste, „Nächster Schritt“ ihr Hauptknopf (2, auch
  // „Zurück zur Anleitung“ am letzten Schritt); „Betrag speichern“ und „Speichern“ der Vorauszahlung speichern das Feld
  // daneben, wie „Speichern“ im Fuß einer Karte (je 1).
  const ALLOWED: Record<string, number> = { './components/GuideThread.tsx': 2, './components/ReceiptParts.tsx': 1, './pages/Abrechnung.tsx': 1 }
  const found = Object.entries(sources).flatMap(([file, src]) => (file.includes('Muster') ? [] : smallPrimaries(src).length > (ALLOWED[file] ?? 0) ? [`${file}: ${smallPrimaries(src).length}`] : []))
  expect(found).toEqual([])
})

// S45 (#991, Durchsicht der Einheitlichkeit: „Bearbeiten“ sah auf jeder Seite anders aus): Eine Zeile mit Daten trägt
// „✎ Bearbeiten“ und „Löschen …“ als Wort (`btn small secondary` bzw. `btn small ghost danger-ghost`), nie als bloßes
// Symbol; das Symbol allein (`icon-btn`) bleibt dem Entfernen einer Zeile im Formular („Zeile entfernen“, „Teilbetrag
// entfernen“, „Tätigkeit entfernen“).
export function iconRowActions(src: string): string[] {
  return [...src.matchAll(/<button\b[^>]*className="icon-btn[^"]*"[^>]*>/g)].map((m) => m[0])
    // Eine Zeile im Formular entfernen: der Name endet auf „entfernen“ („Zeile entfernen“, „Gerät 2 entfernen“)
    .filter((tag) => !/aria-label=(?:"[^"]*|\{`[^`]*) entfernen["`]/.test(tag))
    .map((tag) => /aria-label=(?:"([^"]*)"|\{`([^`]*)`\})/.exec(tag)?.slice(1).find(Boolean) ?? tag.slice(0, 60))
}
test('S45: Bearbeiten und Löschen in Zeilen als Wort', () => {
  expect(iconRowActions(`<button className="icon-btn" title="Bearbeiten" aria-label="Zähler bearbeiten" onClick={onEdit}>`)).toEqual(['Zähler bearbeiten'])
  expect(iconRowActions(`<button className="icon-btn danger" title="Zeile entfernen" aria-label="Zeile entfernen" onClick={x}>`)).toEqual([])
  const found = Object.entries(sources).flatMap(([file, src]) => (file.includes('Muster') ? [] : iconRowActions(src).map((l) => `${file}: ${l}`)))
  expect(found).toEqual([])
})

// S46 (#991, zweite Durchsicht der Einheitlichkeit): Ein Seitenfenster heißt wie der Knopf, der es öffnet: „+ Zähler
// anlegen“ öffnet „Zähler anlegen“, „✎ Bearbeiten“ öffnet „Zähler bearbeiten“; kein „Zähler anlegen“.
export function newTitles(src: string): string[] {
  return [...src.matchAll(/\btitle=(\{[^}\n]*\}|"[^"\n]*")/g)].map((m) => m[1] ?? '')
    .flatMap((t) => [...t.matchAll(/['"`]((?:Neue|Neuer|Neues) [^'"`]+)['"`]/g)].map((x) => x[1] ?? ''))
}
test('S46: Fenstertitel „X anlegen“ statt „Neue X“', () => {
  expect(newTitles(`<Drawer title={id ? 'Zähler bearbeiten' : 'Neuer Zähler'}>`)).toEqual(['Neuer Zähler'])
  expect(newTitles(`<Drawer title="Zähler anlegen">`)).toEqual([])
  const found = Object.entries(sources).flatMap(([file, src]) => (file.includes('Muster') ? [] : newTitles(src).map((t) => `${file}: ${t}`)))
  expect(found).toEqual([])
})

// S47 (#991, zweite Durchsicht): In Zeilen heißt es überall „✎ Bearbeiten“ und „Löschen …“; „Ändern“, „Entfernen …“ und
// „Bearbeiten“ ohne Stift sahen auf jeder Karte anders aus.
export function oldRowVerbs(src: string): string[] {
  // Auch mit dem Namen für Vorleser dahinter (dritte Durchsicht: „Entfernen …<span sr-only>“ rutschte durch)
  return [...src.matchAll(/<button\b(?:=>|[^>])*>\s*(Ändern|Entfernen(?: …)?|Bearbeiten)\s*(?:\{' '\}\s*)?(?:<span className="sr-only">[\s\S]*?<\/span>\s*)?<\/button>/g)].map((m) => m[1] ?? '')
}
test('S47: keine Zeilenknöpfe „Ändern“, „Entfernen“, „Bearbeiten“ ohne ✎', () => {
  expect(oldRowVerbs(`<button className="btn small ghost" onClick={x}>Ändern</button>`)).toEqual(['Ändern'])
  expect(oldRowVerbs(`<button className="btn small secondary" onClick={x}>✎ Bearbeiten</button>`)).toEqual([])
  expect(oldRowVerbs(`<button className="btn small ghost" onClick={x}>Entfernen …<span className="sr-only">{p.iban}</span></button>`)).toEqual(['Entfernen …'])
  const found = Object.entries(sources).flatMap(([file, src]) => (file.includes('Muster') ? [] : oldRowVerbs(src).map((t) => `${file}: ${t}`)))
  expect(found).toEqual([])
})

// S48 (#991, zweite Durchsicht): Ein fester Name für Vorleser („Mietverhältnis bearbeiten“) überdeckt die Beschriftung und
// sagt nicht, welche Zeile gemeint ist. Trägt „✎ Bearbeiten“ oder „Löschen …“ ein aria-label, nennt es den Datensatz.
// Fünfte Durchsicht: auch ein Template-Literal, das nur ein Wort einsetzt (`${noun} bearbeiten`), nennt keinen Datensatz;
// es muss etwas vom Datensatz einsetzen (Name, Titel, Datum), nicht nur ein Gattungswort.
export function namelessRowLabels(src: string): string[] {
  const fixed = [...src.matchAll(/<button\b(?:=>|[^>])*?aria-label="([^"]*)"(?:=>|[^>])*>\s*(✎ Bearbeiten|Löschen …)\s*</g)].map((m) => m[1] ?? '')
  const templated = [...src.matchAll(/<button\b(?:=>|[^>])*?aria-label=\{`([^`]*)`\}(?:=>|[^>])*>\s*(✎ Bearbeiten|Löschen …)\s*</g)]
    .map((m) => m[1] ?? '').filter((label) => { const parts = [...label.matchAll(/\$\{([^}]*)\}/g)].map((e) => e[1] ?? ''); return parts.length === 0 || parts.every((e) => /(noun|word|kind)\)?\s*$/i.test(e)) })
  return [...fixed, ...templated]
}
test('S48: aria-label an „✎ Bearbeiten“ und „Löschen …“ nennt den Datensatz', () => {
  expect(namelessRowLabels(`<button className="btn small secondary" aria-label="Zähler bearbeiten" onClick={x}>✎ Bearbeiten</button>`)).toEqual(['Zähler bearbeiten'])
  expect(namelessRowLabels(`<button className="btn small secondary" aria-label={\`Zähler „\${m.name}“ bearbeiten\`} onClick={x}>✎ Bearbeiten</button>`)).toEqual([])
  expect(namelessRowLabels(`<button className="btn small secondary" aria-label={\`\${unitWordAt(units, u, today).noun} bearbeiten\`} onClick={() => x()}>✎ Bearbeiten</button>`)).toEqual(['${unitWordAt(units, u, today).noun} bearbeiten'])
  const found = Object.entries(sources).flatMap(([file, src]) => (file.includes('Muster') ? [] : namelessRowLabels(src).map((t) => `${file}: ${t}`)))
  expect(found).toEqual([])
})

// S49 (#991, dritte Durchsicht): „✎ Bearbeiten“ und „Löschen …“ stehen meist in Zeilen; ohne Namen für Vorleser hört man
// zehnmal „Löschen“ und weiß nicht, welche Zeile. Ohne `sr-only` oder `aria-label` nur, wo das Umfeld den Datensatz nennt.
const NAMED_BY_CONTEXT: Record<string, string> = {
  './components/InboxBulk.tsx|Löschen …': 'Leiste „Aktionen für die ausgewählten Belege“, die Zahl der Auswahl steht davor',
  './components/CostBulk.tsx|Löschen …': 'Leiste „Aktionen für die ausgewählten Positionen“ (#1012), die Zahl der Auswahl steht davor',
  './components/NoteReader.tsx|✎ Bearbeiten': 'Fuß des Fensters, dessen Titel die Notiz nennt',
}
export function namelessRowButtons(src: string): string[] {
  return [...src.matchAll(/<button\b((?:=>|[^>])*)>\s*(✎ Bearbeiten|Löschen …)\s*<\/button>/g)]
    .filter((m) => !/aria-label=/.test(m[1] ?? '')).map((m) => m[2] ?? '')
}
test('S49: „✎ Bearbeiten“ und „Löschen …“ nennen den Datensatz für Vorleser', () => {
  expect(namelessRowButtons(`<button className="btn small ghost danger-ghost" onClick={x}>Löschen …</button>`)).toEqual(['Löschen …'])
  expect(namelessRowButtons(`<button className="btn small ghost danger-ghost" onClick={x}>Löschen …<span className="sr-only">: {d.title}</span></button>`)).toEqual([])
  const found = Object.entries(sources).flatMap(([file, src]) => (file.includes('Muster') ? [] : namelessRowButtons(src).map((t) => `${file}|${t}`)))
    .filter((k) => !(k in NAMED_BY_CONTEXT))
  expect(found).toEqual([])
  for (const k of Object.keys(NAMED_BY_CONTEXT)) expect(found.concat(Object.entries(sources).flatMap(([file, src]) => namelessRowButtons(src).map((t) => `${file}|${t}`)))).toContain(k)
})

// Achte Durchsicht der Einheitlichkeit (#991): Die Rückfrage spricht das Verb ihres Knopfs. Hinter „Löschen …“ fragt sie
// „… löschen?“ mit „Löschen“, nicht „… entfernen?“; „Entfernen“ bestätigt nur, wo ein Knopf „… entfernen …“ in derselben
// Datei steht, sonst mit Grund unten. Eine Rückfrage, die löscht, ist immer `danger` (roter Knopf, Startfokus „Abbrechen“).
const CONFIRM_REMOVE_EXCEPTIONS = new Map<string, string>([
  ['./components/HeatingCard.tsx|Heizanlage entfernen?', 'Folge von „Speichern“ beim Umstellen auf eigene Heizung je Wohnung (#720): Mietfuchs entfernt die Anlage selbst, der Vermieter löscht nichts'],
  ['./components/FuelCard.tsx|Leere Lieferung entfernen?', 'Folge von „Gutschrift zuordnen“: Die Lieferung wurde leer, die Frage räumt auf'],
])
const confirmCalls = (src: string): string[] => {
  const calls: string[] = []
  // Jedes Objekt, das mit `title:` beginnt, auch in `confirm(bedingung ? { … } : { … })`; eine Rückfrage ist es mit `confirmLabel`
  for (const m of src.matchAll(/\{\s*title:/g)) {
    let depth = 0
    const start = m.index ?? 0
    for (let i = start; i < src.length; i++) {
      if (src[i] === '{') depth++
      else if (src[i] === '}' && --depth === 0) { calls.push(src.slice(start, i + 1)); break }
    }
  }
  return calls.filter((c) => /confirmLabel:/.test(c))
}
test('Rückfragen sprechen das Verb ihres Knopfs; wer löscht, fragt als Gefahr (#991)', () => {
  const problems: string[] = []
  // Eine Ausnahme gilt genau einer Rückfrage: Ein zweiter, gleich betitelter Weg (Löschen statt Umstellen) fällt auf.
  const used = new Set<string>()
  for (const [file, src] of Object.entries(sources)) {
    for (const call of confirmCalls(src)) {
      const label = /confirmLabel:\s*'([^']+)'/.exec(call)?.[1]
      const title = /title:\s*['`]([^'`]+)['`]/.exec(call)?.[1] ?? '?'
      if (label === 'Löschen' && !/danger:\s*true/.test(call)) problems.push(`${file}: „${title}“ löscht ohne danger`)
      const key = `${file}|${title}`
      const excepted = CONFIRM_REMOVE_EXCEPTIONS.has(key) && !used.has(key)
      if (label === 'Entfernen' && excepted) used.add(key)
      else if (label === 'Entfernen' && !/entfernen …/.test(src)) problems.push(`${file}: „${title}“ bestätigt mit „Entfernen“, der Knopf heißt nicht „… entfernen …“`)
    }
  }
  expect(problems).toEqual([])
  for (const key of CONFIRM_REMOVE_EXCEPTIONS.keys()) {
    const [file, title] = key.split('|')
    expect(confirmCalls(sources[file ?? ''] ?? '').some((c) => c.includes(`'${title}'`)), `${key}: Ausnahme ohne Rückfrage; streichen`).toBe(true)
  }
})

// Zehnte Durchsicht (#991): Dieselbe Lage, eine Frage. Wer mit offenem Formular Seite, Objekt oder Zeitraum wechselt,
// liest „Ungespeicherte Änderungen verwerfen?“, rot, weil Eingaben verloren gehen.
test('Wechsel mit offenem Formular fragt überall gleich und als Gefahr (#991)', () => {
  const problems: string[] = []
  for (const [file, src] of Object.entries(sources)) {
    for (const call of confirmCalls(src)) {
      if (/title:\s*'[^']*verwerfen\?'/.test(call) && /Wechsel/.test(call)) {
        if (!call.includes("title: 'Ungespeicherte Änderungen verwerfen?'")) problems.push(`${file}: anderer Titel`)
        if (!/danger:\s*true/.test(call)) problems.push(`${file}: ohne danger`)
        // Elfte Durchsicht: Die Bestätigung nennt, wohin gewechselt wird, wie in der Seitenleiste
        if (/confirmLabel:\s*'Wechseln'/.test(call)) problems.push(`${file}: „Wechseln“ ohne Ziel`)
      }
    }
  }
  expect(problems).toEqual([])
})

// Zwölfte Durchsicht (#991): Ein Ein-Wort-Knopf einer Rückfrage spricht das Verb ihres Titels („Nach … verschieben?“ →
// „Verschieben“). Wiederholt der Knopf nur den Titel („Ordner löschen?“ → „Ordner löschen“), heißt er „Löschen“.
// „Speichern“ bestätigt jede Frage nach einer Änderung und ist ausgenommen; „Umstellen“ antwortet auf „Auf … stellen?“.
test('Ein-Wort-Knöpfe von Rückfragen sprechen das Verb ihres Titels (#991)', () => {
  const problems: string[] = []
  for (const [file, src] of Object.entries(sources)) {
    for (const call of confirmCalls(src)) {
      const title = /title:\s*'([^']*)'/.exec(call)?.[1]
      const label = /confirmLabel:\s*'([^']*)'/.exec(call)?.[1]
      if (!title || !label) continue
      if (/ löschen$/.test(label) && title === `${label}?`) problems.push(`${file}: „${label}“ wiederholt den Titel`)
      if (/^\S+$/.test(label) && label !== 'Speichern' && !title.toLowerCase().includes(label.replace(/^Um/, '').toLowerCase())) problems.push(`${file}: „${title}“ → „${label}“`)
    }
  }
  expect(problems).toEqual([])
})

// Vierzehnte Durchsicht (#991): Kein sichtbarer Text nennt die innere Bezeichnung „kein Anschluss: …“; das Formular fragt
// positiv („Anschlüsse“ mit Häkchen), die Liste sagt „ohne …anschluss“.
test('Kein Text nennt „kein Anschluss: …“ (#991)', () => {
  const found = Object.entries(sources).filter(([, src]) =>
    src.split('\n').some((l) => !/^\s*(\/\/|\*|\/\*|\{\/\*)/.test(l) && l.includes('„kein Anschluss:')))
  expect(found.map(([f]) => f)).toEqual([])
})

// #1051: Sortierbare Tabellen nur über den Baustein (TableTools.tsx: SortHeader mit Knopf und aria-sort, Werkzeugzeile).
// Eine Seite mit eigenem aria-sort oder eigenem Sortierknopf liefe an Tastatur, Handy und gemerkter Ansicht vorbei.
test('S50: Sortierung von Tabellen nur über den Baustein', () => {
  expect(offenders(/aria-sort/g).filter((o) => !o.startsWith('./components/TableTools.tsx'))).toEqual([])
  expect(offenders(/className="th-sort"/g).filter((o) => !o.startsWith('./components/TableTools.tsx'))).toEqual([])
})
