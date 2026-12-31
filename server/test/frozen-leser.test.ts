// Wächter über jeden Leser des eingefrorenen Stands (#759): Was er aus den Ständen veröffentlichter Versionen liest.
//
// **Wovor er schützt.** Spätere Jahre rechnen mit dem eingefrorenen Abschluss (Eigenanteil, Vorauszahlungen, Beträge
// je Position, Überträge und Vorrat des Brennstoffs, Endstände der eigenen Heizkostenabrechnung, Salden). Die Leser
// lesen ihn vorsichtig: Fehlt ein Feld, gilt 0 oder nichts. Benennt jemand ein Feld in `ComputedSettlement` um und
// zieht den Leser mit, liest dieser einen Stand bei einem Nutzer still als 0, und kein anderer Test merkt es, denn der
// frisch abgeschlossene Stand trägt ja den neuen Namen. Hier liest jeder Leser die Stände, wie die Versionen sie
// geschrieben haben (server/test/fixtures/releases/*/backup.zip), und das Ergebnis muss dasselbe bleiben.
//
// Die Erwartung steht in fixtures/frozen-leser.json. Neu geschrieben wird sie nur für einen **neuen** Fixture-Ordner
// (`FROZEN_LESER=diff` legt frozen-leser.actual.json daneben; übernommen wird von Hand und nur der neue Ordner). Ändert
// sich ein Wert eines vorhandenen, liest der Server einen Stand bei Nutzern anders: Das ist ein Fehler, oder das Format
// hat sich geändert, dann mit neuer Kennung (frozenStand.ts) und einem Leser, der den alten Namen weiter liest.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { frozenSettlementOf, selfClosedEndsOf } from '../src/snapshot.ts'
import { creditedByTenancy } from '../src/ledgerStatements.ts'
import { balanceOf } from '../src/db/deposits.ts'
import { balancesIn, invoiceFactsIn } from '../src/settlementClaims.ts'
import { frozenStockStatementIn, openingTakenOverIn } from '../src/fuelStock.ts'
import { createHash } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import { chargeOf } from '../../shared/vat.ts'
import { frozenExportable, settlementExportJson } from '../src/settlementExport.ts'
import { closedVersionOf, frozenReplayed } from '../src/deviationCause.ts'
import { compareWithFrozen, frozenBases } from '../src/settlementDiff.ts'
import { frozenStepLetters, frozenWithoutHeating } from '../src/prepaymentSteps.ts'
import { heatingKeysOf as reopenedHeatingKeys } from '../src/db/fuel.ts'
import { frozenStandsOf, releaseFixtures } from '../testing/frozenFixtures.ts'
import { periodKey } from '../../shared/period.ts'
import type { OverviewRow } from '../../shared/tenantOverview.ts'
import { frozenOverviewOf, heatingRows, operatingRows, type RowContext } from '../src/tenantOverview.ts'
import { frozenOffsets } from '../src/letterOffset.ts'
import { settledTenantsIn } from '../src/settlementDispatch.ts'
import { reservationsIn } from '../src/supplement.ts'
import { frozenCostPerAreaOf } from '../src/costPerArea.ts'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const EXPECTED = path.join(HERE, 'fixtures', 'frozen-leser.json')
const SRC = path.join(HERE, '..', 'src')

const isRecord = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v)
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])
const tenancyIdsOf = (stand: unknown): string[] => [...new Set(list(isRecord(stand) ? stand.statements : null).flatMap((st) => (isRecord(st) && typeof st.tenancyId === 'string' ? [st.tenancyId] : [])))]
const heatingKeysOf = (stand: unknown): { plantId: string; period: string }[] =>
  list(isRecord(stand) ? stand.heating : null).flatMap((h) => (isRecord(h) && typeof h.plantId === 'string' && typeof h.period === 'string' ? [{ plantId: h.plantId, period: h.period }] : []))

