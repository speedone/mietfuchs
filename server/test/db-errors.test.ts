// Was SQLite sagt, in Worte fassen, mit denen ein Vermieter etwas anfangen kann (db/errors.ts).
//
// **Der Anlass ist gemessen.** Drizzle verpackt jeden Fehler von SQLite in einen eigenen, und
// dessen Meldung lautet:
//
//   Failed query: insert into "prepayments" ("tenancy_id", "from", "monthly_cents") values (?, ?, ?)
//   params: t1,2024-01,200
//
// Darin steckt zweierlei, das niemals zum Nutzer darf: das SQL und **die Werte seiner eigenen
// Daten**. Der wirkliche Grund steht nicht dort, sondern am Ende der `cause`-Kette. Wer die
// oberste Meldung weiterreicht, zeigt also genau das Falsche und verschweigt das Richtige.

import { test } from 'node:test'
import { sql } from 'drizzle-orm'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { connect } from '../src/db/client.ts'
import { databaseFile, type OpenedDatabase } from '../src/db/open.ts'
import { openFreshDatabase } from '../testing/freshDatabase.ts'
import { databaseProblem } from '../src/db/errors.ts'
import { assessments, closedSettlements, costItems, prepayments, readings, tenancies, units } from '../src/db/schema.ts'
import { calendarPeriod, periodKey } from '../../shared/period.ts'

const tempDir = (): string => fs.mkdtempSync(path.join(os.tmpdir(), 'mietfuchs-fehler-'))

// Ein Bestand, an dem sich jeder Verstoß auslösen lässt.
async function withDatabase(work: (opened: OpenedDatabase) => Promise<void>): Promise<void> {
  const dataDir = tempDir()
  const opened = await openFreshDatabase(dataDir)
  try {
    await opened.write(async (db) => {
      await db.insert(units).values({ propertyId: 'objekt-1', id: 'u1', name: 'EG', areaM2: 50, participates: true })
      await db.insert(tenancies).values({ id: 't1', unitId: 'u1', tenantName: 'Müller', persons: 1, start: '2024-01-01' })
    })
    await work(opened)
  } finally {
    opened.close()
    fs.rmSync(dataDir, { recursive: true, force: true })
  }
}

// Der Text, den der Nutzer zu sehen bekäme. Ausgelöst wird der Verstoß echt und nicht
// nachgebaut: Eine von Hand geschriebene Fehlermeldung bewiese nur, dass die Funktion ihre
// eigenen Beispiele übersetzt.
async function messageOfFailure(opened: OpenedDatabase, work: () => Promise<unknown>): Promise<string> {
  try {
    await work()
  } catch (err) {
    // Gefragt wird **derselbe** Weg, den auch die Fehlerbehandlung in index.ts geht. Eine
    // zweite, nur hier benutzte Funktion prüfte sich selbst: Genau daran ist diese Datei einmal
    // vorbeigelaufen, als sie importiert, aber nirgends aufgerufen war.
    const problem = databaseProblem(err)
    if (!problem) return assert.fail(`der Fehler gilt nicht als einer der Datenbank: ${String(err)}`)
    return problem.message
  }
  return assert.fail('der Verstoß hat gar keinen Fehler ausgelöst')
}

test('Ein Verweis ins Leere wird erklärt', async () => {
  await withDatabase(async (opened) => {
    const text = await messageOfFailure(opened, () =>
      opened.write((db) => db.insert(readings).values({ id: 'r1', meterId: 'gibt-es-nicht', date: '2024-06-30', value: 1 })))
    assert.match(text, /gibt es nicht mehr|nicht mehr gibt/, text)
  })
})

test('Ein zweiter Eintrag zum selben Stichtag wird erklärt', async () => {
  // Der Primärschlüssel der Staffeln ist zusammengesetzt, und genau das ist seine Aufgabe: Zwei
  // Vorauszahlungen ab demselben Monat wären nicht entscheidbar.
  await withDatabase(async (opened) => {
    const text = await messageOfFailure(opened, () =>
      opened.write(async (db) => {
        await db.insert(prepayments).values({ tenancyId: 't1', from: '2024-01', monthlyCents: 100 })
        await db.insert(prepayments).values({ tenancyId: 't1', from: '2024-01', monthlyCents: 200 })
      }))
    assert.match(text, /Stichtag/, text)
  })
})

