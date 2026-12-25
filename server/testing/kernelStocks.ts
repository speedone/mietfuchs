// Bestände für den Vergleichslauf alt gegen neu (#1339, kernelCompare.ts).
import * as calc from '../src/calc.ts'
import * as snapshot from '../src/snapshot.ts'
import * as frozenStand from '../src/frozenStand.ts'
import type { BillingPeriod } from '../../shared/types.ts'
import { makeRng, randomTaxStock, TAX_STOCK_PROPERTY, withPaymentVariety, type TaxSource } from './taxStock.ts'
import { caseCOption } from './vatCases.ts'
import { distributionStock, roomStock } from './distributionStocks.ts'
import { BRANCH_STOCKS, BRANCH_STOCK_TODAY } from './branchStocks.ts'

// Der Bestand, wie `snapshotFor` ihn nimmt.
export type CompareStock = TaxSource
type Loose = Record<string, unknown>

// Der Tag, zu dem beide Seiten rechnen: nach dem letzten Zeitraum der Zufallsbestände (bis 2028), damit jede Frist
// abgelaufen und jede Abrechnungsreife eingetreten ist.
export const COMPARE_TODAY = '2029-03-15'

export const EMPTY_STOCK: CompareStock = { units: [], tenancies: [], costItems: [], meters: [], readings: [], payments: [], closedSettlements: [] }

// Ein Zufallsbestand für den Vergleich, aus dem Startwert: der Bestand der Steuer-Invarianten (Zeiträume jeder Art,
// Anlage ohne, mit eigener und mit getrennter Heizperiode, Öl mit Vorrat, Eigennutzung, Gutschriften, Betriebsstrom) mit
// Zahlungen jeder schiefen Art, Stellplatz und Hauswartvergütung. Dazu, je nach Startwert:
//   - Wasserzähler je Wohnung mit Ablesungen zum Jahresende oder einige Tage daneben, einer Lücke und einem Zählerwechsel;
//     das Wasser wird dann nach Verbrauch verteilt (sonst bliebe die Verbrauchsübersicht leer);
//   - die ersten beiden Zeiträume abgeschlossen, mit Versand und einer Zahlung auf die Abrechnung (sonst gäbe es keine
//     offenen Posten und im Mietkonto keine Abrechnungsreife). Eingefroren wird der Stand des Kerns von heute, beide
//     Seiten lesen denselben. Die meisten Abschlüsse tragen einen Vorbehalt für das Wasser, und die Wasserrechnung
//     ändert sich danach: der Stoff der Nachberechnung.
// Weitere Erzeuger (eigene Heizkostenabrechnung, § 5a, Gewerbe, Zimmer) bringt Schritt 3 des Umbaus.
export function baseCompareStock(seed: number): CompareStock {
  const base = randomTaxStock(makeRng(seed * 7919 + 1339))
  let stock = withPaymentVariety(base.source, seed, { extras: true })
  const rnd = makeRng(seed * 31337 + 7)
  if (seed % 3 === 0) stock = withWaterMeters(stock, rnd)
  // Je acht Startwerte abwechselnd mit und ohne Abschlüsse, damit jede der acht Dateien der CI beides bekommt.
  if (Math.floor(seed / 8) % 2 === 0) stock = withClosedPeriods(stock, base.periods.slice(0, 2), rnd)
  return stock
}

// Der Bestand des Laufs: der Grundbestand, bei einem Teil der Startwerte mit einer der Lagen, an denen sich seit 0.29.0
// ein Betrag geändert hat (kernelDifferences.ts) und an denen der Umbau am ehesten etwas verschiebt: verbilligte
// Vermietung, Kauf oder Verkauf im Jahr, eine ältere Abrechnung nach der jüngeren abgeschlossen, Mietzeit ohne Kaltmiete.
export function randomCompareStock(seed: number): CompareStock {
  let stock = baseCompareStock(seed)
  if (seed % 7 === 1) stock = withPurchase(withCheapRent(stock), seed)
  else if (seed % 7 === 4) stock = withSale(withCheapRent(stock), seed)
  else if (seed % 7 === 6) stock = withCheapRent(stock)
  if (seed % 10 === 8) stock = withLateClosing(stock)
  if (seed % 9 === 5) stock = withRentGap(stock)
  return stock
}

