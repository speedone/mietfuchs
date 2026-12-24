// Eigene Ordner der Unterlagen (#802, Entwurf docs/superpowers/specs/2026-12-05-archiv-und-wartung-ui-design.md, 5.1
// und 5.1a; Tabelle `document_folders`, Schritt 0124).
//
// **Ein Ordner liegt an einem Platz** (`FolderAnchor`): unter einem Objekt (Haus allgemein), einer Wohnung, einem
// Mietverhältnis, einem Gerät, einem Schaden oder einer Arbeit, oder ganz oben ohne Objekt. Ein Unterordner liegt, wo
// sein Ordner liegt. **Die Zuordnung ergibt sich aus dem Platz**: Ein Dokument in einem Ordner hat denselben Bezug wie
// der Ordner (`bindingOf`), ein Beleg liegt nur in einem Ordner des Objekts, in dem eine seiner Positionen steht.
//
// - Verschieben über einen Bezug hinweg (anderes Mietverhältnis, Wohnung, Objekt) fragt nach: 409 mit `subjectChange`,
//   mit `?confirm=1` ausgeführt; der Bezug in Worten wird neu bestimmt.
// - Ein Dokument an Gerät, Schaden oder Arbeit bleibt daran gebunden; es wandert nur in Ordner desselben Bezugs (400).
// - Löschen eines Ordners schiebt Inhalt und Unterordner eine Ebene hoch; der Bezug ändert sich dabei nicht.
// - Löschen von Mietverhältnis und Wohnung hält ihre Unterlagen zusammen (`keepDocumentsOfTenancy`,
//   `keepDocumentsOfUnit`): eigener Ordner „Mietverhältnis ab TT.MM.JJJJ (gelöscht)“ unter der Wohnung bzw.
//   „<Wohnung> (gelöscht)“ unter Haus allgemein; mit `documents: 'delete'` gehen nur Dokumente ohne Sperre und ohne
//   laufende Aufbewahrung.
// - `reconcileFolders` nach jedem Schreibvorgang (open.ts) hält das zusammen, was andere Wege ändern (Gerät, Arbeit
//   oder Schaden gelöscht, Rücksprung): verwaiste Plätze, Unterordner am falschen Platz, Dokumente mit anderem Bezug.
import { and, eq, inArray, isNull, or, sql } from 'drizzle-orm'
import type { Executor } from './client.ts'
import { damages, documentFolders, documents, equipment, properties, tenancies, units, uploads, works } from './schema.ts'
import { resolveSubject } from './documents.ts'
import { germanDate } from '../../../shared/law/register.ts'
import type { DocumentFolder, StoredDocument } from '../../../shared/types.ts'

export class FolderError extends Error {
  status: 400 | 404 | 409
  subjectChange?: { from: string, to: string }
  constructor(status: 400 | 404 | 409, message: string, extra: { subjectChange?: { from: string, to: string } } = {}) {
    super(message)
    this.status = status
    if (extra.subjectChange) this.subjectChange = extra.subjectChange
  }
}

export const NO_FOLDER = 'Diesen Ordner gibt es nicht (mehr). Bitte laden Sie die Seite neu.'
export const FOLDER_NAME_MAX = 120
const NO_OWNER = 'Ohne Objekt'

export type FolderAnchor = Pick<DocumentFolder, 'propertyId' | 'unitId' | 'tenancyId' | 'equipmentId' | 'damageId' | 'workId'>
const ANCHOR_KEYS = ['propertyId', 'unitId', 'tenancyId', 'equipmentId', 'damageId', 'workId'] as const
const REF_KEYS = ['unitId', 'tenancyId', 'equipmentId', 'damageId', 'workId'] as const
const NONE: FolderAnchor = { propertyId: null, unitId: null, tenancyId: null, equipmentId: null, damageId: null, workId: null }
const anchorKey = (a: FolderAnchor): string => ANCHOR_KEYS.map((k) => a[k] ?? '').join('|')
const anchorOf = (f: FolderAnchor): FolderAnchor => Object.fromEntries(ANCHOR_KEYS.map((k) => [k, f[k]])) as FolderAnchor