// **Jeder Leser des gespeicherten Stands**, mit dem, was er für die Rechnung oder die Anzeige daraus nimmt. Kommt ein
// Leser dazu, gehört er hierher (der Wächter unten verlangt jede Datei, die `openFrozen` ruft).
const READERS: Record<string, (stand: unknown) => unknown> = {
  // Schnappschuss: Steuer, Betriebsstrom, Übertrag und Vorrat des Brennstoffs (snapshot.ts, db/read.ts, legacy/read.ts)
  frozenSettlementOf: (stand) => frozenSettlementOf(stand),
  // Endstände der eigenen Heizkostenabrechnung als Anfangsstände der Folgeperiode
  selfClosedEndsOf: (stand) => selfClosedEndsOf(stand),
  // Mietkonto: angerechnete Vorauszahlungen je Mietverhältnis
  creditedByTenancy: (stand) => ({ other: Object.fromEntries(creditedByTenancy(stand, false)), heating: Object.fromEntries(creditedByTenancy(stand, true)) }),
  // Kaution: Saldo je Mietverhältnis
  balanceOf: (stand) => Object.fromEntries(tenancyIdsOf(stand).map((id) => [id, balanceOf(stand, id)])),
  // Kontoauszug: offene Nachzahlung und Guthaben je Mietverhältnis
  balancesIn: (stand) => ({ other: Object.fromEntries(balancesIn(stand, false)), heating: Object.fromEntries(balancesIn(stand, true)) }),
  // Offene Posten (#316, S1-6b): Steuer im Saldo und Rechnungsnummer je Mietverhältnis
  invoiceFactsIn: (stand) => {
    const of = (heating: boolean) => invoiceFactsIn(stand, heating)
    return { vat: { other: Object.fromEntries(of(false).vat), heating: Object.fromEntries(of(true).vat) }, invoice: { other: Object.fromEntries(of(false).invoice), heating: Object.fromEntries(of(true).invoice) } }
  },
  // Vorrat: eingefrorene Bestandsrechnung und ob der Anfangsbestand übernommen war
  // Je Heizperiode des Stands in derselben Reihenfolge wie `heatingKeysOf`; die Kennungen stehen dort, hier nur das Gelesene.
  frozenStockStatementIn: (stand) => ({ statement: heatingKeysOf(stand).map((k) => frozenStockStatementIn(stand, k.plantId, k.period)) }),
  openingTakenOverIn: (stand) => ({ takenOver: heatingKeysOf(stand).map((k) => openingTakenOverIn(stand, k.plantId, k.period)) }),
  // Wiederöffnen: die Heizperioden, deren eingefrorene Lieferungsteile entfallen
  heatingKeysOf: (stand) => reopenedHeatingKeys(stand),
  // Übernahme in die Staffel (#317): Betrag und Monat, die das eingefrorene Anschreiben ankündigt
  frozenStepLetters: (stand) => frozenStepLetters(stand),
  // Übernahme in die Staffel (#1506): ob der Vorschlag des Stands ohne Heizung war
  frozenWithoutHeating: (stand) => frozenWithoutHeating(stand),
  // Anzeige: Export als Daten (nur, ob er sich ausgeben lässt, und die Zahl der Mieterabrechnungen) und der Vergleich mit
  // der heutigen Rechnung (gegen eine leere: lesbar und je Mietverhältnis der eingefrorene Saldo)
  frozenExportable: (stand) => {
    const out = frozenExportable(stand)
    return out === null ? null : { statements: out.statements.length, landlordRows: out.landlord.rows.length, totalCostsCents: out.totalCostsCents }
  },
  // Der Export als Daten aus dem Abschluss, ganz (Nachprüfung von #759): Prüfsumme über `settlementExportJson`. Den Rahmen,
  // den die Route aus der Zeile des Abschlusses setzt (Zeitraum, Frist, Zeitpunkte), gibt der Test fest vor, damit nichts
  // an Uhr oder Zeile hängt; Objekt ebenso.
  exportSha256: (stand) => exportSha256(stand),
  // Übersicht „Ergebnis je Mieter“ (#773): was sie aus dem Stand liest und die Zeilen, die daraus werden (je als Betriebskosten-
  // und als Heizkostenzeile, mit festem Rahmen). Der Leser liest Felder, die der Auszug nennt (`FrozenExtract`).
  frozenOverviewOf: (stand) => {
    const r = frozenOverviewOf(stand)
    if ('problem' in r) return { problem: r.problem }
    const rows = { statements: r.statements, letters: r.letters, notSettled: r.notSettled }
    // `caveat` kommt aus dem Rahmen der Route, nicht aus dem Stand: nicht Teil des Gelesenen
    const without = (list: readonly OverviewRow[]) => list.map((r) => (r.settled ? (({ caveat: _c, ...rest }) => rest)(r) : r))
    return { ...r, operatingRows: without(operatingRows(rows, OVERVIEW_CONTEXT)), heatingRows: without(heatingRows(rows, { ...OVERVIEW_CONTEXT, kind: 'heating', scope: 'heating' })) }
  },
  // Aufrechnung im Anschreiben (#1013): was die Buchungen zum Versanddatum aus dem Stand lesen
  frozenOffsets: (stand) => frozenOffsets(stand),
  // Auswertung „Betriebskosten je m²“ (#1101): Kosten je Kostenart und Teil, Gesamtkosten und Fläche aus dem Stand
  frozenCostPerAreaOf: (stand) => frozenCostPerAreaOf(stand),
  // Versand je Mieter (#699): die Mieter des Stands mit ihrem Namen
  settledTenantsIn: (stand) => settledTenantsIn(stand),
  // Nachberechnung (#1021): die vorbehaltenen Kostenarten
  reservationsIn: (stand) => reservationsIn(stand),
  // Grund einer Abweichung (#1373): Saldo, Vorauszahlung und Anteile, die Version beim Abschluss, die Positionen für „nur gerundet“
  frozenReplayed: (stand) => ({ tenants: [...frozenReplayed(stand) ?? []].map(([id, t]) => [id, { ...t, shares: Object.fromEntries(t.shares) }]) }),
  closedVersionOf: (stand) => closedVersionOf(stand),
  frozenBases: (stand) => Object.fromEntries([...frozenBases(stand)].map(([id, b]) => [id, b && { prepaymentCents: b.prepaymentCents, parts: Object.fromEntries(b.parts) }])),
  compareWithFrozen: (stand) => {
    const c = compareWithFrozen(stand, { statements: [] }, '2099-12-31', '2000-01-01')
    return { comparable: c.comparable, deviations: c.deviations.map((d) => [d.tenancyId, d.frozenBalanceCents]) }
  },
}

