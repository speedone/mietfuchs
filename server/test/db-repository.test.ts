// Die Vorgänge, die die Routen brauchen (db/repository.ts, #55, Aufgabe 6).
//
// Drei Zusagen hängen an dieser Datei, und jede hat ihre eigene Gruppe von Tests:
//
//   1. **`PUT` verschmilzt.** Die Oberfläche schickt Teilstücke: beim Auszug nur `{ end: … }`,
//      beim Ändern der gezahlten Vorauszahlungen nur `{ prepaymentOverrides: … }`. Würde die
//      Zeile ersetzt, wären danach Name, IBAN und alle Staffeln weg.
//   2. **Nichts bleibt halb.** Ein Vorgang über mehrere Tabellen läuft in einer Transaktion.
//   3. **Für ein unbekanntes Feld gibt es keinen Ort mehr** (#60).

import { createDelivery } from '../src/db/fuel.ts'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { eq, getTableColumns } from 'drizzle-orm'
import type { SQLiteTable } from 'drizzle-orm/sqlite-core'
import type { OpenedDatabase } from '../src/db/open.ts'
import { openFreshDatabase } from '../testing/freshDatabase.ts'
import {
  closeSettlement, createEntity, createProperty, crossPropertyViolations, findClosedSettlement, findEntity,
  invoiceFilesInUse, listCollection, listProperties, removeEntity, removeProperty, reopenSettlement, setSentAt,
  sharesForUnit, unitDependents, updateEntity, updateProperty, type CollectionName,
} from '../src/db/repository.ts'
import {
  baseRents, costItemAmounts, costItemContract, costItemKeyAgreed, flatRates, costItemParticipants, costItemShares, costItems, meters, payments, personHistory, prepaymentOverrides,
  prepayments, readings, tenancies, units, unitUsageChanges,
} from '../src/db/schema.ts'
import { calendarPeriod } from '../../shared/period.ts'
import { createHeatingPlant } from '../src/db/heating.ts'
import { formatZeroStand } from '../testing/frozenStands.ts'

const tempDir = (): string => fs.mkdtempSync(path.join(os.tmpdir(), 'mietfuchs-repo-'))

async function withDatabase(work: (opened: OpenedDatabase) => Promise<void>): Promise<void> {
  const dataDir = tempDir()
  const opened = await openFreshDatabase(dataDir)
  try {
    await work(opened)
  } finally {
    opened.close()
    fs.rmSync(dataDir, { recursive: true, force: true })
  }
}

// Ein Feld eines gelesenen Datensatzes, ohne Zusicherung: Was das Repository zurückgibt, ist
// eine Vereinigung der sechs Datentypen, und der Test fragt nach einem Feld, das nur einer von
// ihnen hat.
const fieldOf = (entity: unknown, key: string): unknown =>
  entity !== null && typeof entity === 'object' ? Reflect.get(entity, key) : undefined

// ---------- Anlegen, Lesen, Ändern ----------

test('Anlegen: der Datensatz kommt so zurück, wie er in der Datenbank steht', async () => {
  await withDatabase(async (opened) => {
    const u = await opened.write((db) => createEntity(db, 'units', 'u1', { propertyId: 'objekt-1',
      name: 'EG links', areaM2: 80, participates: true, rooms: 3, floor: 'EG', notes: 'Notiz',
    }))
    assert.equal(u.id, 'u1')
    assert.equal(fieldOf(u, 'name'), 'EG links')
    assert.equal(fieldOf(u, 'areaM2'), 80)
    assert.equal(fieldOf(u, 'notes'), 'Notiz')
  })
})

test('Ändern verschmilzt: ein Teilstück lässt alles andere stehen', async () => {
  // **Der wichtigste Test dieser Datei.** Stammdaten.tsx schickt beim Auszug genau das hier:
  // nur das Ende, sonst nichts. Ersetzte die Zeile, wären danach Name, IBAN, Kaution und alle
  // drei Staffeln weg, und niemand bekäme eine Fehlermeldung.
  await withDatabase(async (opened) => {
    await opened.write((db) => createEntity(db, 'units', 'u1', { propertyId: 'objekt-1', name: 'EG', areaM2: 80, participates: true }))
    await opened.write((db) => createEntity(db, 'tenancies', 't1', {
      unitId: 'u1', tenantName: 'Müller', persons: 2, start: '2024-01-01', end: null,
      iban: 'DE02120300000000202051', depositCents: 180000,
      personHistory: [{ from: '2024-01-01', persons: 2 }],
      prepayments: [{ from: '2024-01', monthlyCents: 15000 }],
      baseRents: [{ from: '2024-01', monthlyCents: 60000 }],
      prepaymentOverrides: { 2024: 170000 },
    }))

    const nachher = await opened.write((db) => updateEntity(db, 'tenancies', 't1', { end: '2024-12-31' }))
    if (!nachher) return assert.fail('das Mietverhältnis ist verschwunden')

    assert.equal(fieldOf(nachher, 'end'), '2024-12-31', 'das Ende ist gesetzt')
    assert.equal(fieldOf(nachher, 'tenantName'), 'Müller', 'der Name steht noch da')
    assert.equal(fieldOf(nachher, 'iban'), 'DE02120300000000202051', 'die IBAN steht noch da')
    assert.equal(fieldOf(nachher, 'depositCents'), 180000, 'die Kaution steht noch da')
    assert.deepEqual(fieldOf(nachher, 'prepayments'), [{ from: '2024-01', monthlyCents: 15000 }], 'die Staffel steht noch da')
    assert.deepEqual(fieldOf(nachher, 'baseRents'), [{ from: '2024-01', monthlyCents: 60000 }], 'die Kaltmiete steht noch da')
    assert.deepEqual(fieldOf(nachher, 'prepaymentOverrides'), { '2024-01': 170000 }, 'die Jahreskorrektur steht noch da')
  })
})

test('Ändern: ein ausdrückliches null setzt zurück, ein fehlendes Feld nicht', async () => {
  // Der Unterschied zwischen Anwesenheit und Wert. In JSON gibt es kein `undefined`, die
  // Anwesenheit eines Schlüssels ist also die einzige Auskunft, die der Browser geben kann.
  await withDatabase(async (opened) => {
    await opened.write((db) => createEntity(db, 'units', 'u1', { propertyId: 'objekt-1', name: 'EG', areaM2: 80, participates: true }))
    await opened.write((db) => createEntity(db, 'tenancies', 't1', {
      unitId: 'u1', tenantName: 'Müller', persons: 1, start: '2024-01-01', end: '2024-12-31',
    }))

    const ohneFeld = await opened.write((db) => updateEntity(db, 'tenancies', 't1', { persons: 3 }))
    assert.equal(fieldOf(ohneFeld, 'end'), '2024-12-31', 'ein fehlendes Feld ändert nichts')

    const mitNull = await opened.write((db) => updateEntity(db, 'tenancies', 't1', { end: null }))
    assert.equal(fieldOf(mitNull, 'end'), null, 'ein ausdrückliches null setzt zurück')
  })
})

test('Ändern lässt die Reihenfolge der Liste unverändert', async () => {
  // Gelesen wird nach `rowid`. Würde die Zeile gelöscht und neu eingefügt, spränge der
  // bearbeitete Datensatz ans Ende, und der Vermieter sähe seine Wohnungsliste nach jeder
  // Änderung neu sortiert.
  await withDatabase(async (opened) => {
    for (const id of ['u1', 'u2', 'u3']) {
      await opened.write((db) => createEntity(db, 'units', id, { propertyId: 'objekt-1', name: id, areaM2: 50, participates: true }))
    }
    await opened.write((db) => updateEntity(db, 'units', 'u1', { name: 'geändert' }))
    const liste = await opened.read((db) => listCollection(db, 'units'))
    assert.deepEqual(liste.map((u) => u.id), ['u1', 'u2', 'u3'])
  })
})

test('Ändern trägt in jeder Sammlung, nicht nur bei Wohnungen und Mietverhältnissen', async () => {
  // **Vier der sechs Änderungswege hatten keinen Test.** Geprüft wurde nur, was die Oberfläche
  // am häufigsten anfasst; `costItems`, `meters`, `readings` und `payments` liefen ungeprüft
  // mit. Gemessen: Ein `replace`, das statt auf die eigene Kennung auf ein anderes Feld
  // verweist, übersetzt anstandslos, antwortet 200 mit dem unveränderten Datensatz, und kein
  // Test würde rot. Eine korrigierte Ablesung ist eine der häufigsten Eingaben überhaupt und
  // wandert unmittelbar in die verbrauchsabhängige Verteilung.
  await withDatabase(async (opened) => {
    await opened.write((db) => createEntity(db, 'units', 'u1', { propertyId: 'objekt-1', name: 'EG', areaM2: 80, participates: true }))
    await opened.write((db) => createEntity(db, 'tenancies', 't1', { unitId: 'u1', tenantName: 'A', start: '2024-01-01' }))
    await opened.write((db) => createEntity(db, 'meters', 'm1', { propertyId: 'objekt-1', name: 'Küche', unitId: 'u1', type: 'kaltwasser', unit: 'm³' }))
    await opened.write((db) => createEntity(db, 'readings', 'r1', { meterId: 'm1', date: '2024-12-31', value: 100 }))
    await opened.write((db) => createEntity(db, 'payments', 'p1', { tenancyId: 't1', date: '2024-01-05', amountCents: 50000 }))
    await opened.write((db) => createEntity(db, 'costItems', 'c1', { propertyId: 'objekt-1',
      year: 2024, category: 'Müllabfuhr', description: 'Abfall', amountCents: 12000, key: 'area',
    }))

    const geaendert: [CollectionName, string, Record<string, unknown>, string, unknown][] = [
      ['costItems', 'c1', { amountCents: 13500 }, 'amountCents', 13500],
      ['meters', 'm1', { meterNumber: 'ZX-9' }, 'meterNumber', 'ZX-9'],
      ['readings', 'r1', { value: 142 }, 'value', 142],
      ['payments', 'p1', { amountCents: 49900 }, 'amountCents', 49900],
    ]
    for (const [coll, id, rumpf, feld, erwartet] of geaendert) {
      const zurueck = await opened.write((db) => updateEntity(db, coll, id, rumpf))
      assert.equal(fieldOf(zurueck, feld), erwartet, `${coll}: die Antwort trägt die Änderung nicht`)
      const gelesen = await opened.read((db) => findEntity(db, coll, id))
      assert.equal(fieldOf(gelesen, feld), erwartet, `${coll}: in der Datenbank steht der alte Wert`)
    }
  })
})

