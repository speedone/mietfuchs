// Vergleichslauf alt gegen neu (#1339, Umbau des Rechenkerns, Schritt 2).
//
// Derselbe Bestand geht durch einen festgehaltenen Stand des Rechenkerns (scripts/kernel-bundle.mjs) und durch den
// Quelltext von heute. Jede Ausgabe, die ein Vermieter zu sehen bekommt, wird Wert für Wert verglichen: Abrechnung,
// Heizkostenabrechnung, Mietkonto und Auszug, Steuer, Verbrauch, offene Posten, CO₂-Blatt, Rechnung, Export, Probelauf,
// Nachberechnung, dazu die Rohwerte der Verteilung vor der Rundung (`onAllocation`) und was jeder Leser aus einem
// eingefrorenen Abschluss liest. Zahlen gelten nur als gleich, wenn sie bitgleich sind (`Object.is`); ein Rohwert, der
// in der letzten Stelle abweicht, ist eine Abweichung.
//
// **Beide Seiten bekommen denselben Tag** (`asOf`, dazu `NKA_TEST_TODAY` für die Stellen, die „heute“ selbst fragen),
// sonst wichen Reife und Fristen ab. Jede Seite bekommt eine eigene Kopie des Bestands.
//
// **Zwei Stände, zwei Maßstäbe.**
//   - `kernBasis` (Kern unmittelbar vor dem Umbau): alles muss gleich sein, auch jeder Text. Die Liste gewollter
//     Abweichungen ist für ihn leer; ein Schritt des Umbaus, der eine Zahl bewusst ändert, trägt sie dort ein.
//   - `kern029` (v0.29.0): Verglichen werden Zahlen, Wahrheitswerte, Kennungen, Daten und der Aufbau, nur die Sätze nicht
//     (Zeichenketten unter `TEXT_KEYS`): 0.29.0 kennt neuere Hinweise nicht. Was sich seit 0.29.0 an Beträgen bewusst
//     geändert hat, steht in `ALLOWED_DIFFERENCES`, je mit Issue, Bedingung, einem Satz für den Vermieter und einem
//     Bestand, der es zeigt. Was 0.29.0 gar nicht kennt (die Nachberechnung), heißt „nicht vergleichbar“.
//
// **Gleich heißt nicht verglichen.** Lehnen beide Seiten eine Ausgabe mit derselben Meldung ab, oder ist sie auf beiden
// Seiten leer, ist sie gleich, trägt aber keine Zahl. Ein Lauf zählt deshalb getrennt, was Inhalt hatte (`filled`) und
// was beide ablehnten (`refused`).
//
// **Eine Ausnahme, die nichts mehr deckt oder zu viel deckt, fällt auf** (kernel-compare.test.ts): Jede muss an ihrem
// Bestand greifen, darf falsche Werte auf ihrem Pfad nicht decken, und die Zahl der Abweichungen, die sie über die
// Startwerte der CI deckt, steht fest.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import * as calc from '../src/calc.ts'
import * as snapshot from '../src/snapshot.ts'
import * as propertyMemo from '../src/propertyMemo.ts'
import * as ledgerStatements from '../src/ledgerStatements.ts'
import * as settlementClaims from '../src/settlementClaims.ts'
import * as unitConsumption from '../src/unitConsumption.ts'
import * as co2Sheet from '../src/co2Sheet.ts'
import * as invoice from '../src/invoice.ts'
import * as settlementExport from '../src/settlementExport.ts'
import * as frozenStand from '../src/frozenStand.ts'
import * as supplement from '../src/supplement.ts'
import * as readableDays from '../src/readableDays.ts'
import * as dryRun from '../src/db/dryRun.ts'
import * as dhw from '../src/dhw.ts'
import * as fuel from '../src/fuel.ts'
import * as co2Refund from '../src/co2Refund.ts'
import * as halfSplit from '../src/halfSplit.ts'
import * as outflow from '../src/outflow.ts'
import * as heating from '../src/heating.ts'
import * as co2 from '../src/co2.ts'
import * as ownedWindow from '../src/ownedWindow.ts'
import * as cheapRent from '../src/cheapRent.ts'
import * as rentAllocation from '../src/rentAllocation.ts'
import * as meterRest from '../src/meterRest.ts'
import * as caretaker from '../src/caretaker.ts'
import { DEFAULT_SETTINGS } from '../src/defaults.ts'
import { lettersOf } from '../../shared/letter.ts'
import { calendarYearPeriod, parsePeriodKey, periodLabel, periodsBetween, rulesOf, settlementDeadline, startYearOf } from '../../shared/period.ts'
import { plantRules } from '../../shared/heatingPeriod.ts'
import type { BillingPeriod, PeriodKey } from '../../shared/types.ts'
import type { Db } from '../src/store.ts'
import { COMPARE_TODAY, orderedOf, straightOf, type CompareStock } from './kernelStocks.ts'
import { statementHoldsAt, ALLOWED_DIFFERENCES } from './kernelDifferences.ts'

export { ALLOWED_DIFFERENCES }
export { COMPARE_TODAY, randomCompareStock, type CompareStock } from './kernelStocks.ts'

// Der Kern von heute, in derselben Form wie ein Bündel (`KERNEL_MODULES` in scripts/kernel-bundle.mjs).
export const CURRENT_KERNEL = { calc, snapshot, propertyMemo, ledgerStatements, settlementClaims, unitConsumption, co2Sheet, invoice, settlementExport, frozenStand, supplement, readableDays, heating, dhw, co2, co2Refund, halfSplit, fuel, ownedWindow, cheapRent, outflow, rentAllocation, meterRest, caretaker, dryRun }
export type Kernel = typeof CURRENT_KERNEL
export type KernelName = 'kernBasis' | 'kern029'

// Ein Bündel hat keine Typen; gelesen wird es über die des Kerns von heute. Ob es eine Funktion im Stand gibt, prüft
// `outputsOf` zur Laufzeit.
export const asKernel = (bundle: Record<string, unknown>): Kernel => bundle as unknown as Kernel

// Die Leser neben `snapshotFor` (offene Posten, Rechnung, Probelauf) verlangen den ganzen Bestand der Datenbank; was
// ihnen an einem Zufallsbestand fehlt, lesen sie als leer.
type Loose = Record<string, unknown>
const loose = <T>(value: unknown): T => value as T

const LETTER_SOURCE = { settings: { landlordName: 'V', iban: '', paymentDeadlineDays: 30 }, property: null, tenancies: [], installation: {}, propertyTexts: {}, own: {}, asOf: COMPARE_TODAY }

// Der Rhythmus einer Anlage; einem Bestand aus einem Erzeuger dürfen die Angaben fehlen (dann der des Objekts).
const rhythmOf = (plant: Loose): { periodStartMonth: number | null; periodChanges: PeriodKey[] } =>
  ({ periodStartMonth: typeof plant.periodStartMonth === 'number' ? plant.periodStartMonth : null, periodChanges: (Array.isArray(plant.periodChanges) ? plant.periodChanges : []).flatMap((key: unknown) => { const parsed = parsePeriodKey(key); return parsed === null ? [] : [parsed] }) })

// ---------- Ausgaben ----------

export type Outputs = Record<string, unknown>
const MISSING = { $nichtVergleichbar: 'im Stand nicht vorhanden' }
// Am Schlüssel erkannt, nicht am Gegenstand: Ausgaben aus einem eigenen Prozess (kernelChild.ts) sind Kopien.
const isMissing = (v: unknown): boolean => isPlain(v) && '$nichtVergleichbar' in v

