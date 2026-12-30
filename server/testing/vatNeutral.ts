// Wächter „wer keine Umsatzsteuer hat, merkt nichts“ (Umsatzsteuer Stufe 1, Plan Task S1-1.1, Entscheidung E11).
//
// Ein Test kann `main` nicht zur Laufzeit rechnen. Deshalb hält server/scripts/vat-neutral-fixture.mjs einmal am Abzweig
// des Sammelzweigs fest, was jeder Bestand ohne Umsatzsteuer ergibt (server/test/fixtures/vat-neutral/*.json), und
// vat-neutral.test.ts vergleicht danach mit dem heutigen Code, nachdem die neuen, nur hinzukommenden Pfade entfernt sind
// (`stripVatPaths`). Erlaubt ist nur, was die Liste dort nennt; jede andere Abweichung ist eine Zahl, die ein Vermieter ohne
// Umsatzsteuer anders sähe.
//
// Bestände: die Fixtures des Prüfkatalogs (fixtures/settlement, Kalenderjahr laut expected.json) und Zufallsbestände des
// Steuer-Generators (taxStock.ts) mit festem Startwert, samt Zahlungsvielfalt. Gerechnet wird je Bestand die Abrechnung
// jedes Zeitraums, die Anschreiben mit den Vorgaben, ihre beiden Exporte und der gestempelte Stand, der Vergleich mit ihm
// (`compareWithFrozen`), die Übersichts-CSV „Ergebnis je Mieter“ offen und aus dem Stand, das Mietkonto, die Steuerübersicht
// jedes Jahres und „Demnächst fällig“ mit festem Tag. Bei den Zufallsbeständen dazu die offenen Posten aus den gestempelten
// Ständen aller Zeiträume samt Zahlungen (`claimsOfStock`) und je Mietverhältnis die Mieterhöhung (`planRentIncrease`,
// `nextRentEvents`) am festen Tag (Integrationsdurchsicht Geld S1-10, S2).
//
// Bei jedem Umstellen des Sammelzweigs auf `main` wird die Fixture in einem Worktree von `main` neu erzeugt (E11).
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { computeSettlement, rentLedger, taxReport, taxReportFor } from '../src/calc.ts'
import { settlementExportCsv, settlementExportJson } from '../src/settlementExport.ts'
import { stampFrozen } from '../src/frozenStand.ts'
import { compareWithFrozen } from '../src/settlementDiff.ts'
import { frozenOverviewOf, operatingRows, overviewCsv, overviewOf, overviewPart } from '../src/tenantOverview.ts'
import { heatingSnapshotFor, snapshotFor, snapshotFromDb } from '../src/snapshot.ts'
import { upcomingDeadlines } from '../src/upcomingDeadlines.ts'
import { claimsOfStock } from '../src/settlementClaims.ts'
import { nextRentEvents, planRentIncrease } from '../src/rentIncrease.ts'
import { lettersOf, type LetterSource } from '../../shared/letter.ts'
import type { Db } from '../src/store.ts'
import { CALENDAR_RULES, periodKey, periodOfKey } from '../../shared/period.ts'
import { HEATING_CATEGORY } from '../../shared/heating.ts'
import { makeRng, randomTaxStock, TAX_STOCK_PROPERTY, TAX_STOCK_YEARS, withPaymentVariety } from './taxStock.ts'

const TEST_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'test')
export const VAT_NEUTRAL_DIR = path.join(TEST_DIR, 'fixtures', 'vat-neutral')
const SETTLEMENT_DIR = path.join(TEST_DIR, 'fixtures', 'settlement')

// Der feste Tag für „Demnächst fällig“ und die Fassung im gestempelten Stand: Beides darf nicht vom Rechner abhängen.
export const NEUTRAL_TODAY = '2026-12-05'
const NEUTRAL_VERSION = 'vat-neutral'
// Startwerte der Zufallsbestände; mehr machen die Fixture größer, nicht klüger.
const TAX_SEEDS = [1, 2, 3, 4]

export type NeutralResult = Record<string, unknown>