test('Ändern einer Kostenposition schreibt auch die vereinbarten Anteile', async () => {
  // Die Anteile liegen in einer eigenen Tabelle und werden beim Ändern ganz ersetzt. Geprüft war
  // bisher nur das Anlegen und das Wegräumen beim Löschen einer Wohnung; streicht man den Aufruf
  // im Änderungsweg, bleibt alles grün, und das Ändern vereinbarter Prozentanteile wird still
  // verworfen. Das ist der Umlageschlüssel, bei dem der Vermieter die Verteilung von Hand
  // festlegt, eine Änderung dort bewegt also unmittelbar Geld.
  await withDatabase(async (opened) => {
    await opened.write((db) => createEntity(db, 'units', 'u1', { propertyId: 'objekt-1', name: 'EG', areaM2: 80, participates: true }))
    await opened.write((db) => createEntity(db, 'units', 'u2', { propertyId: 'objekt-1', name: 'OG', areaM2: 60, participates: true }))
    await opened.write((db) => createEntity(db, 'costItems', 'c1', { propertyId: 'objekt-1',
      year: 2024, category: 'Müllabfuhr', description: 'Abfall', amountCents: 12000, key: 'custom',
      customShares: { u1: 70, u2: 30 },
    }))

    const zurueck = await opened.write((db) => updateEntity(db, 'costItems', 'c1', { customShares: { u1: 40, u2: 60 } }))
    assert.deepEqual(fieldOf(zurueck, 'customShares'), { u1: 40, u2: 60 }, 'die Antwort trägt die alten Anteile')
    const gelesen = await opened.read((db) => findEntity(db, 'costItems', 'c1'))
    assert.deepEqual(fieldOf(gelesen, 'customShares'), { u1: 40, u2: 60 }, 'in der Datenbank stehen die alten Anteile')

    // Und ein Anteil, der wegfällt, fällt wirklich weg, statt neben dem neuen stehen zu bleiben.
    await opened.write((db) => updateEntity(db, 'costItems', 'c1', { customShares: { u1: 100 } }))
    assert.deepEqual(fieldOf(await opened.read((db) => findEntity(db, 'costItems', 'c1')), 'customShares'), { u1: 100 })
  })
})

test('Die Jahreskorrektur nimmt nur vierstellige Jahreszahlen an', async () => {
  // In der Datei steht der Schlüssel als Text („2024"), in der Spalte als Zahl. Verlustfrei ist
  // das Hin und Her nur, solange der Schlüssel wirklich eine Jahreszahl ist, und der Validator
  // lässt beim Umstieg genau vierstellige durch. Der Schreibweg der Routen muss dieselbe Grenze
  // ziehen: `Number('')` ist 0 und damit ganzzahlig, ein leerer Schlüssel ergäbe also eine
  // Jahreskorrektur für das Jahr 0. Zwei Schlüssel, die auf dieselbe Zahl führen („2024" und
  // „2024.0"), ließen sogar den ganzen Vorgang am Primärschlüssel scheitern.
  await withDatabase(async (opened) => {
    await opened.write((db) => createEntity(db, 'units', 'u1', { propertyId: 'objekt-1', name: 'EG', areaM2: 80, participates: true }))
    const t = await opened.write((db) => createEntity(db, 'tenancies', 't1', {
      unitId: 'u1', tenantName: 'A', persons: 1, start: '2024-01-01',
      prepaymentOverrides: { '2024': 180000, '': 1, ' ': 2, '2024.0': 3, '1e3': 4, 'zweitausend': 5, '-5': 6 },
    }))
    assert.deepEqual(fieldOf(t, 'prepaymentOverrides'), { '2024-01': 180000 })
  })
})

test('Ein unbekanntes Feld kommt gar nicht erst an', async () => {
  // #60: Über die db.json übernahm die Route jeden Schlüssel des Rumpfes, auch einen
  // erfundenen, und er blieb dort für immer stehen. Mit Spalten gibt es für ihn keinen Ort.
  await withDatabase(async (opened) => {
    const u = await opened.write((db) => createEntity(db, 'units', 'u1', { propertyId: 'objekt-1',
      name: 'EG', areaM2: 80, participates: true, fremdesFeld: 'bleibt haengen',
    }))
    assert.equal(fieldOf(u, 'fremdesFeld'), undefined, 'das erfundene Feld ist nicht angekommen')
    assert.ok(!JSON.stringify(u).includes('bleibt haengen'), JSON.stringify(u))
  })
})

test('Ändern eines Datensatzes, den es nicht gibt, meldet sich mit null', async () => {
  await withDatabase(async (opened) => {
    assert.equal(await opened.write((db) => updateEntity(db, 'units', 'gibt-es-nicht', { name: 'X' })), null)
    assert.equal(await opened.write((db) => removeEntity(db, 'units', 'gibt-es-nicht')), false)
  })
})

// ---------- Löschen und die Kaskade ----------

test('Löschen einer Wohnung räumt mit, was an ihr hängt', async () => {
  // Heute geht index.ts das von Hand durch; bricht es mittendrin ab, bleiben Reste. Hier
  // erledigen es die Fremdschlüssel in einem Schritt.
  await withDatabase(async (opened) => {
    await opened.write(async (db) => {
      await createEntity(db, 'units', 'u1', { propertyId: 'objekt-1', name: 'EG', areaM2: 80, participates: true })
      await createEntity(db, 'tenancies', 't1', { unitId: 'u1', tenantName: 'A', persons: 1, start: '2024-01-01' })
      await createEntity(db, 'payments', 'p1', { tenancyId: 't1', date: '2024-01-05', amountCents: 1000 })
      await createEntity(db, 'meters', 'm1', { propertyId: 'objekt-1', name: 'Küche', unitId: 'u1', type: 'kaltwasser', unit: 'm³' })
      await createEntity(db, 'readings', 'r1', { meterId: 'm1', date: '2024-12-31', value: 100 })
    })

    assert.equal(await opened.write((db) => removeEntity(db, 'units', 'u1')), true)

    for (const coll of ['units', 'tenancies', 'payments', 'meters', 'readings'] as CollectionName[]) {
      const rest = await opened.read((db) => listCollection(db, coll))
      assert.deepEqual(rest, [], `in ${coll} ist etwas zurückgeblieben`)
    }
  })
})

test('Löschen einer Wohnung lässt die Kostenposition stehen und nimmt ihr nur das Ziel', async () => {
  // `SET NULL` und nicht `CASCADE`, so steht es im Schema: Die Rechnung ist bezahlt worden und
  // gehört weiter in die Abrechnung des Jahres. Sie mitzulöschen veränderte die Summe einer
  // bereits abgerechneten Vergangenheit.
  await withDatabase(async (opened) => {
    await opened.write(async (db) => {
      await createEntity(db, 'units', 'u1', { propertyId: 'objekt-1', name: 'EG', areaM2: 80, participates: true })
      await createEntity(db, 'costItems', 'c1', { propertyId: 'objekt-1',
        year: 2024, category: 'Müll', description: 'Gebühren', amountCents: 12000,
        key: 'direct', directUnitId: 'u1',
      })
    })
    await opened.write((db) => removeEntity(db, 'units', 'u1'))

    const c = await opened.read((db) => findEntity(db, 'costItems', 'c1'))
    if (!c) return assert.fail('die Kostenposition ist mitgelöscht worden')
    assert.equal(fieldOf(c, 'amountCents'), 12000, 'der Betrag steht unverändert da')
    assert.equal(fieldOf(c, 'directUnitId'), null, 'die Direktzuordnung zeigt ins Leere')
  })
})

test('Löschen einer Wohnung räumt auch die vereinbarten Anteile weg', async () => {
  // Heute geht index.ts die Kostenpositionen dafür von Hand durch. Im Schema hängt es an
  // `cost_item_shares.unit_id`.
  await withDatabase(async (opened) => {
    await opened.write(async (db) => {
      await createEntity(db, 'units', 'u1', { propertyId: 'objekt-1', name: 'EG', areaM2: 80, participates: true })
      await createEntity(db, 'units', 'u2', { propertyId: 'objekt-1', name: 'OG', areaM2: 60, participates: true })
      await createEntity(db, 'costItems', 'c1', { propertyId: 'objekt-1',
        year: 2024, category: 'Müll', description: 'Gebühren', amountCents: 12000,
        key: 'custom', customShares: { u1: 60, u2: 40 },
      })
    })
    assert.equal(await opened.read((db) => sharesForUnit(db, 'u1')), 1)

    await opened.write((db) => removeEntity(db, 'units', 'u1'))
    assert.equal(await opened.read((db) => sharesForUnit(db, 'u1')), 0, 'der Anteil hängt noch da')

    const c = await opened.read((db) => findEntity(db, 'costItems', 'c1'))
    assert.deepEqual(fieldOf(c, 'customShares'), { u2: 40 }, 'der Anteil der anderen Wohnung bleibt')
  })
})