// Die Kalenderjahre, über die gerechnet wird: von der ersten bis zur letzten Kostenposition oder abgeschlossenen
// Abrechnung, höchstens die letzten `MAX_YEARS`.
const MAX_YEARS = 8
function yearsOf(stock: CompareStock, asOf: string): number[] {
  const years: number[] = []
  for (const c of stock.costItems) {
    const key = parsePeriodKey((c as Loose).period)
    if (key !== null) years.push(startYearOf(key))
    else if (typeof (c as Loose).year === 'number') years.push((c as Loose).year as number)
  }
  for (const c of stock.closedSettlements ?? []) {
    const key = parsePeriodKey((c as Loose).period)
    if (key !== null) years.push(startYearOf(key))
  }
  if (years.length === 0) return []
  const last = Math.min(Math.max(...years) + 1, Number(asOf.slice(0, 4)))
  const first = Math.max(Math.min(...years), last - MAX_YEARS + 1)
  return Array.from({ length: Math.max(0, last - first + 1) }, (_, i) => first + i)
}

// Alles, was der Kern `k` aus dem Bestand zum Tag `asOf` ausrechnet, je Ausgabe unter `Art/Objekt/…`. Wirft eine
// Rechnung, steht ihre Meldung als Wert da: Zwei Stände, die mit derselben Meldung ablehnen, sind sich einig.
// `strict` (für den Kern von heute): Eine Funktion, die es nicht gibt, ist ein Fehler dieses Laufs und keine Lücke des
// Stands; sonst wären nach einem Umbenennen beide Seiten „nicht vergleichbar“ und der Lauf grün.
// `rotate`: nur ein Kalenderjahr des Bestands (das `rotate`-te, umlaufend) mit den Zeiträumen, die darin enden. So
// rechnet der Lauf der CI je Startwert; über 300 Startwerte kommt jedes Jahr rund fünfzigmal dran. Ohne die Angabe
// alle Jahre (langer Lauf, Beispielbestände, echte Bestände).
// `period`: nur dieser eine Zeitraum und die Kalenderjahre, die er berührt (Bestände, die für einen Zeitraum gebaut
// sind). `year`: nur dieses Kalenderjahr, wie `rotate` mit festem Jahr.
// `distributionOnly`: nur Abrechnung, Rohwerte, Export und Verbrauch, ohne Mietkonto, Auszug, Steuer, Rechnung, CO₂-Blatt
// und Probelauf (für Bestände der Verteilung ohne Zahlungen, an denen diese Ausgaben nichts tragen und viel kosten).
export type OutputOptions = { strict?: boolean; rotate?: number; period?: BillingPeriod; year?: number; distributionOnly?: boolean }
export function outputsOf(k: Kernel, source: CompareStock, asOf: string, options: OutputOptions = {}): Outputs {
  // Wie im Betrieb: Der Bestand kommt aus `readStock`, und das gibt seit #1363 den Bestand mit lesbar gemachten Tagen
  // heraus (readableDays.ts). Ein Stand, der das Modul nicht kennt (0.29.0), rechnete mit dem Gespeicherten.
  const readable = (k.readableDays as Loose | undefined)?.withReadableDays
  if (typeof readable !== 'function' && options.strict) throw new Error('Vergleichslauf: readableDays.withReadableDays gibt es im Kern von heute nicht mehr. server/testing/kernelCompare.ts anpassen.')
  const copy = structuredClone(source)
  const stock = typeof readable === 'function' ? (readable as typeof readableDays.withReadableDays)(copy).source : copy
  const out: Outputs = {}
  const has = (module: keyof Kernel, name: string): boolean => {
    const found = typeof (k[module] as Loose | undefined)?.[name] === 'function'
    if (!found && options.strict) throw new Error(`Vergleichslauf: ${module}.${name} gibt es im Kern von heute nicht mehr. server/testing/kernelCompare.ts anpassen.`)
    return found
  }
  const put = (key: string, needs: [keyof Kernel, string][], compute: () => unknown): void => {
    if (!needs.every(([m, n]) => has(m, n))) { out[key] = MISSING; return }
    try {
      out[key] = compute()
    } catch (e) {
      out[key] = { $fehler: e instanceof Error ? e.message : String(e) }
    }
  }
  const previousToday = process.env.NKA_TEST_TODAY
  process.env.NKA_TEST_TODAY = asOf
  try {
    const only = options.period
    const allYears = yearsOf(stock, asOf)
    const focus = only !== undefined ? undefined : options.year ?? (options.rotate === undefined ? undefined : allYears[options.rotate % Math.max(1, allYears.length)])
    const years = only !== undefined ? Array.from({ length: Number(only.to.slice(0, 4)) - Number(only.from.slice(0, 4)) + 1 }, (_, i) => Number(only.from.slice(0, 4)) + i) : focus === undefined ? allYears : [focus]
    const first = years[0]
    const last = years[years.length - 1]
    let dryRuns = 0
    const settings = (stock as Loose).settings ?? DEFAULT_SETTINGS
    const full = { ...stock, settings }
    for (const property of stock.properties ?? []) {
      const pid = property.id
      const name = typeof (property as Loose).name === 'string' ? (property as Loose).name as string : pid
      const rules = rulesOf(property)
      // Mit `rotate` nur die Zeiträume, die im Jahr enden (je Objekt und je Anlage einer), sonst alle, die es berühren.
      const inFocus = (p: BillingPeriod): boolean => (only !== undefined ? p.from <= only.to && p.to >= only.from : focus === undefined || Number(p.to.slice(0, 4)) === focus)
      // Mit `period` genau dieser Zeitraum des Objekts; Heizperioden der Anlagen, die ihn berühren.
      const periods = only !== undefined ? [only] : first === undefined || last === undefined ? [] : periodsBetween(rules, `${first}-01-01`, `${last}-12-31`).filter(inFocus)
      const settle = (key: string, snap: () => snapshot.Snapshot | null, period: BillingPeriod, plantId: string | null): void => {
        let result: calc.ComputedSettlement | null = null
        const traces: calc.AllocationTrace[] = []
        put(`abrechnung/${key}`, [['calc', 'computeSettlement']], () => {
          const s = snap()
          if (s === null) return null
          result = k.calc.computeSettlement(s, { asOf, onAllocation: (t) => traces.push(t) })
          return result
        })
        out[`rohwerte/${key}`] = traces
        // Der Probelauf ist dieselbe Abrechnung ohne Tag (er fragt „heute“ selbst); mit `rotate` einmal je Bestand, an der
        // ersten Abrechnung, ob sie gelingt oder nicht (sonst stünde er je Kern an einer anderen).
        if (!options.distributionOnly && (focus === undefined || dryRuns++ === 0)) put(`probelauf/${key}`, [['dryRun', 'outcomeOf']], () => k.dryRun.outcomeOf(loose(stock), pid, period, plantId))
        const settled = result as calc.ComputedSettlement | null
        if (settled === null) return
        put(`export/${key}`, [['settlementExport', 'settlementExportJson'], ['settlementExport', 'settlementExportCsv']], () => {
          const data = { ...settled, closed: null, letters: {} }
          return { json: k.settlementExport.settlementExportJson(data, { id: pid, name }), csv: k.settlementExport.settlementExportCsv(data) }
        })
        for (const st of options.distributionOnly ? [] : settled.statements) {
          put(`rechnung/${key}/${st.tenancyId}`, [['invoice', 'invoiceModelOf'], ['invoice', 'invoiceContextOf']], () =>
            k.invoice.invoiceModelOf(st, k.invoice.invoiceContextOf(loose(full), pid, period, st, asOf, plantId !== null), 'RE-1', asOf, null))
        }
        // Nachberechnung (#1021): zu einer mit Vorbehalt abgeschlossenen Abrechnung des Objekts, was sich für die
        // vorbehaltenen Kostenarten seither geändert hat, gerechnet wie die Route, ohne frühere Nachberechnung. Die
        // Anschreiben entstehen auf beiden Seiten mit dem Code von heute aus der Abrechnung der jeweiligen Seite.
        const closed = plantId === null ? closedOf(pid, period) : undefined
        if (closed !== undefined && reservedIn(closed.settlement).length > 0) {
          put(`nachberechnung/${key}`, [['supplement', 'supplementOf'], ['supplement', 'reservationsIn']], () => {
            const result = k.supplement.supplementOf({
              frozen: closed.settlement, earlier: [], current: settled, letters: lettersOf(settled, LETTER_SOURCE), categories: k.supplement.reservationsIn(closed.settlement),
              title: `Betriebskostenabrechnung ${periodLabel(period)}`, period: periodLabel(period), deadline: settlementDeadline(period), today: asOf,
              receivedOn: null, claimLate: false, sentAtOf: () => (typeof closed.sentAt === 'string' ? closed.sentAt : null), heatingItems: stock.costItems,
            })
            return typeof result === 'string' ? { $fehler: result } : result
          })
        }
      }
      const closedOf = (propertyId: string, period: BillingPeriod): Loose | undefined =>
        ((stock.closedSettlements ?? []) as Loose[]).find((c) => c.propertyId === propertyId && c.period === period.key)
      for (const p of periods) {
        const key = `${pid}/${p.key}`
        // Ein Schnappschuss je Zeitraum, wie der Server ihn je Abruf einmal bildet; er wird nur gelesen.
        let made: snapshot.Snapshot | null = null
        const snap = (): snapshot.Snapshot => (made ??= k.snapshot.snapshotFor(stock, pid, p))
        settle(key, snap, p, null)
        put(`verbrauch/${key}`, [['calc', 'consumptionOverview']], () => k.calc.consumptionOverview(snap(), { asOf }))
        put(`verbrauch-wohnung/${key}`, [['unitConsumption', 'unitConsumption']], () => k.unitConsumption.unitConsumption(snap(), { asOf }))
      }
      for (const plant of (stock.heatingPlants ?? []).filter((x) => x.propertyId === pid)) {
        const hs = first === undefined || last === undefined ? [] : periodsBetween(plantRules(rhythmOf(plant), rules), `${first}-01-01`, `${last}-12-31`).filter(inFocus)
        for (const h of hs) {
          const key = `${pid}/anlage:${plant.id}/${h.key}`
          // Nur wo die Anlage getrennt abrechnet (Weg d), gibt es eine Heizkostenabrechnung; sonst `null`.
          if (has('snapshot', 'heatingSnapshotFor')) settle(key, () => k.snapshot.heatingSnapshotFor(stock, pid, plant.id, h), h, plant.id)
          if (!options.distributionOnly) put(`co2-blatt/${key}`, [['co2Sheet', 'co2SheetFor']], () => k.co2Sheet.co2SheetFor(loose(stock), pid, plant.id, h, asOf))
        }
      }
      for (const year of options.distributionOnly ? [] : years) {
        const span = calendarYearPeriod(year)
        let snap: snapshot.Snapshot | null = null
        let ledgerOptions: calc.LedgerOptions = { asOf }
        put(`mietkonto/${pid}/${year}`, [['calc', 'rentLedger'], ['ledgerStatements', 'ledgerStatementsOfYear']], () => {
          snap = k.snapshot.snapshotFor(stock, pid, span)
          ledgerOptions = { asOf, statements: k.ledgerStatements.ledgerStatementsOfYear(loose(stock), snap, pid, span) }
          return k.calc.rentLedger(snap, ledgerOptions)
        })
        const ledgerSnap = snap as snapshot.Snapshot | null
        if (ledgerSnap !== null) {
          // Das Gemeinsame aller Auszüge eines Jahres einmal, wie die Seite Mietkonto (`statementShared`); wirft es, sagt
          // es jeder Auszug.
          let shared: calc.StatementShared | undefined
          const sharedOf = (): calc.StatementShared | undefined => (has('calc', 'statementShared') ? (shared ??= k.calc.statementShared(ledgerSnap, ledgerOptions)) : undefined)
          for (const t of ledgerSnap.tenancies) put(`auszug/${pid}/${year}/${t.id}`, [['calc', 'rentStatement']], () => k.calc.rentStatement(ledgerSnap, t.id, ledgerOptions, sharedOf()))
        }
        put(`steuer/${pid}/${year}`, [['calc', 'taxReportFor']], () => k.calc.taxReportFor(stock, pid, year, undefined, { asOf }))
      }
    }
    // Die Leser des eingefrorenen Stands, an jedem Abschluss des Bestands (nicht nach Jahr ausgewählt, sie kosten nichts).
    // Dazu die getrennt abgeschlossenen Heizkostenabrechnungen, die nur ein Bestand aus der Datenbank trägt.
    for (const c of [...((stock.closedSettlements ?? []) as Loose[]), ...(((stock as Loose).closedHeatingSettlements as Loose[] | undefined) ?? [])]) {
      const owner = c.propertyId !== undefined ? String(c.propertyId) : `anlage:${String(c.plantId)}`
      for (const [reader, value] of Object.entries(frozenReadersOf(k, c.settlement, options))) out[`abschluss-leser/${owner}/${String(c.period)}/${reader}`] = value
    }
    // Offene Posten über die ganze Installation gerechnet, je Objekt gelesen, mit den nachgezahlten Vorauszahlungen
    // (Regel 3), wie GET /api/settlement-claims.
    const later = new Map<string, number>()
    const hasLater = has('propertyMemo', 'laterPrepaymentsOfProperty')
    for (const property of stock.properties ?? []) {
      put(`offene-posten/${property.id}`, [['settlementClaims', 'settlementClaimsView']], () => {
        if (hasLater && later.size === 0) {
          for (const p of stock.properties ?? []) for (const [key, cents] of k.propertyMemo.laterPrepaymentsOfProperty(loose<CompareStock & ledgerStatements.LedgerClosedSource>(stock), p.id, asOf)) later.set(key, cents)
        }
        const claimStock = { closedHeatingSettlements: [], ...stock, heatingPlants: stock.heatingPlants ?? [], properties: stock.properties ?? [], laterPrepayments: later }
        return k.settlementClaims.settlementClaimsView(loose(claimStock), property.id)
      })
    }
  } finally {
    if (previousToday === undefined) delete process.env.NKA_TEST_TODAY
    else process.env.NKA_TEST_TODAY = previousToday
  }
  return out
}