// Der Platz eines Dokuments: Schaden vor Gerät vor Arbeit vor Mietverhältnis vor Wohnung vor Objekt.
export function bindingOf(d: Pick<StoredDocument, FolderAnchorKey>): FolderAnchor {
  const at = { ...NONE, propertyId: d.propertyId }
  if (d.damageId !== null) return { ...at, damageId: d.damageId }
  if (d.equipmentId !== null) return { ...at, equipmentId: d.equipmentId }
  if (d.workId !== null) return { ...at, workId: d.workId }
  if (d.tenancyId !== null) return { ...at, tenancyId: d.tenancyId }
  if (d.unitId !== null) return { ...at, unitId: d.unitId }
  return at
}
type FolderAnchorKey = (typeof ANCHOR_KEYS)[number]
const isBound = (d: Pick<StoredDocument, 'equipmentId' | 'workId' | 'damageId'>): boolean => d.equipmentId !== null || d.workId !== null || d.damageId !== null
const BOUND_REFUSAL = 'Dieses Dokument gehört zu einem Gerät, einer Arbeit oder einem Schaden und bleibt dort. Verschieben geht nur in eigene Ordner an derselben Stelle. Geändert wurde nichts.'

// ---------- Lesen ----------

export async function readFolders(db: Executor): Promise<DocumentFolder[]> {
  return (await db.select().from(documentFolders)).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : a.id < b.id ? -1 : 1))
}
async function readFolder(db: Executor, id: string): Promise<DocumentFolder | null> {
  const [row] = await db.select().from(documentFolders).where(eq(documentFolders.id, id))
  return row ?? null
}
// Der Ordner und alle darunter.
async function subtreeOf(db: Executor, id: string): Promise<string[]> {
  const all = await db.select({ id: documentFolders.id, parent: documentFolders.parentFolderId }).from(documentFolders)
  const out = [id]
  for (let i = 0; i < out.length; i++) for (const f of all) if (f.parent === out[i]) out.push(f.id)
  return out
}

// ---------- Platz ----------

const text = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null)

// Ein Platz aus einer Anfrage: höchstens ein Bezug außer dem Objekt; das Objekt ergibt sich aus dem Bezug. Ohne alles:
// ganz oben, ohne Objekt.
async function anchorFromBody(db: Executor, raw: unknown): Promise<FolderAnchor> {
  const body = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>
  const a: FolderAnchor = { propertyId: text(body.propertyId), unitId: text(body.unitId), tenancyId: text(body.tenancyId), equipmentId: text(body.equipmentId), damageId: text(body.damageId), workId: text(body.workId) }
  const refs = REF_KEYS.filter((k) => a[k] !== null)
  if (refs.length > 1) throw new FolderError(400, 'Ein Ordner liegt an genau einer Stelle. Bitte wählen Sie den Platz neu.')
  const ref = refs[0]
  if (ref === undefined) {
    if (a.propertyId !== null && (await db.select({ id: properties.id }).from(properties).where(eq(properties.id, a.propertyId))).length === 0) {
      throw new FolderError(404, 'Dieses Objekt gibt es nicht (mehr). Bitte laden Sie die Seite neu.')
    }
    return a
  }
  const id = a[ref] as string
  const owner = await ownerOf(db, ref, id)
  if (owner === undefined) throw new FolderError(404, 'Diesen Platz gibt es nicht (mehr). Bitte laden Sie die Seite neu.')
  if (a.propertyId !== null && a.propertyId !== owner) throw new FolderError(400, 'Platz und Objekt passen nicht zusammen. Bitte wählen Sie den Platz neu.')
  return { ...NONE, propertyId: owner, [ref]: id }
}

// Das Objekt eines Bezugs, `undefined`, wenn es ihn nicht gibt.
async function ownerOf(db: Executor, ref: Exclude<FolderAnchorKey, 'propertyId'>, id: string): Promise<string | undefined> {
  if (ref === 'unitId') return (await db.select({ p: units.propertyId }).from(units).where(eq(units.id, id)))[0]?.p
  if (ref === 'tenancyId') return (await db.select({ p: units.propertyId }).from(tenancies).innerJoin(units, eq(tenancies.unitId, units.id)).where(eq(tenancies.id, id)))[0]?.p
  if (ref === 'equipmentId') return (await db.select({ p: equipment.propertyId }).from(equipment).where(eq(equipment.id, id)))[0]?.p
  if (ref === 'damageId') return (await db.select({ p: damages.propertyId }).from(damages).where(eq(damages.id, id)))[0]?.p
  return (await db.select({ p: works.propertyId }).from(works).where(eq(works.id, id)))[0]?.p
}

// Bezug eines Dokuments an diesem Platz (für das Verschieben).
async function subjectAt(db: Executor, a: FolderAnchor): Promise<Pick<StoredDocument, FolderAnchorKey | 'subjectLabel'>> {
  if (a.propertyId === null) return { ...NONE, subjectLabel: NO_OWNER }
  const s = await resolveSubject(db, a.propertyId, a.unitId, a.tenancyId, a.equipmentId, a.workId, a.damageId)
  return { propertyId: s.propertyId, unitId: s.unitId, tenancyId: s.tenancyId, equipmentId: s.equipmentId, workId: s.workId, damageId: s.damageId, subjectLabel: s.subjectLabel }
}
const labelAt = async (db: Executor, a: FolderAnchor): Promise<string> => (await subjectAt(db, a)).subjectLabel