test('Ein Fehler mittendrin lässt nichts Halbes zurück', async () => {
  // Ein Mietverhältnis liegt über fünf Tabellen. Scheitert das Schreiben einer Staffel, darf
  // die Hauptzeile nicht allein zurückbleiben.
  //
  // **Der Auslöser war einmal ein doppelter Stichtag**, und das war die falsche Wahl: Der Fall
  // ist über die Oberfläche erzeugbar, und seit repository.ts ihn nach der Regel aus schedule.ts
  // geraderückt, löst er gar nichts mehr aus. Ein Test, der einen echten Bedienfall als
  // Fehlerauslöser braucht, hält ihn fest, statt ihn zu melden. Jetzt ist es eine negative
  // Vorauszahlung: Die Prüfbedingung `prepayments_monthly_not_negative` lehnt sie ab, und zwar
  // erst, nachdem die Hauptzeile schon geschrieben ist.
  await withDatabase(async (opened) => {
    await opened.write((db) => createEntity(db, 'units', 'u1', { propertyId: 'objekt-1', name: 'EG', areaM2: 80, participates: true }))
    await assert.rejects(
      () => opened.write((db) => createEntity(db, 'tenancies', 't1', {
        unitId: 'u1', tenantName: 'A', persons: 1, start: '2024-01-01',
        prepayments: [{ from: '2024-01', monthlyCents: 100 }, { from: '2024-02', monthlyCents: -200 }],
      })),
    )
    assert.deepEqual(await opened.read((db) => listCollection(db, 'tenancies')), [], 'die Hauptzeile ist zurückgeblieben')
  })
})

// ---------- Was die Sonderrouten brauchen ----------

test('Ein Beleg, der noch an einer Kostenposition hängt, wird als benutzt gemeldet', async () => {
  await withDatabase(async (opened) => {
    await opened.write((db) => createEntity(db, 'costItems', 'c1', { propertyId: 'objekt-1',
      year: 2024, category: 'Müll', description: 'G', amountCents: 1, key: 'area', invoiceFile: 'beleg.pdf',
    }))
    const benutzt = await opened.read((db) => invoiceFilesInUse(db, ['beleg.pdf', 'frei.pdf']))
    assert.equal(benutzt.has('beleg.pdf'), true)
    assert.equal(benutzt.has('frei.pdf'), false)
    assert.equal((await opened.read((db) => invoiceFilesInUse(db, []))).size, 0)
  })
})

// ---------- Die abgeschlossene Abrechnung ----------
//
// Sie ist keine gewöhnliche Sammlung: Angelegt wird sie nicht mit beliebigem Rumpf, sondern mit
// dem Berechnungsstand, den der Server selbst gerade gerechnet hat.

test('Abschließen: die Abrechnung lässt sich danach wiederfinden', async () => {
  await withDatabase(async (opened) => {
    await opened.write((db) => closeSettlement(db, {
      id: 's1', propertyId: 'objekt-1', period: calendarPeriod(2024), closedAt: '2025-01-15T10:00:00.000Z', sentAt: null,
      settlement: formatZeroStand({ year: 2024, totalCostsCents: 12000 }),
    }))
    const gefunden = await opened.read((db) => findClosedSettlement(db, 'objekt-1', calendarPeriod(2024)))
    if (!gefunden) return assert.fail('die abgeschlossene Abrechnung ist nicht auffindbar')
    assert.equal(gefunden.period, '2024-01')
    assert.equal(gefunden.sentAt, null)
    // Wortgleich: Der eingefrorene Stand ist ein Archivstück und soll bleiben, wie er ist.
    assert.deepEqual(gefunden.settlement, { year: 2024, totalCostsCents: 12000 })
    assert.equal(await opened.read((db) => findClosedSettlement(db, 'objekt-1', calendarPeriod(2023))), undefined)
  })
})

test('Abschließen: ein zweites Mal für dasselbe Jahr lehnt die Datenbank ab', async () => {
  // Der eindeutige Index auf `year` ist zugleich die Zusicherung, dass es je Jahr höchstens eine
  // abgeschlossene Abrechnung gibt. Ohne ihn entschiede die Reihenfolge beim Lesen, welche gilt.
  await withDatabase(async (opened) => {
    const eintrag = { propertyId: 'objekt-1', period: calendarPeriod(2024), closedAt: '2025-01-15T10:00:00.000Z', sentAt: null, settlement: formatZeroStand({}) }
    await opened.write((db) => closeSettlement(db, { ...eintrag, id: 's1' }))
    await assert.rejects(() => opened.write((db) => closeSettlement(db, { ...eintrag, id: 's2' })))
  })
})

test('Das Versanddatum lässt sich nachtragen und wieder entfernen', async () => {
  // An ihm hängt die Frist aus §556 BGB.
  await withDatabase(async (opened) => {
    await opened.write((db) => closeSettlement(db, {
      id: 's1', propertyId: 'objekt-1', period: calendarPeriod(2024), closedAt: '2025-01-15T10:00:00.000Z', sentAt: null, settlement: formatZeroStand({}),
    }))
    assert.equal(await opened.write((db) => setSentAt(db, 'objekt-1', calendarPeriod(2024), '2025-02-01')), true)
    assert.equal((await opened.read((db) => findClosedSettlement(db, 'objekt-1', calendarPeriod(2024))))?.sentAt, '2025-02-01')
    assert.equal(await opened.write((db) => setSentAt(db, 'objekt-1', calendarPeriod(2024), null)), true)
    assert.equal((await opened.read((db) => findClosedSettlement(db, 'objekt-1', calendarPeriod(2024))))?.sentAt, null)
    assert.equal(await opened.write((db) => setSentAt(db, 'objekt-1', calendarPeriod(2023), '2025-02-01')), false, 'ein Jahr ohne Abschluss meldet sich')
  })
})

test('Wieder öffnen verwirft den eingefrorenen Stand', async () => {
  await withDatabase(async (opened) => {
    await opened.write((db) => closeSettlement(db, {
      id: 's1', propertyId: 'objekt-1', period: calendarPeriod(2024), closedAt: '2025-01-15T10:00:00.000Z', sentAt: null, settlement: formatZeroStand({}),
    }))
    assert.equal(await opened.write((db) => reopenSettlement(db, 'objekt-1', calendarPeriod(2024), 'h1')), true)
    assert.equal(await opened.read((db) => findClosedSettlement(db, 'objekt-1', calendarPeriod(2024))), undefined)
    assert.equal(await opened.write((db) => reopenSettlement(db, 'objekt-1', calendarPeriod(2024), 'h2')), false, 'ein zweites Mal meldet sich')
  })
})

// ---------- Der Wächter über die Verschmelzung ----------

const EXTERNAL_COLUMNS = new Set(['externalMeasure', 'externalTotal', 'externalTotalCents', 'participantsLimited'])

