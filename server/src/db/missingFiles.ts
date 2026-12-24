// Fehlende Dateien und ihr Eintrag (#1294): Die Karte „Daten & Sicherung“ nennt, was der Bestand einträgt und im Datenordner
// nicht liegt. Damit das nicht für immer dasteht, lässt sich der Eintrag dort entfernen. Hier steht, wann das geht, woran
// die Datei hängt und was dabei geschieht; gelesen wird der Ordner in `backupFiles` (index.ts).
import { eq, inArray } from 'drizzle-orm'
import type { MissingFile } from '../../../shared/types.ts'
import { isLocked } from '../../../shared/documents.ts'
import { periodLabel, periodOfKey } from '../../../shared/period.ts'
import type { FileStore } from '../trash.ts'
import { RouteProblem } from '../requestContext.ts'
import type { Database, Executor } from './client.ts'
import { assessmentLines, assessments, costItems, documents, loanFiles, uploads } from './schema.ts'
import { loanLinksByFile } from './loans.ts'
import { removeDocument } from './documents.ts'
import { rulesForProperty } from './repository.ts'

// `gone`: eingetragen und nicht da; `unreadable`: da, aber ohne Leserecht; `stray`: ein Verweis ins Leere ohne Eintrag
export type MissingRow = { store: FileStore, name: string, label: string, state: 'gone' | 'unreadable' | 'stray' }

// Fehlt der Ordner, ist er leer (ein abgehängter Einhängepunkt) oder fehlt die Hälfte (danach kamen neue Belege dazu), ist
// vermutlich kein Beleg verloren, sondern ein Datenträger nicht da: Dann geht das Austragen nur mit der ausdrücklichen
// Angabe, dass die Datei endgültig verloren ist, sonst verlöre jemand Klick für Klick den ganzen Bestand. Ganz gesperrt wird
// nicht, denn auch das einzige Dokument eines Bestands kann wirklich verloren sein. `empty` zählt auch ein fehlender Ordner.
// Bei einer oder zwei Dateien sagt der Anteil nichts.
export const driveDoubtful = (empty: boolean, gone: number, known: number): boolean =>
  gone > 0 && (empty || (gone >= 3 && gone * 2 >= known))

const germanDate = (iso: string): string => iso.split('-').reverse().join('.')

async function usesOfReceipt(db: Database, file: string): Promise<string[]> {
  const booked = await db.select({ id: assessmentLines.costItemId }).from(assessmentLines)
    .innerJoin(assessments, eq(assessments.id, assessmentLines.assessmentId)).where(eq(assessments.file, file))
  const columns = { id: costItems.id, description: costItems.description, period: costItems.period, propertyId: costItems.propertyId }
  const ids = booked.flatMap((b) => (b.id === null ? [] : [b.id]))
  const items = new Map([
    ...await db.select(columns).from(costItems).where(eq(costItems.invoiceFile, file)),
    ...(ids.length > 0 ? await db.select(columns).from(costItems).where(inArray(costItems.id, ids)) : []),
  ].map((c) => [c.id, c]))
  const out: string[] = []
  for (const c of items.values()) {
    const period = periodOfKey(await rulesForProperty(db, c.propertyId), c.period)
    out.push(`Kostenposition „${c.description}“ (${period ? periodLabel(period) : c.period})`)
  }
  for (const l of (await loanLinksByFile(db)).get(file) ?? []) out.push(`Darlehen „${l.label}“`)
  return out
}

export async function describeMissing(db: Database, row: MissingRow, folders: readonly FileStore[], today: string): Promise<MissingFile> {
  const { store, name: file, label } = row
  const doubt = folders.includes(store) ? { doubtful: true } : {}
  const kept = (note?: string): MissingFile => ({ store, file, label, uses: [], removable: false, ...(note ? { note } : {}) })
  if (row.state === 'unreadable') return kept('Die Datei ist da, Mietfuchs darf sie aber nicht lesen. Prüfen Sie die Rechte der Datei.')
  if (row.state === 'stray') return kept(`Ein Verweis im Ordner „${store}“, der ins Leere führt und zu dem es keinen Eintrag gibt. Brauchen Sie ihn nicht mehr, löschen Sie ihn dort.`)
  if (store === 'briefpapier') return kept('Wählen Sie die Datei unter „Logo und Briefpapier“ neu oder entfernen Sie sie dort.')
  if (store === 'uploads') return { store, file, label, uses: await usesOfReceipt(db, file), removable: true, ...doubt }
  const [doc] = await db.select().from(documents).where(eq(documents.file, file))
  if (!doc) return kept()
  if (doc.lockedUntil !== null && isLocked(doc, today)) {
    return kept(`Aufzubewahren mindestens bis ${germanDate(doc.lockedUntil)} (§ 14b Abs. 1 UStG), deshalb bleibt der Eintrag. Holen Sie die Datei aus einem früheren Backup zurück.`)
  }
  return { store, file, label, uses: doc.subjectLabel ? [doc.subjectLabel] : [], removable: true, ...doubt, ...(doc.retainUntil !== null ? { retainUntil: doc.retainUntil } : {}) }
}

// Trägt eine fehlende Datei aus. Der Beleg verschwindet überall, wo er hängt; Position und Darlehen bleiben mit ihren
// Beträgen. Ein Dokument geht über `removeDocument` und damit durch dessen Sperren.
export async function removeMissing(db: Database, store: FileStore, file: string, today: string, confirmed: boolean): Promise<void> {
  if (store === 'dokumente') {
    const [doc] = await db.select({ id: documents.id }).from(documents).where(eq(documents.file, file))
    if (!doc) throw new RouteProblem(404, 'Zu dieser Datei gibt es keinen Eintrag mehr.')
    await removeDocument(db, doc.id, today, confirmed)
    return
  }
  await detachReceipt(db, file)
}
async function detachReceipt(db: Executor, file: string): Promise<void> {
  await db.update(costItems).set({ invoiceFile: null }).where(eq(costItems.invoiceFile, file))
  await db.delete(loanFiles).where(eq(loanFiles.file, file))
  await db.delete(assessments).where(eq(assessments.file, file))
  await db.delete(uploads).where(eq(uploads.file, file))
}
