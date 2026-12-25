// Wächter (#1343, Umbau des Rechenkerns Schritt 6): **Im Rechenkern rechnet niemand selbst mit dem Datum.** Tage zählen,
// Zeiträume schneiden, Monate und Stufen kommen aus shared/time; die Zeitraumtypen dort sind `Span` und `OpenSpan`,
// dazu `BillingPeriod` für den Abrechnungszeitraum.
//
// Geprüft wird **jedes Modul, das calc.ts zur Laufzeit einbindet**, unmittelbar oder über andere (die Liste entsteht hier
// aus den Importen und wächst von selbst mit). Die Prüfung zerlegt den Quelltext in die Zeichen der Sprache
// (testing/timeGuard.ts) und hängt nicht daran, wie etwas umbrochen, eingerückt oder umbenannt ist.
//
// Was noch selbst rechnet, steht unten **namentlich mit Grund und mit der Zahl seiner Fundstellen**: Kommt in einer
// solchen Datei eine dazu, ist der Test rot, fällt eine weg, auch (dann die Zahl senken oder den Eintrag streichen).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { findingsIn, runtimeImports, tokenize } from '../testing/timeGuard.ts'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const read = (file: string): string => fs.readFileSync(path.join(ROOT, file), 'utf8')

// Alles, was calc.ts zur Laufzeit einbindet; shared/time selbst ist die eine Stelle, die rechnen darf.
function kernelFiles(): string[] {
  const seen = new Set<string>()
  const todo = ['server/src/calc.ts']
  while (todo.length > 0) {
    const file = todo.pop() as string
    if (seen.has(file)) continue
    seen.add(file)
    for (const p of runtimeImports(read(file))) if (p.startsWith('.')) todo.push(path.relative(ROOT, path.resolve(ROOT, path.dirname(file), p)))
  }
  return [...seen].filter((f) => !f.startsWith('shared/time/')).sort()
}

// Monatsrechnung von Hand, die bleibt: Funktionen, die den Monat als Zahl brauchen.
const MONTH_MATH: Record<string, { names: readonly string[]; why: string }> = {
  'server/src/rentAllocation.ts': {
    names: ['monthIndex', 'monthAt'],
    why: 'Das Mietkonto führt Monate als fortlaufende Zahl (Schleifen über Monate, Abstände, Schlüssel der Zwischenspeicher, kleinster und größter Monat); shared/time kennt den Monat nur als Text',
  },
}

// Bleibt auf Dauer: die Uhr.
const STAYS: Record<string, { count: number; why: string }> = {
  'shared/today.ts': { count: 8, why: 'die eine Stelle, die „heute“ aus der Uhr des Rechners liest; der Kern bekommt den Tag als Angabe' },
}
// Noch nicht umgestellt: Schritt 6 hat die Verteilung umgestellt (calc.ts und die Module der Kostentage, Heizung, Leerstand,
// Mietkonto, Monatsregel, Nutzung). Diese Module rechnen weiter selbst; jede Umstellung braucht den Vergleich gegen den
// Vergleichsstand, weil shared/time bei einem unlesbaren Tag wirft, wo hier bisher still etwas herauskam.
const OPEN: Record<string, { count: number; what: string }> = {
  'server/src/absorbedPrepayments.ts': { count: 6, what: 'Monate der übernommenen Vorauszahlungen' },
  'server/src/calibration.ts': { count: 1, what: 'Tagesrechnung aus dem Rechtsregister (Eichfrist)' },
  'server/src/co2Exemption.ts': { count: 1, what: 'Tagesrechnung aus dem Rechtsregister' },
  'server/src/fuelStock.ts': { count: 7, what: 'Tage im Brennstoffvorrat' },
  'server/src/hca.ts': { count: 2, what: 'Tagesrechnung aus dem Rechtsregister' },
  'server/src/heatDelivery.ts': { count: 8, what: 'Monate und Tage der Wärmelieferung' },
  'server/src/monthlyInfo.ts': { count: 4, what: 'Tage der unterjährigen Verbrauchsinformation' },
  'server/src/remoteReading.ts': { count: 1, what: 'Tagesrechnung aus dem Rechtsregister' },
  'server/src/snapshot.ts': { count: 1, what: 'Tagesrechnung aus dem Rechtsregister' },
  'server/src/tenantClaims.ts': { count: 2, what: 'der Monat vor dem Beginn des Mietkontos, mit einem Monat aus der Anfrage' },
  'shared/archive.ts': { count: 9, what: 'Fristen und Monate beim Übergang eines Objekts' },
  'shared/commercialShare.ts': { count: 2, what: 'Tage des Gewerbeanteils' },
  'shared/deviceKey.ts': { count: 2, what: 'letzter Tag eines Monats' },
  'shared/heatingPeriod.ts': { count: 8, what: 'Heizperiode nach Tagen und Monaten' },
  'shared/holidays.ts': { count: 18, what: 'Feiertage und Werktage (Osterrechnung, Wochentag)' },
  'shared/installments.ts': { count: 5, what: 'Fälligkeit der Raten' },
  'shared/law/maintenance.ts': { count: 1, what: 'Monate einer Frist' },
  'shared/law/register.ts': { count: 13, what: 'die Tagesrechnung des Rechtsregisters selbst (Stichtage, Fristen)' },
  'shared/monthlyInfo.ts': { count: 5, what: 'Monate der Verbrauchsinformation' },
  'shared/paidOn.ts': { count: 2, what: 'Tag einer Zahlung' },
  'shared/period.ts': { count: 10, what: 'Abrechnungszeiträume bilden (Beginn, Ende, Vorjahr)' },
  'shared/rentDue.ts': { count: 3, what: 'Fälligkeit der Miete (dritter Werktag)' },
  'shared/smallRepair.ts': { count: 3, what: 'Tage zwischen zwei Reparaturen' },
  'shared/splitPart.ts': { count: 4, what: 'Tage eines Teilzeitraums' },
  'shared/tenancyOverlap.ts': { count: 1, what: 'ein Typ `Period` mit Beginn und Ende eines Mietverhältnisses (andere Form als `Span`), von der Oberfläche mitbenutzt' },
  'shared/unitKind.ts': { count: 4, what: 'Tag vor einem Wechsel der Art' },
  'shared/vat.ts': { count: 3, what: '`statusChangeTouches` läuft beim Speichern mit dem gespeicherten Bestand, dessen Monate krumm sein können' },
}
const allowed = (file: string): number => STAYS[file]?.count ?? OPEN[file]?.count ?? 0
const distinct = (file: string): string[] => [...new Set(findingsIn(read(file), new Set(MONTH_MATH[file]?.names ?? [])).map((f) => `${f.line}: ${f.why}`))]