const mapList = (stock: CompareStock, key: 'properties' | 'units' | 'tenancies' | 'payments' | 'closedSettlements', change: (entry: Loose, index: number) => Loose): CompareStock =>
  ({ ...stock, [key]: ((stock as Loose)[key] as Loose[] | undefined ?? []).map(change) }) as CompareStock

// Jede Wohnung weit unter der ortsüblichen Miete: Die Anlage V kürzt dann die Werbungskosten (§ 21 Abs. 2 EStG).
export const withCheapRent = (stock: CompareStock): CompareStock =>
  mapList(stock, 'units', (u) => ({ ...u, localRents: [{ from: '2020-01', monthlyCents: 5000000, source: 'Mietspiegel', sourceDate: '2024-01-01' }] }))
// Übergang von Nutzen und Lasten im Lauf eines Jahres.
export const withPurchase = (stock: CompareStock, seed: number): CompareStock =>
  mapList(stock, 'properties', (p) => ({ ...p, ownershipTransferOn: `${2025 + (seed % 3)}-0${1 + (seed % 8)}-15` }))
// Verkauf im Lauf eines Jahres.
export const withSale = (stock: CompareStock, seed: number): CompareStock =>
  mapList(stock, 'properties', (p) => ({ ...p, archivedOn: `${2026 + (seed % 2)}-0${1 + (seed % 8)}-20`, archiveReason: 'verkauft' }))
// Die Abrechnung des ersten Zeitraums wird erst lange nach der des zweiten abgeschlossen, und keine Zahlung nennt ihre
// Abrechnung: die Lage von #1336.
export const withLateClosing = (stock: CompareStock): CompareStock =>
  mapList(mapList(stock, 'closedSettlements', (c, i) => (i === 0 ? { ...c, closedAt: '2028-09-01T10:00:00.000Z', sentAt: '2028-09-02' } : c)),
    'payments', (p) => (p.kind === 'settlement' ? { ...p, designatedSettlement: undefined } : p))
// Die Kaltmiete ist erst ab Juli 2025 hinterlegt, die Mietzeit beginnt früher: die Lage von #1295 und #1297.
export const withRentGap = (stock: CompareStock): CompareStock =>
  mapList(stock, 'tenancies', (t) => ({ ...t, baseRents: ((t.baseRents as Loose[] | undefined) ?? []).map((b) => ({ ...b, from: '2025-07' })) }))

function withWaterMeters(stock: CompareStock, rnd: () => number): CompareStock {
  const meters: Loose[] = []
  const readings: Loose[] = []
  for (const u of stock.units) {
    const id = `wz-${u.id}`
    meters.push({ id, propertyId: u.propertyId, unitId: u.id, name: `Wasser ${u.id}`, type: 'kaltwasser', unit: 'm³', heatingPlantId: null, heatingRole: null })
    let value = Math.floor(rnd() * 500)
    const swap = rnd() < 0.3 ? 2025 + Math.floor(rnd() * 3) : null
    const gap = rnd() < 0.2 ? 2024 + Math.floor(rnd() * 4) : null
    const offDay = rnd() < 0.5
    for (let year = 2023; year <= 2028; year++) {
      // Bei einem Teil der Zähler liegt die Ablesung nicht am Stichtag, sondern bis drei Wochen davor oder danach: Nur dann
      // zählt, ob der erste und der letzte Tag des Zeitraums mitgerechnet werden (gefunden mit einem eingebauten Fehler).
      const day = offDay ? new Date(Date.UTC(year, 11, 31 + Math.floor(rnd() * 43) - 21)).toISOString().slice(0, 10) : `${year}-12-31`
      if (year !== gap) readings.push({ id: `${id}@${year}`, meterId: id, date: day, value })
      if (year + 1 === swap) {
        const oldEnd = value + Math.round(rnd() * 30 * 10) / 10
        value = Math.floor(rnd() * 5)
        readings.push({ id: `${id}@w${swap}`, meterId: id, date: `${swap}-06-30`, value, replacement: true, oldEndValue: oldEnd })
      }
      value += Math.round((20 + rnd() * 90) * 10) / 10
    }
  }
  const costItems = stock.costItems.map((c) => (c.id.startsWith('ww') ? { ...c, key: 'meter', meterType: 'kaltwasser' } : c))
  return { ...stock, costItems, meters, readings } as CompareStock
}