// Die Namen aller Bestände, in fester Reihenfolge: `settlement/F01-…` und `tax/seed-1` usw.
export function neutralStocks(): string[] {
  const settlement = fs.readdirSync(SETTLEMENT_DIR, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => `settlement/${e.name}`).sort()
  return [...settlement, ...TAX_SEEDS.map((s) => `tax/seed-${s}`), 'heating/weg-d', 'heating/vorrat-unveraendert']
}

// Nur, was JSON trägt: Was beim Speichern ohnehin verschwände (`undefined`), soll den Vergleich nicht stören.
const plain = (x: unknown): unknown => JSON.parse(JSON.stringify(x))

// Die Anschreiben mit den Vorgaben von Mietfuchs je Statement (Durchsicht S4): ohne eigene Texte, Vermieter und Konto fest.
type LetterTenancy = LetterSource['tenancies'][number]
const letterTenancy = (t: { id: string; end: string | null; prepayments: LetterTenancy['prepayments']; heatingPrepayments?: LetterTenancy['heatingPrepayments']; tenantName?: string; start?: string; unitId?: string }): LetterTenancy =>
  ({ id: t.id, end: t.end, prepayments: t.prepayments, heatingPrepayments: t.heatingPrepayments, correspondenceAddress: '', letterSalutation: '', tenantName: t.tenantName, start: t.start, unitId: t.unitId })
function lettersFor(settlement: ReturnType<typeof computeSettlement>, tenancies: readonly LetterTenancy[]): unknown {
  return plain(lettersOf(settlement, {
    settings: { landlordName: 'Vermieter', iban: '', paymentDeadlineDays: 30 },
    property: null, tenancies, installation: {}, propertyTexts: {}, own: {}, asOf: NEUTRAL_TODAY,
  }))
}

// Die Übersicht „Ergebnis je Mieter“ als CSV (Durchsicht M3): offen aus der Rechnung mit den Anschreiben und abgeschlossen
// aus dem gestempelten Stand über den Leser (`frozenOverviewOf`), je mit festem Rahmen.
type Computed = ReturnType<typeof computeSettlement>
const OVERVIEW_PERIOD = (s: Computed) => ({ key: s.period.key, from: s.period.from, to: s.period.to, label: s.period.key })
function overviewFiles(settlement: Computed, letters: unknown, stand: unknown, property: { id: string; name: string }): { open: string; closed: string } {
  const year = Number(settlement.period.from.slice(0, 4))
  const ctx = (state: { kind: 'draft' } | { kind: 'closed'; closedAt: string }) => ({ kind: 'operating' as const, plantName: null, periodLabel: settlement.period.key, state, scope: 'all' as const })
  const file = (state: { kind: 'draft' } | { kind: 'closed'; closedAt: string }, rows: ReturnType<typeof operatingRows>) =>
    overviewCsv(overviewOf('property', year, [overviewPart(property, OVERVIEW_PERIOD(settlement), state, rows)]))
  const draft = { kind: 'draft' } as const
  const open = file(draft, operatingRows({ statements: settlement.statements, letters: letters as Parameters<typeof operatingRows>[0]['letters'], notSettled: settlement.notSettled }, ctx(draft)))
  const read = frozenOverviewOf(stand)
  const closedState = { kind: 'closed', closedAt: `${NEUTRAL_TODAY}T00:00:00.000Z` } as const
  const closed = 'problem' in read ? `Problem: ${read.problem}` : file(closedState, operatingRows(read, ctx(closedState)))
  return { open, closed }
}

// Der Vergleich mit dem gestempelten Stand (Durchsicht M3): unverändert (keine Abweichung) und mit jedem Saldo um 1,00 €
// verschoben (eine Abweichung je Mieter, ohne Angaben der Umsatzsteuer).
function comparisons(settlement: Computed, stand: unknown): unknown {
  const shifted = { ...settlement, statements: settlement.statements.map((st) => ({ ...st, balanceCents: st.balanceCents + 100 })) }
  return {
    same: plain(compareWithFrozen(stand, settlement, '2099-12-31', NEUTRAL_TODAY)),
    shifted: plain(compareWithFrozen(stand, shifted, '2099-12-31', NEUTRAL_TODAY)),
  }
}