test('Die Verschmelzung erreicht jede Spalte des Schemas', async () => {
  // **Der Test, der diese Datei am Leben hält.** Die Verschmelzung liest Feld für Feld; wer eine
  // Spalte hinzufügt und sie hier vergisst, verliert sie beim Speichern still. Die Erwartung
  // wird deshalb aus den Spalten abgeleitet und nicht danebengeschrieben.
  //
  // `id` bleibt außen vor, die vergibt die Route; Fremdschlüssel bekommen eine Kennung, die es
  // wirklich gibt, sonst lehnte die Datenbank schon das Einfügen ab.
  const proben: { coll: CollectionName, table: SQLiteTable, body: Record<string, unknown>, id?: string }[] = [
    {
      coll: 'units', table: units,
      body: { propertyId: 'objekt-1', name: 'EG', areaM2: 80, participates: true, selfUsed: true, selfPersons: 2, mea: 124, rooms: 3, floor: 'EG', notes: 'Notiz', kind: 'gewerbe', address: 'Lindenweg 12a' },
    },
    // #573: Wohnung und Zimmer; ein Zimmer verweist auf eine Wohnung ohne Mietverhältnis und ohne Eigennutzung.
    { coll: 'units', table: units, id: 'probe-wohnung', body: { propertyId: 'objekt-1', name: 'Wohnung', areaM2: 80, participates: false } },
    { coll: 'units', table: units, id: 'probe-zimmer', body: { propertyId: 'objekt-1', name: 'Zimmer 1', areaM2: 15, participates: true, parentUnitId: 'probe-wohnung' } },
    {
      coll: 'tenancies', table: tenancies,
      body: {
        unitId: 'u1', tenantName: 'Müller', tenantNumber: 'M-0815', paymentMethod: 'lastschrift', persons: 2, start: '2024-01-01', end: '2024-12-31', returnedOn: '2024-12-20',
        email: 'a@b.de', phone: '0123', correspondenceAddress: 'Weg 1', letterSalutation: 'Sehr geehrte Frau A', iban: 'DE89370400440532013000',
        contractDate: '2023-12-01', depositCents: 1000, depositStatus: 'erhalten', depositForm: 'pledged', depositHoldCents: 30000, depositHoldNote: 'Nebenkosten', notes: 'Notiz',
        costModel: 'flatRate', heatingModel: 'selfSupply', selfSupplyKind: 'central', halfSplitNoticeOn: '2023-12-01',
        // #96 PR 2: an Angehörige vermietet.
        relative: true,
        // #334: Fälligkeit an einem festen Tag, erste Miete bei Mietbeginn.
        rentDue: 'dayOfMonth', rentDueDay: 15, firstRentAtStart: true,
        // #191: Art der Miete und Ausschluss von Erhöhungen.
        rentKind: 'staggered', rentIncreaseExcluded: false,
      },
    },
    {
      coll: 'costItems', table: costItems,
      body: {
        propertyId: 'objekt-1', period: '2024-01', category: 'Heizung und Warmwasser', description: 'Gebühren', vendor: 'Firma', amountCents: 12000,
        // Drei Spalten, ein Wert im Modell (#94); verglichen wird er unten eigens.
        externalBasis: { measure: 'mea', total: 10000, totalCents: 1000000 },
        key: 'direct', directUnitId: 'u1', meterType: 'kaltwasser', labor35aCents: 400, labor35aKind: 'handwerk', invoiceFile: 'b.pdf',
        // #208: Leistungszeitraum im Jahr der Position, das Jahr der Zahlung ist dann dieses.
        serviceFrom: '2024-01-01', serviceTo: '2024-12-31', taxYear: 2024, paidOn: '2024-06-30', heatingPart: 'fuel', heatingTarget: 'heating',
        heatingPlantId: 'hp1', fuelDeliveryId: 'd1',
      },
    },
    // Heizung PR 15: Betriebsstrom gibt es nur beim Teil „Betrieb“, die Probe oben ist Brennstoff; der
    // Abzug zeigt auf diese zweite Probe und belegt den Verweis.
    {
      coll: 'costItems', table: costItems, id: 'probe-betriebsstrom',
      body: {
        propertyId: 'objekt-1', period: '2024-01', category: 'Heizung und Warmwasser', description: 'Betriebsstrom', amountCents: 14784, key: 'area',
        heatingPart: 'operating', operatingPower: 'included', operatingPowerBasis: 'Grundlage',
      },
    },
    {
      coll: 'costItems', table: costItems, id: 'probe-strom',
      // #703: die Notiz des Vermieters, mehrzeilig, wie eingetippt (getrimmt ist sie schon).
      body: { propertyId: 'objekt-1', period: '2024-01', category: 'Beleuchtung/Allgemeinstrom', description: 'Hausstrom', amountCents: 105000, key: 'area', note: '2/3 Haus A,\n1/3 Haus B' },
    },
    {
      coll: 'costItems', table: costItems, id: 'probe-abzug',
      body: {
        propertyId: 'objekt-1', period: '2024-01', category: 'Beleuchtung/Allgemeinstrom', description: 'Abzug', amountCents: -14784, key: 'area',
        operatingPower: 'deduction', operatingPowerItemId: 'probe-betriebsstrom', operatingPowerGeneralId: 'probe-strom', operatingPowerBasis: 'Grundlage',
      },
    },
    // #262: verteilen nach § 82b EStDV lässt sich nur „Nicht umlagefähig“ oder eine Entnahme mit Betrag über 0.
    {
      coll: 'costItems', table: costItems, id: 'probe-verteilung',
      body: { propertyId: 'objekt-1', period: '2024-01', category: 'Nicht umlagefähig', description: 'Dach', amountCents: 1_000_000, key: 'area', spreadYears: 3 },
    },
    // #573: wie der Zähler einer Wohnung auf ihre Zimmer geht, nur beim Schlüssel `meter`.
    {
      coll: 'costItems', table: costItems, id: 'probe-zimmerteilung',
      body: { propertyId: 'objekt-1', period: '2024-01', category: 'Wasser', description: 'Wasser', amountCents: 1000, key: 'meter', meterType: 'kaltwasser', roomSplit: 'persons' },
    },
    // #704: der Sammelbetrag des Messdienstes (mit Kaltwasser und Abwasser), nur bei „Heizung und Warmwasser“ mit Einzelbeträgen.
    {
      coll: 'costItems', table: costItems, id: 'probe-sammelbetrag',
      body: { propertyId: 'objekt-1', period: '2024-01', category: 'Heizung und Warmwasser', description: 'Messdienst', amountCents: 1000, key: 'amounts', tenancyAmounts: {}, includesWater: true },
    },
    // #316: die enthaltene Umsatzsteuer, je Satz und das Rechnungsdatum.
    {
      coll: 'costItems', table: costItems, id: 'probe-umsatzsteuer',
      body: {
        propertyId: 'objekt-1', period: '2024-01', category: 'Hauswart', description: 'Hauswart', amountCents: 238000, key: 'area',
        inputVatCents: 38000, inputVatByRate: [{ rate: 19, included: true, netCents: 200000, vatCents: 38000 }], invoiceDate: '2024-02-03',
      },
    },
    // #270: die Angabe „dem Messdienst gemeldet“ gibt es nur am Abzug ohne Verweis.
    {
      coll: 'costItems', table: costItems, id: 'probe-abzug-messdienst',
      body: {
        propertyId: 'objekt-1', period: '2024-01', category: 'Beleuchtung/Allgemeinstrom', description: 'Abzug ohne Verweis', amountCents: -1000, key: 'area',
        operatingPower: 'deduction', operatingPowerGeneralId: 'probe-strom', operatingPowerReported: false,
      },
    },
    {
      coll: 'meters', table: meters,
      body: {
        propertyId: 'objekt-1', name: 'Speicher', unitId: null, type: 'waerme', meterNumber: 'ABC', unit: 'kWh',
        heatingPlantId: 'hp1', heatingRole: 'dhwHeat', remoteReadable: false, installedOn: '2022-03-01', calibratedUntil: 2028,
      },
    },
    // Heizung PR 12: Skala und Faktor gibt es nur am Heizkostenverteiler einer Wohnung, nie an einem Zähler
    // der Anlage; eine zweite Probe belegt sie. Jede Spalte muss in einer Probe ihrer Sammlung stehen.
    {
      // Marktlokation (#1263) und zwei Tarife (#1023) gibt es nur beim Strom, der Zähler oben misst Wärme
      coll: 'meters', table: meters, id: 'probe-strom',
      body: { propertyId: 'objekt-1', name: 'Hausstrom', unitId: null, type: 'strom', unit: 'kWh', marketLocation: '41373559241', twoTariffs: true },
    },
    {
      coll: 'meters', table: meters, id: 'probe-hkv',
      body: { propertyId: 'objekt-1', name: 'Wohnzimmer', unitId: 'u1', type: 'hkv', unit: 'Einheiten', hcaScale: 'unit', ratingFactor: 1.25 },
    },
    // #98: ein Zähler für einen Teil des Hauses hat keine Wohnung und gehört nicht zur Anlage.
    {
      coll: 'meters', table: meters, id: 'probe-teil-des-hauses',
      body: { propertyId: 'objekt-1', name: 'Allgemeinstrom', unitId: null, type: 'strom', unit: 'kWh', scope: 'common' },
    },
    {
      coll: 'readings', table: readings,
      body: { meterId: 'm1', date: '2024-12-31', value: 160, replacement: true, oldEndValue: 155, note: 'Wechsel', interimFor: '2024-12-30', estimated: true, estimateReason: 'Zähler defekt' },
    },
    // #1023: HT und NT gibt es nur an einem Zähler mit zwei Tarifen, dem Hausstrom oben.
    {
      coll: 'readings', table: readings, id: 'probe-ablesung-tarife',
      body: { meterId: 'probe-strom', date: '2024-12-31', value: 100, lowValue: 40, replacement: true, oldEndValue: 90, oldEndLowValue: 30 },
    },
    {
      coll: 'payments', table: payments,
      body: { tenancyId: 't1', date: '2024-01-05', amountCents: 1000, note: 'Dauerauftrag', kind: 'settlement' },
    },
    // #281: den Monat laut Verwendungszweck gibt es nur an einer Mietzahlung; eine zweite Probe belegt ihn.
    {
      coll: 'payments', table: payments, id: 'probe-zahlung-monat',
      body: { tenancyId: 't1', date: '2024-02-05', amountCents: 80000, kind: 'rent', designatedMonth: '2024-02' },
    },
    // #763: die bestimmte Abrechnung gibt es nur an einer Zahlung der Art „Abrechnung“ und nur für eine abgeschlossene
    // Abrechnung, in der das Mietverhältnis ein Ergebnis hat (der Abschluss 2023 entsteht unten; 2024 bleibt offen für die übrigen Proben).
    {
      coll: 'payments', table: payments, id: 'probe-zahlung-abrechnung',
      body: { tenancyId: 't1', date: '2025-03-05', amountCents: 1000, kind: 'settlement', designatedSettlement: 'objekt:objekt-1|2023-01' },
    },
    // #1035: die bestimmte Forderung gibt es nur an einer Zahlung der Art „Forderung“ und nur für eine Forderung des
    // Mietverhältnisses (die Kleinreparatur k-probe entsteht unten).
    {
      coll: 'payments', table: payments, id: 'probe-zahlung-forderung',
      body: { tenancyId: 't1', date: '2025-04-05', amountCents: 5000, kind: 'tenantClaim', designatedClaim: 'kleinreparatur:k-probe' },
    },
  ]

  await withDatabase(async (opened) => {
    // Die Datensätze, auf die die Fremdschlüssel zeigen.
    await opened.write(async (db) => {
      await createEntity(db, 'units', 'u1', { propertyId: 'objekt-1', name: 'EG', areaM2: 80, participates: true })
      await createEntity(db, 'tenancies', 't1', { unitId: 'u1', tenantName: 'A', persons: 1, start: '2024-01-01', smallRepair: { perRepairCents: 10000, yearPercentTenths: 10 } })
      // #1035: die Kleinreparatur, auf die die Probe „probe-zahlung-forderung“ zahlt.
      await createEntity(db, 'costItems', 'k-probe', { propertyId: 'objekt-1', year: 2025, category: 'Nicht umlagefähig', description: 'Wasserhahn', amountCents: 8000, key: 'direct', directUnitId: 'u1', paidOn: '2025-03-10', smallRepair: { tenancyId: 't1', repairedOn: '2025-03-01' } })
      await createEntity(db, 'meters', 'm1', { propertyId: 'objekt-1', name: 'K', unitId: 'u1', type: 'kaltwasser', unit: 'm³' })
      await createHeatingPlant(db, 'hp1', 'objekt-1', { energy: 'gas' })
      await createDelivery(db, 'd1', 'hp1', { invoiceFrom: '2024-01-01', invoiceTo: '2024-12-31' })
      await closeSettlement(db, { id: 's-probe', propertyId: 'objekt-1', period: calendarPeriod(2023), closedAt: '2024-01-15T10:00:00.000Z', sentAt: null, settlement: formatZeroStand({ statements: [{ tenancyId: 't1', balanceCents: -1000 }] }) })
    })

    for (const { coll, table, body, id: own } of proben) {
      const id = own ?? `probe-${coll}`
      const gespeichert = await opened.write((db) => createEntity(db, coll, id, body))
      if (coll === 'costItems') {
        assert.deepEqual(fieldOf(gespeichert, 'externalBasis'), body.externalBasis, 'costItems: die Angaben der Gemeinschaft sind verlorengegangen')
      }
      for (const spalte of Object.keys(getTableColumns(table))) {
        if (spalte === 'id') continue
        // Die drei Spalten der Angaben einer Gemeinschaft stehen im Modell als ein Wert
        // `externalBasis`; dass jede davon ankommt, prüft der Vergleich darunter.
        if (coll === 'costItems' && EXTERNAL_COLUMNS.has(spalte)) continue
        // Die Quelle (#455) kommt bewusst nie aus dem Rumpf, nur von den Schreibwegen der Teile; das und ihre Rundreise
        // prüft db-quelle.test.ts („Ein Rumpf setzt keine Quelle“).
        if (coll === 'costItems' && spalte === 'sourceId') continue
        // Das Kurzzeichen der Rechnungsnummer (#316) kommt nie aus dem Rumpf, es entsteht mit der ersten Rechnung.
        if (coll === 'tenancies' && spalte === 'code') continue
        // Was eine Miete tilgt (#1013), setzt nur die Aufrechnung im Anschreiben (db/letterOffsets.ts), nie ein Rumpf; dass
        // die Verschmelzung es behält, prüft api-aufrechnung.test.ts („die Notiz bleibt frei“).
        if (coll === 'payments' && spalte === 'designatedComponent') continue
        assert.ok(
          proben.some((p) => p.coll === coll && Object.hasOwn(p.body, spalte)),
          `${coll}: Die Probe belegt die Spalte „${spalte}" nicht, der Test bewacht sie deshalb nicht`,
        )
        if (!Object.hasOwn(body, spalte)) continue
        assert.deepEqual(
          fieldOf(gespeichert, spalte), body[spalte],
          `${coll}: Die Spalte „${spalte}" ist beim Verschmelzen verlorengegangen`,
        )
      }
    }
  })
})

