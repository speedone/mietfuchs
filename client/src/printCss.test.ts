// Sichtprüfung E46: Beim Druck aller Abrechnungen (Strg+P) begann die zweite mitten auf einer Seite,
// und zwischen den Abrechnungen stand der Schatten der Karte als Linie. Geprüft wird der Quelltext
// des Stylesheets, denn jsdom kennt weder Druck noch Seitenumbrüche.
import { expect, test } from 'vitest'

// Gelesen mit node:fs; ein Import mit `?raw` ergäbe unter vitest einen leeren Text, und der Client
// hat keine Node-Typen, deshalb der Name als Ausdruck.
const fsModule = 'node:fs'
const fs = (await import(/* @vite-ignore */ fsModule)) as { readFileSync: (path: URL, encoding: 'utf8') => string }
const css = fs.readFileSync(new URL('./index.css', import.meta.url), 'utf8')
const printBlocks = [...css.matchAll(/@media print \{([\s\S]*?)\n\}/g)].map((m) => m[1] ?? '').join('\n')

test('im Druck kein Schatten der Karten und jede weitere Abrechnung auf einer neuen Seite', () => {
  expect(printBlocks).toMatch(/\.card \{[^}]*box-shadow: none/)
  expect(printBlocks).toMatch(/body:not\(\.print-one\) \.card\.statement ~ \.card\.statement \{[^}]*break-before: page/)
})

// S1 der Durchsicht (#346, Schritt 4): Der Druck ist immer hell, weil die dunklen Tokens nur am
// Bildschirm gelten. Zöge jemand den Block aus `@media not print` heraus, druckte das dunkle Design
// dunkel; S6 fände den Block trotzdem.
test('die dunklen Tokens gelten nur am Bildschirm', () => {
  const plain = css.replace(/\/\*[\s\S]*?\*\//g, '')
  expect([...plain.matchAll(/data-theme='dark'\]\s*\{/g)].length).toBe(1)
  const notPrint = plain.match(/@media not print \{\s*:root\[data-theme='dark'\] \{([^}]*)\}\s*\}/)
  expect(notPrint, 'der dunkle Token-Block steht nicht allein in @media not print').not.toBeNull()
  expect(notPrint?.[1]).toContain('color-scheme: dark')
  expect([...plain.matchAll(/color-scheme:\s*dark/g)].length).toBe(1)
})