test('Eine zweite abgeschlossene Abrechnung für dasselbe Jahr wird erklärt', async () => {
  await withDatabase(async (opened) => {
    const text = await messageOfFailure(opened, () =>
      opened.write(async (db) => {
        await db.insert(closedSettlements).values({ propertyId: 'objekt-1', id: 's1', period: calendarPeriod(2024), closedAt: '2025-01-01', settlement: {} })
        await db.insert(closedSettlements).values({ propertyId: 'objekt-1', id: 's2', period: calendarPeriod(2024), closedAt: '2025-01-02', settlement: {} })
      }))
    assert.match(text, /Jahr/, text)
    assert.match(text, /abgeschlossen/, text)
  })
})

test('Ein Datensatz, den es schon gibt, wird erklärt', async () => {
  await withDatabase(async (opened) => {
    const text = await messageOfFailure(opened, () =>
      opened.write((db) => db.insert(units).values({ propertyId: 'objekt-1', id: 'u1', name: 'noch einmal', areaM2: 10, participates: true })))
    assert.match(text, /gibt es (schon|bereits)/, text)
  })
})

test('Eine Summe der Anlage von null wird erklärt, und zwar mit dem Feld (#94)', async () => {
  await withDatabase(async (opened) => {
    const text = await messageOfFailure(opened, () =>
      opened.write((db) => db.insert(costItems).values({
        id: 'c-null', propertyId: 'objekt-1', period: calendarPeriod(2025), category: 'X', description: 'X', amountCents: 100, key: 'external',
        externalMeasure: 'mea', externalTotal: 0, externalTotalCents: 100,
      })))
    assert.match(text, /größer als null/, text)
    assert.match(text, /Summe in der Anlage/, text)
  })
})

test('Unvollständige Angaben einer Gemeinschaft werden erklärt (#94)', async () => {
  await withDatabase(async (opened) => {
    const text = await messageOfFailure(opened, () =>
      opened.write((db) => db.insert(costItems).values({
        id: 'c-halb', propertyId: 'objekt-1', period: calendarPeriod(2025), category: 'X', description: 'X', amountCents: 100, key: 'external',
        externalMeasure: 'mea', externalTotal: 10000,
      })))
    assert.match(text, /unvollständig|vollständig/, text)
  })
})

test('Ein negativer Wert wird erklärt, und zwar mit dem Feld', async () => {
  await withDatabase(async (opened) => {
    const text = await messageOfFailure(opened, () =>
      opened.write((db) => db.insert(units).values({ propertyId: 'objekt-1', id: 'u2', name: 'X', areaM2: -5, participates: true })))
    assert.match(text, /negativ/, text)
    assert.match(text, /Wohnfläche|area/, text)
  })
})

test('Ein unbekannter Wert einer Aufzählung wird erklärt', async () => {
  await withDatabase(async (opened) => {
    // **Bewusst rohes SQL.** Über die getippte Schnittstelle ließe sich dieser Wert gar nicht
    // erst schreiben, der Übersetzer lehnt ihn ab. Genau das ist der Punkt: `text({ enum })`
    // bindet nur ihn, und ein Wert kann auf anderem Weg hereinkommen. Geprüft wird hier, was
    // die **Datenbank** tut, nicht was der Übersetzer verspricht.
    const text = await messageOfFailure(opened, () =>
      opened.write((db) => db.run(sql`INSERT INTO tenancies (id, unit_id, tenant_name, persons, start, deposit_status)
        VALUES ('t2', 'u1', 'B', 1, '2024-01-01', 'gibt-es-nicht')`)))
    assert.match(text, /Mietfuchs nicht kennt|nicht vorgesehen/, text)
  })
})

test('Ein fehlendes Pflichtfeld wird erklärt', async () => {
  await withDatabase(async (opened) => {
    // Auch hier rohes SQL, und aus demselben Grund: Eine Spalte ohne NULL lässt der Übersetzer
    // gar nicht leer, die Bedingung steht aber in der Datenbank und muss dort greifen.
    const text = await messageOfFailure(opened, () =>
      opened.write((db) => db.run(sql`INSERT INTO units (id, name, area_m2, participates)
        VALUES ('u3', NULL, 10, 1)`)))
    assert.match(text, /ausgefüllt|fehlt/, text)
  })
})

