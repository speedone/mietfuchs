// Wächter (#1343, Umbau des Rechenkerns Schritt 6): **Im Rechenkern rechnet niemand selbst mit dem Datum.** Tage zählen,
// Zeiträume schneiden, Monate und Stufen kommen aus shared/time; die Zeitraumtypen dort sind `Span` und `OpenSpan`,
// dazu `BillingPeriod` für den Abrechnungszeitraum. Der Wächter liest den Quelltext der Rechenmodule und lehnt ab, woran
// man eine eigene Datumsrechnung erkennt: `Date`, die Millisekunden eines Tages, die abgelösten Helfer und Typen.
// Kommentare zählen nicht. Die Liste der Dateien wächst mit den nächsten Schritten des Umbaus.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
export const TIME_KERNEL = [
  'server/src/calc.ts', 'server/src/ownedWindow.ts', 'server/src/cheapRent.ts', 'server/src/fuel.ts', 'server/src/halfSplit.ts',
  'server/src/heating.ts', 'server/src/dhw.ts', 'server/src/vacancy.ts', 'server/src/rentAllocation.ts', 'server/src/co2.ts',
  'server/src/co2Refund.ts', 'server/src/outflow.ts', 'server/src/meterRest.ts', 'server/src/caretaker.ts',
  'shared/monthRate.ts', 'shared/unitUsage.ts', 'shared/degreeDays.ts',
] as const

const FORBIDDEN: readonly [RegExp, string][] = [
  [/\bnew Date\(|\bDate\.(parse|UTC|now)\(/, '`Date`: Tage und Monate kommen aus shared/time, „heute“ kommt als Angabe herein'],
  [/\.toISOString\(\)|\.getUTC\w+\(|\.setUTC\w+\(/, 'ein `Date` als Text oder in Teilen'],
  [/86[_]?400[_]?000|\bMS_DAY\b|\bDAY_MS\b/, 'die Millisekunden eines Tages'],
  [/\b(toUTC|isoOf|shiftIsoDay|overlapDays|overlapDaysAfter|rangeOverlapDays|unionOf|unionDays|subtractRanges|intersect|nextMonthOf|nextMonthKey)\b\s*(\(|=)/,
    'ein abgelöster Helfer; es gibt ihn in shared/time (daysIn, cut, union, minus, addMonths, yearAfter …)'],
  [/\bDayRange\b/, 'der abgelöste Typ `DayRange`: `Span` aus shared/time/span.ts'],
  [/import \{[^}]*\b(dayBefore|dayAfter|shiftMonths|daysIn|monthEnd|type Period)\b[^}]*\} from '[./]*shared\/law\/register\.ts'/,
    'Tagesrechnung oder Zeitraumtyp aus dem Rechtsregister: im Kern aus shared/time'],
  [/(const|function) (dayNumber|dayOf|dayBefore|dayAfter|addDays|daysInMonth|lastDay|firstDay|addMonths)\b/, 'ein eigener Helfer mit dem Namen eines aus shared/time'],
]
// Kommentare und Text in Hochkommata weg, damit ein Satz über `Date` niemanden trifft; Vorlagentexte bleiben (darin wird
// gerechnet), und eine Importzeile behält ihren Pfad.
const code = (source: string): string => source
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .split('\n').map((line) => (/^\s*import /.test(line) ? line : line.replace(/'(?:[^'\\]|\\.)*'/g, "''")).replace(/\/\/ .*$/, '')).join('\n')

test('Rechenkern: keine eigene Datumsrechnung, keine abgelösten Helfer und Zeitraumtypen', () => {
  const found = TIME_KERNEL.flatMap((file) => {
    const lines = code(fs.readFileSync(path.join(ROOT, file), 'utf8')).split('\n')
    return lines.flatMap((line, i) => FORBIDDEN.flatMap(([pattern, why]) => (pattern.test(line) ? [`${file}:${i + 1}: ${why}: ${line.trim().slice(0, 120)}`] : [])))
  })
  assert.deepEqual(found, [])
})

test('Der Wächter erkennt, was er verbietet, und lässt shared/time in Ruhe', () => {
  const hit = (line: string): boolean => FORBIDDEN.some(([pattern]) => pattern.test(code(line)))
  for (const bad of [
    'const t = new Date(x)', 'const n = Date.parse(`${iso}T00:00:00Z`)', 'const n = Date.UTC(y, m, 0)', 'return d.toISOString().slice(0, 10)',
    'const MS_DAY = 86400000', 'x / 86_400_000', 'const days = rangeOverlapDays(a, b, c, d)', 'const toUTC = (iso: string) => 0',
    'function f(r: DayRange) {}', "import { dayBefore, law } from '../../shared/law/register.ts'", "import { law, type Period } from '../../shared/law/register.ts'",
    'const daysInMonth = (m: string): number => 30', 'const cut = intersect(a, b)',
  ]) assert.ok(hit(bad), bad)
  for (const good of [
    "import { dayBefore } from '../../shared/time/day.ts'", "import { law, type LawLog } from '../../shared/law/register.ts'",
    '// vorher über new Date(…) und 86400000', 'const days = daysIn(tenancySpan(t), period)', "const text = 'bis Date.parse(x)'",
    'const period: BillingPeriod = snapshot.period', 'const update = { dayOfMonth: 3 }',
  ]) assert.ok(!hit(good), good)
  for (const file of TIME_KERNEL) assert.ok(fs.existsSync(path.join(ROOT, file)), `${file} gibt es nicht mehr: Liste anpassen`)
})