function nameOf(v: unknown): string {
  const name = typeof v === 'string' ? v.normalize('NFC').replace(/\s+/g, ' ').trim() : ''
  if (name === '' || name.length > FOLDER_NAME_MAX) throw new FolderError(400, `Der Name des Ordners hat 1 bis ${FOLDER_NAME_MAX} Zeichen. Bitte prüfen Sie ihn.`)
  return name
}

// ---------- Ordner ----------

export async function createFolder(db: Executor, id: string, body: Record<string, unknown>, now: string): Promise<DocumentFolder> {
  const name = nameOf(body.name)
  const parentId = text(body.parentFolderId)
  let anchor: FolderAnchor
  if (parentId !== null) {
    const parent = await readFolder(db, parentId)
    if (!parent) throw new FolderError(404, NO_FOLDER)
    anchor = anchorOf(parent)
  } else {
    anchor = await anchorFromBody(db, body.anchor)
  }
  const row: DocumentFolder = { id, parentFolderId: parentId, ...anchor, name, createdAt: now }
  await db.insert(documentFolders).values(row)
  return row
}

// Umbenennen und Verschieben (`parentFolderId`, ganz oben an einem Platz mit `parentFolderId: null` und `anchor`).
// In einem Vorgang (Durchsicht Daten D5): Scheitert ein Schritt, bleibt alles, wie es war.
export async function updateFolder(db: Executor, id: string, body: Record<string, unknown>, confirm: boolean): Promise<DocumentFolder | null> {
  return db.transaction((tx) => updateFolderIn(tx, id, body, confirm))
}
async function updateFolderIn(db: Executor, id: string, body: Record<string, unknown>, confirm: boolean): Promise<DocumentFolder | null> {
  const current = await readFolder(db, id)
  if (!current) return null
  const next: DocumentFolder = { ...current }
  if (Object.hasOwn(body, 'name')) next.name = nameOf(body.name)
  if (Object.hasOwn(body, 'parentFolderId') || Object.hasOwn(body, 'anchor')) {
    const parentId = Object.hasOwn(body, 'parentFolderId') ? text(body.parentFolderId) : current.parentFolderId
    const subtree = await subtreeOf(db, id)
    if (parentId !== null && subtree.includes(parentId)) throw new FolderError(400, 'Ein Ordner lässt sich nicht in sich selbst oder einen seiner Unterordner verschieben. Geändert wurde nichts.')
    let anchor: FolderAnchor
    if (parentId !== null) {
      const parent = await readFolder(db, parentId)
      if (!parent) throw new FolderError(404, NO_FOLDER)
      anchor = anchorOf(parent)
    } else {
      anchor = Object.hasOwn(body, 'anchor') ? await anchorFromBody(db, body.anchor) : anchorOf(current)
    }
    next.parentFolderId = parentId
    Object.assign(next, anchor)
    if (anchorKey(anchor) !== anchorKey(current)) await moveContents(db, subtree, current, anchor, confirm)
  }
  await db.update(documentFolders).set(next).where(eq(documentFolders.id, id))
  return next
}

// Inhalt eines Ordnerbaums an einen anderen Platz: Rückfrage, Bindung, dann Ordner, Dokumente und Belege.
async function moveContents(db: Executor, subtree: string[], from: FolderAnchor, to: FolderAnchor, confirm: boolean): Promise<void> {
  const docs = await db.select().from(documents).where(inArray(documents.folderId, subtree))
  if (docs.some(isBound)) throw new FolderError(400, BOUND_REFUSAL)
  if (from.propertyId !== to.propertyId) {
    const files = (await db.select({ file: uploads.file }).from(uploads).where(inArray(uploads.folderId, subtree))).map((r) => r.file)
    for (const file of files) await requireUploadProperty(db, file, to.propertyId)
  }
  if (!confirm) throw new FolderError(409, 'Damit ändert sich, wozu die Unterlagen gehören.', { subjectChange: { from: await labelAt(db, from), to: await labelAt(db, to) } })
  await db.update(documentFolders).set(to).where(inArray(documentFolders.id, subtree))
  const subject = await subjectAt(db, to)
  if (docs.length > 0) await db.update(documents).set(subject).where(inArray(documents.folderId, subtree))
}