test('Die Verschmelzung erreicht auch jede Spalte der Untertabellen', async () => {
  // **Der Wächter darüber sieht nur die sechs Haupttabellen.** Die fünf Untertabellen hängen am
  // Mietverhältnis beziehungsweise an der Kostenposition und werden von `personEntry`,
  // `moneyEntry`, `readAmountsByYear` und `readShares` gelesen; eine neue Spalte dort ginge beim
  // Speichern still verloren, und der Wächter oben bemerkte es nicht. Die Erwartung wird auch
  // hier aus den Spalten abgeleitet.
  //
  // `tenancy_id` und `cost_item_id` bleiben außen vor: Sie stehen nicht im Eintrag, sondern
  // ergeben sich aus dem Datensatz, an dem die Liste hängt.
  const staffeln: { table: SQLiteTable, feld: string, eintrag: Record<string, unknown> }[] = [
    // Der Stichtag ist hier der Einzugstag, und das ist kein Zufall: Die Personen-Staffel wird
    // gegen ihn geradegerückt (schedule.ts), ein späterer erster Stichtag würde also vorgezogen
    // und der Vergleich schlüge aus einem Grund fehl, der mit den Spalten nichts zu tun hat.
    { table: personHistory, feld: 'personHistory', eintrag: { from: '2024-01-01', persons: 3 } },
    { table: prepayments, feld: 'prepayments', eintrag: { from: '2024-03', monthlyCents: 15000 } },
    // #191: Art und Indexwert der Stufe; der Indexwert steht im Modell als ein Feld über drei Spalten (`COLUMNS_OF_FIELD`).
    { table: baseRents, feld: 'baseRents', eintrag: { from: '2024-03', monthlyCents: 60000, reason: 'index', index: { month: '2023-12', value: 106.1, base: 2020 } } },
    { table: flatRates, feld: 'flatRates', eintrag: { from: '2024-03', monthlyCents: 8000 } },
  ]

  // Spalten, die im Modell zusammen ein Feld sind: der Indexwert einer Stufe (#191).
  const COLUMNS_OF_FIELD: Readonly<Record<string, string>> = { indexMonth: 'index', indexTenths: 'index', indexBase: 'index' }

  await withDatabase(async (opened) => {
    await opened.write((db) => createEntity(db, 'units', 'u1', { propertyId: 'objekt-1', name: 'EG', areaM2: 80, participates: true }))

    for (const { table, feld, eintrag } of staffeln) {
      const gespeichert = await opened.write((db) => createEntity(db, 'tenancies', `t-${feld}`, {
        // Art und Indexwert der Kaltmiete gibt es nur bei einer Indexmiete (#191).
        unitId: 'u1', tenantName: 'A', persons: 1, start: '2024-01-01', [feld]: [eintrag], ...(feld === 'baseRents' ? { rentKind: 'index' } : {}),
      }))
      const zurueck = fieldOf(gespeichert, feld)
      for (const spalte of Object.keys(getTableColumns(table))) {
        if (spalte === 'tenancyId') continue
        assert.ok(
          Object.hasOwn(eintrag, COLUMNS_OF_FIELD[spalte] ?? spalte),
          `${feld}: Die Probe belegt die Spalte „${spalte}" nicht, der Test bewacht sie deshalb nicht`,
        )
      }
      assert.deepEqual(zurueck, [eintrag], `${feld}: der Eintrag ist beim Verschmelzen verlorengegangen`)
    }

    // Die Jahreskorrektur und die vereinbarten Anteile sind Zuordnungen und keine Listen; ihre
    // Spalten stehen deshalb hier benannt, und der Vergleich gegen `getTableColumns` sichert ab,
    // dass es bei diesen dreien bleibt.
    for (const [table, erwartet] of [
      [prepaymentOverrides, ['tenancyId', 'period', 'amountCents']],
      [costItemShares, ['costItemId', 'unitId', 'percent']],
      [costItemParticipants, ['costItemId', 'unitId']],
      [costItemAmounts, ['costItemId', 'tenancyId', 'amountCents', 'vatCents']],
    ] as const) {
      assert.deepEqual(Object.keys(getTableColumns(table)).sort(), [...erwartet].sort())
    }
    const mitKorrektur = await opened.write((db) => createEntity(db, 'tenancies', 't-korrektur', {
      unitId: 'u1', tenantName: 'A', persons: 1, start: '2024-01-01', prepaymentOverrides: { '2024': 180000 },
    }))
    assert.deepEqual(fieldOf(mitKorrektur, 'prepaymentOverrides'), { '2024-01': 180000 })
    const mitAnteilen = await opened.write((db) => createEntity(db, 'costItems', 'c-anteile', { propertyId: 'objekt-1',
      year: 2024, category: 'Müll', description: 'G', amountCents: 100, key: 'custom', customShares: { u1: 55 },
    }))
    assert.deepEqual(fieldOf(mitAnteilen, 'customShares'), { u1: 55 })
    const mitTeilnehmernUndBetraegen = await opened.write((db) => createEntity(db, 'costItems', 'c-94', { propertyId: 'objekt-1',
      year: 2024, category: 'Heizung', description: 'H', amountCents: 100, key: 'amounts',
      participantUnitIds: ['u1'], tenancyAmounts: { 't-korrektur': 60 },
    }))
    assert.deepEqual(fieldOf(mitTeilnehmernUndBetraegen, 'participantUnitIds'), ['u1'])
    assert.deepEqual(fieldOf(mitTeilnehmernUndBetraegen, 'tenancyAmounts'), { 't-korrektur': 60 })
  })
})

// ---------- Objekte (#92) ----------

// Die Meldung samt der Kette ihrer Gründe; Drizzle hängt den echten Grund als `cause` an.
const reasons = (err: unknown): string => {
  const texte: string[] = []
  let current: unknown = err
  while (current instanceof Error) {
    texte.push(current.message)
    current = current.cause
  }
  return texte.join(' | ')
}

test('Objekt: anlegen, auflisten, ändern', async () => {
  await withDatabase(async (opened) => {
    const neu = await opened.write((db) => createProperty(db, 'objekt-2', { name: 'Gartenweg 3', kind: 'etw', address: '12345 Stadt' }))
    assert.deepEqual(neu, {
      id: 'objekt-2', name: 'Gartenweg 3', kind: 'etw', address: '12345 Stadt',
      landlordName: null, iban: null, paymentDeadlineDays: null, cableBuiltBeforeDec2021: null,
      // Anschrift, Kontakt und „Anschreiben mitdrucken“ (#415, Teil 2): wie in den Einstellungen.
      landlordAddress: null, landlordContact: null, printLetter: null,
      // Angespannter Wohnungsmarkt (Heizung PR 18): unbekannt, ohne Geltung.
      tightMarket: null, tightMarketFrom: null, tightMarketTo: null,
      // Bundesland für Fristen und Feiertage: unbekannt.
      state: null,
      // Kein vorzeitiges Ende einer Verteilung nach § 82b Abs. 2 EStDV (#262).
      spreadRestYear: null,
      // Der Rhythmus kommt immer mit (#208); ein neues Objekt rechnet im Kalenderjahr ab.
      periodRules: { startMonth: 1, changes: [] },
    })
    assert.deepEqual((await opened.read(listProperties)).map((p) => p.id), ['objekt-1', 'objekt-2'])

    // Nach Anwesenheit verschmolzen: null heißt „Vorgabe“, '' heißt „bewusst keine“.
    await opened.write((db) => updateProperty(db, 'objekt-2', { iban: 'DE02120300000000202051', landlordName: '' }))
    const geaendert = await opened.write((db) => updateProperty(db, 'objekt-2', { iban: null }))
    assert.equal(geaendert?.iban, null)
    assert.equal(geaendert?.landlordName, '')
    assert.equal(geaendert?.name, 'Gartenweg 3', 'ein Teilstück lässt alles andere stehen')
    assert.equal(await opened.write((db) => updateProperty(db, 'gibt-es-nicht', { name: 'X' })), null)
  })
})