function settlementParts(settlement: Computed, property: { id: string; name: string }, tenancies: readonly LetterTenancy[]): NeutralResult {
  const exportable = { ...settlement, closed: null, letters: {} }
  const letters = lettersFor(settlement, tenancies)
  const stand = stampFrozen({ ...settlement, letters: {} }, NEUTRAL_VERSION)
  return {
    letters,
    settlement: plain(settlement),
    exportJson: plain(settlementExportJson(exportable, property)),
    exportCsv: settlementExportCsv(exportable),
    stand: plain(stand),
    compare: comparisons(settlement, stand),
    overviewCsv: overviewFiles(settlement, letters, stand, property),
  }
}

function fromSettlementFixture(name: string): NeutralResult {
  const dir = path.join(SETTLEMENT_DIR, name)
  const read = (): Db => JSON.parse(fs.readFileSync(path.join(dir, 'db.json'), 'utf8'))
  const expected: { year: number } = JSON.parse(fs.readFileSync(path.join(dir, 'expected.json'), 'utf8'))
  const snapshot = snapshotFromDb(read(), expected.year)
  return {
    year: expected.year,
    ...settlementParts(computeSettlement(snapshot, { asOf: NEUTRAL_TODAY }), { id: 'objekt-1', name }, read().tenancies.map(letterTenancy)),
    ledger: plain(rentLedger(snapshotFromDb(read(), expected.year), { asOf: NEUTRAL_TODAY })),
    tax: plain(taxReport(snapshotFromDb(read(), expected.year), undefined, { asOf: NEUTRAL_TODAY })),
  }
}

function fromTaxSeed(seed: number): NeutralResult {
  const stock = randomTaxStock(makeRng(seed))
  const source = withPaymentVariety(stock.source, seed)
  const periods: NeutralResult = {}
  for (const p of stock.periods) {
    const snapshot = snapshotFor(source, TAX_STOCK_PROPERTY, p)
    periods[p.key] = {
      ...settlementParts(computeSettlement(snapshot, { asOf: NEUTRAL_TODAY }), { id: TAX_STOCK_PROPERTY, name: `seed-${seed}` }, source.tenancies.map(letterTenancy)),
      ledger: plain(rentLedger(snapshotFor(source, TAX_STOCK_PROPERTY, p), { asOf: NEUTRAL_TODAY })),
    }
  }
  const tax: NeutralResult = {}
  for (const year of TAX_STOCK_YEARS) tax[String(year)] = plain(taxReportFor(source, TAX_STOCK_PROPERTY, year, undefined, { asOf: NEUTRAL_TODAY }))
  // Offene Posten: jeder Zeitraum abgeschlossen und versandt am festen Tag, mit den Zahlungen des Bestands.
  const closedAt = `${NEUTRAL_TODAY}T00:00:00.000Z`
  const closedSettlements = stock.periods.map((p) => ({
    propertyId: TAX_STOCK_PROPERTY, period: p.key, closedAt, sentAt: NEUTRAL_TODAY,
    settlement: stampFrozen({ ...computeSettlement(snapshotFor(source, TAX_STOCK_PROPERTY, p), { asOf: NEUTRAL_TODAY }), letters: {} }, NEUTRAL_VERSION),
  }))
  const claims = claimsOfStock({
    properties: [{ id: TAX_STOCK_PROPERTY, periodRules: stock.rules }], heatingPlants: [], closedSettlements, closedHeatingSettlements: [], payments: source.payments.map((p) => ({ ...p, kind: p.kind ?? 'rent' })),
  })
  // Mieterhöhung je Mietverhältnis: Vergleichsmiete mit allen Bestätigungen und festen Angaben, dazu die nächsten Ereignisse.
  const rentIncrease: NeutralResult = {}
  for (const t of source.tenancies) {
    const unit = source.units.find((u) => u.id === t.unitId)
    if (!unit) continue
    const plan = planRentIncrease({
      today: NEUTRAL_TODAY, tenancy: { ...t, rentKind: 'free', rentIncreaseExcluded: false }, unit, property: { rentCapReduced: null, state: null, tightMarket: null },
      request: { kind: 'comparison', allStepsEntered: true, residential: true, noThirdPartyFunds: true, rentCap: 'no', comparisonCentsPerM2: 1000, operatingCostsCents: 0 },
    })
    rentIncrease[t.id] = { plan: plain(plan), events: plain(nextRentEvents({ today: NEUTRAL_TODAY, tenancy: { ...t, rentKind: 'free', rentIncreaseExcluded: false }, state: null, increases: [] })) }
  }
  const upcoming = upcomingDeadlines({
    rules: stock.rules,
    tenancies: source.tenancies,
    units: source.units,
    state: null,
    rentIncreases: [],
    costPeriods: new Set(source.costItems.map((c) => c.period)),
    costItems: source.costItems,
    booksFuel: () => false,
    closed: [],
    meters: [],
    readings: [],
    deposits: [],
  }, NEUTRAL_TODAY)
  return { periods, tax, upcoming: plain(upcoming), claims: plain(claims), rentIncrease }
}