// Löschen: Inhalt und Unterordner eine Ebene hoch, der Platz bleibt.
export async function removeFolder(outer: Executor, id: string): Promise<boolean> {
  return outer.transaction(async (db) => {
  const current = await readFolder(db, id)
  if (!current) return false
  await db.update(documentFolders).set({ parentFolderId: current.parentFolderId }).where(eq(documentFolders.parentFolderId, id))
  await db.update(documents).set({ folderId: current.parentFolderId }).where(eq(documents.folderId, id))
  await db.update(uploads).set({ folderId: current.parentFolderId }).where(eq(uploads.folderId, id))
  await db.delete(documentFolders).where(eq(documentFolders.id, id))
  return true
  })
}

// ---------- Dokumente und Belege verschieben ----------

// `folderId` (ein eigener Ordner) oder ohne Ordner direkt an einen Platz (`propertyId`, `unitId`, `tenancyId`).
export async function placeDocument(db: Executor, id: string, body: Record<string, unknown>, confirm: boolean): Promise<StoredDocument | null> {
  const [doc] = await db.select().from(documents).where(eq(documents.id, id))
  if (!doc) return null
  const folderId = text(body.folderId)
  let target: FolderAnchor
  if (folderId !== null) {
    const folder = await readFolder(db, folderId)
    if (!folder) throw new FolderError(404, NO_FOLDER)
    target = anchorOf(folder)
  } else {
    // Auch Gerät, Schaden und Arbeit: Ein gebundenes Dokument kehrt aus einem eigenen Ordner an seinen Platz zurück.
    target = await anchorFromBody(db, { propertyId: body.propertyId, unitId: body.unitId, tenancyId: body.tenancyId, equipmentId: body.equipmentId, damageId: body.damageId, workId: body.workId })
    if (target.propertyId === null) throw new FolderError(400, 'Ganz oben liegt ein Dokument nur in einem eigenen Ordner. Bitte wählen Sie einen Ordner.')
  }
  const from = bindingOf(doc)
  if (anchorKey(from) !== anchorKey(target)) {
    if (isBound(doc)) throw new FolderError(400, BOUND_REFUSAL)
    if (!confirm) throw new FolderError(409, 'Damit ändert sich, wozu das Dokument gehört.', { subjectChange: { from: doc.subjectLabel, to: await labelAt(db, target) } })
    await db.update(documents).set({ ...(await subjectAt(db, target)), folderId }).where(eq(documents.id, id))
  } else {
    await db.update(documents).set({ folderId }).where(eq(documents.id, id))
  }
  const [after] = await db.select().from(documents).where(eq(documents.id, id))
  return after ?? null
}

// Die Objekte eines Belegs: die seiner Positionen (Kosten und gebuchte Zeilen) und seiner Darlehen (#1148).
async function propertiesOfUpload(db: Executor, file: string): Promise<Set<string>> {
  const rows = await db.all<[string]>(sql`SELECT c.property_id FROM cost_items c WHERE c.invoice_file = ${file}
    UNION SELECT c.property_id FROM assessments a JOIN assessment_lines l ON l.assessment_id = a.id JOIN cost_items c ON c.id = l.cost_item_id WHERE a.file = ${file}
    UNION SELECT p.property_id FROM loan_files f JOIN loan_splits s ON s.loan_id = f.loan_id JOIN loan_parts p ON p.split_id = s.id WHERE f.file = ${file}`)
  return new Set(rows.map((r) => String(r[0])))
}
async function requireUploadProperty(db: Executor, file: string, propertyId: string | null): Promise<void> {
  const owners = await propertiesOfUpload(db, file)
  if (owners.size === 0) throw new FolderError(400, 'Ein Beleg ohne Position liegt im Eingang. Ordnen Sie ihn zuerst einer Position zu.')
  if (propertyId === null || !owners.has(propertyId)) throw new FolderError(400, 'Ein Beleg liegt nur in einem Ordner des Objekts, zu dem seine Position oder sein Darlehen gehört. Geändert wurde nichts.')
}
// Prüft den Ordner eines Belegs; `null` heißt zurück an den Platz seiner Position.
export async function uploadFolderOf(db: Executor, file: string, raw: unknown): Promise<string | null> {
  const folderId = text(raw)
  if (folderId === null) return null
  const folder = await readFolder(db, folderId)
  if (!folder) throw new FolderError(404, NO_FOLDER)
  await requireUploadProperty(db, file, folder.propertyId)
  return folderId
}

// ---------- Löschen eines Objekts ----------

