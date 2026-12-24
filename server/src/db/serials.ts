// Belegnummer (#802, Entwurf docs/superpowers/specs/2026-12-05-archiv-und-wartung-ui-design.md, 7.1 und 14.5):
// fortlaufend je Installation, für Dokumente und Belege gemeinsam, nie zweimal vergeben.
//
// - Der Zähler steht in `serial_counter` (eine Zeile, Schritt 0124), nicht im Verlauf: Ein Rücksprung nimmt ein
//   Dokument samt Nummer zurück, der Zähler läuft nicht mit zurück (NOT_JOURNALED in journal.ts).
// - Vergeben wird nie unter der höchsten vorhandenen Nummer + 1, auch wenn der Zähler fehlt oder hinterherhinkt (ein
//   Bestand, der von Hand oder aus einer Vorversion kommt).
// - Ein Beleg bekommt seine Nummer, sobald er an einer Position oder einem Darlehen hängt oder eine Zeile aus ihm gebucht ist
//   (`numberLinkedUploads`, nach jedem Schreibvorgang in open.ts): So gilt es für jeden Weg, der verknüpft (Kosten,
//   Belegbuchung, Eingang, Aufteilen, Wechsel des Zeitraums), ohne dass jeder ihn kennen muss. Ein Beleg im Posteingang
//   und ein Zählerfoto bleiben ohne Nummer; eine einmal vergebene Nummer bleibt, auch wenn die Position wieder geht.
import { sql } from 'drizzle-orm'
import type { Executor } from './client.ts'

// Die nächste freie Nummer: Zähler, höchste Nummer der Dokumente und der Belege, je + 1.
export async function serialFloor(db: Executor): Promise<number> {
  const [row] = await db.all<[number]>(sql`SELECT max(
    coalesce((SELECT next FROM serial_counter WHERE id = 1), 1),
    coalesce((SELECT max(serial) FROM documents), 0) + 1,
    coalesce((SELECT max(serial) FROM uploads), 0) + 1)`)
  return Number(row?.[0] ?? 1)
}

export async function nextSerial(db: Executor): Promise<number> {
  const n = await serialFloor(db)
  await db.run(sql`INSERT INTO serial_counter (id, next) VALUES (1, ${n + 1}) ON CONFLICT(id) DO UPDATE SET next = excluded.next`)
  return n
}

// Nach dem Einspielen eines Stands (Backup, Vorversion, Umzug; Durchsicht Daten D1): Der eingespielte Zähler kann hinter
// dem bisherigen liegen. Gelesen vor dem Austausch (`serialFloor` des bisherigen Stands), danach das Größere von beiden;
// so kommt keine seither vergebene Nummer wieder.
export async function raiseSerialCounter(db: Executor, floor: number): Promise<void> {
  const n = Math.max(floor, await serialFloor(db))
  await db.run(sql`INSERT INTO serial_counter (id, next) VALUES (1, ${n}) ON CONFLICT(id) DO UPDATE SET next = excluded.next`)
}

// Der Schritt, der einem Bestand von vor 0.22 seine Nummern gibt (dataSteps/0124_unterlagen.ts, ab 1).
export const SERIAL_STEP = '0124_unterlagen'

// Ein eingespielter Stand von vor 0.22 (Integrationsdurchsicht 0.22): Der Datenschritt nummeriert sein Archiv ab 1, die
// Installation hat aber vielleicht schon Nummern vergeben. Die Nummern des Archivs rücken deshalb um `by` nach oben,
// samt Zähler; danach hebt `raiseSerialCounter` den Zähler wie bei jedem Einspielen. Von oben nach unten, damit der
// eindeutige Index nie zwei gleiche sieht; eine frisch migrierte Datenbank ohne Vorgeschichte rückt nicht (`by` 0).
export async function shiftSerials(db: Executor, by: number): Promise<void> {
  if (by <= 0) return
  for (const table of ['documents', 'uploads'] as const) {
    const key = table === 'documents' ? sql.raw('id') : sql.raw('file')
    const rows = await db.all<[string, number]>(sql`SELECT ${key}, serial FROM ${sql.raw(table)} WHERE serial IS NOT NULL ORDER BY serial DESC`)
    for (const [k, serial] of rows) await db.run(sql`UPDATE ${sql.raw(table)} SET serial = ${Number(serial) + by} WHERE ${key} = ${k}`)
  }
  await db.run(sql`UPDATE serial_counter SET next = next + ${by} WHERE id = 1`)
}

// Ist die Nummer schon vergeben (außer an das Dokument `exceptDocument`)?
export async function serialTaken(db: Executor, serial: number, exceptDocument: string): Promise<boolean> {
  const [row] = await db.all<[number]>(sql`SELECT (SELECT count(*) FROM documents WHERE serial = ${serial} AND id <> ${exceptDocument})
    + (SELECT count(*) FROM uploads WHERE serial = ${serial})`)
  return Number(row?.[0] ?? 0) > 0
}

// Belege, die an einer Position hängen oder aus denen eine Zeile gebucht ist, und noch keine Nummer haben; in der
// Reihenfolge des Hochladens (wie der Datenschritt 0124).
// #651: Die verknüpften Dateien als Liste, die SQLite einmal je Abfrage aufbaut (`IN (SELECT …)`), nicht als `EXISTS` je
// Beleg: `cost_items.invoice_file` hat keinen Index, und jeder Beleg im Posteingang durchsuchte sonst alle Positionen,
// nach jedem Schreiben (bei 26.000 Belegen und 13.000 Positionen rund 24 Sekunden). serials-leistung.test.ts prüft den Plan.
export const LINKED_UPLOADS_WITHOUT_SERIAL = sql`SELECT u.file FROM uploads u
    WHERE u.serial IS NULL AND u.kind = 'receipt' AND (
      u.file IN (SELECT c.invoice_file FROM cost_items c WHERE c.invoice_file IS NOT NULL)
      OR u.file IN (SELECT a.file FROM assessments a JOIN assessment_lines l ON l.assessment_id = a.id WHERE l.cost_item_id IS NOT NULL)
      OR u.file IN (SELECT f.file FROM loan_files f))
    ORDER BY u.uploaded_at, u.file`
export async function numberLinkedUploads(db: Executor): Promise<void> {
  const files = await db.all<[string]>(LINKED_UPLOADS_WITHOUT_SERIAL)
  for (const [file] of files) {
    const n = await nextSerial(db)
    await db.run(sql`UPDATE uploads SET serial = ${n} WHERE file = ${file}`)
  }
}

// Für das Wiederherstellen und den Rücksprung (`crossPropertyViolations`): Jede Tabelle hält ihre Nummern eindeutig
// (Index), über beide hinweg prüft es nur diese Stelle.
export async function serialViolations(db: Executor): Promise<string[]> {
  const rows = await db.all<[number, string, string]>(sql`SELECT d.serial, d.title, u.original_name FROM documents d JOIN uploads u ON u.serial = d.serial`)
  return rows.map(([serial, title, name]) => `Die Belegnummer ${serial} steht zweimal: am Dokument „${title}“ und am Beleg „${name}“.`)
}