test('Objekt: „Positionen gleicher Kostenart zusammenfassen“ steht nur bei ja und lässt sich wieder ausschalten (#946)', async () => {
  await withDatabase(async (opened) => {
    await opened.write((db) => createProperty(db, 'objekt-2', { name: 'Gartenweg 3' }))
    const an = await opened.write((db) => updateProperty(db, 'objekt-2', { combineSameCategory: true }))
    assert.equal(an?.combineSameCategory, true)
    assert.equal((await opened.read(listProperties)).find((p) => p.id === 'objekt-2')?.combineSameCategory, true)
    assert.equal((await opened.write((db) => updateProperty(db, 'objekt-2', { name: 'Gartenweg 4' })))?.combineSameCategory, true, 'ein Teilstück lässt den Schalter stehen')
    const aus = await opened.write((db) => updateProperty(db, 'objekt-2', { combineSameCategory: false }))
    assert.equal(aus !== null && 'combineSameCategory' in aus, false)
    assert.equal('combineSameCategory' in ((await opened.read(listProperties)).find((p) => p.id === 'objekt-2') ?? {}), false)
    await assert.rejects(() => opened.write((db) => updateProperty(db, 'objekt-2', { combineSameCategory: 'ja' })), /ja oder nein/)
  })
})

test('Objekt: eine unbekannte Art wird zum Mehrfamilienhaus, eine negative Frist abgewiesen', async () => {
  await withDatabase(async (opened) => {
    const p = await opened.write((db) => createProperty(db, 'objekt-2', { name: 'X', kind: 'burg' }))
    assert.equal(p.kind, 'mfh')
    await assert.rejects(
      () => opened.write((db) => updateProperty(db, 'objekt-2', { paymentDeadlineDays: -1 })),
      (err: unknown) => /CHECK|negativ/i.test(reasons(err)),
    )
  })
})

test('Objekt: gelöscht wird nur ein leeres, und nie das letzte', async () => {
  await withDatabase(async (opened) => {
    assert.deepEqual(await opened.write((db) => removeProperty(db, 'objekt-1')), { removed: false, reason: 'last' })
    await opened.write((db) => createProperty(db, 'objekt-2', { name: 'Gartenweg 3' }))
    await opened.write(async (db) => {
      await createEntity(db, 'units', 'w1', { propertyId: 'objekt-2', name: 'EG', areaM2: 50, participates: true })
      await createEntity(db, 'units', 'w2', { propertyId: 'objekt-2', name: 'OG', areaM2: 50, participates: true })
      await createEntity(db, 'meters', 'm1', { propertyId: 'objekt-2', name: 'Haus', unitId: null, type: 'kaltwasser', unit: 'm³' })
    })
    const belegt = await opened.write((db) => removeProperty(db, 'objekt-2'))
    assert.equal(belegt.removed, false)
    if (belegt.removed) return
    assert.equal(belegt.reason, 'inUse')
    assert.equal(belegt.inUse, '2 Wohnungen und 1 Zähler')

    await opened.write(async (db) => {
      await removeEntity(db, 'meters', 'm1')
      await removeEntity(db, 'units', 'w1')
      await removeEntity(db, 'units', 'w2')
    })
    assert.deepEqual(await opened.write((db) => removeProperty(db, 'objekt-2')), { removed: true })
    assert.deepEqual(await opened.write((db) => removeProperty(db, 'objekt-2')), { removed: false, reason: 'missing' })
  })
})

test('Objekt: ein Abschluss desselben Jahres im anderen Objekt bleibt unberührt', async () => {
  await withDatabase(async (opened) => {
    await opened.write((db) => createProperty(db, 'objekt-2', { name: 'Gartenweg 3' }))
    await opened.write((db) => closeSettlement(db, {
      id: 's1', propertyId: 'objekt-1', period: calendarPeriod(2024), closedAt: '2025-01-15T10:00:00.000Z', sentAt: null, settlement: formatZeroStand({}),
    }))
    assert.equal(await opened.read((db) => findClosedSettlement(db, 'objekt-2', calendarPeriod(2024))), undefined)
    assert.equal(await opened.write((db) => setSentAt(db, 'objekt-2', calendarPeriod(2024), '2025-02-01')), false)
    assert.equal(await opened.write((db) => reopenSettlement(db, 'objekt-2', calendarPeriod(2024), 'h3')), false)
    const a = await opened.read((db) => findClosedSettlement(db, 'objekt-1', calendarPeriod(2024)))
    assert.equal(a?.sentAt, null, 'das Versanddatum von Objekt 1 ist nicht gesetzt worden')

    // Und dasselbe Jahr lässt sich im zweiten Objekt eigens abschließen.
    await opened.write((db) => closeSettlement(db, {
      id: 's2', propertyId: 'objekt-2', period: calendarPeriod(2024), closedAt: '2025-01-16T10:00:00.000Z', sentAt: null, settlement: formatZeroStand({}),
    }))
    assert.equal((await opened.read((db) => findClosedSettlement(db, 'objekt-2', calendarPeriod(2024))))?.id, 's2')
  })
})

// Zwei Objekte mit je einer Wohnung, der Ausgang für die Grenzfälle.
async function twoProperties(opened: OpenedDatabase): Promise<void> {
  await opened.write(async (db) => {
    await createProperty(db, 'objekt-2', { name: 'Gartenweg 3' })
    await createEntity(db, 'units', 'a', { propertyId: 'objekt-1', name: 'A-EG', areaM2: 50, participates: true })
    await createEntity(db, 'units', 'b', { propertyId: 'objekt-2', name: 'B-EG', areaM2: 50, participates: true })
  })
}

test('Objekt: ein Zähler zeigt nicht auf die Wohnung eines anderen Objekts', async () => {
  await withDatabase(async (opened) => {
    await twoProperties(opened)
    await assert.rejects(
      () => opened.write((db) => createEntity(db, 'meters', 'm1', { propertyId: 'objekt-2', name: 'X', unitId: 'a', type: 'kaltwasser', unit: 'm³' })),
      (err: unknown) => {
        assert.equal(Reflect.get(Object(err), 'status'), 400)
        assert.match(String(err), /Gartenweg 3/)
        return true
      },
    )
    await opened.write((db) => createEntity(db, 'meters', 'm1', { propertyId: 'objekt-2', name: 'X', unitId: 'b', type: 'kaltwasser', unit: 'm³' }))
    await assert.rejects(() => opened.write((db) => updateEntity(db, 'meters', 'm1', { unitId: 'a' })), /Objekt/)
  })
})

test('Objekt: eine Kostenposition verteilt nicht auf Wohnungen eines anderen Objekts', async () => {
  await withDatabase(async (opened) => {
    await twoProperties(opened)
    const kosten = { propertyId: 'objekt-2', year: 2025, category: 'Sonstiges', description: 'X', amountCents: 100 }
    await assert.rejects(() => opened.write((db) => createEntity(db, 'costItems', 'c1', { ...kosten, key: 'direct', directUnitId: 'a' })), /Objekt/)
    await assert.rejects(() => opened.write((db) => createEntity(db, 'costItems', 'c2', { ...kosten, key: 'custom', customShares: { a: 50, b: 50 } })), /Objekt/)
    await opened.write((db) => createEntity(db, 'costItems', 'c3', { ...kosten, key: 'direct', directUnitId: 'b' }))
  })
})

test('Objekt: eine Wohnung wechselt das Objekt nur, solange nichts Objektgebundenes an ihr hängt', async () => {
  await withDatabase(async (opened) => {
    await twoProperties(opened)
    await opened.write(async (db) => {
      await createEntity(db, 'tenancies', 't1', { unitId: 'a', tenantName: 'Meier', start: '2024-01-01' })
      await createEntity(db, 'meters', 'm1', { propertyId: 'objekt-1', name: 'EG', unitId: 'a', type: 'kaltwasser', unit: 'm³' })
    })
    await assert.rejects(() => opened.write((db) => updateEntity(db, 'units', 'a', { propertyId: 'objekt-2' })), /Zähler/)
    await opened.write((db) => removeEntity(db, 'meters', 'm1'))
    const gewandert = await opened.write((db) => updateEntity(db, 'units', 'a', { propertyId: 'objekt-2' }))
    assert.equal(fieldOf(gewandert, 'propertyId'), 'objekt-2')
    // Das Mietverhältnis erbt das Objekt und wandert damit ohne eigenes Zutun mit.
    assert.equal(fieldOf(await opened.read((db) => findEntity(db, 'tenancies', 't1')), 'unitId'), 'a')
  })
})

test('Objekt: die Prüfung über den ganzen Bestand findet Verweise über Objektgrenzen', async () => {
  await withDatabase(async (opened) => {
    await twoProperties(opened)
    assert.deepEqual(await opened.read(crossPropertyViolations), [])
    // Am Repository vorbei, wie es ein von Hand bearbeitetes Backup täte.
    await opened.write(async (db) => {
      await db.insert(meters).values({ id: 'm1', propertyId: 'objekt-2', name: 'X', unitId: 'a', type: 'kaltwasser', unit: 'm³' })
      await db.insert(costItems).values({ id: 'c1', propertyId: 'objekt-2', period: calendarPeriod(2025), category: 'X', description: 'X', amountCents: 1, key: 'custom' })
      await db.insert(costItemShares).values({ costItemId: 'c1', unitId: 'a', percent: 50 })
    })
    const befunde = await opened.read(crossPropertyViolations)
    assert.equal(befunde.length, 2, befunde.join('\n'))
  })
})

// ---------- Verteilbasis erweitern (#94) ----------

async function withTwoUnitsAndTenancies(opened: OpenedDatabase): Promise<void> {
  await opened.write(async (db) => {
    await createEntity(db, 'units', 'u1', { propertyId: 'objekt-1', name: 'EG', areaM2: 80, participates: true, mea: 124 })
    await createEntity(db, 'units', 'u2', { propertyId: 'objekt-1', name: 'OG', areaM2: 60, participates: true })
    await createEntity(db, 'tenancies', 't1', { unitId: 'u1', tenantName: 'A', start: '2024-01-01' })
    await createEntity(db, 'tenancies', 't2', { unitId: 'u2', tenantName: 'B', start: '2024-01-01' })
  })
}