const OVERVIEW_CONTEXT: RowContext = { kind: 'operating', plantName: null, periodLabel: '2000', state: { kind: 'draft' }, scope: 'all' }
const EXPORT_FRAME = {
  period: { key: '2000-01', from: '2000-01-01', to: '2000-12-31', short: false, label: '2000' },
  deadline: '2001-12-31',
  closed: { closedAt: '2001-01-01T00:00:00.000Z', sentAt: null },
} as const
function exportSha256(stand: unknown): string | null {
  const body = frozenExportable(stand)
  if (body === null) return null
  const json = settlementExportJson({ ...body, ...EXPORT_FRAME, period: { ...EXPORT_FRAME.period, key: periodKey(EXPORT_FRAME.period.key) } }, { id: 'objekt', name: 'Objekt' })
  return createHash('sha256').update(JSON.stringify(asVersion1(json))).digest('hex')
}

// Fassung 2 des JSON-Exports (#316, S1-6c) hängt `charge`, `invoice` (und `prepaymentBasis`) je Mieter und `inputVatCents` je
// Zeile an; aus einem Stand ohne Umsatzsteuer folgen sie aus den Feldern der Fassung 1 (`chargeOf`, vat-exporte.test.ts).
// Gemessen wird hier der Leser, nicht die Fassung: Der Hash läuft über die Gestalt der Fassung 1, damit jeder Wert, den
// der Export schon vorher aus dem Stand las, gleich bleiben muss. Steht ein Feld der Umsatzsteuer doch mit einem Wert
// außer dem abgeleiteten in einem veröffentlichten Stand, bleibt es stehen und der Hash weicht ab.
function asVersion1(json: ReturnType<typeof settlementExportJson>): unknown {
  const v1Row = ({ inputVatCents, ...r }: ReturnType<typeof settlementExportJson>['landlord']['rows'][number]) => (inputVatCents === null ? r : { ...r, inputVatCents })
  return {
    ...json,
    version: 1,
    landlord: { ...json.landlord, rows: json.landlord.rows.map(v1Row) },
    statements: json.statements.map(({ charge, invoice, prepaymentBasis, ...st }) => ({
      ...st,
      ...(invoice !== null || prepaymentBasis !== undefined || !isDeepStrictEqual(charge, chargeOf({ totalShareCents: st.totalShareCents, prepaymentCents: st.prepaymentCents, balanceCents: st.balanceCents })) ? { charge, invoice, prepaymentBasis } : {}),
      rows: st.rows.map(v1Row),
    })),
  }
}