test('Rechenkern: kein Modul, das calc.ts einbindet, rechnet selbst mit dem Datum; Ausnahmen namentlich und gezählt', () => {
  const files = kernelFiles()
  assert.ok(files.length > 100 && files.includes('shared/vat.ts') && files.includes('shared/caretaker.ts') && files.includes('server/src/heating.ts'), `${files.length} Module`)
  const wrong = files.flatMap((file) => {
    const found = distinct(file)
    if (found.length === allowed(file)) return []
    return [`${file}: ${found.length} Fundstellen, eingetragen ${allowed(file)}\n    ${found.join('\n    ')}`]
  })
  assert.deepEqual(wrong, [])
  // Kein Eintrag für eine Datei, die es nicht mehr gibt oder die nicht mehr zum Kern gehört.
  for (const file of [...Object.keys(STAYS), ...Object.keys(OPEN), ...Object.keys(MONTH_MATH)]) assert.ok(files.includes(file), `${file} gehört nicht (mehr) zum Kern: Eintrag streichen`)
  // Eine benannte Ausnahme, die niemand mehr braucht, fällt auf.
  for (const [file, { names }] of Object.entries(MONTH_MATH)) assert.ok(findingsIn(read(file)).length > findingsIn(read(file), new Set(names)).length, `${file}: Ausnahme ohne Fundstelle`)
})