// Durchsicht Geld S2 (#316, S1-6d): eine getrennte Heizkostenabrechnung (Weg d) ohne Umsatzsteuer. Heizperiode ab Mai,
// zwei Mieter mit Heizstaffel, Messdienst nach Fläche und Einzelbeträgen; dazu die Abrechnungen des Objekts 2025 und 2026,
// die die Monate vor und nach dem Wechsel der Heizvorauszahlung kennen. Nur Felder, die es am Abzweig schon gibt.
type HeatingSource = Parameters<typeof snapshotFor>[0]
function wegDSource(): HeatingSource {
  const tenancy = (id: string, unitId: string, monthlyCents: number) => ({
    id, unitId, tenantName: id, persons: 1, personHistory: [{ from: '2024-01-01', persons: 1 }], start: '2024-01-01', end: id === 'B' ? '2026-02-28' : null,
    prepayments: [{ from: '2024-01', monthlyCents: 30000 }, { from: '2025-05', monthlyCents: 17700 }],
    prepaymentOverrides: {}, baseRents: [], heatingPrepayments: [{ from: '2025-05', monthlyCents }], heatingPrepaymentOverrides: [],
  })
  const heating = (id: string, period: string, amountCents: number, over: Record<string, unknown> = {}) => ({
    id, propertyId: 'objekt-1', period: periodKey(period), category: HEATING_CATEGORY, description: id, amountCents, key: 'area', heatingPlantId: 'hp1', ...over,
  })
  const other = (id: string, period: string, category: string, amountCents: number) => ({ id, propertyId: 'objekt-1', period: periodKey(period), category, description: id, amountCents, key: 'area' })
  return {
    properties: [{ id: 'objekt-1', kind: 'mfh', cableBuiltBeforeDec2021: null, periodRules: CALENDAR_RULES }],
    units: [
      { id: 'u1', propertyId: 'objekt-1', name: 'EG', areaM2: 60, participates: true },
      { id: 'u2', propertyId: 'objekt-1', name: 'OG', areaM2: 40, participates: true },
    ],
    tenancies: [tenancy('A', 'u1', 12300), tenancy('B', 'u2', 8100)],
    costItems: [
      heating('Messdienst', '2025-05', 150001),
      heating('Einzelbeträge', '2025-05', 90000, { key: 'amounts', tenancyAmounts: { A: 48790, B: 30001 } }),
      other('Grundsteuer 2025', '2025-01', 'Grundsteuer', 50003),
      other('Grundsteuer 2026', '2026-01', 'Grundsteuer', 51007),
    ],
    meters: [], readings: [], payments: [], closedSettlements: [],
    heatingPlants: [{
      id: 'hp1', propertyId: 'objekt-1', name: 'Gas', method: 'service', source: 'building', energy: 'gas', devicesRemote: 'unknown',
      devicesInstalledAfter2021: 'unknown', newDevicesInstall: null, units: null, periodStartMonth: 5, periodChanges: [],
      separateSpans: [{ from: '2025-05', until: null }], separateSettlement: true,
    }],
  } as unknown as HeatingSource
}