function withClosedPeriods(stock: CompareStock, periods: readonly BillingPeriod[], rnd: () => number): CompareStock {
  const closed: Loose[] = []
  const payments: Loose[] = []
  const late = new Map<string, number>()
  let current: CompareStock = stock
  for (const p of periods) {
    const settled = calc.computeSettlement(snapshot.snapshotFor(current, TAX_STOCK_PROPERTY, p), { asOf: COMPARE_TODAY })
    // Vier von fünf Abschlüssen mit Vorbehalt für das Wasser (#1021); die Wasserrechnung kommt danach höher oder
    // niedriger (unten), damit die Nachberechnung etwas zu rechnen hat.
    const reserved = rnd() < 0.8
    const stored: unknown = JSON.parse(JSON.stringify(frozenStand.stampFrozen({ ...settled, letters: {}, ...(reserved ? { reservations: ['Wasser/Abwasser'] } : {}) }, '0.29.0')))
    if (reserved) late.set(`ww${p.key}`, Math.round((rnd() - 0.3) * 40000))
    const year = Number(p.to.slice(0, 4)) + 1
    const sentAt = rnd() < 0.8 ? `${year}-0${3 + Math.floor(rnd() * 6)}-15` : null
    closed.push({ id: `abschluss-${p.key}`, propertyId: TAX_STOCK_PROPERTY, period: p.key, closedAt: `${year}-03-01T10:00:00.000Z`, sentAt, ...snapshot.frozenSettlementOf(stored), settlement: stored })
    for (const st of settled.statements) {
      // Nachzahlung ganz, zum Teil oder gar nicht gezahlt; ein Guthaben manchmal ausgezahlt.
      const r = rnd()
      if (st.balanceCents === 0 || r < 0.3) continue
      const cents = r < 0.7 ? -st.balanceCents : Math.round(-st.balanceCents * 0.4)
      payments.push({ id: `${st.tenancyId}-abr-${p.key}`, tenancyId: st.tenancyId, date: `${year}-07-10`, amountCents: cents, kind: 'settlement', ...(rnd() < 0.5 ? { designatedSettlement: `objekt:${TAX_STOCK_PROPERTY}|${p.key}` } : {}) })
    }
    current = { ...current, closedSettlements: closed.slice() } as CompareStock
  }
  const costItems = current.costItems.map((c) => (late.has(c.id) ? { ...c, amountCents: c.amountCents + (late.get(c.id) ?? 0) } : c))
  return { ...current, costItems, payments: [...current.payments, ...payments] } as CompareStock
}

// Ein Laden mit Option zur Umsatzsteuer und zwei Wohnungen (Fall C der Umsatzsteuer-Goldens, vatCases.ts) als Bestand
// mit Objekt: der eine Bestand des Laufs, an dem eine Rechnung entsteht. Die Zufallsbestände kennen keine Umsatzsteuer;
// dort lehnt die Rechnung auf beiden Seiten mit derselben Meldung ab.
export function vatCompareStock(year = 2025): CompareStock {
  const source = caseCOption({ year, c5: true })
  return {
    ...source,
    properties: [{ id: TAX_STOCK_PROPERTY, kind: 'mfh', cableBuiltBeforeDec2021: null }],
    units: source.units.map((u) => ({ ...u, propertyId: TAX_STOCK_PROPERTY })),
    costItems: source.costItems.map((c) => ({ ...c, propertyId: TAX_STOCK_PROPERTY })),
  } as CompareStock
}