// Durchsicht K1: Die Projektion nimmt `charge` nur heraus, wenn es genau das aus der Fassung 1 abgeleitete ist; jede andere
// Angabe (auch ohne Ausgangssteuer, etwa ein anderer Netto-Saldo) bleibt stehen und ändert den Hash.
test('asVersion1: charge fällt nur weg, wenn es dem abgeleiteten gleicht', () => {
  const st = { tenancyId: 't', totalShareCents: 1000, prepaymentCents: 1200, balanceCents: 200, rows: [] }
  const derived = chargeOf(st)
  const json = (charge: typeof derived) => ({ version: 2, landlord: { rows: [] }, statements: [{ ...st, charge, invoice: null }] }) as unknown as ReturnType<typeof settlementExportJson>
  const stmt = (v: unknown) => (v as { statements: Record<string, unknown>[] }).statements[0] ?? assert.fail('keine Abrechnung')
  assert.equal('charge' in stmt(asVersion1(json(derived))), false)
  assert.equal('charge' in stmt(asVersion1(json({ ...derived, balance: { ...derived.balance, netCents: 150 } }))), true)
})

// Teilauszüge, die keine Fixture füllt, mit Grund (K4 der Durchsicht von #759). Ein Teil ist ein Feld des Ergebnisses
// eines Lesers (`frozenSettlementOf.stockClosings`), bei einem Ergebnis ohne Felder der Leser selbst.
const NOT_YET_FED: Record<string, string> = {
  'frozenSettlementOf.prepaymentOverridden': 'keine Fixture korrigiert die gezahlten Vorauszahlungen von Hand (#145)',
  'frozenSettlementOf.stockOpenings': 'wie openingTakenOverIn: ein übernommener Anfangsbestand steht erst in einer abgeschlossenen Folgeperiode',
  'invoiceFactsIn.vat': 'Umsatzsteuer im Saldo steht erst in Ständen ab #316 (S1-6a); keine veröffentlichte Fassung schließt mit Umsatzsteuer ab',
  'invoiceFactsIn.invoice': 'die Rechnungsnummer vergibt erst der Abschluss ab #316 S1-7',
  'frozenOffsets': 'die Aufrechnung im Anschreiben gibt es erst ab #1013; keine veröffentlichte Fassung friert sie ein (gefüllt in frozen-pfade.test.ts und api-aufrechnung.test.ts)',
  'reservationsIn': 'einen Vorbehalt gibt es erst ab #1021; gefüllt in api-nachberechnung.test.ts',
  'frozenCostPerAreaOf.unitsWithoutArea': 'die Einheiten ohne Wohnfläche friert erst die Durchsicht zu #1101 ein (additiv); gefüllt in frozen-pfade.test.ts und api-kosten-je-m2.test.ts',
  'frozenCostPerAreaOf.balanceCents': 'der Ausgleich zur Abrechnung entsteht nur aus einem Stand, der die Regel verletzt; kein veröffentlichter tut das (gefüllt in cost-per-area.test.ts)',
  'openingTakenOverIn.takenOver': 'wahr erst an einer abgeschlossenen Heizperiode, die ihren Anfangsbestand aus der Vorperiode übernahm; das Folgejahr bleibt in 0.19.0+heizung mit Absicht offen, damit der Server von heute es aus dem Vorjahr rechnet',
}