function fromWegD(): NeutralResult {
  const source = wegDSource()
  const property = { id: 'objekt-1', name: 'weg-d' }
  const letters = source.tenancies.map(letterTenancy)
  const heatingPeriod = periodOfKey({ startMonth: 5, changes: [] }, periodKey('2025-05'))
  const heatingSnapshot = heatingPeriod ? heatingSnapshotFor(source, 'objekt-1', 'hp1', heatingPeriod) : null
  if (!heatingSnapshot) throw new Error('Weg d: keine Heizperiode 2025/2026')
  const out: NeutralResult = { heating: settlementParts(computeSettlement(heatingSnapshot, { asOf: NEUTRAL_TODAY }), property, letters) }
  for (const year of ['2025', '2026']) {
    const period = periodOfKey(CALENDAR_RULES, periodKey(`${year}-01`))
    if (!period) throw new Error(`Weg d: kein Zeitraum ${year}`)
    out[year] = {
      ...settlementParts(computeSettlement(snapshotFor(source, 'objekt-1', period), { asOf: NEUTRAL_TODAY }), property, letters),
      ledger: plain(rentLedger(snapshotFor(source, 'objekt-1', period), { asOf: NEUTRAL_TODAY })),
    }
  }
  return out
}

// Durchsicht B2 (#316): Heizöl im Vorrat ohne Umsatzsteuer, Anfangs- gleich Endbestand und keine Lieferung. Mit der Steuer
// entstand hier eine Gegenbuchung über 0,00 € beim Vermieter, die es am Abzweig nicht gibt. Nur Felder, die es dort schon gibt.
function stockUnchangedSource(): HeatingSource {
  const tenancy = (id: string, unitId: string) => ({
    id, unitId, tenantName: id, persons: 1, personHistory: [{ from: '2024-01-01', persons: 1 }], start: '2024-01-01', end: null,
    prepayments: [{ from: '2024-01', monthlyCents: 25000 }], prepaymentOverrides: {}, baseRents: [],
  })
  return {
    properties: [{ id: 'objekt-1', kind: 'mfh', cableBuiltBeforeDec2021: null, periodRules: CALENDAR_RULES }],
    units: [
      { id: 'u1', propertyId: 'objekt-1', name: 'EG', areaM2: 60, participates: true },
      { id: 'u2', propertyId: 'objekt-1', name: 'OG', areaM2: 40, participates: true },
    ],
    tenancies: [tenancy('A', 'u1'), tenancy('B', 'u2')],
    costItems: [
      { id: 'Wartung', propertyId: 'objekt-1', period: periodKey('2025-01'), category: HEATING_CATEGORY, description: 'Heizöl Nachberechnung', amountCents: 20001, key: 'area', heatingPlantId: 'hp1', heatingPart: 'fuel' },
      { id: 'Grundsteuer', propertyId: 'objekt-1', period: periodKey('2025-01'), category: 'Grundsteuer', description: 'Grundsteuer', amountCents: 50003, key: 'area' },
    ],
    meters: [], readings: [], payments: [], closedSettlements: [],
    heatingPlants: [{
      id: 'hp1', propertyId: 'objekt-1', name: 'Öl', method: 'manual', source: 'building', energy: 'oil', devicesRemote: 'unknown',
      devicesInstalledAfter2021: 'unknown', newDevicesInstall: null, units: null,
    }],
    heatingPeriodRows: [{
      plantId: 'hp1', period: periodKey('2025-01'), dhwMethod: null, dhwUnmeasurable: null, stockUnit: 'l',
      openingQuantity: 2000, openingCostCents: 238000, openingEmissionsKg: 5352.6, openingCo2Cents: 0, openingInvoicedBefore2023: true,
      openingAlreadySettled: false, closingQuantity: 2000, closingMeasuredOn: '2025-12-31',
    }],
    fuelDeliveries: [],
  } as unknown as HeatingSource
}