test('Der Wächter erkennt jede Schreibweise dessen, was er verbietet', () => {
  const hit = (source: string): boolean => findingsIn(source).length > 0
  const bad = [
    'const t = new Date(x)', 'const t = new Date (x)', 'const t = new\n  Date(x)', 'const n = Date.parse(`${iso}T00:00:00Z`)', 'const n = Date.UTC(y, m, 0)',
    'const n = Date\n  .UTC(y, m, 0)', 'const D = Date\nconst n = D.UTC(y, m, 0)', 'const { UTC } = Date', 'const n = globalThis.Date.now()', 'function f(d: Date): number { return 0 }',
    'const text = `${new Date(x).getUTCDate()}`', 'return d.toISOString().slice(0, 10)', 'return d\n  .toISOString()', 'const y = d.getUTCFullYear()', 'd.setUTCDate(1)', 'const n = d.getTime()',
    'const MS_DAY = 86400000', 'x / 86_400_000', 'x / 864e5', 'x / 8.64e7', 'x / 0x5265c00', 'x / (24 * 60 * 60 * 1000)', 'x / (24*60*60*1000)', 'x / (1000 * 60 * 60 * 24)', 'x / (24 * 3600 * 1000)',
    'const s = 24 * 60 * 60', 'x / 86400',
    'const days = rangeOverlapDays(a, b, c, d)', 'const toUTC = (iso: string) => 0', 'const f = toUTC', 'function f(r: DayRange) {}', 'const cut = intersect(a, b)',
    "import { dayBefore, law } from '../../shared/law/register.ts'", "import { law, type Period } from '../../shared/law/register.ts'", "import type { Period } from '../../shared/law/register.ts'",
    "import {\n  law,\n  dayBefore,\n} from '../../shared/law/register.ts'", "import { dayBefore as before } from '../../shared/law/register.ts'", "import * as register from '../../shared/law/register.ts'",
    "import { daysIn } from \"../../shared/law/register.ts\"", "export { dayAfter } from './law/register.ts'",
    'const daysInMonth = (m: string): number => 30', 'function addDays(d: string, n: number) {}', 'let dayNumber = 0',
    'const t = new Date; t.setTime(x)', 'const s = Date(x)', 'const s = d.toISOString ().slice(0, 10)', 'const s = d.toJSON().slice(0, 10)', 'const y = d.getFullYear()', 'const xs = list.map(toUTC)',
    'const u = `http:// ${new Date(x).toISOString()}`', 'const g = `src/*.ts`; const n = Date.parse(x); const h = `*/`', "const u = 'a' + '// ' ; const t = new Date(x)",
    'const d = Temporal.PlainDate.from(x).add({ days: 1 }).toString()', "const s = new Intl.DateTimeFormat('de-DE').format(x)", 'type Period = { from: string; to: string }',
    'const len = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][Number(m.slice(5, 7)) - 1]',
    'const k = Number(m.slice(0, 4)) * 12 + Number(m.slice(5, 7))', 'const month = (k % 12) + 1', 'const year = Math.floor(k / 12)', 'const monthAt = (k: number) => `${Math.floor(k / 12)}`',
    "const reg = await import('../../shared/law/register.ts')", 'const leap = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0',
  ]
  for (const source of bad) assert.ok(hit(source), source)
  const good = [
    "import { dayBefore } from '../../shared/time/day.ts'", "import { law, type LawLog } from '../../shared/law/register.ts'", "import {\n  law,\n  type LawLog,\n} from '../../shared/law/register.ts'",
    '// vorher über new Date(…) und 86400000', '/* Date.UTC(y, m, 0)\n   86400000 */', 'const days = daysIn(tenancySpan(t), period)', "const text = 'bis Date.parse(x)'", 'const text = `bis Date.parse(x) und 86400000`',
    'const period: BillingPeriod = snapshot.period', 'const update = { dayOfMonth: 3 }', 'const x = row.Date', 'const row = { Date: 1 }', 'const pattern = /Date\\.UTC\\(/',
    'const part = Math.round(yearly / 12 / 100) * 100', 'const part = Math.floor(cents / 12)', 'const rest = n % 12', 'const sum = n * 12 + 3', 'const f = x.getTime', 'const g = { getTime: 1 }.getTime', 'const yearly = monthlyCents * 12', 'const rest = cents % 100', 'const n = 24 * 60', 'const big = 86400001',
    'const union = unionSpans(ranges)', 'const first = firstDay(month)',
    "const f = new Intl.NumberFormat('de-DE')", 'const days = [31, 30]',
  ]
  for (const source of good) assert.ok(!hit(source), source)
  // Was die Prüfung nicht sehen kann: eine Tagesrechnung unter eigenem Namen ohne eines dieser Merkmale (etwa Jahr × 372 +
  // Monat × 31 + Tag), eine von Hand geklemmte Grenze (`a > b ? a : b`), ein Zeitraumtyp unter anderem Namen. Das bleibt
  // Sache der Durchsicht.
  // Die benannte Ausnahme gilt nur für die genannte Funktion.
  assert.equal(findingsIn('const monthIndex = (m: string): number => Number(m.slice(0, 4)) * 12 + 1', new Set(['monthIndex'])).length, 0)
  assert.equal(findingsIn('const other = (m: string): number => Number(m.slice(0, 4)) * 12 + 1', new Set(['monthIndex'])).length, 1)
})

test('Die Zerlegung: Kommentare und Texte fallen weg, Ausdrücke in Vorlagentexten bleiben, Zeilen stimmen', () => {
  const words = (source: string): string[] => tokenize(source).filter((t) => t.kind !== 'string').map((t) => t.text)
  assert.deepEqual(words("a // b\n/* c\n d */ e 'f' `g ${h + `i ${j}`} k`\nx = /l/g"), ['a', 'e', 'h', '+', 'j', 'x', '='])
  assert.deepEqual(tokenize('a\n/* x\n y */\nb `c\n${d}`\ne').filter((t) => t.kind === 'word').map((t) => [t.text, t.line]), [['a', 1], ['b', 4], ['d', 5], ['e', 6]])
  assert.deepEqual(runtimeImports("import a from './a.ts'\nimport type { B } from './b.ts'\nimport { type C } from './c.ts'\nimport { d, type E } from './d.ts'\nimport {\n  f,\n} from './f.ts'\nexport * from './g.ts'\nexport type { H } from './h.ts'\nimport './i.ts'\nconst from = 1"), ['./a.ts', './d.ts', './f.ts', './g.ts', './i.ts'])
})