// Gefüllt heißt: nicht nur 0, leer, null oder falsch.
function filled(value: unknown): boolean {
  if (Array.isArray(value)) return value.some(filled)
  if (isRecord(value)) return Object.values(value).some(filled)
  return value !== null && value !== undefined && value !== 0 && value !== false && value !== ''
}

function actual(): Record<string, Record<string, unknown>> {
  const out: Record<string, Record<string, unknown>> = {}
  for (const fixture of releaseFixtures()) {
    const counts = new Map<string, number>()
    for (const s of frozenStandsOf(fixture)) {
      const base = `${s.fixture}/${s.table}/${s.owner}/${s.period}`
      const n = (counts.get(base) ?? 0) + 1
      counts.set(base, n)
      out[n === 1 ? base : `${base}#${n}`] = Object.fromEntries(Object.entries(READERS).map(([name, read]) => [name, read(s.settlement)]))
    }
  }
  // Über JSON, damit `undefined` wegfällt wie in der Datei.
  return JSON.parse(JSON.stringify(out))
}

test('Jeder Leser des eingefrorenen Stands liest die Stände veröffentlichter Versionen wie bisher (#759)', () => {
  const now = actual()
  assert.ok(Object.keys(now).length > 0, 'keine eingefrorenen Stände in den Fixtures; der Wächter wäre wirkungslos')
  if (process.env.FROZEN_LESER === 'diff') fs.writeFileSync(EXPECTED.replace(/\.json$/, '.actual.json'), `${JSON.stringify(now, null, 1)}\n`, 'utf8')
  const expected: unknown = JSON.parse(fs.readFileSync(EXPECTED, 'utf8'))
  if (!isRecord(expected)) return assert.fail('frozen-leser.json ist kein Objekt')
  for (const key of Object.keys(expected)) {
    assert.deepEqual(now[key], expected[key],
      `${key}: Ein Leser liest den eingefrorenen Stand anders als bisher. Dieser Stand liegt so bei Nutzern; wurde ein Feld umbenannt, ` +
      'liest der Leser den alten Namen weiter, und das Format bekommt eine neue Kennung (server/src/frozenStand.ts).')
  }
  assert.deepEqual(Object.keys(now).filter((k) => !(k in expected)), [], 'ein Stand ohne Erwartung: FROZEN_LESER=diff, dann den neuen Ordner von Hand übernehmen')
})

test('Jeder Teilauszug jedes Lesers wird von mindestens einer Fixture mit einem Wert gefüttert, nicht nur mit 0 und leer (#759)', () => {
  const now = Object.values(actual())
  const parts = new Map<string, unknown[]>()
  for (const r of now) {
    for (const [name, value] of Object.entries(r)) {
      // Ein Ergebnis mit benannten Feldern zerfällt in Teile; Listen und Zuordnungen nach Kennung bleiben ein Teil.
      const named = isRecord(value) && Object.keys(value).length > 0 && name !== 'balanceOf'
      for (const [part, v] of named ? Object.entries(value).map(([k, v]): [string, unknown] => [`${name}.${k}`, v]) : [[name, value] as [string, unknown]]) {
        parts.set(part, [...(parts.get(part) ?? []), v])
      }
    }
  }
  const empty = [...parts].filter(([part, values]) => !values.some(filled) && !(part in NOT_YET_FED)).map(([part]) => part)
  assert.deepEqual(empty, [], 'ohne Wert in jeder Fixture; dann sähe der Wächter eine Umbenennung dort nicht')
  const fedAnyway = Object.keys(NOT_YET_FED).filter((part) => (parts.get(part) ?? []).some(filled))
  assert.deepEqual(fedAnyway, [], 'steht in NOT_YET_FED, ist aber gefüllt: Eintrag streichen')
})