test('Weder SQL noch die Werte des Nutzers stehen in der Meldung', async () => {
  // Der eigentliche Grund für diese Datei. Die oberste Meldung von Drizzle führt beides mit
  // sich, und beides ginge den Nutzer nichts an: das SQL nicht, weil es ihm nichts sagt, und
  // seine eigenen Werte nicht, weil eine Fehlermeldung kein Ort für Daten ist.
  await withDatabase(async (opened) => {
    const text = await messageOfFailure(opened, () =>
      opened.write(async (db) => {
        await db.insert(prepayments).values({ tenancyId: 't1', from: '2024-01', monthlyCents: 100 })
        await db.insert(prepayments).values({ tenancyId: 't1', from: '2024-01', monthlyCents: 4711 })
      }))
    assert.doesNotMatch(text, /insert into|select |values \(/i, `SQL in der Meldung: ${text}`)
    assert.doesNotMatch(text, /params:/i, `Parameter in der Meldung: ${text}`)
    assert.doesNotMatch(text, /4711/, `ein Wert des Nutzers in der Meldung: ${text}`)
    assert.doesNotMatch(text, /Failed query/i, `die Hülle von Drizzle in der Meldung: ${text}`)
  })
})

test('Ein Fehler der Datenbank, den niemand vorhergesehen hat, wird nicht verschwiegen', async () => {
  // Eine Übersetzung, die nur ihre eigenen Fälle kennt, verschluckte alles andere. Was nicht
  // erkannt wird, kommt deshalb benannt am Ende heraus, wie in open.ts auch. Erkannt wird es an
  // Drizzles Hülle, denn gerade sie trägt das SQL und die Werte und darf nicht hinaus.
  const problem = databaseProblem(new Error('Failed query: …', { cause: new Error('etwas ganz Unerwartetes') }))
  if (!problem) return assert.fail('ein Fehler mit Drizzles Hülle gilt nicht als einer der Datenbank')
  assert.equal(problem.status, 500)
  assert.match(problem.message, /etwas ganz Unerwartetes/, problem.message)
  assert.match(problem.message, /Technischer Befund/, problem.message)
  assert.doesNotMatch(problem.message, /Failed query/i, problem.message)
})

test('Ein fremder Fehler wird nicht für einen der Datenbank ausgegeben', async () => {
  // **Zwei der Muster sind nicht datenbankeigen.** Ein schreibgeschützter Datenträger meldet
  // `EROFS` auch beim Ablegen eines Belegs, eine volle Platte `ENOSPC`. Wurde das eingeordnet,
  // las der Vermieter „In die Datenbank lässt sich nicht schreiben", während in Wahrheit sein
  // Beleg nicht abgelegt werden konnte. Ohne Drizzles Hülle gehört ein Fehler nicht hierher, und
  // die Fehlerbehandlung in index.ts bleibt dann bei ihrer eigenen Meldung.
  const fremde = [
    'EROFS: read-only file system, open /app/server/data/uploads/beleg.pdf',
    'ENOSPC: no space left on device, write',
    'Unexpected end of form',
    'etwas ganz Unerwartetes',
  ]
  for (const meldung of fremde) {
    assert.equal(databaseProblem(new Error(meldung)), null, meldung)
  }
})

test('Ein ungültiger Zeitraumschlüssel wird erklärt, und zwar mit dem Feld (#208)', async () => {
  await withDatabase(async (opened) => {
    const text = await messageOfFailure(opened, () =>
      opened.write((db) => db.run(sql.raw(
        "INSERT INTO cost_items (id, property_id, period, category, description, amount_cents, key) VALUES ('c', 'objekt-1', '2025-13', 'X', 'X', 1, 'area')",
      ))))
    assert.match(text, /Abrechnungszeitraum/, text)
    assert.match(text, /JJJJ-MM/, text)
    const beginn = await messageOfFailure(opened, () => opened.write((db) => db.run(sql.raw('UPDATE properties SET period_start_month = 13'))))
    assert.match(beginn, /Beginnmonat/, beginn)
  })
})

test('Ein gewählter Zeitraum ohne Objekt wird erklärt (#208)', async () => {
  await withDatabase(async (opened) => {
    const text = await messageOfFailure(opened, () =>
      opened.write((db) => db.insert(assessments).values({
        id: 'a', file: 'a.pdf', propertyId: null, year: 2025, requestedPeriod: periodKey('2025-01'), createdAt: '2026-01-01T00:00:00Z',
      })))
    assert.match(text, /Objekt/, text)
    assert.doesNotMatch(text, /Ein Wert ist nicht zulässig/, text)
  })
})

test('Jede Prüfbedingung im Schema folgt der Namenskonvention', async () => {
  // Die Meldung wird aus dem **Namen** der Prüfbedingung abgeleitet und nicht aus einem
  // Katalog, den jemand pflegen müsste. Das trägt nur, solange die Namen der Konvention folgen.
  // Dieser Test hat sich schon einmal bezahlt gemacht: Er fand die Endung „_is_json“, die beim
  // ersten Durchsehen des Schemas untergegangen war.
  // Kommt eine Bedingung mit anderem Namen hinzu, bekäme der Nutzer die Rückfallmeldung, ohne
  // dass es jemandem auffiele. Hier fällt es auf.
  const dataDir = tempDir()
  const opened = await openFreshDatabase(dataDir)
  opened.close()
  // Über die rohe Verbindung und nicht über Drizzle: Der Proxy-Treiber liefert Zeilen als
  // Listen, und `all` bildete sie erst auf Feldnamen ab. Hier steht ohnehin nur eine Spalte.
  const connection = await connect(databaseFile(dataDir))
  try {
    const ddl = connection.rows("SELECT sql FROM sqlite_master WHERE sql IS NOT NULL").map((zeile) => String(zeile[0]))
    const namen = ddl.join('\n').match(/CONSTRAINT "([a-z0-9_]+)" CHECK/gi) ?? []
    assert.ok(namen.length >= 20, `zu wenige Prüfbedingungen gefunden: ${namen.length}`)
    for (const eintrag of namen) {
      const name = eintrag.replace(/CONSTRAINT "|" CHECK/gi, '')
      // Genau eine benannte Ausnahme: `settings_single_row` beschreibt kein Feld, sondern die
      // Tabelle selbst. Sie steht in errors.ts mit eigener Meldung da. Jede **weitere** Ausnahme
      // muss hier bewusst eingetragen werden, und genau das ist der Zweck dieses Tests.
      if (name === 'settings_single_row') continue
      assert.match(name, /_(not_negative|known|is_json|positive|complete|valid|with_property)$/, `„${name}" folgt keiner der bekannten Endungen`)
    }
  } finally {
    connection.close()
    fs.rmSync(dataDir, { recursive: true, force: true })
  }
})

test('Leistungszeitraum, Jahr der Zahlung und Brennstoff: jede Bedingung hat ihren eigenen Satz (#208)', async () => {
  // Die Schreibprüfung in repository.ts fängt das vorher ab; die Bedingungen sind das Netz
  // darunter, und auch dort soll niemand einen Satz über die Gemeinschaftsabrechnung oder über
  // „JJJJ-MM“ lesen, wenn ein Tagesdatum gemeint ist.
  await withDatabase(async (opened) => {
    const insert = (id: string, columns: string, values: string) => messageOfFailure(opened, () =>
      opened.write((db) => db.run(sql.raw(
        `INSERT INTO cost_items (id, property_id, period, category, description, amount_cents, key${columns}) VALUES ('${id}', 'objekt-1', '2025-01', 'Grundsteuer', 'G', 1, 'area'${values})`,
      ))))
    const paar = await insert('a', ', service_from', ", '2025-01-01'")
    assert.match(paar, /Leistungszeitraum/, paar)
    assert.doesNotMatch(paar, /Gemeinschaft/, paar)
    const datum = await insert('b', ', service_from, service_to', ", '01.01.2025', '31.12.2025'")
    assert.match(datum, /Leistungszeitraum/, datum)
    assert.match(datum, /JJJJ-MM-TT/, datum)
    const folge = await insert('c', ', service_from, service_to', ", '2025-12-31', '2025-01-01'")
    assert.match(folge, /endet vor seinem Beginn/, folge)
    const jahr = await insert('d', ', tax_year', ', 1899')
    assert.match(jahr, /Jahr der Zahlung/, jahr)
    const art = await insert('e', ', heating_part', ", 'fuel'")
    assert.match(art, /Heizung und Warmwasser/, art)
  })
})

test('Gespeicherte Ansicht: jede Bedingung hat ihren eigenen Satz, keiner nennt einen Monat (#1147)', async () => {
  await withDatabase(async (opened) => {
    const insert = (id: string, name: string, report: string, settings: string) => messageOfFailure(opened, () =>
      opened.write((db) => db.run(sql`INSERT INTO report_views (id, name, report, settings) VALUES (${id}, ${name}, ${report}, ${settings})`)))
    for (const [text, expected] of [
      [await insert('a', ' ', 'openItems', '{}'), /Name der Ansicht/],
      [await insert('b', 'Name', '', '{}'), /Bericht/],
      [await insert('c', 'Name', 'openItems', '[]'), /Einstellung der Ansicht/],
    ] as const) {
      assert.match(text, expected)
      assert.doesNotMatch(text, /JJJJ/)
    }
  })
})

test('Heizanlage: jede Bedingung, deren Endung allein den falschen Satz ergäbe, hat ihren eigenen (Heizung PR 4)', async () => {
  // Die Schreibprüfung in heating.ts und repository.ts fängt das vorher ab; die Bedingungen sind
  // das Netz darunter. „Ein Wert, der kein Monat in der Form JJJJ-MM ist“ wäre hier falsch.
  await withDatabase(async (opened) => {
    const run = (statement: string) => messageOfFailure(opened, () => opened.write((db) => db.run(sql.raw(statement))))
    await opened.write((db) => db.run(sql.raw("INSERT INTO heating_plants (id, property_id, energy) VALUES ('hp1', 'objekt-1', 'gas')")))
    const quelle = await run("INSERT INTO heating_plants (id, property_id, energy, source, method) VALUES ('hp2', 'objekt-1', 'gas', 'homeowners', 'manual')")
    assert.match(quelle, /Gemeinschaft/, quelle)
    // Derselbe Wortlaut wie die Wahl in der Einrichtung „Heizung“ (Durchsicht von #230, M4).
    assert.match(quelle, /„Die Gemeinschaft \(Hausverwaltung\) rechnet ab“/, quelle)
    assert.doesNotMatch(quelle, /JJJJ-MM/, quelle)
    const rolle = await run("INSERT INTO meters (id, property_id, name, type, unit, heating_plant_id) VALUES ('m1', 'objekt-1', 'Gas', 'sonstig', 'm³', 'hp1')")
    assert.match(rolle, /Rolle/, rolle)
    assert.doesNotMatch(rolle, /JJJJ-MM/, rolle)
    const wohnung = await run("INSERT INTO meters (id, property_id, name, unit_id, type, unit, heating_plant_id, heating_role) VALUES ('m2', 'objekt-1', 'Gas', 'u1', 'sonstig', 'm³', 'hp1', 'supply')")
    assert.match(wohnung, /keiner Wohnung/, wohnung)
    const waerme = await run("INSERT INTO heating_periods (id, plant_id, period, heat_consumption_pct) VALUES ('h1', 'hp1', '2025-01', 101)")
    assert.match(waerme, /Heizkosten ist ein Anteil/, waerme)
    const wasser = await run("INSERT INTO heating_periods (id, plant_id, period, water_consumption_pct) VALUES ('h2', 'hp1', '2025-01', -1)")
    assert.match(wasser, /Warmwasser/, wasser)
    assert.doesNotMatch(wasser, /JJJJ-MM/, wasser)
  })
})

test('Eichfrist: beide Bedingungen haben ihren eigenen Satz, keinen über „JJJJ-MM“ (Heizung PR 21)', async () => {
  // repository.ts prüft vorher; die Bedingungen sind das Netz darunter.
  await withDatabase(async (opened) => {
    const run = (statement: string) => messageOfFailure(opened, () => opened.write((db) => db.run(sql.raw(statement))))
    const jahr = await run("INSERT INTO meters (id, property_id, name, type, unit, calibrated_until) VALUES ('m1', 'objekt-1', 'K', 'kaltwasser', 'm³', 27)")
    assert.match(jahr, /Eichjahr ist keine Jahreszahl/, jahr)
    assert.doesNotMatch(jahr, /JJJJ-MM/, jahr)
    const hkv = await run("INSERT INTO meters (id, property_id, name, unit_id, type, unit, calibrated_until) VALUES ('m2', 'objekt-1', 'H', 'u1', 'hkv', 'Einheiten', 2027)")
    assert.match(hkv, /Heizkostenverteiler sind keine eichpflichtigen Messgeräte/, hkv)
  })
})

test('CO₂-Angaben: jede Bedingung, deren Endung allein den falschen Satz ergäbe, hat ihren eigenen (Heizung PR 6)', async () => {
  // Die Schreibprüfung in db/co2.ts fängt das vorher ab; die Bedingungen sind das Netz darunter.
  // „Gemeinschaftsabrechnung“ oder „JJJJ-MM“ wären hier falsch.
  await withDatabase(async (opened) => {
    const run = (statement: string) => messageOfFailure(opened, () => opened.write((db) => db.run(sql.raw(statement))))
    await opened.write((db) => db.run(sql.raw("INSERT INTO heating_plants (id, property_id, energy, method) VALUES ('hp1', 'objekt-1', 'gas', 'service')")))
    await opened.write((db) => db.run(sql.raw("INSERT INTO heating_periods (id, plant_id, period) VALUES ('h1', 'hp1', '2025-01')")))
    const summen = await run("INSERT INTO co2_statements (heating_period_id, method) VALUES ('h1', 'serviceDeducted')")
    assert.match(summen, /Summe der Kosten aller Nutzer/, summen)
    assert.doesNotMatch(summen, /Gemeinschaft/, summen)
    const anteil = await run("INSERT INTO co2_statements (heating_period_id, method, service_landlord_permille) VALUES ('h1', 'selfAfterService', 1001)")
    assert.match(anteil, /Anteil des Vermieters/, anteil)
    assert.doesNotMatch(anteil, /JJJJ-MM/, anteil)
  })
})

test('Lieferungen: jede Bedingung, deren Endung allein den falschen Satz ergäbe, hat ihren eigenen (Heizung PR 7)', async () => {
  // Die Schreibprüfung in db/fuel.ts und repository.ts fängt das vorher ab; die Bedingungen sind das
  // Netz darunter. „Ein Monat in der Form JJJJ-MM“ wäre bei einem Tagesdatum falsch.
  await withDatabase(async (opened) => {
    const run = (statement: string) => messageOfFailure(opened, () => opened.write((db) => db.run(sql.raw(statement))))
    await opened.write((db) => db.run(sql.raw("INSERT INTO heating_plants (id, property_id, energy, method) VALUES ('hp1', 'objekt-1', 'gas', 'manual')")))
    const ets = await run("UPDATE heating_plants SET district_ets_new = 1 WHERE id = 'hp1'")
    assert.match(ets, /nur bei Fernwärme/, ets)
    const paar = await run("INSERT INTO fuel_deliveries (id, plant_id, invoice_from) VALUES ('d1', 'hp1', '2025-01-01')")
    assert.match(paar, /Rechnungszeitraum/, paar)
    assert.doesNotMatch(paar, /Gemeinschaft/, paar)
    const datum = await run("INSERT INTO fuel_deliveries (id, plant_id, invoice_from, invoice_to) VALUES ('d2', 'hp1', '01.01.2025', '2025-12-31')")
    assert.match(datum, /JJJJ-MM-TT/, datum)
    const folge = await run("INSERT INTO fuel_deliveries (id, plant_id, invoice_from, invoice_to) VALUES ('d3', 'hp1', '2025-12-31', '2025-01-01')")
    assert.match(folge, /endet vor seinem Beginn/, folge)
    const anteil = await run("INSERT INTO fuel_deliveries (id, plant_id, invoice_from, invoice_to, share_permille) VALUES ('d4', 'hp1', '2025-01-01', '2025-12-31', 1001)")
    assert.match(anteil, /1000 ‰/, anteil)
    await opened.write((db) => db.run(sql.raw("INSERT INTO fuel_deliveries (id, plant_id, invoice_from, invoice_to) VALUES ('d5', 'hp1', '2025-01-01', '2025-12-31')")))
    const kalt = await run("INSERT INTO cost_items (id, property_id, period, category, description, amount_cents, key, fuel_delivery_id) VALUES ('c1', 'objekt-1', '2025-01', 'Grundsteuer', 'G', 1, 'area', 'd5')")
    assert.match(kalt, /Heizung und Warmwasser/, kalt)
    const teil = await run("INSERT INTO fuel_delivery_parts (delivery_id, \"from\", \"to\", amount_cents) VALUES ('d5', '2025-06-30', '2025-01-01', 1)")
    assert.match(teil, /Teilmenge endet vor ihrem Beginn/, teil)
  })
})

test('Betriebsstrom: jede Bedingung, deren Endung allein den falschen Satz ergäbe, hat ihren eigenen (Heizung PR 15)', async () => {
  // Die Schreibprüfung in repository.ts fängt das vorher ab; die Bedingungen sind das Netz darunter.
  await withDatabase(async (opened) => {
    const run = (statement: string) => messageOfFailure(opened, () => opened.write((db) => db.run(sql.raw(statement))))
    const insert = (id: string, category: string, amount: number, extra: string, values: string) =>
      `INSERT INTO cost_items (id, property_id, period, category, description, amount_cents, key${extra}) VALUES ('${id}', 'objekt-1', '2025-01', '${category}', 'x', ${amount}, 'area'${values})`
    const included = await run(insert('a', 'Grundsteuer', 1, ', operating_power', ", 'included'"))
    // R2-K-C: Der Satz nennt den Strom der Wärmepumpe nicht „Betriebsstrom“.
    assert.match(included, /Betriebsstrom oder Strom zur Wärmeerzeugung, der auch im Allgemeinstrom steckt, gibt es nur bei der Kostenart „Heizung und Warmwasser“/, included)
    assert.match(included, /Strom einer Wärmepumpe oder Stromheizung beim Teil „Brennstoff\/Energie“/, included)
    const deduction = await run(insert('b', 'Beleuchtung/Allgemeinstrom', 100, ', operating_power', ", 'deduction'"))
    assert.match(deduction, /Abzug des Betriebsstroms/, deduction)
    // Ein Verweis auf eine vorhandene Position, damit nicht der Fremdschlüssel antwortet.
    await opened.write((db) => db.run(sql.raw(insert('bs', 'Heizung und Warmwasser', 1, ', heating_part, operating_power', ", 'operating', 'included'"))))
    const link = await run(insert('c', 'Beleuchtung/Allgemeinstrom', -100, ', operating_power_item_id', ", 'bs'"))
    assert.match(link, /Nur ein Abzug/, link)
    const basis = await run(insert('d', 'Grundsteuer', 1, ', operating_power_basis', ", 'x'"))
    assert.match(basis, /Grundlage der Schätzung/, basis)
    // Durchsicht von #252, G-K3: der Verweis auf die Stromrechnung.
    const ohneRechnung = await run(insert('e', 'Beleuchtung/Allgemeinstrom', -100, ', operating_power', ", 'deduction'"))
    assert.match(ohneRechnung, /braucht die Stromrechnung/, ohneRechnung)
    const rechnungOhneAbzug = await run(insert('f', 'Beleuchtung/Allgemeinstrom', 100, ', operating_power_general_id', ", 'bs'"))
    assert.match(rechnungOhneAbzug, /Nur ein Abzug des Betriebsstroms zeigt auf eine Stromrechnung/, rechnungOhneAbzug)
    for (const text of [included, deduction, link, basis, ohneRechnung, rechnungOhneAbzug]) assert.doesNotMatch(text, /JJJJ-MM/, text)
  })
})

test('Mieterhöhung: jede Bedingung, deren Endung allein den falschen Satz ergäbe, hat ihren eigenen (#191)', async () => {
  // Repository und Wächter fangen das vorher ab; die Bedingungen sind das Netz darunter.
  await withDatabase(async (opened) => {
    const run = (statement: string) => messageOfFailure(opened, () => opened.write((db) => db.run(sql.raw(statement))))
    await opened.write((db) => db.run(sql.raw(`INSERT INTO units (id, property_id, name, area_m2, participates) VALUES ('u', 'objekt-1', 'EG', 50, 1)`)))
    await opened.write((db) => db.run(sql.raw(`INSERT INTO tenancies (id, unit_id, tenant_name, persons, start) VALUES ('t', 'u', 'M', 1, '2025-01-01')`)))
    const rent = (from: string, columns: string, values: string) =>
      `INSERT INTO base_rents (tenancy_id, "from", monthly_cents${columns}) VALUES ('t', '${from}', 50000${values})`
    const complete = await run(rent('2025-01', ', index_month', ", '2025-01'"))
    assert.match(complete, /Indexwert.*Monat, Wert und Basisjahr/, complete)
    const tenths = await run(rent('2025-02', ', index_month, index_tenths, index_base', ", '2025-01', 0, 2020"))
    assert.match(tenths, /Indexwert.*größer als 0/, tenths)
    const base = await run(rent('2025-03', ', index_month, index_tenths, index_base', ", '2025-01', 1209, 20"))
    assert.match(base, /Basisjahr/, base)
    const month = await run(rent('2025-04', ', index_month, index_tenths, index_base', ", '2025-13', 1209, 2020"))
    assert.match(month, /Monat des Indexwerts/, month)
    const reason = await run(rent('2025-05', ', reason', ", 'mietspiegel'"))
    assert.match(reason, /Art der Stufe/, reason)
    const increase = (id: string, columns: string, values: string) =>
      `INSERT INTO rent_increases (id, tenancy_id, kind, created_on, effective_from, from_cents, to_cents, basis, status${columns}) VALUES ('${id}', 't', 'comparison', '2026-11-20', '2027-02', 50000, 55000, '{}', 'draft'${values})`
    const received = await run(increase('a', ', received_on', ", '20.11.2026'"))
    assert.match(received, /Zugang.*kein Datum/, received)
    const agreed = await run(increase('b', ', agreed_cents', ', 52000'))
    assert.match(agreed, /teilweise/, agreed)
    const json = await run(`INSERT INTO rent_increases (id, tenancy_id, kind, created_on, effective_from, from_cents, to_cents, basis, status) VALUES ('c', 't', 'comparison', '2026-11-20', '2027-02', 50000, 55000, '[]', 'draft')`)
    assert.match(json, /Mieterhöhung/, json)
    assert.doesNotMatch(json, /Abrechnung/, json)
    for (const text of [complete, tenths, base, received, agreed, json]) assert.doesNotMatch(text, /Gemeinschaft|JJJJ-MM\)/, text)
  })
})