// ---------- Die Bestände eines Startwerts ----------

// Ein Bestand mit dem Ausschnitt, der an ihm gerechnet wird: ein Zeitraum, ein Jahr oder ein Jahr im Umlauf.
export type CompareCase = { label: string; stock: CompareStock; options: { asOf: string; rotate?: number; period?: BillingPeriod; year?: number; distributionOnly?: boolean } }

// Bei welchen Startwerten ein Erzeuger aus `BRANCH_STOCKS` läuft: bei jedem achten, und bei welchen, hängt allein an
// seinem Namen. Ein neuer Eintrag in `BRANCH_STOCKS` läuft so ohne Änderung mit und verschiebt weder die Startwerte der
// übrigen Erzeuger noch ihre festgeschriebenen Zahlen (server/test/fixtures/kern/gedeckt.json). Die acht Dateien der CI
// nehmen jeden achten Startwert; der Umlauf geht über je acht Startwerte hinweg, damit jede Datei jeden Erzeuger sieht.
const BRANCH_EVERY = 8
const slotOf = (name: string): number => [...name].reduce((a, ch) => (a * 31 + ch.charCodeAt(0)) % 9973, 7) % BRANCH_EVERY
export const runsBranch = (name: string, seed: number): boolean => (Math.floor(seed / 8) + (seed % 8)) % BRANCH_EVERY === slotOf(name)

// ---------- Krumm gespeicherte Tage und Monate (#1363, #1374) ----------

// Zu einem krumm geschriebenen Bestand der von Hand richtig geschriebene: derselbe Bestand, aus dem er entstanden ist.
// Die Liste gewollter Abweichungen misst daran (kernelDifferences.ts, `krumme-daten`).
const STRAIGHT = new WeakMap<object, CompareStock>()
export const straightOf = (stock: CompareStock): CompareStock | undefined => STRAIGHT.get(stock)
// Für einen Bestand aus einer Datenbank (scripts/kernel-compare-db.mjs): Dort gibt es keinen von Hand richtig
// geschriebenen; als Maß gilt der Bestand, wie der Kern von heute ihn liest.
export const registerStraight = (crooked: CompareStock, straight: CompareStock): void => { STRAIGHT.set(crooked, straight) }

