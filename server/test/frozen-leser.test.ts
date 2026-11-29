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
import { balancesIn } from '../src/bank/settlementMatch.ts'
import { frozenStockStatementIn, openingTakenOverIn } from '../src/fuelStock.ts'
import { frozenExportable } from '../src/settlementExport.ts'
import { compareWithFrozen } from '../src/settlementDiff.ts'
import { frozenStepLetters } from '../src/prepaymentSteps.ts'
import { frozenStandsOf, releaseFixtures } from '../testing/frozenFixtures.ts'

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
  // Vorrat: eingefrorene Bestandsrechnung und ob der Anfangsbestand übernommen war
  frozenStockStatementIn: (stand) => heatingKeysOf(stand).map((k) => ({ ...k, statement: frozenStockStatementIn(stand, k.plantId, k.period) })),
  openingTakenOverIn: (stand) => heatingKeysOf(stand).map((k) => ({ ...k, takenOver: openingTakenOverIn(stand, k.plantId, k.period) })),
  // Übernahme in die Staffel (#317): Betrag und Monat, die das eingefrorene Anschreiben ankündigt
  frozenStepLetters: (stand) => frozenStepLetters(stand),
  // Anzeige: Export als Daten (nur, ob er sich ausgeben lässt, und die Zahl der Mieterabrechnungen) und der Vergleich mit
  // der heutigen Rechnung (gegen eine leere: lesbar und je Mietverhältnis der eingefrorene Saldo)
  frozenExportable: (stand) => {
    const out = frozenExportable(stand)
    return out === null ? null : { statements: out.statements.length, landlordRows: out.landlord.rows.length, totalCostsCents: out.totalCostsCents }
  },
  compareWithFrozen: (stand) => {
    const c = compareWithFrozen(stand, { statements: [] }, '2099-12-31', '2000-01-01')
    return { comparable: c.comparable, deviations: c.deviations.map((d) => [d.tenancyId, d.frozenBalanceCents]) }
  },
}

// Was die Fixtures bis heute nicht enthalten. `openingTakenOverIn` wäre erst wahr an einer abgeschlossenen Heizperiode,
// die ihren Anfangsbestand aus der Vorperiode übernommen hat; in 0.19.0+heizung bleibt diese (das Folgejahr) mit Absicht
// offen, damit der Server von heute sie aus dem eingefrorenen Vorjahr rechnet.
const NOT_YET_FED = new Set(['openingTakenOverIn'])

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
      const base = `${s.fixture}/${s.table}/${s.period}`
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

test('Jeder Leser wird von mindestens einer Fixture mit einem Wert gefüttert, nicht nur mit 0 und leer (#759)', () => {
  const now = Object.values(actual())
  for (const name of Object.keys(READERS)) {
    if (NOT_YET_FED.has(name)) continue
    assert.ok(now.some((r) => filled(r[name])), `${name}: keine Fixture liefert einen Wert; dann sähe der Wächter eine Umbenennung nicht`)
  }
})

test('Jede Datei, die den gespeicherten Stand liest, steht mit ihren Lesern im Wächter (#759)', () => {
  // Gelesen wird nur über `openFrozen` (frozenStand.ts); wer dazukommt, nimmt seine Leser in READERS auf.
  // index.ts reicht den Stand an die Seite (GET der Abrechnung, Heizkostenabrechnung, Übernahme in die Staffel): als
  // Ganzes, wie zugestellt; was daraus gerechnet wird, liest ein Leser aus READERS.
  const KNOWN = ['bank/settlementMatch.ts', 'db/deposits.ts', 'fuelStock.ts', 'index.ts', 'ledgerStatements.ts', 'prepaymentSteps.ts', 'settlementDiff.ts', 'settlementExport.ts', 'snapshot.ts']
  const files = (dir: string): string[] => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(path.join(dir, e.name)) : e.name.endsWith('.ts') ? [path.join(dir, e.name)] : []))
  const callers = files(SRC).filter((f) => !f.endsWith('frozenStand.ts') && /\bopenFrozen\(/.test(fs.readFileSync(f, 'utf8'))).map((f) => path.relative(SRC, f).split(path.sep).join('/')).sort()
  assert.deepEqual(callers, KNOWN)
})
