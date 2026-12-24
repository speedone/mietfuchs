// Wächter (#1147): Was ein Bericht außerhalb des gemeinsamen Filters zu wählen gibt und was seine Zahlen ändert, muss in
// `REPORT_CHOICES` stehen und an die Leiste gehen, sonst zeigt eine gespeicherte Ansicht still etwas anderes. So fehlten „Gezählt am“
// und „Selbst genutzte Wohnungen mitzählen“. Jeder eigene Zustand eines Berichts steht deshalb hier mit seinem Grund.
import { expect, test } from 'vitest'
import { REPORT_VIEWS } from './reportViews'
import { REPORT_CHOICES } from './storedChoice'

const fsModule = 'node:fs'
const fs = (await import(/* @vite-ignore */ fsModule)) as { readFileSync: (path: URL, encoding: 'utf8') => string }
const read = (path: string): string => fs.readFileSync(new URL(path, import.meta.url), 'utf8')
// Zustand, der keine Zahl ändert: Auf- und Zugeklapptes, geladene Antworten, ein Satz
const HARMLESS: Record<string, readonly string[]> = {
  ComparisonReport: ['tax'], CostsByUnitReport: ['open'], MaintenanceHistoryReport: ['open'], OccupancyReport: ['open'], PropertyReturnReport: ['undatedOpen', 'version', 'assigning'],
  RentIncomeReport: ['open'], RentIncreaseReport: ['minimum'], SurplusYearsReport: ['data'],
}
const files = [...new Set([...read('./reportViews.tsx').matchAll(/from '\.\/components\/(\w+)'/g)].map((m) => m[1] ?? ''))]

test('jeder eigene Zustand eines Berichts ist harmlos oder gehört zu den gespeicherten Angaben', () => {
  expect(files.length).toBeGreaterThanOrEqual(Object.keys(REPORT_VIEWS).length - 1)
  const stray = files.flatMap((f) => {
    const source = read(`./components/${f}.tsx`)
    // Auch Speicher, Reducer und fremde Zustandshaken; die gespeicherten Angaben nennen ihre Konstante
    const states = [...source.matchAll(/const \[(\w+)[^\]]*\] = (use\w+)(?:<.*?>)?\(([A-Z_]*)/g)].filter((m) => !(/^useStored(Choice|Day|Flag)$/.test(m[2] ?? '') && /_CHOICE$/.test(m[3] ?? '')))
    // Ein Zustand in anderer Schreibweise (ohne Zerlegung, über mehrere Zeilen) entginge dem Muster darüber
    const [calls, found] = [source.matchAll(/\buseState\s*[<(]/g), source.matchAll(/const \[\w+[^\]]*\] = useState(?:<.*?>)?\(/g)].map((x) => [...x].length)
    const names = states.map((m) => m[1] ?? '').filter((n) => !HARMLESS[f]?.includes(n))
    return [...names, ...(/sessionStorage|localStorage|useReducer/.test(source) ? ['Speicher'] : []), ...(calls === found ? [] : [`${found} von ${calls} useState erkannt`])].map((n) => `${f}: ${n}`)
  })
  expect(stray, 'Ändert der Zustand die Zahlen, gehört er in REPORT_CHOICES (storedChoice.ts), sonst hier in HARMLESS').toEqual([])
})

test('jede gespeicherte Angabe wird von genau einem Bericht gelesen und an die Leiste gegeben', () => {
  const sources = files.map((f) => read(`./components/${f}.tsx`))
  const names = [...read('./storedChoice.ts').matchAll(/export const (\w+_CHOICE): ReportChoice/g)].map((m) => m[1] ?? '')
  const all = Object.values(REPORT_CHOICES).flat()
  expect(names).toHaveLength(all.length)
  expect(new Set(all.map((c) => c.id)).size).toBe(all.length)
  expect(new Set(all.map((c) => c.key)).size).toBe(all.length)
  for (const name of names) expect(sources.filter((s) => new RegExp(`useStored(Choice|Day|Flag)\\(${name}`).test(s) && /<ReportBar [^\n]*choices=/.test(s) && s.includes(`[${name}.id]`)), name).toHaveLength(1)
})