// Derselbe Bestand, aber mit Tagen und Monaten, wie sie in einem alten oder von Hand bearbeiteten Bestand stehen: ohne
// führende Null (2025-7-1), in deutscher Schreibweise (01.07.2025), mit Uhrzeit, ein Monat als 2025-7 oder 07.2025, ein
// leerer Auszug statt keiner Angabe, ein 30.02. für den 02.03. und ein krumm geschriebener Verkaufstag. Jede Schreibweise
// ist eine, die der Kern von heute eindeutig liest (readableDays.ts); der richtig geschriebene Bestand ist der Ausgang.
// 0.29.0 las solche Werte nicht: Ein Monat „2025-7“ zählte still nicht mit, an einem krummen Tag brach die Rechnung ab.
export function crookedStock(straight: CompareStock, seed: number): CompareStock {
  const rnd = makeRng(seed * 4409 + 1363)
  const pick = <T>(list: readonly T[]): T => list[Math.min(list.length - 1, Math.floor(rnd() * list.length))] as T
  // Eine Stufe ab 2024 (die Jahre, die verglichen werden) steht immer krumm da, alles andere jedes zweite Mal. Zahlungen
  // und Ablesungen bleiben beim Würfeln: Stünden auch sie alle krumm da, bliebe 0.29.0 an fast jedem Bestand hängen.
  const keeps = (iso: string, step: boolean): boolean => { const kept = rnd() < 0.5; return step && iso.slice(0, 4) >= '2024' ? false : kept }
  const day = (iso: unknown, step = false): unknown => {
    if (typeof iso !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(iso) || keeps(iso, step)) return iso
    const [y, m, d] = [iso.slice(0, 4), iso.slice(5, 7), iso.slice(8, 10)]
    // Der 02.03. eines Jahres ohne Schalttag lässt sich als 30.02. schreiben: Der Tag läuft über.
    if (m === '03' && d === '02' && Number(y) % 4 !== 0) return pick([`${y}-02-30`, `30.02.${y}`, `30.2.${y}`])
    return pick([`${y}-${Number(m)}-${Number(d)}`, `${d}.${m}.${y}`, `${Number(d)}.${Number(m)}.${y}`, `${iso}T00:00:00.000Z`])
  }
  const month = (iso: unknown): unknown => {
    if (typeof iso !== 'string' || !/^\d{4}-\d{2}$/.test(iso) || keeps(iso, true)) return iso
    return pick([`${iso.slice(0, 4)}-${Number(iso.slice(5, 7))}`, `${iso.slice(5, 7)}.${iso.slice(0, 4)}`, `${iso}-01`])
  }
  const steps = (list: unknown): unknown => (Array.isArray(list) ? list.map((x: Loose) => ({ ...x, from: month(x.from) })) : list)
  const tenancies = ((straight.tenancies as unknown as Loose[]) ?? []).map((t) => ({
    ...t, start: day(t.start), end: t.end === null ? pick([null, '']) : day(t.end),
    prepayments: steps(t.prepayments), baseRents: steps(t.baseRents), ...(t.flatRates ? { flatRates: steps(t.flatRates) } : {}), ...(t.heatingPrepayments ? { heatingPrepayments: steps(t.heatingPrepayments) } : {}),
    ...(Array.isArray(t.personHistory) ? { personHistory: t.personHistory.map((x: Loose) => ({ ...x, from: day(x.from, true) })) } : {}),
  }))
  const crooked = {
    ...straight, tenancies,
    payments: ((straight.payments as unknown as Loose[]) ?? []).map((x) => ({ ...x, date: day(x.date) })),
    readings: ((straight.readings as unknown as Loose[]) ?? []).map((x) => ({ ...x, date: day(x.date) })),
    properties: ((straight.properties as unknown as Loose[]) ?? []).map((x) => ({ ...x, ...(x.archivedOn ? { archivedOn: day(x.archivedOn) } : {}), ...(x.ownershipTransferOn ? { ownershipTransferOn: day(x.ownershipTransferOn) } : {}) })),
  } as unknown as CompareStock
  STRAIGHT.set(crooked, straight)
  return crooked
}

// **Woran 0.29.0 nicht fertig wird**: Ein Einzug ohne führende Null („2023-7-1“) zusammen mit einem Zahlungstag in
// deutscher Schreibweise („01.07.2023“). Das Mietkonto von 0.29.0 zählt dann Monat für Monat vom Einzug zur Zahlung und
// vergleicht dabei Texte, die nie zusammenkommen: eine Schleife ohne Ende, bis der Speicher voll ist. Jede andere
// Mischung der Schreibweisen endet (mit falschem Ergebnis oder einer Meldung). An einem solchen Bestand rechnet der
// Vergleich 0.29.0 gar nicht erst (kernelRun.ts); der Kern von heute endet dort wie überall (kernel-compare.test.ts).
export function hangs029(stock: CompareStock): boolean {
  const loose = (value: unknown): boolean => typeof value === 'string' && /^\d{4}-\d{1,2}-\d{1,2}$/.test(value) && !/^\d{4}-\d{2}-\d{2}$/.test(value)
  const german = (value: unknown): boolean => typeof value === 'string' && /^\d{1,2}\.\d{1,2}\.\d{4}$/.test(value)
  return ((stock.tenancies as unknown as Loose[]) ?? []).some((t) => loose(t.start)) && ((stock.payments as unknown as Loose[]) ?? []).some((x) => german(x.date))
}