test('Mieterhöhung: „Art der Stufe“ gilt nur für die Kaltmiete-Staffel, nicht für jede Spalte „reason“ (Durchsicht von #191)', async () => {
  await withDatabase(async (opened) => {
    const run = (statement: string) => messageOfFailure(opened, () => opened.write((db) => db.run(sql.raw(statement))))
    await opened.write((db) => db.run(sql.raw(`INSERT INTO units (id, property_id, name, area_m2, participates) VALUES ('u', 'objekt-1', 'EG', 50, 1)`)))
    await opened.write((db) => db.run(sql.raw(`INSERT INTO tenancies (id, unit_id, tenant_name, persons, start) VALUES ('t', 'u', 'M', 1, '2025-01-01')`)))
    const gap = await run(`INSERT INTO interim_reading_gaps (unit_id, date, status, reason) VALUES ('u', '2025-01-01', 'missed', NULL)`)
    assert.doesNotMatch(gap, /Art der Stufe/, gap)
    const rent = await run(`INSERT INTO base_rents (tenancy_id, "from", monthly_cents, reason) VALUES ('t', '2025-05', 50000, 'mietspiegel')`)
    assert.match(rent, /Art der Stufe/, rent)
  })
})

// #758: Eine gesperrte Datenbank kam als „SQLITE_BUSY: database is locked“ roh bei der Oberfläche an (eine Meldung ohne die
// Hülle von Drizzle, oder mit ihr, aber ohne eingeordnete Lage). Jetzt steht ein Satz da, was los ist und was zu tun ist,
// der technische Befund hinten.
test('gesperrte Datenbank: ein Satz in Laienworten, der technische Text nur als Zusatz (#758)', () => {
  const plain = databaseProblem(new Error('SQLITE_BUSY: database is locked'))
  assert.ok(plain, 'auch ohne die Hülle von Drizzle erkannt')
  assert.equal(plain.status, 503)
  assert.match(plain.message, /^Mietfuchs ist gerade/, plain.message)
  assert.match(plain.message, /noch einmal/, plain.message)
  assert.match(plain.message, /Technischer Befund: SQLITE_BUSY: database is locked$/, plain.message)
  const wrapped = databaseProblem(new Error('Failed query: update "x" set a = ?\nparams: 1', { cause: new Error('database table is locked') }))
  assert.ok(wrapped)
  assert.equal(wrapped.status, 503)
  assert.match(wrapped.message, /^Mietfuchs ist gerade/, wrapped.message)
  assert.doesNotMatch(wrapped.message, /Failed query|params/i, wrapped.message)
  // Andere Fehler ohne Hülle und ohne SQLite-Kennung gehören nicht dazu
  assert.equal(databaseProblem(new Error('Unexpected end of form')), null)
})
