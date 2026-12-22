// Der eingefrorene Stand einer abgeschlossenen Abrechnung wird erst gelesen, wenn ihn jemand braucht (#1084).
//
// Auf dem Messbestand `xl` stehen 450 Abschlüsse mit zusammen gut 110 MB JSON in der Datenbank. Sie beim ersten Lesen des
// Bestands alle zu entpacken und einzufrieren, kostete rund 2 s, auch für eine Seite, die nur die Abschlüsse eines Objekts
// liest. Geprüft wird, dass der Eintrag dasselbe ergibt wie vorher (gleiche Felder, gleiche Reihenfolge, eingefroren),
// dass erst der Zugriff entpackt, und dass ein Stand aus einer neueren Version weiter beim Lesen abgelehnt wird.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { closedSettlements } from '../src/db/schema.ts'
import type { OpenedDatabase } from '../src/db/open.ts'
import { readClosedSettlements, readStock } from '../src/db/read.ts'
import { standExtract, UNOPENED, warmExtracts } from '../src/db/standText.ts'
import { frozenSettlementOf } from '../src/snapshot.ts'
import { NewerFrozenFormat, FROZEN_FORMAT, FROZEN_FORMAT_FIELD, FROZEN_VERSION_FIELD } from '../src/frozenStand.ts'
import { openFreshDatabase } from '../testing/freshDatabase.ts'
import { periodKey } from '../../shared/period.ts'

async function withDatabase(work: (opened: OpenedDatabase) => Promise<void>): Promise<void> {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mietfuchs-abschluss-bedarf-'))
  const opened = await openFreshDatabase(dataDir)
  try {
    await work(opened)
  } finally {
    opened.close()
    fs.rmSync(dataDir, { recursive: true, force: true })
  }
}

const stand = (marker: string) => ({
  selfUsedShareCents: 1200,
  statements: [{ tenancyId: `t-${marker}`, prepaymentCents: 50000, prepaymentOverridden: true, rows: [{ itemId: 'k1', shareCents: 4000 }] }],
  landlord: { rows: [] },
  marker,
})

// Gestempelt wie `stampFrozen`: Format und Version zuletzt.
const stampFrozen = (s: object, version: string) => ({ ...s, [FROZEN_FORMAT_FIELD]: FROZEN_FORMAT, [FROZEN_VERSION_FIELD]: version })

async function insertClosed(opened: OpenedDatabase, id: string, year: number, settlement: unknown): Promise<void> {
  await opened.write((db) => db.insert(closedSettlements).values({ id, propertyId: 'objekt-1', period: periodKey(`${year}-01`), closedAt: `${year + 1}-02-01T10:00:00.000Z`, sentAt: null, settlement }))
}

// Wie vorher: die Felder des Abschlusses, der Auszug aus dem Stand, der Stand selbst.
const eager = (id: string, year: number, settlement: unknown) => ({
  id, propertyId: 'objekt-1', period: periodKey(`${year}-01`), closedAt: `${year + 1}-02-01T10:00:00.000Z`, sentAt: null,
  ...frozenSettlementOf(settlement), settlement,
})

test('Abschluss bei Bedarf: derselbe Eintrag wie vorher, eingefroren, in derselben Reihenfolge der Felder', async () => {
  await withDatabase(async (opened) => {
    const stamped = stampFrozen(stand('a'), '0.0.0-test') as unknown
    const old = stand('alt')
    await insertClosed(opened, 'c1', 2024, stamped)
    await insertClosed(opened, 'c2', 2023, old)
    const read = await opened.read((db) => readClosedSettlements(db))
    const expected = [eager('c1', 2024, JSON.parse(JSON.stringify(stamped))), eager('c2', 2023, old)]
    assert.deepStrictEqual(read, expected)
    assert.deepEqual(read.map((c) => Object.keys(c)), expected.map((c) => Object.keys(c)))
    const stock = await opened.read((db) => readStock(db))
    const first = stock.closedSettlements[0]
    if (first === undefined) return assert.fail('kein Abschluss im Bestand')
    assert.ok(Object.isFrozen(first), 'der Eintrag ist eingefroren')
    assert.ok(Object.isFrozen(first.settlement) && Object.isFrozen(Reflect.get(Object(first.settlement), 'statements')), 'der Stand tief eingefroren')
    assert.equal(first.settlement, first.settlement, 'einmal entpackt, nicht bei jedem Zugriff neu')
    assert.throws(() => Reflect.set(first, 'sentAt', '2025-01-01') || (() => { throw new TypeError('nicht gesetzt') })(), TypeError)
  })
})