// Vorbehalte eines eingefrorenen Stands, ohne den Kern zu fragen (nur um zu entscheiden, ob es etwas zu rechnen gibt).
const reservedIn = (settlement: unknown): unknown[] => (isPlain(settlement) && Array.isArray(settlement.reservations) ? settlement.reservations : [])

// Jeder Leser des eingefrorenen Stands (frozenStand.ts, snapshot.ts, settlementExport.ts, settlementClaims.ts,
// supplement.ts) an einem Stand, je unter seinem Namen. So liest jedes spätere Jahr, die Steuer, das Mietkonto und die
// Nachberechnung einen Abschluss; ändert ein Leser, was er aus einem zugestellten Stand macht, steht es hier.
const FROZEN_READERS: readonly [name: string, module: keyof Kernel, fn: string, heating?: boolean][] = [
  ['format', 'frozenStand', 'frozenFormatOf'], ['fassung', 'frozenStand', 'frozenVersionOf'], ['offen', 'frozenStand', 'openFrozen'],
  ['auszug', 'snapshot', 'frozenSettlementOf'], ['brennstoff', 'snapshot', 'frozenFuelRowsOf'], ['uebertrag', 'snapshot', 'frozenFuelCarriesOf'],
  ['storniert', 'snapshot', 'frozenFuelCancelledOf'], ['zaehlerenden', 'snapshot', 'selfClosedEndsOf'], ['export', 'settlementExport', 'frozenExportable'],
  ['salden', 'settlementClaims', 'balancesIn', false], ['salden-heizung', 'settlementClaims', 'balancesIn', true], ['rechnung', 'settlementClaims', 'invoiceFactsIn', false],
  ['vorbehalte', 'supplement', 'reservationsIn'],
]
export function frozenReadersOf(k: Kernel, settlement: unknown, options: { strict?: boolean } = {}): Outputs {
  const out: Outputs = {}
  for (const [name, module, fn, heating] of FROZEN_READERS) {
    const found = (k[module] as Loose | undefined)?.[fn]
    if (typeof found !== 'function') {
      if (options.strict) throw new Error(`Vergleichslauf: ${module}.${fn} gibt es im Kern von heute nicht mehr. server/testing/kernelCompare.ts anpassen.`)
      out[name] = MISSING
      continue
    }
    try {
      const read = found as (settlement: unknown, heating?: boolean) => unknown
      out[name] = heating === undefined ? read(structuredClone(settlement)) : read(structuredClone(settlement), heating)
    } catch (e) {
      out[name] = { $fehler: e instanceof Error ? e.message : String(e) }
    }
  }
  return out
}