function fromStockUnchanged(): NeutralResult {
  const source = stockUnchangedSource()
  const period = periodOfKey(CALENDAR_RULES, periodKey('2025-01'))
  if (!period) throw new Error('Vorrat: kein Zeitraum 2025')
  return settlementParts(computeSettlement(snapshotFor(source, 'objekt-1', period), { asOf: NEUTRAL_TODAY }), { id: 'objekt-1', name: 'vorrat-unveraendert' }, source.tenancies.map(letterTenancy))
}

// Alles, was ein Bestand ohne Umsatzsteuer ergibt.
export function neutralProjection(stock: string): NeutralResult {
  const [kind, name] = stock.split('/')
  if (kind === 'settlement' && name !== undefined) return fromSettlementFixture(name)
  const seed = /^seed-(\d+)$/.exec(name ?? '')?.[1]
  if (kind === 'tax' && seed !== undefined) return fromTaxSeed(Number(seed))
  if (stock === 'heating/weg-d') return fromWegD()
  if (stock === 'heating/vorrat-unveraendert') return fromStockUnchanged()
  throw new Error(`Unbekannter Bestand: ${stock}`)
}

// Pfade, die mit der Umsatzsteuer hinzukommen (Plan Task S1-1.1). Sie fehlen in der Fixture und werden vor dem Vergleich
// entfernt; was sie enthalten, prüfen die eigenen Tests (etwa „charge entspricht den alten Feldern“).
// `checkOnly` am Rechtswert (Durchsicht von S1-3, S1): additiv, sagt nur, dass der Regelsatz in der CO₂-Prüfung bloß geprüft wurde.
// Die Platzhalter der Rechnung (S1-6b) stehen in jedem Anschreiben unter `values`, ohne Umsatzsteuer leer.
const VAT_KEYS = new Set(['charge', 'invoice', 'inputVatCents', 'sollVatCents', 'paidVatCents', 'vatNotYet', 'checkOnly', 'Rechnungsnummer', 'SteuernummerVermieter', 'ErgebnisNetto', 'ErgebnisUmsatzsteuer'])
// Werte, die sich mit Stufe 1 ausdrücklich ändern dürfen (E11): die Fassung des Abrechnungs-JSON und des eingefrorenen Stands.
const VERSION_KEYS = new Set(['version', 'mietfuchsFormat'])
// Pfade anderer Funktionen, die nach dem Erzeugen der Fixture hinzukamen (#945: Block `backPaymentDebit` im Anschreiben). Sie
// werden nur übergangen, solange die Fixture sie nicht kennt; nach dem nächsten Erzeugen auf `main` werden sie verglichen.
// `paymentIds` (#1004): die Zahlungen eines bezahlten Monats im Mietkonto, Kennungen ohne Geld. `creditOffset` (#1013): Block
// der Aufrechnung im Anschreiben, nur Text; gewählt ist sie in keinem Golden-Bestand. `areaBasisM2` (#1101): die Fläche der
// Verteilbasis nach Wohnfläche oben in Abrechnung und Stand, für die Auswertung „Betriebskosten je m²“; keine Zahl der
// Abrechnung ändert sich; ebenso `areaBasisMissingUnits` (Durchsicht #1101, 5), die Einheiten ohne Fläche darin.
const LATER_KEYS = new Set(['backPaymentDebit', 'paymentIds', 'creditOffset', 'areaBasisM2', 'areaBasisMissingUnits'])
// `finding`, `todo`, `reason` (#1014): die Teile eines Hinweises (Objekt mit `code` und `level`), dieselben Sätze wie sein
// Text, und der wird weiter verglichen. Nur an Hinweisen übergangen; `reason` heißt auch anderswo ein Feld.
const NOTICE_PART_KEYS = new Set(['finding', 'todo', 'reason'])
const isNotice = (x: object): boolean => 'code' in x && 'level' in x