test('Verteilbasis: Teilnehmer, Gemeinschaftsabrechnung und Einzelbeträge kommen zurück und lassen sich ändern', async () => {
  await withDatabase(async (opened) => {
    await withTwoUnitsAndTenancies(opened)
    assert.equal(fieldOf(await opened.read((db) => findEntity(db, 'units', 'u1')), 'mea'), 124)
    await opened.write((db) => createEntity(db, 'costItems', 'c1', {
      propertyId: 'objekt-1', year: 2024, category: 'Aufzug', description: 'Aufzug', amountCents: 50000, key: 'area',
      participantUnitIds: ['u2'],
      externalBasis: { measure: 'mea', total: 10000, totalCents: 4000000 },
      tenancyAmounts: { t1: 300, t2: 700 },
    }))
    const gelesen = await opened.read((db) => findEntity(db, 'costItems', 'c1'))
    assert.deepEqual(fieldOf(gelesen, 'participantUnitIds'), ['u2'])
    assert.deepEqual(fieldOf(gelesen, 'externalBasis'), { measure: 'mea', total: 10000, totalCents: 4000000 })
    assert.deepEqual(fieldOf(gelesen, 'tenancyAmounts'), { t1: 300, t2: 700 })

    // Nach Anwesenheit verschmolzen: null heißt „alle“ bzw. „keine Angabe“.
    await opened.write((db) => updateEntity(db, 'costItems', 'c1', { participantUnitIds: null, tenancyAmounts: { t2: 900 } }))
    const danach = await opened.read((db) => findEntity(db, 'costItems', 'c1'))
    assert.equal(fieldOf(danach, 'participantUnitIds'), undefined)
    assert.deepEqual(fieldOf(danach, 'tenancyAmounts'), { t2: 900 })
    assert.deepEqual(fieldOf(danach, 'externalBasis'), { measure: 'mea', total: 10000, totalCents: 4000000 }, 'ein Teilstück lässt den Rest stehen')
    await opened.write((db) => updateEntity(db, 'costItems', 'c1', { externalBasis: null }))
    assert.equal(fieldOf(await opened.read((db) => findEntity(db, 'costItems', 'c1')), 'externalBasis'), undefined)
  })
})

test('Verteilbasis: gelöschte Wohnung und gelöschtes Mietverhältnis nehmen ihren Eintrag mit', async () => {
  await withDatabase(async (opened) => {
    await withTwoUnitsAndTenancies(opened)
    await opened.write((db) => createEntity(db, 'costItems', 'c1', {
      propertyId: 'objekt-1', year: 2024, category: 'Heizung', description: 'Heizung', amountCents: 1000, key: 'amounts',
      participantUnitIds: ['u1', 'u2'], tenancyAmounts: { t1: 300, t2: 700 },
    }))
    await opened.write((db) => removeEntity(db, 'tenancies', 't2'))
    assert.deepEqual(fieldOf(await opened.read((db) => findEntity(db, 'costItems', 'c1')), 'tenancyAmounts'), { t1: 300 })
    await opened.write((db) => removeEntity(db, 'units', 'u2'))
    assert.deepEqual(fieldOf(await opened.read((db) => findEntity(db, 'costItems', 'c1')), 'participantUnitIds'), ['u1'])
  })
})

test('Verteilbasis: ein negativer Einzelbetrag und eine Summe der Anlage von null werden abgewiesen', async () => {
  await withDatabase(async (opened) => {
    await withTwoUnitsAndTenancies(opened)
    const kosten = { propertyId: 'objekt-1', year: 2024, category: 'X', description: 'X', amountCents: 1000 }
    await assert.rejects(() => opened.write((db) => createEntity(db, 'costItems', 'c1', { ...kosten, key: 'amounts', tenancyAmounts: { t1: -5 } })))
    await assert.rejects(() => opened.write((db) => createEntity(db, 'costItems', 'c2', { ...kosten, key: 'external', externalBasis: { measure: 'mea', total: 0, totalCents: 1 } })))
  })
})

test('Verteilbasis: Teilnehmer und Einzelbeträge bleiben im Objekt der Position', async () => {
  await withDatabase(async (opened) => {
    await withTwoUnitsAndTenancies(opened)
    await opened.write(async (db) => {
      await createProperty(db, 'objekt-2', { name: 'Gartenweg 3' })
      await createEntity(db, 'units', 'b', { propertyId: 'objekt-2', name: 'B-EG', areaM2: 50, participates: true })
      await createEntity(db, 'tenancies', 'tb', { unitId: 'b', tenantName: 'C', start: '2024-01-01' })
    })
    const kosten = { propertyId: 'objekt-1', year: 2024, category: 'X', description: 'X', amountCents: 1000 }
    await assert.rejects(() => opened.write((db) => createEntity(db, 'costItems', 'c1', { ...kosten, key: 'area', participantUnitIds: ['u1', 'b'] })), /Objekt/)
    await assert.rejects(() => opened.write((db) => createEntity(db, 'costItems', 'c2', { ...kosten, key: 'amounts', tenancyAmounts: { tb: 100 } })), /Objekt/)
  })
})

// Die Umlagevereinbarung je Mietverhältnis (#258) gehört zum Objekt der Position wie die Einzelbeträge: Das
// Mietverhältnis und seine Wohnung wechseln das Objekt nicht, solange eine Zeile an ihnen hängt, und die Prüfung über
// den ganzen Bestand (Wiederherstellen) findet eine Zeile über die Objektgrenze.
test('Umlagevereinbarung: Mietverhältnis und Wohnung wechseln das Objekt nicht, solange eine Angabe an ihnen hängt', async () => {
  await withDatabase(async (opened) => {
    await twoProperties(opened)
    await opened.write(async (db) => {
      await createEntity(db, 'tenancies', 't1', { unitId: 'a', tenantName: 'Meier', start: '2024-01-01' })
      await createEntity(db, 'costItems', 'c1', {
        propertyId: 'objekt-1', year: 2024, category: 'Gartenpflege', description: 'Garten', amountCents: 1000, key: 'area', notAgreedTenancyIds: ['t1'],
      })
    })
    await assert.rejects(() => opened.write((db) => updateEntity(db, 'tenancies', 't1', { unitId: 'b' })), /anderen Objekts/)
    await assert.rejects(() => opened.write((db) => updateEntity(db, 'units', 'a', { propertyId: 'objekt-2' })), /Umlagevereinbarung/)
    await opened.write((db) => updateEntity(db, 'costItems', 'c1', { notAgreedTenancyIds: null }))
    await opened.write((db) => updateEntity(db, 'tenancies', 't1', { unitId: 'b' }))
    assert.equal(fieldOf(await opened.read((db) => findEntity(db, 'tenancies', 't1')), 'unitId'), 'b')
  })
})

// Durchsicht des Endstands von #258: Die Löschfrage einer Wohnung zählt die Angaben zum Mietvertrag ihrer Mietverhältnisse
// mit, wie die Einzelbeträge; sie fallen mit dem Mietverhältnis weg (`ON DELETE CASCADE`).
test('Umlagevereinbarung: unitDependents zählt die Angaben der Mietverhältnisse der Wohnung in costItemLinks', async () => {
  await withDatabase(async (opened) => {
    await twoProperties(opened)
    await opened.write(async (db) => {
      await createEntity(db, 'units', 'a2', { propertyId: 'objekt-1', name: 'A-OG', areaM2: 50, participates: true })
      await createEntity(db, 'tenancies', 't1', { unitId: 'a', tenantName: 'Meier', start: '2024-01-01' })
      await createEntity(db, 'tenancies', 't2', { unitId: 'a2', tenantName: 'Weber', start: '2024-01-01' })
      await createEntity(db, 'costItems', 'c1', {
        propertyId: 'objekt-1', year: 2024, category: 'Gartenpflege', description: 'Garten', amountCents: 1000, key: 'area', notAgreedTenancyIds: ['t1', 't2'],
      })
      await createEntity(db, 'costItems', 'c2', {
        propertyId: 'objekt-1', year: 2024, category: 'Sonstige Betriebskosten', description: 'Dachrinne', amountCents: 1000, key: 'area', namedTenancyIds: ['t1'],
      })
    })
    const deps = await opened.read((db) => unitDependents(db, 'a'))
    assert.equal(deps?.costItemLinks, 2)
    assert.equal((await opened.read((db) => unitDependents(db, 'a2')))?.costItemLinks, 1)
  })
})

test('Umlagevereinbarung: die Prüfung über den ganzen Bestand findet ein Mietverhältnis eines anderen Objekts', async () => {
  await withDatabase(async (opened) => {
    await twoProperties(opened)
    // Am Repository vorbei, wie es ein von Hand bearbeitetes Backup täte.
    await opened.write(async (db) => {
      await createEntity(db, 'tenancies', 'tb', { unitId: 'b', tenantName: 'Weber', start: '2024-01-01' })
      await db.insert(costItems).values({ id: 'c1', propertyId: 'objekt-1', period: calendarPeriod(2025), category: 'Gartenpflege', description: 'Garten', amountCents: 1, key: 'area' })
      await db.insert(costItemContract).values({ costItemId: 'c1', tenancyId: 'tb', inContract: false })
    })
    const befunde = await opened.read(crossPropertyViolations)
    assert.equal(befunde.length, 1, befunde.join('\n'))
    assert.match(befunde[0] ?? '', /„Garten“.*Umlagevereinbarung/)
  })
})