// Die eigenen Ordner eines Objekts (Integrationsdurchsicht 0.22): `filled` zählt die Ordner, in denen oder in deren
// Unterordnern ein Dokument oder ein Beleg liegt (sie sperren das Löschen, `propertyContents`), `empty` nennt die
// übrigen. Leere gehen mit dem Objekt wie der leere Ordner „(gelöscht)“ einer Wohnung (`keepDocumentsOfUnit`).
export async function foldersOfProperty(db: Executor, propertyId: string): Promise<{ filled: number, empty: string[] }> {
  const own = await db.select({ id: documentFolders.id, parent: documentFolders.parentFolderId }).from(documentFolders).where(eq(documentFolders.propertyId, propertyId))
  if (own.length === 0) return { filled: 0, empty: [] }
  const ids = own.map((f) => f.id)
  const holding = new Set([
    ...(await db.select({ f: documents.folderId }).from(documents).where(inArray(documents.folderId, ids))).map((r) => r.f),
    ...(await db.select({ f: uploads.folderId }).from(uploads).where(inArray(uploads.folderId, ids))).map((r) => r.f),
  ])
  // Ein Ordner mit Inhalt macht jeden darüber zu einem mit Inhalt.
  const parentOf = new Map(own.map((f) => [f.id, f.parent]))
  const filled = new Set<string>()
  for (const start of holding) {
    for (let f: string | null | undefined = start; f && !filled.has(f); f = parentOf.get(f)) filled.add(f)
  }
  return { filled: filled.size, empty: ids.filter((id) => !filled.has(id)) }
}

// ---------- Löschen von Mietverhältnis und Wohnung ----------

export type DocumentsOnRemoval = 'keep' | 'delete'
export const documentsOnRemovalOf = (v: unknown): DocumentsOnRemoval => (v === 'delete' ? 'delete' : 'keep')

// Wie viele Dokumente bleiben, auch mit „mitlöschen“: gesperrt oder in der Aufbewahrung.
const keptAnyway = (d: Pick<StoredDocument, 'lockedUntil' | 'retainUntil'>, today: string): boolean =>
  (d.lockedUntil !== null && d.lockedUntil >= today) || (d.retainUntil !== null && d.retainUntil >= today)

export async function tenancyDocumentCounts(db: Executor, tenancyId: string, today: string): Promise<{ documents: number, documentsKeptAnyway: number }> {
  const docs = await db.select().from(documents).where(eq(documents.tenancyId, tenancyId))
  return { documents: docs.length, documentsKeptAnyway: docs.filter((d) => keptAnyway(d, today)).length }
}
export async function unitDocumentsKeptAnyway(db: Executor, unitId: string, today: string): Promise<number> {
  return (await unitDocuments(db, unitId)).filter((d) => keptAnyway(d, today)).length
}
async function unitDocuments(db: Executor, unitId: string): Promise<StoredDocument[]> {
  const tenancyIds = (await db.select({ id: tenancies.id }).from(tenancies).where(eq(tenancies.unitId, unitId))).map((t) => t.id)
  return db.select().from(documents).where(or(eq(documents.unitId, unitId), ...(tenancyIds.length > 0 ? [inArray(documents.tenancyId, tenancyIds)] : [])))
}

// Die Dateien gelöschter Dokumente, für den Papierkorb.
export type RemovalOutcome = { trashed: string[] }