test('Abschluss bei Bedarf: der Bestand entpackt den Stand erst beim Zugriff', async () => {
  await withDatabase(async (opened) => {
    await insertClosed(opened, 'c1', 2024, stampFrozen(stand('gross'), '0.0.0-test'))
    const parse = JSON.parse
    let parsedStands = 0
    JSON.parse = function (text: string, reviver?: (this: unknown, key: string, value: unknown) => unknown) {
      if (typeof text === 'string' && text.includes('"marker":"gross"')) parsedStands++
      return parse(text, reviver)
    }
    try {
      const stock = await opened.read((db) => readStock(db))
      assert.equal(parsedStands, 0, 'beim Lesen des Bestands nicht entpackt')
      const first = stock.closedSettlements[0]
      if (first === undefined) return assert.fail('kein Abschluss im Bestand')
      assert.equal(first.prepaymentCents, 50000)
      assert.equal(first.selfUsedShareCents, 1200)
      assert.equal(parsedStands, 1, 'für den Auszug einmal entpackt')
      assert.equal(first.prepaymentCents, 50000)
      assert.equal(parsedStands, 1, 'der Auszug ist gemerkt')
      // Der ganze Stand wird für den Auszug nicht behalten (#1084), beim ersten Zugriff auf ihn also einmal entpackt.
      assert.equal(Reflect.get(Object(first.settlement), 'marker'), 'gross')
      assert.equal(parsedStands, 2, 'der ganze Stand beim ersten Zugriff')
      assert.equal(Reflect.get(Object(first.settlement), 'marker'), 'gross')
      assert.equal(parsedStands, 2, 'und danach nicht wieder')
    } finally {
      JSON.parse = parse
    }
  })
})

test('Abschluss bei Bedarf: ein Stand aus einer neueren Version wird weiter beim Lesen abgelehnt', async () => {
  for (const format of [99, 1.5, 'zwei']) {
    await withDatabase(async (opened) => {
      await insertClosed(opened, 'c1', 2024, { ...stand('neu'), [FROZEN_FORMAT_FIELD]: format, [FROZEN_VERSION_FIELD]: '9.0.0' })
      await assert.rejects(opened.read((db) => readClosedSettlements(db)), NewerFrozenFormat, `Format ${String(format)}`)
    })
  }
})

test('Abschluss bei Bedarf: Auszüge (standExtract) entpacken den Stand einmal für alle und behalten ihn nicht', async () => {
  await withDatabase(async (opened) => {
    await insertClosed(opened, 'c1', 2024, stampFrozen(stand('auszug'), '0.0.0-test'))
    const markerOf = standExtract((s) => Reflect.get(Object(s), 'marker'))
    const statementsOf = standExtract((s) => (Array.isArray(Reflect.get(Object(s), 'statements')) ? 'liste' : 'keine'))
    const parse = JSON.parse
    let parsedStands = 0
    JSON.parse = function (text: string, reviver?: (this: unknown, key: string, value: unknown) => unknown) {
      if (typeof text === 'string' && text.includes('"marker":"auszug"')) parsedStands++
      return parse(text, reviver)
    }
    try {
      const stock = await opened.read((db) => readStock(db))
      const first = stock.closedSettlements[0] ?? assert.fail('kein Abschluss im Bestand')
      assert.equal(markerOf(first), 'auszug')
      assert.equal(statementsOf(first), 'liste')
      assert.equal(markerOf(first), 'auszug')
      assert.equal(parsedStands, 1, 'ein Entpacken für beide Auszüge')
      assert.equal(Reflect.get(Object(first.settlement), 'marker'), 'auszug')
      assert.equal(parsedStands, 2, 'der ganze Stand wurde nicht behalten')
      // Ein offener Eintrag (Tests, Schnappschüsse ohne Bestand) liest wie bisher über sein Feld.
      assert.equal(markerOf({ settlement: { marker: 'offen' } }), 'offen')
    } finally {
      JSON.parse = parse
    }
  })
})

// Ein Eintrag, dessen Stand noch als Text vorliegt, wie db/read.ts ihn anlegt.
function unopenedEntry(text: string): object {
  const entry = {}
  UNOPENED.set(entry, { text, opened: () => undefined })
  return Object.freeze(entry)
}
const nextRounds = async (n = 20) => {
  for (let i = 0; i < n; i++) await new Promise((resolve) => setImmediate(resolve))
}

test('Abschluss bei Bedarf: ein Stand mit kaputtem Inneren und lesbarem Ende beendet beim Vorab-Ziehen nicht den Server (Durchsicht #1084)', async () => {
  const seen = standExtract(() => 'gelesen')
  const entry = unopenedEntry(`{"a":[1,2,,"${FROZEN_FORMAT_FIELD}":${FROZEN_FORMAT},"${FROZEN_VERSION_FIELD}":"0.27.0"}`)
  warmExtracts([entry])
  await nextRounds()
  // Der Fehler gehört der Anfrage, die den Auszug braucht.
  assert.throws(() => seen(entry), SyntaxError)
})

test('Abschluss bei Bedarf: das Vorab-Ziehen nimmt nur die Abschlüsse des neuesten Bestands (Durchsicht #1084)', async () => {
  const pulled: string[] = []
  standExtract((s) => {
    const marker: unknown = Reflect.get(Object(s), 'marker')
    if (typeof marker === 'string' && marker.startsWith('vorab-')) pulled.push(marker)
    return null
  })
  const text = (marker: string) => `{"marker":"${marker}","${FROZEN_FORMAT_FIELD}":${FROZEN_FORMAT},"${FROZEN_VERSION_FIELD}":"0.27.0"}`
  // Ein Bestand wird gelesen, und bevor die Pausen kommen, ersetzt ihn ein neuer: Der alte bleibt nicht im Speicher.
  warmExtracts([unopenedEntry(text('vorab-alt'))])
  warmExtracts([unopenedEntry(text('vorab-neu'))])
  await nextRounds()
  assert.deepEqual(pulled, ['vorab-neu'])
})