// Durchsicht S1 (#801): Die Vereinbarung zum Schlüssel nach Geräten je Mietverhältnis gehört wie die Umlagevereinbarung zum
// Objekt der Position: kein Wechsel des Objekts, solange sie an Mietverhältnis oder Wohnung hängt, die Löschfrage zählt
// sie, und die Prüfung über den ganzen Bestand findet sie über die Objektgrenze.
test('Geräteschlüssel: die Vereinbarung hält Mietverhältnis und Wohnung im Objekt, zählt in der Löschfrage und im Bestand', async () => {
  await withDatabase(async (opened) => {
    await twoProperties(opened)
    await opened.write(async (db) => {
      await createEntity(db, 'tenancies', 't1', { unitId: 'a', tenantName: 'Meier', start: '2024-01-01' })
      await createEntity(db, 'costItems', 'c1', {
        propertyId: 'objekt-1', year: 2024, category: 'Sonstige Betriebskosten', description: 'Wartung Melder', amountCents: 1000, key: 'devices', deviceKind: 'smokeAlarm', keyAgreedTenancyIds: ['t1'],
      })
    })
    await assert.rejects(() => opened.write((db) => updateEntity(db, 'tenancies', 't1', { unitId: 'b' })), /Schlüssel nach Geräten/)
    await assert.rejects(() => opened.write((db) => updateEntity(db, 'units', 'a', { propertyId: 'objekt-2' })), /Schlüssel nach Geräten/)
    assert.equal((await opened.read((db) => unitDependents(db, 'a')))?.costItemLinks, 1)
    await opened.write((db) => updateEntity(db, 'costItems', 'c1', { keyAgreedTenancyIds: [] }))
    await opened.write((db) => updateEntity(db, 'tenancies', 't1', { unitId: 'b' }))
    assert.equal(fieldOf(await opened.read((db) => findEntity(db, 'tenancies', 't1')), 'unitId'), 'b')
    // Am Repository vorbei, wie es ein von Hand bearbeitetes Backup täte.
    await opened.write(async (db) => { await db.insert(costItemKeyAgreed).values({ costItemId: 'c1', tenancyId: 't1' }) })
    const befunde = await opened.read(crossPropertyViolations)
    assert.equal(befunde.length, 1, befunde.join('\n'))
    assert.match(befunde[0] ?? '', /„Wartung Melder“.*Schlüssel nach Geräten/)
  })
})

test('Verteilbasis: geht die letzte Teilnehmerwohnung verloren, wird nicht „alle Wohnungen“ daraus', async () => {
  // Ohne eigene Kennzeichnung sähe eine Position, deren einzige Teilnehmerwohnung gelöscht
  // wurde, genauso aus wie eine ohne Teilnehmer, und der Aufzug von Haus A verteilte sich still
  // auf alle Wohnungen. Richtig ist die leere Liste: Die Berechnung meldet sie.
  await withDatabase(async (opened) => {
    await withTwoUnitsAndTenancies(opened)
    await opened.write((db) => createEntity(db, 'costItems', 'c1', {
      propertyId: 'objekt-1', year: 2024, category: 'Aufzug', description: 'Aufzug', amountCents: 1000, key: 'area',
      participantUnitIds: ['u2'],
    }))
    await opened.write((db) => removeEntity(db, 'units', 'u2'))
    assert.deepEqual(fieldOf(await opened.read((db) => findEntity(db, 'costItems', 'c1')), 'participantUnitIds'), [])
  })
})

test('Verteilbasis: eine ausdrücklich leere Teilnehmerliste bleibt leer', async () => {
  await withDatabase(async (opened) => {
    await withTwoUnitsAndTenancies(opened)
    const c = await opened.write((db) => createEntity(db, 'costItems', 'c1', {
      propertyId: 'objekt-1', year: 2024, category: 'X', description: 'X', amountCents: 1000, key: 'area', participantUnitIds: [],
    }))
    assert.deepEqual(fieldOf(c, 'participantUnitIds'), [])
  })
})

// ---------- Nebenkostenmodell (#93) ----------

test('Nebenkostenmodell: kommt zurück, lässt sich zurücksetzen, und ein unbekannter Wert kommt nicht an', async () => {
  await withDatabase(async (opened) => {
    await opened.write((db) => createEntity(db, 'units', 'u1', { propertyId: 'objekt-1', name: 'EG', areaM2: 50, participates: true }))
    const t = await opened.write((db) => createEntity(db, 'tenancies', 't1', {
      unitId: 'u1', tenantName: 'A', start: '2024-01-01', costModel: 'flatRate', heatingModel: 'inclusive',
    }))
    assert.equal(fieldOf(t, 'costModel'), 'flatRate')
    assert.equal(fieldOf(t, 'heatingModel'), 'inclusive')
    const zurueck = await opened.write((db) => updateEntity(db, 'tenancies', 't1', { costModel: null, heatingModel: 'irgendwas' }))
    assert.equal(fieldOf(zurueck, 'costModel'), undefined, 'null heißt wieder die Abrechnung')
    assert.equal(fieldOf(zurueck, 'heatingModel'), undefined, 'ein unbekannter Wert wird nicht gespeichert')
  })
})

test('Nebenkostenmodell: die Staffel der Pauschale kommt zurück und wird beim Ändern ganz ersetzt', async () => {
  await withDatabase(async (opened) => {
    await opened.write((db) => createEntity(db, 'units', 'u1', { propertyId: 'objekt-1', name: 'EG', areaM2: 50, participates: true }))
    await opened.write((db) => createEntity(db, 'tenancies', 't1', {
      unitId: 'u1', tenantName: 'A', start: '2024-01-01', costModel: 'flatRate',
      flatRates: [{ from: '2024-01', monthlyCents: 8000 }, { from: '2025-01', monthlyCents: 9000 }],
    }))
    assert.deepEqual(fieldOf(await opened.read((db) => findEntity(db, 'tenancies', 't1')), 'flatRates'), [
      { from: '2024-01', monthlyCents: 8000 }, { from: '2025-01', monthlyCents: 9000 },
    ])
    await opened.write((db) => updateEntity(db, 'tenancies', 't1', { flatRates: [{ from: '2024-01', monthlyCents: 7000 }] }))
    assert.deepEqual(fieldOf(await opened.read((db) => findEntity(db, 'tenancies', 't1')), 'flatRates'), [{ from: '2024-01', monthlyCents: 7000 }])
  })
})

// ---------- Nutzungswechsel (#259) ----------

test('Nutzungswechsel: geschrieben, nach Datum gelesen, krumm geradegerückt, mit der Wohnung gelöscht', async () => {
  await withDatabase(async (opened) => {
    const u = await opened.write((db) => createEntity(db, 'units', 'u1', {
      propertyId: 'objekt-1', name: 'EG', areaM2: 80, participates: false, selfUsed: true,
      usageChanges: [
        { from: '2026-01-01', usage: 'ausgenommen' }, { from: '2025-07-01', usage: 'eigen' }, { from: '2025-07-01', usage: 'vermietet' },
        { from: '2025-02-30', usage: 'vermietet' }, { from: '2025-03-01', usage: 'erfunden' },
      ],
    }))
    assert.deepEqual(fieldOf(u, 'usageChanges'), [{ from: '2025-07-01', usage: 'vermietet' }, { from: '2026-01-01', usage: 'ausgenommen' }])
    const teil = await opened.write((db) => updateEntity(db, 'units', 'u1', { name: 'EG links' }))
    const kept = fieldOf(teil, 'usageChanges')
    assert.ok(Array.isArray(kept) && kept.length === 2, 'ein Teilrumpf lässt die Wechsel stehen')
    const leer = await opened.write((db) => updateEntity(db, 'units', 'u1', { usageChanges: [] }))
    assert.equal(fieldOf(leer, 'usageChanges'), undefined)
    await opened.write((db) => updateEntity(db, 'units', 'u1', { usageChanges: [{ from: '2025-07-01', usage: 'vermietet' }] }))
    assert.equal(await opened.write((db) => removeEntity(db, 'units', 'u1')), true)
    const rest = await opened.read((db) => db.select().from(unitUsageChanges))
    assert.deepEqual(rest, [])
  })
})

test('Nutzungswechsel: kein Array oder nur Unbrauchbares ist eine 400, nicht still leer (Durchsicht)', async () => {
  await withDatabase(async (opened) => {
    await opened.write((db) => createEntity(db, 'units', 'u1', { propertyId: 'objekt-1', name: 'EG', areaM2: 80, participates: true, usageChanges: [{ from: '2025-07-01', usage: 'eigen' }] }))
    for (const bad of ['Unsinn', [{ from: 'gestern', usage: 'eigen' }], [{ from: '2025-07-01', usage: 'erfunden' }], ['Unsinn']]) {
      await assert.rejects(opened.write((db) => updateEntity(db, 'units', 'u1', { usageChanges: bad })), (e: unknown) => e instanceof Error && Reflect.get(e, 'status') === 400, JSON.stringify(bad))
    }
    const kept = await opened.read((db) => findEntity(db, 'units', 'u1'))
    assert.deepEqual(fieldOf(kept, 'usageChanges'), [{ from: '2025-07-01', usage: 'eigen' }])
  })
})

test('Personenzahl eines älteren Bestands, die der Staffel widerspricht, folgt beim Lesen der Staffel; ohne Staffel bleibt sie', async () => {
  await withDatabase(async (opened) => {
    await opened.write((db) => createEntity(db, 'units', 'u1', { propertyId: 'objekt-1', name: 'Garage', areaM2: 0, participates: true }))
    await opened.write((db) => createEntity(db, 'tenancies', 't1', { unitId: 'u1', tenantName: 'A', start: '2024-01-01', end: '2024-12-31', personHistory: [{ from: '2024-01-01', persons: 0 }] }))
    await opened.write((db) => createEntity(db, 'tenancies', 't2', { unitId: 'u1', tenantName: 'B', start: '2025-01-01', persons: 3 }))
    // So stand es bis 0.28 in der Datenbank
    await opened.write((db) => db.update(tenancies).set({ persons: 1 }).where(eq(tenancies.id, 't1')))
    const list = await opened.read((db) => listCollection(db, 'tenancies'))
    assert.deepEqual(list.map((t) => [t.id, fieldOf(t, 'persons')]), [['t1', 0], ['t2', 3]])
  })
})