// Stufen mitten in jedem verglichenen Jahr: Vorauszahlung ab Juli, Kaltmiete ab April, Personenzahl ab dem 1. September,
// jedes Jahr ein anderer Betrag. Krumm geschrieben trifft so jede Abrechnung, jedes Mietkonto und jede Anlage V eine
// krumme Stufe; ein Kern, der „2025-7“ als August läse, rechnete ein Zwölftel anders (kernel-compare.test.ts).
export function withYearlySteps(stock: CompareStock, shiftMonths = 0): CompareStock {
  const month = (year: number, m: number): string => { const k = year * 12 + m - 1 + shiftMonths; return `${Math.floor(k / 12)}-${String((k % 12) + 1).padStart(2, '0')}` }
  const sorted = <T extends Loose>(list: T[]): T[] => list.slice().sort((a, b) => (String(a.from) < String(b.from) ? -1 : String(a.from) > String(b.from) ? 1 : 0))
  return { ...stock, tenancies: ((stock.tenancies as unknown as Loose[]) ?? []).map((t, i) => {
    const years = [2024, 2025, 2026, 2027, 2028]
    const base = (list: unknown): Loose[] => (Array.isArray(list) ? (list as Loose[]).filter((x) => String(x.from) < '2024') : [])
    const first = (list: unknown, fallback: number): number => { const x = (Array.isArray(list) ? list as Loose[] : [])[0]; return typeof x?.monthlyCents === 'number' ? x.monthlyCents : fallback }
    const persons = typeof t.persons === 'number' ? t.persons : 1
    return {
      ...t,
      prepayments: sorted([...base(t.prepayments), ...years.map((y, k) => ({ from: month(y, 7), monthlyCents: first(t.prepayments, 15000) + 700 * (k + 1) + 100 * i }))]),
      baseRents: sorted([...base(t.baseRents), ...years.map((y, k) => ({ from: month(y, 4), monthlyCents: first(t.baseRents, 60000) + 1300 * (k + 1) + 100 * i }))]),
      personHistory: sorted([...base(t.personHistory).map((x) => ({ ...x })), ...years.map((y, k) => ({ from: `${month(y, 9)}-01`, persons: persons + ((k + i) % 2) }))]),
    }
  }) } as unknown as CompareStock
}

export const CROOKED_LABEL = 'krumme Tage und Monate'
// Der Ausgang: der Grundbestand, bei einem Teil mit Verkauf im Jahr und mit einem Auszug am 02.03. (schreibbar als 30.02.).
export function crookedCase(seed: number): CompareCase {
  let straight = baseCompareStock(seed)
  if (seed % 3 === 0) straight = withSale(withCheapRent(straight), seed)
  const first = (straight.tenancies as unknown as Loose[])[0]
  if (first && seed % 2 === 0) straight = { ...straight, tenancies: (straight.tenancies as unknown as Loose[]).map((t) => (t === first ? { ...t, end: '2026-03-02' } : t)) } as unknown as CompareStock
  straight = withYearlySteps(straight)
  return { label: CROOKED_LABEL, stock: crookedStock(straight, seed), options: { asOf: COMPARE_TODAY, rotate: seed } }
}

// ---------- Zwei Zählerwechsel am selben Tag (#1361) ----------