// Vor dem Löschen eines Mietverhältnisses, im selben Vorgang. `parent`: Ordner, unter den der neue gehört (beim Löschen
// der Wohnung), sonst liegt er an der Wohnung.
export async function keepDocumentsOfTenancy(db: Executor, tenancyId: string, mode: DocumentsOnRemoval, today: string, now: string, newId: () => string, parent: { id: string, anchor: FolderAnchor } | null = null): Promise<RemovalOutcome> {
  const [t] = await db.select({ unitId: tenancies.unitId, start: tenancies.start, propertyId: units.propertyId }).from(tenancies).innerJoin(units, eq(tenancies.unitId, units.id)).where(eq(tenancies.id, tenancyId))
  if (!t) return { trashed: [] }
  const trashed: string[] = []
  let docs = await db.select().from(documents).where(eq(documents.tenancyId, tenancyId))
  if (mode === 'delete') {
    const gone = docs.filter((d) => !keptAnyway(d, today))
    if (gone.length > 0) await db.delete(documents).where(inArray(documents.id, gone.map((d) => d.id)))
    trashed.push(...gone.flatMap((d) => (d.file ? [d.file] : [])))
    docs = docs.filter((d) => keptAnyway(d, today))
  }
  const own = await db.select().from(documentFolders).where(eq(documentFolders.tenancyId, tenancyId))
  if (mode === 'delete') {
    // Eigene Ordner ohne verbliebenes Dokument gehen mit.
    const used = new Set(docs.flatMap((d) => (d.folderId ? [d.folderId] : [])))
    const keep = new Set<string>()
    for (const f of own) {
      if (!used.has(f.id)) continue
      for (let cur: string | null = f.id; cur !== null && !keep.has(cur);) {
        keep.add(cur)
        cur = own.find((o) => o.id === cur)?.parentFolderId ?? null
      }
    }
    const drop = own.filter((f) => !keep.has(f.id)).map((f) => f.id)
    if (drop.length > 0) await db.delete(documentFolders).where(inArray(documentFolders.id, drop))
    own.splice(0, own.length, ...own.filter((f) => keep.has(f.id)))
  }
  if (docs.length === 0 && own.length === 0) return { trashed }
  const anchor: FolderAnchor = parent ? parent.anchor : { ...NONE, propertyId: t.propertyId, unitId: t.unitId }
  const folderId = newId()
  const name = `Mietverhältnis${/^\d{4}-\d{2}-\d{2}$/.test(t.start) ? ` ab ${germanDate(t.start)}` : ''} (gelöscht)`
  await db.insert(documentFolders).values({ id: folderId, parentFolderId: parent?.id ?? null, ...anchor, name, createdAt: now })
  if (own.length > 0) {
    await db.update(documentFolders).set({ parentFolderId: folderId }).where(and(eq(documentFolders.tenancyId, tenancyId), isNull(documentFolders.parentFolderId)))
    await db.update(documentFolders).set(anchor).where(eq(documentFolders.tenancyId, tenancyId))
  }
  if (docs.length > 0) {
    await db.update(documents).set({ folderId }).where(and(eq(documents.tenancyId, tenancyId), isNull(documents.folderId)))
    await db.update(documents).set({ tenancyId: null, unitId: anchor.unitId, propertyId: anchor.propertyId }).where(eq(documents.tenancyId, tenancyId))
  }
  return { trashed }
}

// Vor dem Löschen einer Wohnung: „<Wohnung> (gelöscht)“ unter Haus allgemein, darin die Ordner ihrer Mietverhältnisse,
// ihre eigenen Ordner und ihre Dokumente (auch an Geräten, Arbeiten und Schäden der Wohnung, die mit ihr wegfallen).
export async function keepDocumentsOfUnit(db: Executor, unitId: string, mode: DocumentsOnRemoval, today: string, now: string, newId: () => string): Promise<RemovalOutcome> {
  const [u] = await db.select({ name: units.name, propertyId: units.propertyId }).from(units).where(eq(units.id, unitId))
  if (!u) return { trashed: [] }
  const anchor: FolderAnchor = { ...NONE, propertyId: u.propertyId }
  const tenancyIds = (await db.select({ id: tenancies.id }).from(tenancies).where(eq(tenancies.unitId, unitId))).map((t) => t.id)
  // Plätze an der Wohnung: sie selbst, ihre Mietverhältnisse, Geräte, Arbeiten und Schäden.
  const eqIds = (await db.select({ id: equipment.id }).from(equipment).where(eq(equipment.unitId, unitId))).map((r) => r.id)
  const workIds = (await db.select({ id: works.id }).from(works).where(eq(works.unitId, unitId))).map((r) => r.id)
  const damageIds = (await db.select({ id: damages.id }).from(damages).where(eq(damages.unitId, unitId))).map((r) => r.id)
  const atUnit = or(eq(documentFolders.unitId, unitId), ...(eqIds.length ? [inArray(documentFolders.equipmentId, eqIds)] : []), ...(workIds.length ? [inArray(documentFolders.workId, workIds)] : []), ...(damageIds.length ? [inArray(documentFolders.damageId, damageIds)] : []))
  const anyFolder = (await db.select({ id: documentFolders.id }).from(documentFolders)
    .where(or(atUnit, ...(tenancyIds.length ? [inArray(documentFolders.tenancyId, tenancyIds)] : [])))).length > 0
  if (!anyFolder && (await unitDocuments(db, unitId)).length === 0) return { trashed: [] }
  const folderId = newId()
  await db.insert(documentFolders).values({ id: folderId, parentFolderId: null, ...anchor, name: `${u.name.trim() || 'Wohnung ohne Namen'} (gelöscht)`, createdAt: now })
  const trashed: string[] = []
  for (const t of tenancyIds) trashed.push(...(await keepDocumentsOfTenancy(db, t, mode, today, now, newId, { id: folderId, anchor })).trashed)
  let docs = await db.select().from(documents).where(eq(documents.unitId, unitId))
  if (mode === 'delete') {
    const gone = docs.filter((d) => !keptAnyway(d, today))
    if (gone.length > 0) await db.delete(documents).where(inArray(documents.id, gone.map((d) => d.id)))
    trashed.push(...gone.flatMap((d) => (d.file ? [d.file] : [])))
    docs = docs.filter((d) => keptAnyway(d, today))
  }
  await db.update(documentFolders).set({ parentFolderId: folderId }).where(and(atUnit, isNull(documentFolders.parentFolderId)))
  await db.update(documentFolders).set(anchor).where(atUnit)
  if (docs.length > 0) {
    const ids = docs.map((d) => d.id)
    await db.update(documents).set({ folderId }).where(and(inArray(documents.id, ids), isNull(documents.folderId)))
    await db.update(documents).set({ unitId: null, equipmentId: null, workId: null, damageId: null }).where(inArray(documents.id, ids))
  }
  // Nichts geblieben: kein leerer Ordner.
  const inside = (await db.select({ id: documentFolders.id }).from(documentFolders).where(eq(documentFolders.parentFolderId, folderId))).length
    + (await db.select({ id: documents.id }).from(documents).where(eq(documents.folderId, folderId))).length
  if (inside === 0) await db.delete(documentFolders).where(eq(documentFolders.id, folderId))
  return { trashed }
}