test('Jede Datei, die den gespeicherten Stand liest, steht mit ihren Lesern im Wächter (#759)', () => {
  // Gelesen wird nur über `openFrozen` (frozenStand.ts); wer dazukommt, nimmt seine Leser in READERS auf.
  // index.ts reicht den Stand an die Seite (GET der Abrechnung, Heizkostenabrechnung, Übernahme in die Staffel): als
  // Ganzes, wie zugestellt; was daraus gerechnet wird, liest ein Leser aus READERS.
  const KNOWN = ['absorbedPrepayments.ts', 'costPerArea.ts', 'db/deposits.ts', 'db/fuel.ts', 'db/supplements.ts', 'deviationCause.ts', 'fuelStock.ts', 'index.ts', 'letterOffset.ts', 'prepaymentSteps.ts', 'settlementClaims.ts', 'settlementDiff.ts', 'settlementDispatch.ts', 'settlementExport.ts', 'snapshot.ts', 'supplement.ts', 'tenantOverview.ts']
  const files = (dir: string): string[] => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(path.join(dir, e.name)) : e.name.endsWith('.ts') ? [path.join(dir, e.name)] : []))
  const callers = files(SRC).filter((f) => !f.endsWith('frozenStand.ts') && /\bopenFrozen\(/.test(fs.readFileSync(f, 'utf8'))).map((f) => path.relative(SRC, f).split(path.sep).join('/')).sort()
  assert.deepEqual(callers, KNOWN)
})