// ---------- Mitgeschriebene Aufrufe ----------

// Ein Aufruf einer Funktion des Kerns mit den Argumenten, mit denen ein vorhandener Test sie rief (#1340,
// server/test/fixtures/kern/aufrufe.jsonl.gz, gelesen mit `readCalls` und `decodeCall` aus coverageDriver.ts).
// `mod` nennt die Datei des Moduls (`heating.ts`, `dhw.ts` …) und fehlt bei calc.ts.
export type KernelCall = { mod?: string; fn: string; args: unknown[] }
// Unter welchem Namen das Modul eines Aufrufs im Kern steht (`KERNEL_MODULES` in scripts/kernel-bundle.mjs).
export const moduleOfCall = (call: Pick<KernelCall, 'mod'>): string => (call.mod ?? 'calc.ts').replace(/\.ts$/, '')

// Unter welcher Art und welchem Schlüssel das Ergebnis eines Aufrufs steht. Für die Einstiegsfunktionen von calc.ts
// dieselbe Form wie bei einem Bestand (`abrechnung/<Objekt>/<Zeitraum>`, `steuer/<Objekt>/<Jahr>` …), damit die Liste
// gewollter Abweichungen dieselben Einträge auf sie anwendet; das „Objekt“ ist die Kennung des Aufrufs. Jede andere
// Funktion, auch aus einem anderen Modul, steht unter `aufruf/<Kennung>/<Modul>.<Funktion>`: So läuft ein neu
// mitgeschriebener Aufruf ohne Änderung hier mit.
function keysOfCall(call: KernelCall, id: string): { key: string; raw?: string } {
  const module = moduleOfCall(call)
  const first = call.args[0]
  const snap = isPlain(first) ? first : {}
  const period = isPlain(snap.period) && typeof snap.period.key === 'string' ? snap.period.key : String(snap.year ?? 'x')
  const year = String(snap.year ?? 'x')
  if (module === 'calc') {
    if (call.fn === 'computeSettlement') return { key: `abrechnung/${id}/${period}`, raw: `rohwerte/${id}/${period}` }
    if (call.fn === 'taxReport') return { key: `steuer/${id}/${year}` }
    if (call.fn === 'taxReportFor') return { key: `steuer/${String(call.args[1])}/${String(call.args[2])}` }
    if (call.fn === 'rentLedger') return { key: `mietkonto/${id}/${year}` }
    if (call.fn === 'rentStatement') return { key: `auszug/${id}/${year}/${String(call.args[1])}` }
    if (call.fn === 'consumptionOverview') return { key: `verbrauch/${id}/${period}` }
  }
  return { key: `aufruf/${id}/${module}.${call.fn}` }
}