// ---------- Zusammenhalt ----------

// Nach jedem Schreibvorgang (open.ts): ein Platz, den es nicht mehr gibt (Gerät, Arbeit, Schaden gelöscht, Rücksprung),
// wird die Wohnung eines Dokuments darin bzw. Haus allgemein; Unterordner liegen am Platz ihres Ordners; ein Dokument,
// dessen Bezug nicht (mehr) zum Ordner passt, liegt danach direkt an seinem Platz; ein Beleg ohne passende Position
// ebenso. Ändert nichts, wenn alles passt (der Normalfall, eine Abfrage je Tabelle).
export async function reconcileFolders(db: Executor): Promise<void> {
  const all = await db.select().from(documentFolders)
  if (all.length === 0) {
    await db.run(sql`UPDATE documents SET folder_id = NULL WHERE folder_id IS NOT NULL`)
    await db.run(sql`UPDATE uploads SET folder_id = NULL WHERE folder_id IS NOT NULL`)
    return
  }
  const byId = new Map(all.map((f) => [f.id, f]))
  const fixed = new Map<string, FolderAnchor>()
  // Verwaiste Plätze in einer Abfrage (Durchsicht Daten D4); nur für sie wird weiter gefragt.
  const orphans = (await db.all<[string]>(sql`SELECT f.id FROM document_folders f WHERE
       (f.unit_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM units x WHERE x.id = f.unit_id))
    OR (f.tenancy_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM tenancies x WHERE x.id = f.tenancy_id))
    OR (f.equipment_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM equipment x WHERE x.id = f.equipment_id))
    OR (f.damage_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM damages x WHERE x.id = f.damage_id))
    OR (f.work_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM works x WHERE x.id = f.work_id))`)).map((r) => String(r[0]))
  if (orphans.length > 0) {
    const children = new Map<string, string[]>()
    for (const f of all) if (f.parentFolderId !== null) children.set(f.parentFolderId, [...(children.get(f.parentFolderId) ?? []), f.id])
    for (const id of orphans) {
      const f = byId.get(id) as DocumentFolder
      // Die Wohnung aus dem ganzen Ordnerbaum darunter (Durchsicht Daten D2): Dokumente können nur in Unterordnern liegen.
      const subtree = [id]
      for (let i = 0; i < subtree.length; i++) subtree.push(...(children.get(subtree[i] as string) ?? []).filter((c) => !subtree.includes(c)))
      const [inside] = f.unitId !== null ? [] : await db.all<[string]>(sql`SELECT d.unit_id FROM documents d JOIN units u ON u.id = d.unit_id
        WHERE d.folder_id IN (${sql.join(subtree.map((x) => sql`${x}`), sql`, `)}) ORDER BY d.date, d.id LIMIT 1`)
      fixed.set(id, { ...NONE, propertyId: f.propertyId, unitId: inside ? String(inside[0]) : null })
    }
  }
  // Unterordner am Platz ihres Ordners, von oben nach unten; ein Kreis (nur aus einem verdorbenen Stand) wird oben.
  // Die Tiefe einmal je Ordner (D4).
  const anchorNow = (f: DocumentFolder): FolderAnchor => fixed.get(f.id) ?? anchorOf(f)
  const reparent = new Set<string>()
  const depth = new Map<string, number>()
  for (const f of all) {
    const seen = new Set<string>()
    let n = 0
    for (let cur = f.parentFolderId; cur !== null; cur = byId.get(cur)?.parentFolderId ?? null) {
      if (seen.has(cur) || !byId.has(cur)) { reparent.add(f.id); break }
      seen.add(cur)
      n++
    }
    depth.set(f.id, n)
  }
  for (const f of [...all].sort((a, b) => (depth.get(a.id) ?? 0) - (depth.get(b.id) ?? 0))) {
    if (reparent.has(f.id) || f.parentFolderId === null) continue
    const parent = byId.get(f.parentFolderId)
    if (!parent) continue
    const want = anchorNow(parent)
    if (anchorKey(want) !== anchorKey(anchorNow(f))) fixed.set(f.id, want)
  }
  for (const id of reparent) await db.update(documentFolders).set({ parentFolderId: null }).where(eq(documentFolders.id, id))
  for (const [id, a] of fixed) await db.update(documentFolders).set(a).where(eq(documentFolders.id, id))
  // Dokumente, deren Bezug nicht zum Ordner passt, und Belege ohne Position im Objekt des Ordners: je eine Anweisung.
  // Der Bezug wie `bindingOf`: nur der vorderste Verweis zählt (Schaden, Gerät, Arbeit, Mietverhältnis, Wohnung).
  await db.run(sql`UPDATE documents SET folder_id = NULL WHERE folder_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM document_folders f WHERE f.id = documents.folder_id
      AND f.property_id IS documents.property_id
      AND f.damage_id IS documents.damage_id
      AND f.equipment_id IS (CASE WHEN documents.damage_id IS NULL THEN documents.equipment_id END)
      AND f.work_id IS (CASE WHEN documents.damage_id IS NULL AND documents.equipment_id IS NULL THEN documents.work_id END)
      AND f.tenancy_id IS (CASE WHEN documents.damage_id IS NULL AND documents.equipment_id IS NULL AND documents.work_id IS NULL THEN documents.tenancy_id END)
      AND f.unit_id IS (CASE WHEN documents.damage_id IS NULL AND documents.equipment_id IS NULL AND documents.work_id IS NULL AND documents.tenancy_id IS NULL THEN documents.unit_id END))`)
  await db.run(sql`UPDATE uploads SET folder_id = NULL WHERE folder_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM document_folders f WHERE f.id = uploads.folder_id AND f.property_id IN (
      SELECT c.property_id FROM cost_items c WHERE c.invoice_file = uploads.file
      UNION SELECT c.property_id FROM assessments a JOIN assessment_lines l ON l.assessment_id = a.id JOIN cost_items c ON c.id = l.cost_item_id WHERE a.file = uploads.file))`)
}