// K3 der Durchsicht von #759: **Kein Leser geht an `openFrozen` vorbei.** Jede Stelle in server/src, die auf die Spalte
// `settlement` eines Abschlusses oder auf das Feld eines gelesenen Abschlusses zugreift, reicht es an einen Leser weiter,
// der über `openFrozen` liest, oder steht hier mit Grund. Gesucht wird nach dem Muster der übrigen Quelltext-Wächter
// zeilenweise; ein Zugriff über einen anderen Namen als `settlement` sähe der Wächter nicht (Grenze).
test('Kein Zugriff auf einen gespeicherten Stand geht an openFrozen vorbei (#759)', () => {
  const READER_CALL = /\b(openFrozen|closedVersionOf|frozenReplayed|frozenSettlementOf|selfClosedEndsOf|creditedByTenancy|balanceOf|balancesIn|invoiceFactsIn|frozenStockStatementIn|openingTakenOverIn|frozenExportable|compareWithFrozen|frozenStepLetters|frozenWithoutHeating|heatingKeysOf|frozenOverviewOf|frozenOffsets|frozenCostSourceOf|settledTenantsIn|reservationsIn)\(/
  // Datei, ein Stück der Zeile, Grund
  const ALLOWED: [string, string, string][] = [
    ['db/fuelStock.ts', '.map((c) => c.settlement)', 'die Stände gehen in der nächsten Zeile an frozenStockStatementIn'],
    ['db/heatingSettlements.ts', 'settlement: eintrag.settlement', 'Wiederöffnen verschiebt den Stand unverändert in den Verlauf'],
    ['db/repository.ts', 'settlement: eintrag.settlement', 'Wiederöffnen verschiebt den Stand unverändert in den Verlauf'],
    ['db/heatingSettlements.ts', 'alsoInTransaction(tx, eintrag.settlement)', 'ruft unfreezeFuelCarries, das über heatingKeysOf liest'],
    ['db/repository.ts', 'alsoInTransaction(tx, eintrag.settlement)', 'ruft unfreezeFuelCarries, das über heatingKeysOf liest'],
    ['db/heatingSettlements.ts', 'settlement: r.settlement', 'der Verlauf, die Route führt jeden Stand durch openFrozen (K5)'],
    ['db/repository.ts', 'settlement: r.settlement', 'der Verlauf, die Route führt jeden Stand durch openFrozen (K5)'],
    ['db/repository.ts', 'closedHeatingSettlements.settlement }', 'stockTakenOverBy liest den Stand mit openingTakenOverIn'],
    ['db/repository.ts', 'closedSettlements.settlement }', 'stockTakenOverBy liest den Stand mit openingTakenOverIn'],
    ['db/repository.ts', 'zu?.settlement', 'stockTakenOverBy liest den Stand mit openingTakenOverIn'],
    ['db/repository.ts', 'gesamt?.settlement', 'stockTakenOverBy liest den Stand mit openingTakenOverIn'],
    ['db/repository.ts', 'typeof closedSettlements.settlement | typeof closedHeatingSettlements.settlement', 'guardMoveSettlements sucht nur eine Kennung als Text (LIKE), liest keinen Wert'],
    ['db/repository.ts', 'names(closedSettlements.settlement)', 'guardMoveSettlements sucht nur eine Kennung als Text (LIKE)'],
    ['db/repository.ts', 'names(closedHeatingSettlements.settlement)', 'guardMoveSettlements sucht nur eine Kennung als Text (LIKE)'],
    ['db/read.ts', 'SETTLEMENT_TEXT(closedSettlements.settlement)', 'der Bestand liest den Stand als Text, damit er ihn erst bei Bedarf öffnet (#1084)'],
    ['db/read.ts', 'SETTLEMENT_TEXT(closedHeatingSettlements.settlement)', 'wie oben, für die Heizkostenabrechnungen'],
    ['db/read.ts', '...dispatchesIn(dispatches, c.id) }, c.settlement))', 'withFrozenStand reicht den Stand roh an die Leser weiter; den Auszug nimmt frozenSettlementOf'],
    ['legacy/read.ts', 'settlement: c.settlement', 'wie db/read.ts, für den Umstieg aus der db.json'],
    ['legacy/write.ts', 'settlement: c.settlement', 'der eingefrorene Eingang schreibt Stände aus der db.json (Format 0)'],
    ['legacy/schema.ts', 'json_valid(${t.settlement})', 'Bedingung des eingefrorenen Schemas'],
    ['db/regression.ts', 'firstDifference(vorher.settlement, gegenstueck.settlement)', 'der Umstieg vergleicht zwei Stände als Ganzes, gelesen wird kein Wert'],
    ['calc.ts', '{ part, settlement }) =>', 'die Steuer rechnet hier ihre Abrechnung frisch (`computeSettlement`), kein gespeicherter Stand'],
    ['calc.ts', 'settledInputOf(single.snapshot, item, single.settlement,', 'die Steuer rechnet die Abrechnung hier ohne überschneidende Tage frisch (`computeSettlement` in der Zeile davor, #1514), kein gespeicherter Stand'],
    ['calc.ts', 'const { settlement, window, period, partly } = bill', 'die Abrechnung je Position in der Steuer (`billOf`, #1604), frisch aus `computeSettlement`, kein gespeicherter Stand'],
    ['legacy/validate.ts', "fieldOf(entry, 'settlement')", 'der Validator prüft nur, ob eine alte db.json einen Stand trägt (Format 0), und liest keinen Wert daraus'],
    ['db/journal.ts', "closed_settlements: ['settlement']", 'die Spalte, die das Journal ausblendet; gelesen wird kein Wert'],
    ['db/journal.ts', "closed_settlement_history: ['settlement']", 'wie oben'],
    ['db/journal.ts', "supplementary_settlements: ['settlement']", 'wie oben'],
    ['index.ts', 'frozen: closed.settlement, earlier:', 'die Nachberechnung (#1021) liest den Stand in supplement.ts über openFrozen'],
    ['db/journal.ts', "closed_heating_settlements: ['settlement']", 'wie oben'],
    ['db/journal.ts', "closed_heating_settlement_history: ['settlement']", 'wie oben'],
    ['db/read.ts', 'return opened.settlement', 'der beim ersten Zugriff entpackte Stand (#1084), gelesen von den Lesern über openFrozen'],
    ['db/standText.ts', "Reflect.get(entry, 'settlement')", 'der ganze Stand für die Auszüge (#1084), die ihn über openFrozen lesen'],
    ['api/handlers.ts', 'await source.settlement(', 'die Antwort der Abrechnungsroute (#1244), dort schon mit openFrozen geöffnet; geprüft wird sie mit frozenExportable'],
    ['api/handlers.ts', 'const { settlement: s } = stand', 'wie oben, das Ergebnis von frozenExportable'],
    ['api/handlers.ts', 'stand.settlement.statements.find(', 'wie oben, das Ergebnis von frozenExportable'],
    ['tableImport/paymentImport.ts', 'PAYMENT_IMPORT_LABELS.settlement', 'Beschriftung der Zahlungsart „Abrechnung“ (#1024), kein gespeicherter Stand'],
    ['api/costs.ts', 'stand.settlement.', 'die getrennte Heizkostenabrechnung über standFrom, ebenso geprüft mit frozenExportable'],
  ]
  const files = (dir: string): string[] => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(path.join(dir, e.name)) : e.name.endsWith('.ts') ? [path.join(dir, e.name)] : []))
  const used = new Set<number>()
  const found: string[] = []
  for (const file of files(SRC)) {
    const rel = path.relative(SRC, file).split(path.sep).join('/')
    if (rel === 'frozenStand.ts') continue
    fs.readFileSync(file, 'utf8').split('\n').forEach((line, i) => {
      // Drei Formen: Zugriff über den Punkt, Destrukturierung (`({ settlement }) =>`, `const { settlement: s } =`) und über
      // eine Zeichenkette (`Reflect.get(c, 'settlement')`, `fieldOf(…, 'settlement')`, `x['settlement']`).
      const dot = /\b[A-Za-z_$][\w$]*\??\.settlement\b(?!\.key|\.label)/
      const destructured = /\{\s*(?:[\w$]+(?:\s*:\s*[\w$]+)?\s*,\s*)*settlement(?:\s*:\s*[\w$]+)?\s*(?:,[^}]*)?\}\s*(?:=[^=>]|\)\s*=>)/
      const quoted = /(?:Reflect\.get|fieldOf)\([^,]+,\s*['"]settlement['"]\)|\[\s*['"]settlement['"]\s*\]/
      if (/^\s*\/\//.test(line) || !(dot.test(line) || destructured.test(line) || quoted.test(line))) return
      // Andere Bedeutungen von `settlement` (Vorschlag einer Nachzahlung im Kontoauszug, Teil der Steuer)
      if (/\b(payout|owed|same|part)\.settlement\b/.test(line) && !/\b(c|closed|frozen|eintrag|r)\.settlement\b/.test(line)) return
      if (READER_CALL.test(line) && !/settlement: c\.settlement/.test(line)) return
      const k = ALLOWED.findIndex(([f, piece]) => f === rel && line.includes(piece))
      if (k >= 0) {
        used.add(k)
        return
      }
      found.push(`${rel}:${i + 1}: ${line.trim()}`)
    })
  }
  assert.deepEqual(found, [], 'Ein Zugriff auf einen gespeicherten Stand liest nicht über openFrozen (server/src/frozenStand.ts). Leser über openFrozen anbinden und in READERS aufnehmen, oder mit Grund in ALLOWED.')
  assert.deepEqual(ALLOWED.filter((_, k) => !used.has(k)).map(([f, piece]) => `${f}: ${piece}`), [], 'Eine Ausnahme trifft nichts mehr und kann weg.')
})

test('Gegenprobe zum Export aus einem Abschluss: ein umbenanntes Feld ändert die Prüfsumme (#759)', () => {
  const stand = releaseFixtures().flatMap(frozenStandsOf).find((s) => s.table === 'closed_settlements')?.settlement ?? assert.fail('kein Abschluss in den Fixtures')
  const copy: unknown = structuredClone(stand)
  const rows: unknown = isRecord(copy) && isRecord(copy.landlord) ? copy.landlord.rows : null
  const row: unknown = Array.isArray(rows) ? rows[0] : null
  if (!isRecord(row)) return assert.fail('keine Zeile des Vermieters')
  row.totalCentz = row.totalCents
  delete row.totalCents
  assert.notEqual(exportSha256(copy), exportSha256(stand))
})