// Das Ergebnis eines Aufrufs auf dem Kern `k`. `fresh` liefert den Aufruf jedes Mal neu aus seiner Zeile: Die Argumente
// tragen Rückrufe und lassen sich nicht kopieren, und kein Kern soll sehen, was ein anderer an ihnen verändert hat.
// Wirft der Kern (manche Tests prüfen genau das), steht die Meldung als Wert da. Die Abrechnung bekommt `onAllocation`
// dazu, für die Rohwerte. Der Tag: Viele Tests rufen ohne `asOf`, der Kern fragt dann „heute“; für beide Seiten steht es
// auf `today`.
export function callOutputs(k: Kernel, fresh: () => KernelCall, id: string, today: string, options: { strict?: boolean } = {}): Outputs {
  const call = fresh()
  const { key, raw } = keysOfCall(call, id)
  const module = moduleOfCall(call)
  const fn = (k as unknown as Record<string, Loose | undefined>)[module]?.[call.fn]
  if (typeof fn !== 'function') {
    if (options.strict) throw new Error(`Vergleichslauf: ${module}.${call.fn} gibt es im Kern von heute nicht mehr; die Aufrufe sind neu mitzuschreiben (scripts/kern-abdeckung.mjs --ernten).`)
    return raw === undefined ? { [key]: MISSING } : { [key]: MISSING, [raw]: MISSING }
  }
  const args = call.args
  const traces: calc.AllocationTrace[] = []
  if (raw !== undefined) args[1] = { ...(isPlain(args[1]) ? args[1] : {}), onAllocation: (t: calc.AllocationTrace) => traces.push(t) }
  const previousToday = process.env.NKA_TEST_TODAY
  process.env.NKA_TEST_TODAY = today
  const out: Outputs = {}
  const guarded = (compute: () => unknown): unknown => {
    try {
      return compute()
    } catch (e) {
      return { $fehler: e instanceof Error ? e.message : String(e) }
    }
  }
  try {
    out[key] = guarded(() => Reflect.apply(fn, undefined, args))
    if (raw !== undefined) out[raw] = traces
    // Zur Anlage V eines Aufrufs die Abrechnung und die Rohwerte desselben Schnappschusses: Aus ihnen rechnet die Liste nach, wie viel
    // privat ist und welche Umlagen in die Quote gehören.
    if (module === 'calc' && call.fn === 'taxReport' && isPlain(args[0]) && isPlain(args[0].period) && typeof args[0].period.key === 'string') {
      const at = `${id}/${args[0].period.key}`
      const lines: calc.AllocationTrace[] = []
      out[`abrechnung/${at}`] = guarded(() => k.calc.computeSettlement(fresh().args[0] as snapshot.Snapshot, { ...(isPlain(args[1]) && typeof args[1].asOf === 'string' ? { asOf: args[1].asOf } : {}), onAllocation: (t: calc.AllocationTrace) => lines.push(t) }))
      out[`rohwerte/${at}`] = lines
    }
    // Ebenso mit dem ganzen Bestand als Argument: die Abrechnungen dieses Objekts im Jahr und davor, denn eine Position zählt auch, wenn ihre Abrechnung früher endet.
    if (module === 'calc' && call.fn === 'taxReportFor' && isPlain(args[0]) && Array.isArray(args[0].properties)) {
      const year = Number(args[2])
      for (const y of [year - 1, year]) {
        const all = guarded(() => outputsOf(k, fresh().args[0] as CompareStock, today, { year: y, distributionOnly: true }))
        for (const [name, value] of Object.entries(isPlain(all) ? all : {})) if (/^(abrechnung|rohwerte)\//.test(name) && name.split('/')[1] === String(args[1])) out[name] = value
      }
    }
    // Zum Mietkonto eines Aufrufs die Auszüge seiner Mietverhältnisse, mit demselben Schnappschuss und denselben
    // Angaben: An ihnen misst die Liste die neuen Felder des Mietkontos (Endsaldo, Zeitraum ohne Kaltmiete).
    if (module === 'calc' && call.fn === 'rentLedger' && isPlain(args[0]) && typeof (k.calc as Loose).rentStatement === 'function') {
      const year = String(args[0].year ?? 'x')
      for (const t of Array.isArray(args[0].tenancies) ? args[0].tenancies : []) {
        if (!isPlain(t) || typeof t.id !== 'string') continue
        const tenancyId = t.id
        out[`auszug/${id}/${year}/${tenancyId}`] = guarded(() => { const again = fresh(); return k.calc.rentStatement(again.args[0] as snapshot.Snapshot, tenancyId, (isPlain(again.args[1]) ? again.args[1] : {}) as calc.LedgerOptions) })
      }
    }
  } finally {
    if (previousToday === undefined) delete process.env.NKA_TEST_TODAY
    else process.env.NKA_TEST_TODAY = previousToday
  }
  return out
}

// Der Bestand, an dem die Liste gewollter Abweichungen einen Aufruf misst: bei `taxReportFor` der Bestand selbst, sonst
// der Schnappschuss des Aufrufs als Bestand eines Objekts mit der Kennung des Aufrufs.
export function stockOfCall(call: KernelCall, id: string): { stock: CompareStock; snapshot: snapshot.Snapshot | null } {
  const first = call.args[0]
  const empty: CompareStock = { units: [], tenancies: [], costItems: [], meters: [], readings: [], payments: [], closedSettlements: [] }
  if (moduleOfCall(call) !== 'calc' || !isPlain(first)) return { stock: empty, snapshot: null }
  if (Array.isArray(first.properties) || !isPlain(first.period)) return { stock: first as unknown as CompareStock, snapshot: null }
  const snap = first as unknown as snapshot.Snapshot
  // Kauf und Verkauf stehen im Schnappschuss als Besitzzeit (`ownership`), im Bestand als Tage am Objekt; die Liste liest sie dort. Wessen
  // Miete ab welchem Monat dem Erwerber gebührt, sagt `rentTransferMonth`: der Monat selbst, wenn der Übergang vor der Fälligkeit liegt.
  const { from, transferMonth } = isPlain(first.ownership) ? first.ownership : {}
  const ownership = { ...(typeof from === 'string' ? { ownershipTransferOn: from } : {}), ...(typeof transferMonth === 'string' ? { archivedOn: `${transferMonth}-01`, archiveReason: 'uebertragen' } : {}) }
  const property = { id, kind: 'mfh', cableBuiltBeforeDec2021: null, ...ownership, ...(isPlain(first.property) ? first.property : {}), periodRules: first.objectRules }
  const scoped = (list: unknown): Loose[] => (Array.isArray(list) ? list.map((x) => ({ ...(x as Loose), propertyId: id })) : [])
  // Die Heizpositionen einer eigenen Heizperiode führt der Schnappschuss je Anlage, der Bestand bei den übrigen. Ohne sie rechnete die
  // Liste den Vorschlag nach § 560 ohne Heizung nach.
  const ownPeriods = Array.isArray(first.heatingParts) ? (first.heatingParts as unknown[]).filter(isPlain) : []
  const stock = { ...first, properties: [property], units: scoped(first.units), costItems: [...scoped(first.costItems), ...ownPeriods.flatMap((x) => scoped(x.items))], meters: scoped(first.meters), heatingPlants: scoped(first.heatingPlants), closedSettlements: [] } as unknown as CompareStock
  return { stock, snapshot: snap }
}

// Ein Aufruf durch einen Stand und den Kern von heute. `nowOutputs`: das Ergebnis von heute, wenn es schon da ist.
export function compareCall(old: Kernel, kernel: KernelName, fresh: () => KernelCall, id: string, options: { today?: string; now?: Kernel; nowOutputs?: Outputs } = {}): Comparison {
  const today = options.today ?? COMPARE_TODAY
  const call = fresh()
  const { stock, snapshot: given } = stockOfCall(call, id)
  // Der Tag, zu dem der Aufruf rechnet: seine eigene Angabe `asOf`, sonst „heute“.
  const own = call.args.map((x) => (isPlain(x) && typeof x.asOf === 'string' ? x.asOf : null)).find((x) => x !== null)
  return judge(kernel, stock, callOutputs(old, fresh, id, today), options.nowOutputs ?? callOutputs(options.now ?? CURRENT_KERNEL, fresh, id, today, { strict: true }), own ?? today, given)
}

// ---------- Vergleich ----------

// `path` beginnt mit dem Schlüssel der Ausgabe (`at`, etwa `steuer/objekt-1/2026`), danach der Pfad darin.
export type Difference = { path: string; old: unknown; now: unknown; at?: string }

// Felder, die Sätze für Menschen tragen. Gegen `kern029` wird **ein Satz** unter einem solchen Feld nicht verglichen und
// darf dort auch fehlen (0.29.0 kennt neuere Hinweise nicht und formuliert manche anders), gegen `kernBasis` schon. Jede
// Zahl, jeder Wahrheitswert, jede Kennung (Zeichenkette ohne Leerzeichen) und der Aufbau darunter zählen weiter: Unter `lines` stehen die Rohwerte der Verteilung und die Zeilen
// der Rechnung, unter `steps` Zwischenwerte, unter `legalBasis` Rechtswerte.
export const TEXT_KEYS: ReadonlySet<string> = new Set([
  'notices', 'warnings', 'steps', 'basisText', 'keyLabel', 'label', 'text', 'note', 'notes', 'hint', 'hints', 'title', 'reason', 'explanation', 'legalBasis', 'csv', 'description',
  'lines', 'sentence', 'sentences', 'why', 'remark', 'remarks', 'message', 'messages', 'info', 'detail', 'details', 'summary', 'headline', 'caption', 'question', 'questions',
])

function isPlain(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v) && !(v instanceof Map) && !(v instanceof Set)
}
const shown = (v: unknown): unknown => (v instanceof Map ? [...v] : v instanceof Set ? [...v] : v)
// Ein Satz ist eine Zeichenkette mit Leerzeichen. Eine Zeichenkette ohne ist eine Kennung (ein Grund wie `vacancy`, ein
// Code eines Hinweises, eine Nummer einer fehlenden Angabe) und zählt wie eine Zahl.
const isSentence = (v: unknown): boolean => typeof v === 'string' && /\s/.test(v)
const isText = (v: unknown): boolean => isSentence(v) || v === undefined
const allText = (list: readonly unknown[]): boolean => list.every(isSentence)