// Für Wiederherstellen und Rücksprung (`crossPropertyViolations`): was `reconcileFolders` nicht stillschweigend heilen
// soll, weil es nur aus einem verdorbenen Stand kommt.
export async function folderViolations(db: Executor): Promise<string[]> {
  const all = await db.select().from(documentFolders)
  const byId = new Map(all.map((f) => [f.id, f]))
  const out: string[] = []
  for (const f of all) {
    const parent = f.parentFolderId === null ? undefined : byId.get(f.parentFolderId)
    if (parent && anchorKey(anchorOf(parent)) !== anchorKey(anchorOf(f))) out.push(`Der Ordner „${f.name}“ liegt an einer anderen Stelle als sein übergeordneter Ordner.`)
    const ref = REF_KEYS.find((k) => f[k] !== null)
    if (ref !== undefined) {
      const owner = await ownerOf(db, ref, f[ref] as string)
      if (owner !== undefined && owner !== f.propertyId) out.push(`Der Ordner „${f.name}“ hängt an einem anderen Objekt als sein Platz.`)
    }
  }
  return out
}

// Eine Wohnung wechselt das Objekt (guardUnit): Ordner an ihr und ihren Mietverhältnissen ziehen mit.
export async function moveFoldersWithUnit(db: Executor, unitId: string, propertyId: string): Promise<void> {
  const tenancyIds = (await db.select({ id: tenancies.id }).from(tenancies).where(eq(tenancies.unitId, unitId))).map((t) => t.id)
  await db.update(documentFolders).set({ propertyId }).where(or(eq(documentFolders.unitId, unitId), ...(tenancyIds.length ? [inArray(documentFolders.tenancyId, tenancyIds)] : [])))
}