// S2 der Durchsicht: Überschriften bleiben im Druck bei ihrem Inhalt, kleine Blöcke werden nicht
// geteilt. Karten selbst dürfen umbrechen, eine Abrechnung ist oft länger als eine Seite.
test('im Druck keine Überschrift allein am Seitenende und keine geteilten kleinen Blöcke', () => {
  expect(printBlocks).toMatch(/h1, h2, h3, h4[^{]*\{[^}]*break-after: avoid/)
  expect(printBlocks).toMatch(/\.kpi[^{]*\{[^}]*break-inside: avoid/)
  expect(printBlocks).not.toMatch(/(^|[\s,(])\.card(?![\w.-])[^{]*\{[^}]*break-inside: avoid/)
})

// #791 (Abnahme 0.20.0): Was keine Überschrift ist, aber wie eine wirkt (Titel eines Abschnitts, ein Satz mit
// Doppelpunkt vor seiner Liste), bleibt mit `keep-with-next` beim Folgenden; ein kurzer Block mit `keep-together` ganz.
test('#791: keep-with-next und keep-together verhindern im Druck einen Umbruch', () => {
  expect(printBlocks).toMatch(/\.keep-with-next[^{]*\{[^}]*break-after: avoid/)
  expect(printBlocks).toMatch(/\.keep-together[^{]*\{[^}]*break-inside: avoid/)
})

// Das Ableseformular (#320) druckt allein sich: Oberfläche und offene Seitenfenster (der Mieterwechsel druckt aus einem
// offenen Fenster) fallen weg, das Blatt erscheint nur im Druck.
test('das Ableseformular blendet im Druck #root und dialog aus und zeigt nur sich', () => {
  const sheetCss = fs.readFileSync(new URL('./reading-sheet.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
  expect(sheetCss).toMatch(/^\.reading-sheet-print \{ display: none; \}/m)
  const print = sheetCss.slice(sheetCss.indexOf('@media print'))
  expect(print).toMatch(/body\.print-reading-sheet > #root, body\.print-reading-sheet dialog \{ display: none !important; \}/)
  expect(print).toMatch(/body\.print-reading-sheet \.reading-sheet-print \{ display: block;/)
})

// Seite Abrechnung (Durchsicht K1 zu PR #437): Die Mieterabrechnungen außer der Vorschau sind nur am Bildschirm
// ausgeblendet. Stünde `.statement-hidden { display: none }` auch im Druck, fehlten Mieter auf dem Papier.
const hiddenProblems = (src: string): string[] => {
  const plain = src.replace(/\/\*[\s\S]*?\*\//g, '')
  const problems: string[] = []
  const screenBlocks = [...plain.matchAll(/@media screen \{((?:[^{}]|\{[^{}]*\})*)\}/g)].map((m) => m[1] ?? '')
  const total = [...plain.matchAll(/\.statement-hidden\b/g)].length
  const inScreen = screenBlocks.reduce((n, b) => n + [...b.matchAll(/\.statement-hidden\b/g)].length, 0)
  if (total !== inScreen) problems.push('.statement-hidden außerhalb von @media screen')
  if (!screenBlocks.some((b) => /\.statement-hidden\s*\{[^}]*display:\s*none/.test(b))) problems.push('keine Regel display: none in @media screen')
  return problems
}
test('die ausgeblendeten Mieterabrechnungen der Seite Abrechnung stehen nur am Bildschirm nicht da', () => {
  // Mutationsproben: ohne @media screen, und zusätzlich im Druck
  expect(hiddenProblems('.card.statement.statement-hidden { display: none; }')).toHaveLength(2)
  expect(hiddenProblems('@media screen { .card.statement.statement-hidden { display: none; } }\n@media print { .statement-hidden { display: none; } }')).toEqual(['.statement-hidden außerhalb von @media screen'])
  const sources = ['./index.css', './letter.css', './fields.css', './reading-sheet.css', './tenant-overview.css', './measure.css', './tw.css'].map((f) => fs.readFileSync(new URL(f, import.meta.url), 'utf8')).join('\n')
  expect(hiddenProblems(sources)).toEqual([])
})

// #1075: Druckt die Gruppe alle Schreiben auf einmal, beginnt jedes auf einer neuen Seite, auch mit Briefpapier (dort
// endet der Brief ohne eigenen Umbruch, `letter-paged`).
test('#1075 im Druck aller Schreiben einer Gruppe beginnt jedes auf einer neuen Seite', () => {
  const letterCss = fs.readFileSync(new URL('./letter.css', import.meta.url), 'utf8')
  const print = [...letterCss.matchAll(/@media print \{([\s\S]*?)\n\}/g)].map((m) => m[1] ?? '').join('\n')
  expect(print).toMatch(/\.rent-increase-print-item \+ \.rent-increase-print-item \{[^}]*break-before: page/)
})

// #1144: `wraps` galt nur im Druck, am Bildschirm hielt `td.num` jede Zelle in einer Zeile und schob „Ergebnis“ aus dem Bild. Die
// Regel steht außerhalb von @media print und in einer Schicht über index.css; die Zellen der Berichte halten ihre Beträge selbst.
test('#1144 eine Zahlenspalte mit Worten bricht auch am Bildschirm um, ihre Beträge bleiben zusammen', () => {
  const read = (f: string) => fs.readFileSync(new URL(f, import.meta.url), 'utf8')
  expect(read('./tables.css').replace(/@media[^{]*\{(?:[^{}]|\{[^{}]*\})*\}/g, '')).toMatch(/(?:^|\n)td\.num\.wraps \{ white-space: normal; \}/)
  const cells = ['CostPerAreaReport', 'RentHistoryReport', 'ResultHistoryReport'].flatMap((f) => [...read(`./components/${f}.tsx`).matchAll(/<td [^\n]*(?:wraps|amountClass)[^\n]*(?:\n[^\n]*){0,6}/g)].map((m) => m[0]))
  expect(cells.length).toBeGreaterThanOrEqual(5)
  expect(cells.filter((c) => !/nowrap|keep\(/.test(c))).toEqual([])
  // „Nachzahlung 232,70 €“ steht in einer Zeile
  expect([...read('./components/TenantOverviewTable.tsx').matchAll(/data-label="Ergebnis"><strong( className="nowrap")?/g)].map((m) => m[1])).toEqual([' className="nowrap"', ' className="nowrap"'])
})