// Zu einem Bestand, in dem zwei Wechsel eines Tages umgekehrt eingetragen sind, derselbe mit den Wechseln in der
// wirklichen Reihenfolge. Die Liste gewollter Abweichungen misst daran (kernelDifferences.ts, `zaehlerwechsel-selber-tag`).
const ORDERED = new WeakMap<object, CompareStock>()
export const orderedOf = (stock: CompareStock): CompareStock | undefined => ORDERED.get(stock)
export const SAME_DAY_LABEL = 'Zählerwechsel am selben Tag'
// Der Grundbestand mit Wasserzählern; an jedem Zähler mit Ständen davor und danach wird am 15.03.2026 zweimal
// gewechselt: vom laufenden Stand auf 0 und von 0 auf ein Gerät, das mit dem halben früheren Stand beginnt. Eingetragen
// ist der zweite Wechsel vor dem ersten; 0.29.0 rechnete daraus einen negativen Verbrauch und ließ den Rest unverteilt.
export function sameDaySwapCase(seed: number): CompareCase {
  const straight = baseCompareStock(seed * 3)
  const all = (straight.readings as unknown as Loose[]) ?? []
  const [right, reversed]: [Loose[], Loose[]] = [[...all], [...all]]
  for (const m of (straight.meters as unknown as Loose[]) ?? []) {
    const own = all.filter((r) => r.meterId === m.id)
    const before = own.filter((r) => String(r.date) < '2026-03-15').sort((a, b) => (String(a.date) < String(b.date) ? -1 : 1)).at(-1)
    const after = own.filter((r) => String(r.date) > '2026-03-15').sort((a, b) => (String(a.date) < String(b.date) ? -1 : 1))[0]
    if (!before || !after || after.replacement === true || typeof before.value !== 'number' || typeof after.value !== 'number' || after.value <= before.value) continue
    // Der spätere Stand liegt über dem Startstand des zweiten Geräts (der Hälfte des früheren).
    const running = Math.round(((before.value + after.value) / 2) * 10) / 10
    const first = { id: `${String(m.id)}@a`, meterId: m.id, date: '2026-03-15', value: 0, replacement: true, oldEndValue: running }
    const second = { id: `${String(m.id)}@b`, meterId: m.id, date: '2026-03-15', value: Math.round(before.value * 5) / 10, replacement: true, oldEndValue: 0 }
    right.push(first, second)
    reversed.push(second, first)
  }
  const stock = { ...straight, readings: reversed } as unknown as CompareStock
  ORDERED.set(stock, { ...straight, readings: right } as unknown as CompareStock)
  return { label: SAME_DAY_LABEL, stock, options: { asOf: COMPARE_TODAY, rotate: seed } }
}

// Derselbe Bestand mit den Wechseln in der wirklichen Reihenfolge. Er läuft eigens durch den Vergleich: 0.29.0 rechnete ihn
// richtig, also darf dort nichts abweichen. Sonst deckte der Eintrag der Liste einen Fehler, der an jedem Tag mit zwei
// Wechseln greift, denn er misst den umgekehrten Bestand nur an diesem.
export const SAME_DAY_ORDERED_LABEL = 'Zählerwechsel am selben Tag, richtig eingetragen'
export function sameDayOrderedCase(seed: number): CompareCase {
  const made = sameDaySwapCase(seed)
  return { label: SAME_DAY_ORDERED_LABEL, stock: orderedOf(made.stock) ?? made.stock, options: made.options }
}
// Das alte Gerät wird zur Prüfung ausgebaut und am selben Tag wieder eingebaut; das Ersatzgerät lief dazwischen 0,2. Richtig
// eingetragen (vom laufenden Stand auf 0, dann von 0,2 auf den laufenden Stand). Umgekehrt gelesen schlössen die Stände
// lückenlos aneinander an, und doch ist es falsch: Die gespeicherte Reihenfolge springt nirgends zurück und bleibt.
export const SAME_DAY_BACK_LABEL = 'Zählerwechsel am selben Tag, altes Gerät zurück'
export function sameDayBackCase(seed: number): CompareCase {
  const straight = baseCompareStock(seed * 3)
  const all = (straight.readings as unknown as Loose[]) ?? []
  const readings: Loose[] = [...all]
  for (const m of (straight.meters as unknown as Loose[]) ?? []) {
    const own = all.filter((r) => r.meterId === m.id)
    const before = own.filter((r) => String(r.date) < '2026-03-15').sort((a, b) => (String(a.date) < String(b.date) ? -1 : 1)).at(-1)
    const after = own.filter((r) => String(r.date) > '2026-03-15').sort((a, b) => (String(a.date) < String(b.date) ? -1 : 1))[0]
    if (!before || !after || after.replacement === true || typeof before.value !== 'number' || typeof after.value !== 'number' || after.value <= before.value) continue
    const running = Math.round(((before.value + after.value) / 2) * 10) / 10
    readings.push({ id: `${String(m.id)}@a`, meterId: m.id, date: '2026-03-15', value: 0, replacement: true, oldEndValue: running },
      { id: `${String(m.id)}@b`, meterId: m.id, date: '2026-03-15', value: running, replacement: true, oldEndValue: 0.2 })
  }
  return { label: SAME_DAY_BACK_LABEL, stock: { ...straight, readings } as unknown as CompareStock, options: { asOf: COMPARE_TODAY, rotate: seed } }
}