// Die Übersichts-CSV hat seit S1-6c neun Spalten mehr am Ende (Kopf mit Namen, ohne Umsatzsteuer leer). Nur sie dürfen
// abweichen: Ausdrücklich geprüft, dass der Kopf genau diese Namen trägt und jede übrige Zeile dort leer ist; sonst bleibt die
// Datei unverändert und der Vergleich schlägt fehl.
export const OVERVIEW_VAT_COLUMNS = ['Kosten netto (EUR)', 'steuerfrei (EUR)', 'Umsatzsteuer auf Kosten (EUR)', 'Vorauszahlungen netto (EUR)',
  'Umsatzsteuer auf Vorauszahlungen (EUR)', 'Ergebnis netto (EUR)', 'Umsatzsteuer im Ergebnis (EUR)', 'Rechnungsnummer', 'E-Rechnung']
export function withoutVatColumns(csv: string): string {
  const lines = csv.split('\r\n')
  const cut = lines.map((line, i) => {
    if (line === '') return line
    const cells = line.split(';')
    const tail = cells.slice(-OVERVIEW_VAT_COLUMNS.length)
    const ok = i === 0 ? tail.join(';') === OVERVIEW_VAT_COLUMNS.join(';') : tail.every((c) => c === '')
    return ok ? cells.slice(0, -OVERVIEW_VAT_COLUMNS.length).join(';') : null
  })
  return cut.some((l) => l === null) ? csv : cut.join('\r\n')
}

function strip(x: unknown, fixture: unknown, key = ''): unknown {
  if (key === 'overviewCsv' && x !== null && typeof x === 'object') {
    return Object.fromEntries(Object.entries(x).map(([k, v]) => [k, typeof v === 'string' && !v.startsWith('Problem') ? withoutVatColumns(v) : v]))
  }
  if (Array.isArray(x)) return x.map((v, i) => strip(v, Array.isArray(fixture) ? fixture[i] : undefined))
  if (x === null || typeof x !== 'object') return x
  const f = fixture !== null && typeof fixture === 'object' && !Array.isArray(fixture) ? fixture as Record<string, unknown> : {}
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(x)) {
    if (VAT_KEYS.has(k) || (LATER_KEYS.has(k) && !(k in f)) || (NOTICE_PART_KEYS.has(k) && isNotice(x) && !(k in f))) continue
    // Der Rechtsstand (`legalBasis.asOf` = LAW_AS_OF) folgt jedem neuen Wert im Register (#982: 18.12.2026), nicht der
    // Umsatzsteuer; er nimmt wie die Fassung den Wert der Fixture an, bis sie auf `main` neu erzeugt ist.
    const asOfOfLaw = key === 'legalBasis' && k === 'asOf'
    out[k] = (VERSION_KEYS.has(k) || asOfOfLaw) && k in f ? f[k] : strip(v, f[k], k)
  }
  return out
}

// Der heutige Stand ohne die neuen Pfade; `version` und `mietfuchsFormat` nehmen den Wert der Fixture an.
export function stripVatPaths(r: NeutralResult, fixture: NeutralResult): NeutralResult {
  return strip(r, fixture) as NeutralResult
}

export const fixtureFile = (stock: string): string => path.join(VAT_NEUTRAL_DIR, `${stock.replace('/', '--')}.json`)

export function readNeutralFixture(stock: string): NeutralResult {
  return JSON.parse(fs.readFileSync(fixtureFile(stock), 'utf8'))
}

export function writeNeutralFixtures(): string[] {
  fs.mkdirSync(VAT_NEUTRAL_DIR, { recursive: true })
  const written: string[] = []
  for (const stock of neutralStocks()) {
    fs.writeFileSync(fixtureFile(stock), JSON.stringify(neutralProjection(stock)) + '\n', 'utf8')
    written.push(fixtureFile(stock))
  }
  return written
}

// Der Zufallsbestand hinter `tax/seed-<n>`, aus derselben Folge wie beim Festhalten
export const taxStockOfSeed = (seed: number): ReturnType<typeof randomTaxStock> => randomTaxStock(makeRng(seed))