// Jede Stelle, an der `old` und `now` auseinandergehen. `numbersOnly`: ohne die Sätze (Zeichenketten mit Leerzeichen;
// unter `TEXT_KEYS` darf ein Satz auch nur auf einer Seite stehen); eine Liste nur aus Sätzen darf dann auch verschieden
// lang sein.
// Funktionen (etwa `sentAtOf` an einer Abrechnung des Mietkontos) sind keine Ausgabe und zählen nicht.
// Listen, deren Einträge eine Kennung tragen und gegen `kern029` nach ihr statt nach der Stelle verglichen werden:
// Hinweise (Code und Gegenstand), Rechtswerte und Rechtsregeln (Kennung). 0.29.0 kennt neuere nicht; nach der Stelle
// verglichen stünde nach dem ersten neuen Eintrag jeder folgende als Abweichung da. Ein Eintrag, den nur eine Seite hat,
// steht unter `{+Kennung}` (nur heute) bzw. `{-Kennung}` (nur im Stand), ein gemeinsamer unter `{Kennung}`.
const KEYED_LISTS: Readonly<Record<string, (entry: Record<string, unknown>) => string | null>> = {
  notices: (n) => (typeof n.code === 'string' ? `${n.code}${isPlain(n.subject) ? `@${String(n.subject.kind)}:${String(n.subject.id)}` : ''}` : null),
  values: (v) => (typeof v.id === 'string' ? v.id : null),
  rules: (r) => (typeof r.code === 'string' ? r.code : null),
}

// **Eine Liste mit verschieden vielen Einträgen nennt außer der Länge jeden Eintrag, den nur eine Seite hat.** Mit der Länge
// allein bliebe ungeprüft, was in einem neuen Eintrag steht (etwa der Saldo einer Abrechnung, die 0.29.0 nicht hatte).
// `limit` bricht nach so vielen Stellen ab und ist nur für die Frage „gleich oder nicht“ gedacht (`limit: 1`). Ohne Angabe gibt es
// keine Grenze: Eine Ausgabe mit vielen gewollten Abweichungen trüge die ungewollte sonst dahinter, und niemand sähe sie.
export function differencesOf(old: unknown, now: unknown, options: { numbersOnly?: boolean; limit?: number } = {}): Difference[] {
  const found: Difference[] = []
  const limit = options.limit ?? Infinity
  const keyed = (a: unknown[], b: unknown[], name: string): [string, unknown, unknown][] | null => {
    const keyOf = KEYED_LISTS[name]
    if (!options.numbersOnly || !keyOf) return null
    const keys = (list: unknown[]): (string | null)[] => list.map((x) => (isPlain(x) ? keyOf(x) : null))
    const [ka, kb] = [keys(a), keys(b)]
    if (ka.includes(null) || kb.includes(null)) return null
    // Mehrere Einträge derselben Kennung in ihrer Reihenfolge.
    const numbered = (list: (string | null)[]): string[] => { const seen = new Map<string, number>(); return list.map((k) => { const n = seen.get(k ?? '') ?? 0; seen.set(k ?? '', n + 1); return n === 0 ? k ?? '' : `${k}#${n + 1}` }) }
    const [na, nb] = [numbered(ka), numbered(kb)]
    const pairs: [string, unknown, unknown][] = []
    nb.forEach((k, i) => { const at = na.indexOf(k); pairs.push(at < 0 ? [`{+${k}}`, undefined, b[i]] : [`{${k}}`, a[at], b[i]]) })
    na.forEach((k, i) => { if (!nb.includes(k)) pairs.push([`{-${k}}`, a[i], undefined]) })
    return pairs
  }
  const walk = (a: unknown, b: unknown, at: string, inText: boolean, name = ''): void => {
    if (found.length >= limit) return
    if (typeof a === 'function' && typeof b === 'function') return
    if (a instanceof Map || a instanceof Set || b instanceof Map || b instanceof Set) return walk(shown(a), shown(b), at, inText, name)
    if (Array.isArray(a) && Array.isArray(b)) {
      const pairs = keyed(a, b, name)
      if (pairs !== null) {
        for (const [key, x, y] of pairs) {
          if (found.length >= limit) return
          if (x === undefined || y === undefined) found.push({ path: `${at}${key}`, old: x, now: y })
          else walk(x, y, `${at}${key}`, inText)
        }
        return
      }
      const sentences = options.numbersOnly && inText && allText(a) && allText(b)
      if (a.length !== b.length && !sentences) found.push({ path: `${at}.length`, old: a.length, now: b.length })
      for (let i = 0; i < Math.min(a.length, b.length); i++) walk(a[i], b[i], `${at}[${i}]`, inText)
      if (!sentences) for (let i = Math.min(a.length, b.length); i < Math.max(a.length, b.length) && found.length < limit; i++) found.push({ path: `${at}[${i}]`, old: a[i], now: b[i] })
      return
    }
    if (isPlain(a) && isPlain(b)) {
      const keys = [...new Set([...Object.keys(a), ...Object.keys(b)])].sort()
      for (const key of keys) {
        const x = a[key]
        const y = b[key]
        if (typeof x === 'function' || typeof y === 'function') continue
        // Ein Feld, das auf einer Seite fehlt und auf der anderen `undefined` ist, ist dasselbe.
        if (x === undefined && y === undefined) continue
        walk(x, y, `${at}.${key}`, inText || TEXT_KEYS.has(key), key)
      }
      return
    }
    if (Object.is(a, b)) return
    if (options.numbersOnly) {
      // Ein Satz gegen einen anderen Satz oder gegen „fehlt“; eine Liste von Sätzen gegen „fehlt“.
      if (inText && isText(a) && isText(b)) return
      if (inText && ((a === undefined && Array.isArray(b) && allText(b)) || (b === undefined && Array.isArray(a) && allText(a)))) return
      if (isSentence(a) && isSentence(b)) return
    }
    found.push({ path: at, old: a, now: b })
  }
  walk(old, now, '', false)
  return found
}