// Der Bestand der Gegenprobe der Verteilung bzw. die Wohnung mit Zimmern zu einem Startwert, mit ihrem Zeitraum.
export function distributionCase(seed: number, kind: 'Verteilung' | 'Zimmer' = 'Verteilung'): CompareCase {
  const made = (kind === 'Zimmer' ? roomStock : distributionStock)(seed)
  return { label: kind, stock: made.source, options: { asOf: `${Number(made.period.to.slice(0, 4)) + 2}-03-15`, period: made.period, distributionOnly: true } }
}
// Ein Erzeuger aus `BRANCH_STOCKS` zu einem Startwert.
export function branchCase(name: string, seed: number): CompareCase {
  const make = BRANCH_STOCKS[name]
  if (!make) throw new Error(`BRANCH_STOCKS kennt „${name}“ nicht`)
  const made = make(seed)
  return { label: name, stock: made.source, options: { asOf: BRANCH_STOCK_TODAY, ...(made.year === undefined ? { rotate: seed } : { year: made.year }) } }
}

// Alle Bestände, die ein Startwert durch den Vergleich schickt:
//   - der Zufallsbestand dieses Laufs (Mietkonto, Steuer, Abschlüsse, offene Posten), ein Kalenderjahr im Umlauf;
//   - der Bestand der Gegenprobe der Verteilung (jeder zweite Startwert) und die Wohnung mit Zimmern (#1338, #1340), je ihr eigener Zeitraum
//     zwischen 2016 und 2031 mit eigenem Rhythmus, gerechnet zum Tag gut ein Jahr nach seinem Ende; dort nur, was an der
//     Verteilung hängt (`distributionOnly`), denn sie tragen keine Zahlungen;
//   - jeder Erzeuger aus `BRANCH_STOCKS` bei jedem achten Startwert (`runsBranch`) (eigene Heizkostenabrechnung, § 5a, Gewerbe, Umsatzsteuer und was dort noch
//     dazukommt): Ein neuer Eintrag läuft ohne Änderung hier mit.
export function compareCases(seed: number): CompareCase[] {
  const cases: CompareCase[] = [{ label: 'Zufallsbestand', stock: randomCompareStock(seed), options: { asOf: COMPARE_TODAY, rotate: seed } }]
  // Der große Bestand der Verteilung bei jedem zweiten Startwert (er kostet so viel wie alle übrigen zusammen), und zwar
  // so, dass jede der acht Dateien der CI ihn bei der Hälfte ihrer Startwerte bekommt.
  if ((Math.floor(seed / 8) + seed) % 2 === 1) cases.push(distributionCase(seed))
  cases.push(distributionCase(seed, 'Zimmer'))
  for (const name of Object.keys(BRANCH_STOCKS).sort()) if (runsBranch(name, seed)) cases.push(branchCase(name, seed))
  // Zwei Zählerwechsel am selben Tag, umgekehrt eingetragen (#1361), bei jedem achten Startwert wie ein Erzeuger oben.
  if (runsBranch(SAME_DAY_LABEL, seed)) cases.push(sameDaySwapCase(seed))
  // Dazu derselbe Bestand richtig eingetragen und der Wiedereinbau des alten Geräts: Beide rechnete 0.29.0 richtig.
  if (runsBranch(SAME_DAY_ORDERED_LABEL, seed)) cases.push(sameDayOrderedCase(seed))
  if (runsBranch(SAME_DAY_BACK_LABEL, seed)) cases.push(sameDayBackCase(seed))
  return cases
}
