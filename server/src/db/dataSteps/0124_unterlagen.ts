// Datenschritt zu 0124_unterlagen (#802, Entwurf docs/superpowers/specs/2026-12-05-archiv-und-wartung-ui-design.md,
// Abschnitte 6 und 7.1): Belegnummern und „gilt dauerhaft“ für den Bestand.
//
// **Eingefroren wie die SQL-Datei des Schrittes.** Die Liste der dauerhaften Arten steht deshalb als Kopie hier und
// nicht als Import aus shared/documents.ts (`defaultPermanent`).
//
// - Nummern bekommen alle Dokumente und die Belege, die an einer Position hängen (`cost_items.invoice_file`) oder aus
//   denen eine Zeile gebucht ist (`assessment_lines.cost_item_id`). Ein Beleg im Posteingang bekommt seine Nummer erst
//   beim Verknüpfen, ein Zählerfoto nie (Entwurf 14.5, 14.7). Belege ohne Zeile in `uploads` (vor #170) bleiben ohne
//   Nummer, bis ihre Zeile entsteht.
// - Reihenfolge: Zeitpunkt des Anlegens (`documents.created_at`, `uploads.uploaded_at`), dann Kennung bzw. Dateiname,
//   Dokumente und Belege gemischt; bei gleichem Zeitpunkt und gleicher Kennung zuerst der Beleg. Zeichen für Zeichen
//   verglichen, nicht nach der Locale.
// - Der Zähler `serial_counter` steht danach auf der nächsten freien Nummer (1 ohne Bestand).
// - `permanent` = 1 für Mietvertrag, Nachtrag, Kündigung, Stellplatzvertrag und Versicherung (die übrigen dauerhaften
//   Arten gibt es erst ab Schritt 0125).
//
// **Der einzige Eingriff** sind diese drei Spalten bzw. Zeilen: kein Betrag, keine Datei, kein Bezug.
import type { Connection } from '../client.ts'

const PERMANENT_KINDS = ['mietvertrag', 'nachtrag', 'kuendigung', 'stellplatzvertrag', 'versicherung']

const quote = (value: string): string => `'${value.split("'").join("''")}'`

export function numberDocuments(connection: Connection): void {
  connection.exec(`UPDATE documents SET permanent = 1 WHERE kind IN (${PERMANENT_KINDS.map(quote).join(', ')})`)

  type Entry = { table: 'documents' | 'uploads', key: string, at: string }
  const entries: Entry[] = []
  for (const [id, createdAt] of connection.rows('SELECT id, created_at FROM documents')) {
    entries.push({ table: 'documents', key: String(id), at: String(createdAt) })
  }
  const linked = connection.rows(`
    SELECT u.file, u.uploaded_at FROM uploads u
    WHERE u.kind = 'receipt' AND (
      EXISTS (SELECT 1 FROM cost_items c WHERE c.invoice_file = u.file)
      OR EXISTS (SELECT 1 FROM assessments a JOIN assessment_lines l ON l.assessment_id = a.id WHERE a.file = u.file AND l.cost_item_id IS NOT NULL)
    )`)
  for (const [file, uploadedAt] of linked) entries.push({ table: 'uploads', key: String(file), at: String(uploadedAt) })

  const cmp = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0)
  entries.sort((a, b) => cmp(a.at, b.at) || cmp(a.key, b.key) || cmp(b.table, a.table))

  let serial = 1
  for (const e of entries) {
    const where = e.table === 'documents' ? `id = ${quote(e.key)}` : `file = ${quote(e.key)}`
    connection.exec(`UPDATE ${e.table} SET serial = ${serial} WHERE ${where}`)
    serial++
  }
  connection.exec(`INSERT INTO serial_counter (id, next) VALUES (1, ${serial})`)
}