// `refused`: Ausgaben, die beide Seiten mit derselben Meldung ablehnen. Sie gelten als gleich, tragen aber keine Zahl; wer
// zählt, was verglichen wurde, zählt sie getrennt. **Zwei verschiedene Meldungen sind eine Abweichung**, auch gegen `kern029`: Ein
// Programmfehler von heute sähe sonst aus wie die Ablehnung von damals.
export function compareOutputs(old: Outputs, now: Outputs, options: { numbersOnly?: boolean } = {}): { differences: Difference[]; notComparable: string[]; refused: string[] } {
  const differences: Difference[] = []
  const notComparable: string[] = []
  const refused: string[] = []
  const refusal = (v: unknown): boolean => isPlain(v) && '$fehler' in v
  for (const key of [...new Set([...Object.keys(old), ...Object.keys(now)])].sort()) {
    if (isMissing(old[key])) { notComparable.push(key); continue }
    if (refusal(old[key]) && refusal(now[key])) {
      const [before, after] = [(old[key] as Loose).$fehler, (now[key] as Loose).$fehler]
      if (before === after) refused.push(key)
      else differences.push({ path: `${key}.$fehler`, old: before, now: after, at: key })
      continue
    }
    if (!(key in old) || !(key in now)) { differences.push({ path: key, old: key in old ? 'vorhanden' : 'fehlt', now: key in now ? 'vorhanden' : 'fehlt' }); continue }
    for (const d of differencesOf(old[key], now[key], options)) differences.push({ ...d, path: `${key}${d.path}`, at: key })
  }
  return { differences, notComparable, refused }
}

// ---------- Gewollte Abweichungen ----------

export type OutputKind = 'aufruf' | 'nachberechnung' | 'abschluss-leser' | 'abrechnung' | 'rohwerte' | 'export' | 'rechnung' | 'probelauf' | 'verbrauch' | 'verbrauch-wohnung' | 'co2-blatt' | 'mietkonto' | 'auszug' | 'steuer' | 'offene-posten'
export const kindOf = (pathText: string): string => pathText.slice(0, pathText.indexOf('/'))

// `all`: sämtliche Ausgaben beider Seiten, für Bedingungen, die eine Zahl gegen eine andere Ausgabe prüfen (etwa ein neues
// Feld des Mietkontos gegen den Auszug, den der alte Kern schon kannte).
// `snapshot`: bei einem mitgeschriebenen Aufruf der Schnappschuss, mit dem der Kern gerufen wurde (sonst entsteht er aus dem
// Bestand).
// `reference`: was der Kern von heute am von Hand richtig geschriebenen Bestand ausgibt, wenn der verglichene Bestand
// krumm geschriebene Tage trägt (`straightOf` in kernelStocks.ts).
export type DifferenceContext = { at: string; inner: string; old: unknown; now: unknown; all: { old: Outputs; now: Outputs }; asOf: string; snapshot?: snapshot.Snapshot; reference?: Outputs }

export type AllowedDifference = {
  id: string
  // Das Issue der Änderung (CHANGELOG, „Unveröffentlicht“).
  issue: number
  kernel: KernelName
  // Nur diese Ausgaben und nur Pfade, die `path` trifft.
  kinds: readonly OutputKind[]
  path: RegExp
  // Die Bedingung am Bestand, an der Abweichung selbst und an den beiden Ausgaben, in denen sie steht (`at` ist der
  // Schlüssel der Ausgabe, `inner` der Pfad darin): Nur dann ist sie die gewollte.
  when: (difference: Difference, stock: CompareStock, context: DifferenceContext) => boolean
  // Der Satz für den Vermieter im Prüfbericht des Updates.
  sentence: string
  // Ein Bestand, an dem die Abweichung auftritt, und (für Bestände, die für einen Zeitraum gebaut sind) der Ausschnitt,
  // der an ihm gerechnet wird.
  example: () => CompareStock
  exampleOptions?: () => CompareOptions
  // Statt eines Bestands: Der Eintrag greift an mitgeschriebenen Aufrufen der Tests; hier steht, an welcher Art.
  exampleCall?: string
}

// Die Liste selbst steht in kernelDifferences.ts: für `kernBasis` leer, für `kern029` die Geldänderungen seit 0.29.0.

export type Comparison = {
  differences: Difference[]
  // Abweichungen ohne Eintrag in der Liste: Daran scheitert der Lauf.
  unexplained: Difference[]
  // Je Eintrag der Liste, wie viele Abweichungen er deckt.
  used: Map<string, number>
  notComparable: string[]
  // Ausgaben, die beide Seiten mit einer Meldung ablehnen: gleich, aber ohne Zahl.
  refused: string[]
  // Die Schlüssel aller Ausgaben des Kerns von heute, und davon die mit Inhalt (`hasContent`).
  outputs: string[]
  filled: string[]
}

// Trägt eine Ausgabe etwas, das sich vergleichen lässt? Nicht: `null` (etwa keine getrennte Heizkostenabrechnung), eine
// leere Liste, eine Ablehnung mit Meldung, offene Posten ohne einen Posten, eine Nachberechnung ohne geänderte Zeile.
export function hasContent(value: unknown): boolean {
  if (value === null || value === undefined) return false
  if (Array.isArray(value)) return value.length > 0
  if (!isPlain(value)) return true
  if ('$fehler' in value || '$nichtVergleichbar' in value) return false
  if (Array.isArray(value.claims) && Array.isArray(value.unassigned)) return value.claims.length + value.unassigned.length > 0
  // Eine Nachberechnung, in der sich für niemanden eine Zeile geändert hat, rechnet nichts.
  if (isPlain(value.stand) && Array.isArray(value.stand.statements)) return value.stand.statements.some((st) => isPlain(st) && Array.isArray(st.rows) && st.rows.length > 0)
  return Object.keys(value).length > 0
}

// `nowOutputs`: die Ausgaben des Kerns von heute, wenn der Aufrufer sie schon hat (ein Bestand gegen zwei Stände).
export type CompareOptions = { asOf?: string; now?: Kernel; rotate?: number; period?: BillingPeriod; year?: number; distributionOnly?: boolean; nowOutputs?: Outputs; reference?: Outputs; oldOutputs?: Outputs }
const outputOptions = (options: CompareOptions): OutputOptions => ({
  ...(options.rotate === undefined ? {} : { rotate: options.rotate }), ...(options.period === undefined ? {} : { period: options.period }), ...(options.year === undefined ? {} : { year: options.year }), ...(options.distributionOnly ? { distributionOnly: true } : {}),
})
export const currentOutputs = (stock: CompareStock, options: CompareOptions = {}): Outputs =>
  outputsOf(options.now ?? CURRENT_KERNEL, stock, options.asOf ?? COMPARE_TODAY, { strict: true, ...outputOptions(options) })

export function compareStock(old: Kernel, kernel: KernelName, stock: CompareStock, options: CompareOptions = {}): Comparison {
  // Zu einem krumm geschriebenen Bestand rechnet der Kern von heute auch den richtig geschriebenen: das Maß für die Liste.
  // Ebenso zu einem Bestand mit umgekehrt eingetragenen Zählerwechseln den mit der wirklichen Reihenfolge (#1361).
  const straight = kernel === 'kern029' ? straightOf(stock) ?? orderedOf(stock) : undefined
  const reference = straight === undefined ? undefined : (options.reference ?? currentOutputs(straight, { ...(options.asOf === undefined ? {} : { asOf: options.asOf }), ...outputOptions(options) }))
  // `oldOutputs`: die Ausgaben des Stands, wenn der Aufrufer sie schon hat (in einem eigenen Prozess gerechnet).
  return judge(kernel, stock, options.oldOutputs ?? outputsOf(old, stock, options.asOf ?? COMPARE_TODAY, outputOptions(options)), options.nowOutputs ?? currentOutputs(stock, options), options.asOf ?? COMPARE_TODAY, null, reference)
}

