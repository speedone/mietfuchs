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
// jedes Zeitraums, die Anschreiben mit den Vorgaben, ihre beiden Exporte und der gestempelte Stand, das Mietkonto, die Steuerübersicht jedes Jahres und
// „Demnächst fällig“ mit festem Tag.
//
// Bei jedem Umstellen des Sammelzweigs auf `main` wird die Fixture in einem Worktree von `main` neu erzeugt (E11).
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { computeSettlement, rentLedger, taxReport, taxReportFor } from '../src/calc.ts'
import { settlementExportCsv, settlementExportJson } from '../src/settlementExport.ts'
import { stampFrozen } from '../src/frozenStand.ts'
import { snapshotFor, snapshotFromDb } from '../src/snapshot.ts'
import { upcomingDeadlines } from '../src/upcomingDeadlines.ts'
import { lettersOf, type LetterSource } from '../../shared/letter.ts'
import type { Db } from '../src/store.ts'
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
  return [...settlement, ...TAX_SEEDS.map((s) => `tax/seed-${s}`)]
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

function settlementParts(settlement: ReturnType<typeof computeSettlement>, property: { id: string; name: string }, tenancies: readonly LetterTenancy[]): NeutralResult {
  const exportable = { ...settlement, closed: null, letters: {} }
  return {
    letters: lettersFor(settlement, tenancies),
    settlement: plain(settlement),
    exportJson: plain(settlementExportJson(exportable, property)),
    exportCsv: settlementExportCsv(exportable),
    stand: plain(stampFrozen({ ...settlement, letters: {} }, NEUTRAL_VERSION)),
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
  const upcoming = upcomingDeadlines({
    rules: stock.rules,
    tenancies: source.tenancies,
    units: source.units,
    state: null,
    rentIncreases: [],
    costPeriods: new Set(source.costItems.map((c) => c.period)),
    costItems: source.costItems,
    closed: [],
    meters: [],
    readings: [],
    deposits: [],
  }, NEUTRAL_TODAY)
  return { periods, tax, upcoming: plain(upcoming) }
}

// Alles, was ein Bestand ohne Umsatzsteuer ergibt.
export function neutralProjection(stock: string): NeutralResult {
  const [kind, name] = stock.split('/')
  if (kind === 'settlement' && name !== undefined) return fromSettlementFixture(name)
  const seed = /^seed-(\d+)$/.exec(name ?? '')?.[1]
  if (kind === 'tax' && seed !== undefined) return fromTaxSeed(Number(seed))
  throw new Error(`Unbekannter Bestand: ${stock}`)
}

// Pfade, die mit der Umsatzsteuer hinzukommen (Plan Task S1-1.1). Sie fehlen in der Fixture und werden vor dem Vergleich
// entfernt; was sie enthalten, prüfen die eigenen Tests (etwa „charge entspricht den alten Feldern“).
// `checkOnly` am Rechtswert (Durchsicht von S1-3, S1): additiv, sagt nur, dass der Regelsatz in der CO₂-Prüfung bloß geprüft wurde.
// Die Platzhalter der Rechnung (S1-6b) stehen in jedem Anschreiben unter `values`, ohne Umsatzsteuer leer.
const VAT_KEYS = new Set(['charge', 'invoice', 'inputVatCents', 'sollVatCents', 'paidVatCents', 'vatNotYet', 'checkOnly', 'Rechnungsnummer', 'SteuernummerVermieter', 'ErgebnisNetto', 'ErgebnisUmsatzsteuer'])
// Werte, die sich mit Stufe 1 ausdrücklich ändern dürfen (E11): die Fassung des Abrechnungs-JSON und des eingefrorenen Stands.
const VERSION_KEYS = new Set(['version', 'mietfuchsFormat'])

function strip(x: unknown, fixture: unknown): unknown {
  if (Array.isArray(x)) return x.map((v, i) => strip(v, Array.isArray(fixture) ? fixture[i] : undefined))
  if (x === null || typeof x !== 'object') return x
  const f = fixture !== null && typeof fixture === 'object' && !Array.isArray(fixture) ? fixture as Record<string, unknown> : {}
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(x)) {
    if (VAT_KEYS.has(k)) continue
    out[k] = VERSION_KEYS.has(k) && k in f ? f[k] : strip(v, f[k])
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
