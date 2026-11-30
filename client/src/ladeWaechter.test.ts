// Wächter zu #758: Jede Seite, die Daten lädt, nutzt das eine Muster (useLoad.ts + components/LoadGate.tsx) und bekommt damit
// die vier Zustände: lädt, Daten, leer, Fehler mit „Erneut versuchen“. Der Wächter ist statisch und fängt deshalb nur das
// Gröbste; ladezustand.test.tsx prüft das Verhalten jeder Seite im Browser-ähnlichen Test.
//
// Was er fängt: eine Seite unter pages/, die mit `api<T>(…)` liest und kein `<LoadGate` hat; die Schale (App.tsx) ohne
// `useLoad(reload)`; die alten Muster („setError(String((e as Error).message))“, ein Ladefehler, der nur in einen
// freien Satz geht).
// Was er NICHT fängt: ob das Gate alles umschließt, was von den Daten abhängt (ein Leerzustand daneben, außerhalb); ob
// `what` den Vermieter richtig anspricht; Abrufe in Bausteinen unter components/ (etwa Karten mit eigenem Laden); Seiten, die
// nur mit `fetch` oder über einen eigenen Hook laden; ein Gate, das dort steht, aber nie einen Zustand bekommt.
import { expect, test } from 'vitest'

const sources = import.meta.glob<string>(['./pages/*.tsx', './App.tsx', './receiptStock.ts', './components/LoadGate.tsx', '!./**/*.test.tsx'], {
  query: '?raw',
  import: 'default',
  eager: true,
})
const read = (rel: string): string => sources[`./${rel}`] ?? ''
const pages = Object.keys(sources).filter((k) => k.startsWith('./pages/')).map((k) => k.slice('./pages/'.length)).sort()

// Seiten, die lesen, ohne das Muster zu nutzen, und warum. Die Liste wird nur kürzer.
const EXEMPT: Record<string, string> = {
  'Einstellungen.tsx': 'Die Einstellungen kommen aus dem gesicherten Bestand der Schale (App.tsx); gelesen wird nur noch, wo der Ordner der Daten und das Datum des letzten Backups stehen, und fehlt ein Abruf, entfällt die Angabe (Absicht, kein Leerzustand).',
  'Stammdaten.tsx': 'Wohnungen und Mietverhältnisse kommen aus dem gesicherten Bestand der Schale; die Nebenabrufe sind nur Hinweise und Fragen im Formular. Was an den Kautionsbuchungen oder den Heizanlagen hängt (Wohnung löschen, Mietverhältnis ändern, Mieterwechsel), speichert nichts, solange deren Laden scheiterte (stockReady, Stammdaten.test.tsx).',
  'Umzug.tsx': 'Ein eigener Ablauf mit Suche („Mietfuchs sucht …“), Fehlersatz und „Erneut suchen“, keine Seite der Navigation.',
}

test('der Wächter sieht die Seiten', () => {
  expect(pages.length).toBeGreaterThan(15)
  expect(read('App.tsx')).not.toBe('')
  expect(read('components/LoadGate.tsx')).not.toBe('')
})

test('Ausnahmen: nur Seiten, die es gibt, und höchstens drei', () => {
  for (const f of Object.keys(EXEMPT)) expect(pages, f).toContain(f)
  expect(Object.keys(EXEMPT).length).toBeLessThanOrEqual(3)
})

test('jede Seite, die mit api<T>() liest, nutzt LoadGate (und lädt über useLoad oder den Bestand der Belege)', () => {
  for (const f of pages) {
    const src = read(`pages/${f}`)
    if (!/\bapi<[^>]*>\(/.test(src) || f in EXEMPT) continue
    expect(src, `${f}: liest Daten, aber ohne LoadGate`).toMatch(/<LoadGate\b/)
    expect(/\buseLoad\(/.test(src) || /\bstock\.state\b/.test(src), `${f}: LoadGate ohne Zustand aus useLoad`).toBe(true)
  }
})

test('keine Ausnahme nutzt das Muster schon (dann gehört sie aus der Liste)', () => {
  for (const f of Object.keys(EXEMPT)) expect(read(`pages/${f}`), `${f} kann aus EXEMPT`).not.toMatch(/<LoadGate\b/)
})

test('die Schale lädt ihren Bestand über useLoad(reload) und zeigt ihn hinter LoadGate, die Hilfe ausgenommen', () => {
  const app = read('App.tsx')
  expect(app).toMatch(/useLoad\(loadStock\)/)
  expect(app).toMatch(/tab !== 'hilfe' && <LoadGate\b/)
})

// #758 M1: Die letzte ANTWORT gewinnt. Ein Abruf, den useLoad startet, nimmt das Signal und setzt Zustand nur, wenn es nicht abgebrochen ist
// (`signal.aborted`); sonst überschriebe die späte Antwort einer überholten Anfrage die neuere (Zahlen von 2025 unter „Soll 2026“).
test('jeder Abruf von useLoad nimmt ein Signal an und prüft es vor jedem set…( (so gut das statisch geht)', () => {
  for (const f of [...pages.map((p) => `pages/${p}`), 'App.tsx', 'receiptStock.ts']) {
    const src = read(f)
    const used = [...src.matchAll(/\buseLoad\((\w+)\)/g)].map((m) => m[1] as string)
    for (const name of used) {
      const at = src.search(new RegExp(`const ${name} = (useCallback\\(\\s*)?(async )?\\(signal: AbortSignal\\)`))
      expect(at, `${f}: useLoad(${name}) braucht einen Abruf mit (signal: AbortSignal)`).toBeGreaterThanOrEqual(0)
    }
    // Jeder Block auf oberster Ebene, der ein Signal annimmt und Zustand setzt, prüft es
    for (const block of src.split(/\n  (?=const |async function |function )/)) {
      if (!/\(signal: AbortSignal\)/.test(block) || !/\bset[A-Z]\w*\(/.test(block)) continue
      expect(block, `${f}: ein Abruf mit Signal setzt Zustand, ohne \`signal.aborted\` zu prüfen:\n${block.slice(0, 120)}`).toMatch(/signal\.aborted/)
    }
  }
})

test('die alten Muster sind weg: kein Ladefehler als freier Satz, kein Laden ohne Rückweg', () => {
  for (const f of [...pages, 'App.tsx', 'receiptStock.ts']) {
    const src = f === 'App.tsx' || f === 'receiptStock.ts' ? read(f) : read(`pages/${f}`)
    expect(src, `${f}: setError(String((e as Error).message))`).not.toMatch(/setError\(String\(\(e as Error\)\.message\)\)/)
    expect(src, `${f}: reload().catch(console.error) statt useLoad`).not.toMatch(/reload\(\)\.catch\(\(e\) => console\.error/)
  }
})

test('der Baustein selbst: LoadGate bietet „Erneut versuchen“ und nennt, was nicht geladen wurde', () => {
  const gate = read('components/LoadGate.tsx')
  expect(gate).toMatch(/Erneut versuchen/)
  expect(gate).toMatch(/Nicht geladen: \$\{what\}/)
  expect(gate).toMatch(/role="status"/)
})