// Zwei Läufe gegeneinander: jede Abweichung, und welche davon kein Eintrag der Liste deckt. `only`: nur diese eine Ausgabe
// beurteilen, die übrigen sind ihre Umgebung (für die Gegenprobe, die viele falsche Werte nacheinander einsetzt).
export function judge(kernel: KernelName, stock: CompareStock, before: Outputs, after: Outputs, asOf: string = COMPARE_TODAY, given: snapshot.Snapshot | null = null, reference?: Outputs, only?: string): Comparison {
  const part = (all: Outputs): Outputs => (only === undefined ? all : only in all ? { [only]: all[only] } : {})
  const { differences, notComparable, refused } = compareOutputs(part(before), part(after), { numbersOnly: kernel === 'kern029' })
  const allowed = ALLOWED_DIFFERENCES.filter((a) => a.kernel === kernel)
  const used = new Map<string, number>()
  const unexplained: Difference[] = []
  for (const d of differences) {
    const kind = kindOf(d.path)
    const at = d.at ?? d.path
    const context: DifferenceContext = { at, inner: d.path.slice(at.length), old: before[at], now: after[at], all: { old: before, now: after }, asOf, ...(given === null ? {} : { snapshot: given }), ...(reference === undefined ? {} : { reference }) }
    const entry = allowed.find((a) => (a.kinds as readonly string[]).includes(kind) && a.path.test(d.path) && a.when(d, stock, context) && statementHoldsAt(stock, context))
    if (entry) used.set(entry.id, (used.get(entry.id) ?? 0) + 1)
    else unexplained.push(d)
  }
  return { differences, unexplained, used, notComparable, refused, outputs: Object.keys(after), filled: Object.keys(after).filter((key) => hasContent(after[key])) }
}

// Ein Bestand im Dateiformat (Prüfkatalog, server/test/fixtures/settlement) durch den Kern `k`: Abrechnung mit Rohwerten,
// Verbrauch und Mietkonto des Jahres, jeder Stand mit seinem eigenen Weg von der Datei zum Schnappschuss.
export function fileOutputsOf(k: Kernel, db: Db, year: number, asOf: string, options: { strict?: boolean } = {}): Outputs {
  const out: Outputs = {}
  const need = (module: keyof Kernel, name: string): boolean => {
    const found = typeof (k[module] as Loose | undefined)?.[name] === 'function'
    if (!found && options.strict) throw new Error(`Vergleichslauf: ${module}.${name} gibt es im Kern von heute nicht mehr. server/testing/kernelCompare.ts anpassen.`)
    return found
  }
  if (!need('snapshot', 'snapshotFromDb') || !need('calc', 'computeSettlement') || !need('calc', 'consumptionOverview') || !need('calc', 'rentLedger')) return { [`abrechnung/datei/${year}`]: MISSING }
  const snap = k.snapshot.snapshotFromDb(structuredClone(db), year)
  const traces: calc.AllocationTrace[] = []
  out[`abrechnung/datei/${year}`] = k.calc.computeSettlement(snap, { asOf, onAllocation: (t) => traces.push(t) })
  out[`rohwerte/datei/${year}`] = traces
  out[`verbrauch/datei/${year}`] = k.calc.consumptionOverview(snap, { asOf })
  out[`mietkonto/datei/${year}`] = k.calc.rentLedger(snap, { asOf })
  return out
}

// ---------- Verkleinern ----------

const SHRINK_KEYS = ['costItems', 'payments', 'readings', 'meters', 'closedSettlements', 'heatingPeriodRows', 'heatingPlants', 'tenancies', 'units', 'properties'] as const

// Den Bestand auf ein möglichst kleines Beispiel bringen, an dem `fails` noch gilt: Aus jeder Liste fallen erst Hälften,
// dann einzelne Einträge, solange die Abweichung bleibt. Begrenzt auf `budget` Versuche; was dann noch dasteht, ist
// klein genug zum Lesen, nicht beweisbar das Kleinste.
export function shrinkStock(stock: CompareStock, fails: (candidate: CompareStock) => boolean, budget = 120): CompareStock {
  let current = stock
  let tries = 0
  const attempt = (candidate: CompareStock): boolean => {
    if (tries >= budget) return false
    tries++
    try {
      return fails(candidate)
    } catch {
      return false
    }
  }
  let progress = true
  while (progress && tries < budget) {
    progress = false
    for (const key of SHRINK_KEYS) {
      let list = (current as Loose)[key]
      if (!Array.isArray(list)) continue
      for (let size = Math.ceil(list.length / 2); size >= 1; size = size === 1 ? 0 : Math.ceil(size / 2)) {
        for (let at = 0; at < (list as unknown[]).length && tries < budget;) {
          const rest = [...(list as unknown[]).slice(0, at), ...(list as unknown[]).slice(at + size)]
          const candidate = { ...current, [key]: rest } as CompareStock
          if (attempt(candidate)) { current = candidate; list = rest; progress = true } else at += size
        }
      }
    }
  }
  return current
}

const short = (v: unknown): string => {
  const text = JSON.stringify(shown(v)) ?? String(v)
  return text.length > 160 ? `${text.slice(0, 160)}…` : text
}

// Die Meldung zu unerklärten Abweichungen an einem Bestand: Pfad und beide Werte, dazu das verkleinerte Beispiel als
// Datei im Wegwerfordner des Systems (der Pfad steht in der Meldung).
export function reportOf(old: Kernel, kernel: KernelName, stock: CompareStock, comparison: Comparison, what: string, options: CompareOptions = {}): string {
  const asOf = options.asOf ?? COMPARE_TODAY
  const first = comparison.unexplained[0]
  if (!first) return ''
  const kind = kindOf(first.path)
  const leaf = first.path.slice(first.path.lastIndexOf('.') + 1)
  const sameKind = (candidate: CompareStock): boolean =>
    compareStock(old, kernel, candidate, options).unexplained.some((d) => kindOf(d.path) === kind && d.path.endsWith(leaf))
  const small = shrinkStock(stock, sameKind)
  const after = compareStock(old, kernel, small, options).unexplained
  const file = path.join(os.tmpdir(), `mietfuchs-kernvergleich-${kernel}-${what.replace(/[^a-z0-9]+/gi, '-')}.json`)
  fs.writeFileSync(file, `${JSON.stringify({ kernel, asOf, stock: small }, null, 1)}\n`)
  const sizes = SHRINK_KEYS.map((k) => { const l = (small as Loose)[k]; return Array.isArray(l) && l.length > 0 ? `${k} ${l.length}` : null }).filter(Boolean).join(', ')
  const line = (d: Difference): string => `  ${d.path}\n    ${kernel}: ${short(d.old)}\n    heute:  ${short(d.now)}`
  return [
    `${what}: ${comparison.unexplained.length} unerklärte Abweichung(en) zwischen ${kernel} und dem Kern von heute (Tag ${asOf}).`,
    ...comparison.unexplained.slice(0, 8).map(line),
    comparison.unexplained.length > 8 ? `  … und ${comparison.unexplained.length - 8} weitere` : '',
    `Verkleinert auf: ${sizes}. Dort noch ${after.length} Abweichung(en), die erste:`,
    ...after.slice(0, 3).map(line),
    `Bestand zum Nachstellen: ${file}`,
    'Gewollt? Dann ein Eintrag in ALLOWED_DIFFERENCES (server/testing/kernelDifferences.ts) mit Issue, Bedingung und Satz.',
  ].filter((l) => l !== '').join('\n')
}
