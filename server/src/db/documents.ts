// Die Dokumentenablage lesen und schreiben (#802, #192, Entwurf 11). Ein Dokument hängt an einem Objekt, wahlweise an
// einer Wohnung oder einem Mietverhältnis darin; `subject_label` hält den Bezug in Worten, ohne Mieternamen, damit ein
// Dokument erkennbar bleibt, wenn Wohnung oder Mietverhältnis gelöscht werden (Fremdschlüssel `SET NULL`).
//
// Die Prüfungen stehen hier, vor jedem Schreiben. Die Löschsperre (11.3, `locked_until`) setzt in 0.22 nichts außer
// Testhelfern; solange sie gilt, lehnt diese Datei Löschen und jede Änderung an Art, Datum, Titel und Text ab. Den Bezug
// zu ändern bleibt erlaubt.
import { and, eq, isNull, ne, or } from 'drizzle-orm'
import type { Executor } from './client.ts'
import { isCalendarDay, requireUnchanged } from './repository.ts'
import { damages, documents, equipment, properties, tenancies, units, works } from './schema.ts'
import { nextSerial } from './serials.ts'
import { newId } from '../ids.ts'
import { WORK_KIND_LABELS } from '../../../shared/works.ts'
import { defaultPermanent, DOCUMENT_NOTE_MAX, DOCUMENT_TITLE_MAX, inTaxZipByDefault, isDocumentKind, isLocked, isRetained, OFFERED_DOCUMENT_KINDS } from '../../../shared/documents.ts'
import { germanDate } from '../../../shared/law/register.ts'
import type { DocumentKind, StoredDocument } from '../../../shared/types.ts'

export class DocumentError extends Error {
  status: 400 | 404 | 409
  // Gesetzt, wenn das Löschen nur nach Rückfrage geht (weiche Aufbewahrung)
  retained?: true
  constructor(status: 400 | 404 | 409, message: string, extra: { retained?: true } = {}) {
    super(message)
    this.status = status
    if (extra.retained) this.retained = true
  }
}

export const NO_DOCUMENT = 'Dieses Dokument gibt es nicht (mehr). Bitte laden Sie die Seite neu.'

// Der Satz der Sperre (11.3). „mindestens“, weil § 147 Abs. 3 Satz 5 AO die Frist verlängern kann (3.5).
export const lockedSentence = (until: string): string =>
  `Dieses Dokument ist mindestens bis ${germanDate(until)} aufzubewahren (§ 14b Abs. 1 UStG). Gelöscht oder geändert wurde nichts.`
export const retainedSentence = (until: string): string =>
  `Sie wollten dieses Dokument bis ${germanDate(until)} aufbewahren. Wirklich löschen?`

// ---------- Lesen ----------

const toDocument = (row: typeof documents.$inferSelect): StoredDocument => ({ ...row })

export async function readDocument(db: Executor, id: string): Promise<StoredDocument | null> {
  const [row] = await db.select().from(documents).where(eq(documents.id, id))
  return row ? toDocument(row) : null
}

// Die Dokumente eines Objekts, dazu jene ohne Objekt (nur nach der Übernahme gesperrter Dokumente, 11.4), damit sie
// sichtbar bleiben. Neueste zuerst.
export async function listDocuments(db: Executor, propertyId: string): Promise<StoredDocument[]> {
  const rows = await db.select().from(documents).where(or(eq(documents.propertyId, propertyId), isNull(documents.propertyId)))
  return rows.map(toDocument).sort((a, b) => (a.date === b.date ? (a.createdAt < b.createdAt ? 1 : -1) : a.date < b.date ? 1 : -1))
}

export async function allDocuments(db: Executor): Promise<StoredDocument[]> {
  return (await db.select().from(documents)).map(toDocument)
}

// ---------- Bezug ----------

type Subject = { propertyId: string, unitId: string | null, tenancyId: string | null, equipmentId: string | null, workId: string | null, damageId: string | null, subjectLabel: string }

const unitLabel = (name: string): string => `Wohnung ${name.trim() || 'ohne Namen'}`

// Der Bezug aus Objekt, Wohnung oder Mietverhältnis: Das Mietverhältnis bestimmt seine Wohnung, die Wohnung ihr Objekt.
// Passt eine Angabe nicht zur anderen, wird abgelehnt; nennt die Anfrage ein Objekt (`wantedProperty`), muss der Bezug
// dazu gehören.
//
// Gerät und Arbeit (#801, PR 5, Entwurf 6.3): Die Arbeit bestimmt ihr Gerät und ihre Wohnung, das Gerät seine Wohnung
// (am Haus keine). Ein Mietverhältnis gehört nicht dazu; wer beides nennt, bekommt eine 400.
//
// Schaden (#801, PR 7): Der Schaden bestimmt Wohnung und Objekt; zusammen mit Mietverhältnis, Gerät oder Arbeit 400
// (ein Dokument hat einen Bezug). Der Bezug in Worten nennt den Titel des Schadens.
export async function resolveSubject(db: Executor, wantedProperty: string | null, unitId: string | null, tenancyId: string | null, equipmentId: string | null = null, workId: string | null = null, damageId: string | null = null): Promise<Subject> {
  if (damageId !== null) {
    if (tenancyId !== null || equipmentId !== null || workId !== null) throw new DocumentError(400, 'Ein Dokument hängt an einem Schaden oder an einem anderen Bezug, nicht an beidem. Bitte wählen Sie den Bezug neu.')
    const [d] = await db.select({ propertyId: damages.propertyId, unitId: damages.unitId, title: damages.title, kind: damages.kind }).from(damages).where(eq(damages.id, damageId))
    if (!d) throw new DocumentError(404, 'Diesen Schaden gibt es nicht (mehr). Bitte laden Sie die Seite neu.')
    if (unitId !== null && unitId !== d.unitId) throw new DocumentError(400, 'Schaden und Wohnung passen nicht zusammen. Bitte wählen Sie den Bezug neu.')
    if (wantedProperty !== null && wantedProperty !== d.propertyId) throw new DocumentError(409, 'Dieser Schaden gehört zu einem anderen Objekt. Geändert wurde nichts.')
    let unitPart = ''
    if (d.unitId !== null) {
      const [u] = await db.select({ name: units.name }).from(units).where(eq(units.id, d.unitId))
      unitPart = u ? `, ${unitLabel(u.name)}` : ''
    }
    return { propertyId: d.propertyId, unitId: d.unitId, tenancyId: null, equipmentId: null, workId: null, damageId, subjectLabel: `${d.kind === 'request' ? 'Meldung' : 'Schaden'} ${d.title.trim()}${unitPart}` }
  }
  if (workId !== null || equipmentId !== null) {
    if (tenancyId !== null) throw new DocumentError(400, 'Ein Dokument hängt an einem Gerät oder an einem Mietverhältnis, nicht an beidem. Bitte wählen Sie den Bezug neu.')
    let eqId = equipmentId
    let workLabel: string | null = null
    let workUnit: string | null = null
    let workProperty: string | null = null
    if (workId !== null) {
      const [w] = await db.select({ propertyId: works.propertyId, unitId: works.unitId, equipmentId: works.equipmentId, kind: works.kind, doneOn: works.doneOn }).from(works).where(eq(works.id, workId))
      if (!w) throw new DocumentError(404, 'Diese Arbeit gibt es nicht (mehr). Bitte laden Sie die Seite neu.')
      if (eqId !== null && eqId !== w.equipmentId) throw new DocumentError(400, 'Arbeit und Gerät passen nicht zusammen. Bitte wählen Sie den Bezug neu.')
      eqId = w.equipmentId
      workLabel = `${WORK_KIND_LABELS[w.kind]} vom ${germanDate(w.doneOn)}`
      workUnit = w.unitId
      workProperty = w.propertyId
    }
    let eqLabel: string | null = null
    let eqUnit: string | null = workUnit
    let eqProperty: string | null = workProperty
    if (eqId !== null) {
      const [e] = await db.select({ propertyId: equipment.propertyId, unitId: equipment.unitId, label: equipment.label }).from(equipment).where(eq(equipment.id, eqId))
      if (!e) throw new DocumentError(404, 'Diese Ausstattung gibt es nicht (mehr). Bitte laden Sie die Seite neu.')
      eqLabel = e.label.trim()
      eqUnit = e.unitId
      eqProperty = e.propertyId
    }
    const propertyId = eqProperty as string
    if (unitId !== null && unitId !== eqUnit) throw new DocumentError(400, 'Gerät bzw. Arbeit und Wohnung passen nicht zusammen. Bitte wählen Sie den Bezug neu.')
    if (wantedProperty !== null && wantedProperty !== propertyId) throw new DocumentError(409, 'Dieses Gerät bzw. diese Arbeit gehört zu einem anderen Objekt. Geändert wurde nichts.')
    let unitPart = ''
    if (eqUnit !== null) {
      const [u] = await db.select({ name: units.name }).from(units).where(eq(units.id, eqUnit))
      unitPart = u ? `, ${unitLabel(u.name)}` : ''
    }
    const label = [workLabel, eqLabel].filter((x): x is string => x !== null).join(', ')
    return { propertyId, unitId: eqUnit, tenancyId: null, equipmentId: eqId, workId, damageId: null, subjectLabel: `${workLabel ? 'Arbeit' : 'Ausstattung'} ${label}${unitPart}` }
  }
  if (tenancyId !== null) {
    const [t] = await db.select({ unitId: tenancies.unitId, start: tenancies.start, end: tenancies.end, unitName: units.name, propertyId: units.propertyId })
      .from(tenancies).innerJoin(units, eq(tenancies.unitId, units.id)).where(eq(tenancies.id, tenancyId))
    if (!t) throw new DocumentError(404, 'Dieses Mietverhältnis gibt es nicht (mehr). Bitte laden Sie die Seite neu.')
    if (unitId !== null && unitId !== t.unitId) throw new DocumentError(400, 'Mietverhältnis und Wohnung passen nicht zusammen. Bitte wählen Sie den Bezug neu.')
    if (wantedProperty !== null && wantedProperty !== t.propertyId) throw new DocumentError(409, 'Dieses Mietverhältnis gehört zu einem anderen Objekt. Geändert wurde nichts.')
    const label = `Mietverhältnis ${unitLabel(t.unitName)}${t.start ? `, ab ${germanDate(t.start)}` : ''}${t.end ? ` bis ${germanDate(t.end)}` : ''}`
    return { propertyId: t.propertyId, unitId: t.unitId, tenancyId, equipmentId: null, workId: null, damageId: null, subjectLabel: label }
  }
  if (unitId !== null) {
    const [u] = await db.select({ name: units.name, propertyId: units.propertyId }).from(units).where(eq(units.id, unitId))
    if (!u) throw new DocumentError(404, 'Diese Wohnung gibt es nicht (mehr). Bitte laden Sie die Seite neu.')
    if (wantedProperty !== null && wantedProperty !== u.propertyId) throw new DocumentError(409, 'Diese Wohnung gehört zu einem anderen Objekt. Geändert wurde nichts.')
    return { propertyId: u.propertyId, unitId, tenancyId: null, equipmentId: null, workId: null, damageId: null, subjectLabel: unitLabel(u.name) }
  }
  if (wantedProperty === null) throw new DocumentError(400, 'Zu welchem Objekt gehört das Dokument? Bitte wählen Sie ein Objekt.')
  const [p] = await db.select({ name: properties.name }).from(properties).where(eq(properties.id, wantedProperty))
  if (!p) throw new DocumentError(404, 'Dieses Objekt gibt es nicht (mehr). Bitte laden Sie die Seite neu.')
  return { propertyId: wantedProperty, unitId: null, tenancyId: null, equipmentId: null, workId: null, damageId: null, subjectLabel: `Objekt ${p.name.trim() || 'ohne Namen'}` }
}

// ---------- Prüfen ----------

const fieldOf = (body: Record<string, unknown>, key: string): { given: boolean, value: unknown } =>
  Object.hasOwn(body, key) ? { given: true, value: body[key] } : { given: false, value: undefined }

const optionalId = (value: unknown): string | null => (typeof value === 'string' && value !== '' ? value : null)

function kindOf(value: unknown): DocumentKind {
  if (!isDocumentKind(value) || !OFFERED_DOCUMENT_KINDS.includes(value)) {
    throw new DocumentError(400, 'Bitte wählen Sie die Art des Dokuments aus der Liste.')
  }
  return value
}
function dateOf(value: unknown): string {
  if (typeof value !== 'string' || !isCalendarDay(value)) throw new DocumentError(400, 'Das Datum des Dokuments fehlt oder ist kein Datum. Bitte wählen Sie es im Kalender.')
  return value
}
function titleOf(value: unknown): string {
  const title = typeof value === 'string' ? value.trim() : ''
  if (title === '') throw new DocumentError(400, 'Bitte geben Sie dem Dokument einen Titel.')
  if (title.length > DOCUMENT_TITLE_MAX) throw new DocumentError(400, `Der Titel ist zu lang (höchstens ${DOCUMENT_TITLE_MAX} Zeichen).`)
  return title
}
function noteOf(value: unknown): string {
  const text = typeof value === 'string' ? value.trim() : ''
  if (text === '') throw new DocumentError(400, 'Die Notiz ist leer. Bitte schreiben Sie den Text hinein.')
  if (text.length > DOCUMENT_NOTE_MAX) throw new DocumentError(400, `Die Notiz ist zu lang (höchstens ${DOCUMENT_NOTE_MAX.toLocaleString('de-DE')} Zeichen).`)
  return text
}
function retainOf(value: unknown): string | null {
  if (value === null || value === undefined || value === '') return null
  if (typeof value !== 'string' || !isCalendarDay(value)) throw new DocumentError(400, '„Aufbewahren bis“ ist kein Datum. Bitte wählen Sie es im Kalender oder lassen Sie das Feld leer.')
  return value
}
function taxZipOf(value: unknown, kind: DocumentKind): boolean {
  if (value === undefined || value === null || value === '') return inTaxZipByDefault(kind)
  if (typeof value === 'boolean') return value
  if (value === 'true' || value === '1') return true
  if (value === 'false' || value === '0') return false
  throw new DocumentError(400, '„Ins Steuer-ZIP“ ist ja oder nein.')
}

function permanentOf(value: unknown, kind: DocumentKind): boolean {
  if (value === undefined || value === null || value === '') return defaultPermanent(kind)
  if (typeof value === 'boolean') return value
  if (value === 'true' || value === '1') return true
  if (value === 'false' || value === '0') return false
  throw new DocumentError(400, '„Gilt dauerhaft“ ist ja oder nein.')
}
// „Gilt bis“ (Entwurf 6): nur an einem dauerhaften Dokument und nicht vor seinem Datum.
function validUntilOf(value: unknown, permanent: boolean, date: string): string | null {
  if (value === null || value === undefined || value === '') return null
  if (typeof value !== 'string' || !isCalendarDay(value)) throw new DocumentError(400, '„Gilt bis“ ist kein Datum. Bitte wählen Sie es im Kalender oder lassen Sie das Feld leer.')
  if (!permanent) throw new DocumentError(400, '„Gilt bis“ gibt es nur an einem Dokument, das dauerhaft gilt. Setzen Sie „Gilt dauerhaft“ oder lassen Sie das Feld leer.')
  if (value < date) throw new DocumentError(400, '„Gilt bis“ liegt vor dem Datum des Dokuments. Bitte prüfen Sie beide Angaben.')
  return value
}

// Die Datei eines neuen Dokuments, wie die Route sie geschrieben hat.
export type DocumentFile = { file: string, originalName: string, mimeType: string, sizeBytes: number, sha256: string }

// Prüft den Rumpf eines neuen Dokuments ohne zu schreiben; `file` ist `null` bei einer Notiz.
export async function prepareDocument(db: Executor, wantedProperty: string | null, body: Record<string, unknown>, hasFile: boolean): Promise<{ kind: DocumentKind, subject: Subject, date: string, title: string | null, text: string | null, inTaxZip: boolean, retainUntil: string | null, permanent: boolean, validUntil: string | null }> {
  const kind = kindOf(body.kind)
  if (kind === 'notiz' && hasFile) throw new DocumentError(400, 'Eine Notiz hat keine Datei. Wählen Sie eine andere Art oder lassen Sie die Datei weg.')
  if (kind !== 'notiz' && !hasFile) throw new DocumentError(400, 'Es fehlt die Datei. Bitte wählen Sie sie über „Datei“ aus.')
  const subject = await resolveSubject(db, wantedProperty, optionalId(body.unitId), optionalId(body.tenancyId), optionalId(body.equipmentId), optionalId(body.workId), optionalId(body.damageId))
  const rawTitle = typeof body.title === 'string' ? body.title.trim() : ''
  const date = dateOf(body.date)
  const permanent = permanentOf(body.permanent, kind)
  return {
    kind,
    subject,
    date,
    title: rawTitle === '' ? null : titleOf(rawTitle),
    text: kind === 'notiz' ? noteOf(body.text) : null,
    inTaxZip: taxZipOf(body.inTaxZip, kind),
    retainUntil: retainOf(body.retainUntil),
    permanent,
    validUntil: validUntilOf(body.validUntil, permanent, date),
  }
}

// Der Titel aus dem Dateinamen ohne Endung, wenn keiner angegeben ist (10.5: „vorbelegt aus Dateiname“).
export const titleFromName = (name: string): string => {
  const stem = name.normalize('NFC').replace(/\.[^.]{1,10}$/, '').replace(/[_]+/g, ' ').trim()
  return (stem || 'Dokument').slice(0, DOCUMENT_TITLE_MAX)
}

export async function insertDocument(db: Executor, id: string, prepared: Awaited<ReturnType<typeof prepareDocument>>, file: DocumentFile | null, createdAt: string, generatedRef: string | null = null): Promise<StoredDocument> {
  const title = prepared.title ?? (file ? titleFromName(file.originalName) : prepared.kind === 'notiz' ? 'Notiz' : 'Dokument')
  const row: StoredDocument = {
    id,
    propertyId: prepared.subject.propertyId,
    unitId: prepared.subject.unitId,
    tenancyId: prepared.subject.tenancyId,
    equipmentId: prepared.subject.equipmentId,
    workId: prepared.subject.workId,
    damageId: prepared.subject.damageId,
    subjectLabel: prepared.subject.subjectLabel,
    kind: prepared.kind,
    date: prepared.date,
    title,
    file: file?.file ?? null,
    originalName: file?.originalName ?? null,
    mimeType: file?.mimeType ?? null,
    sizeBytes: file?.sizeBytes ?? null,
    sha256: file?.sha256 ?? null,
    text: prepared.text,
    issuedInvoiceNumber: null,
    lockedUntil: null,
    lockRule: null,
    retainUntil: prepared.retainUntil,
    retainRule: prepared.retainUntil === null ? null : 'user',
    inTaxZip: prepared.inTaxZip,
    createdAt,
    folderId: null,
    // Belegnummer und „gilt dauerhaft“ (#802, Entwurf 6, 7.1): die Nummer beim Ablegen, dauerhaft nach Wahl, sonst nach der Art.
    serial: await nextSerial(db),
    permanent: prepared.permanent,
    validUntil: prepared.validUntil,
    generatedRef,
  }
  await db.insert(documents).values(row)
  return row
}

// Ändern: Art, Datum, Titel, Text, Bezug, Steuer-ZIP, Aufbewahrung und „gilt dauerhaft“ samt Ende. Die Datei wechselt nicht (löschen und neu
// ablegen). Zwischen Notiz und Datei wechselt die Art nicht. Unter Sperre nur der Bezug und der Haken fürs Steuer-ZIP.
// Trägt der Rumpf `ifUnchanged` (Entwurf 12.2), muss das Dokument dem gesehenen Stand gleichen (`requireUnchanged`).
export async function updateDocument(db: Executor, id: string, wantedProperty: string | null, body: Record<string, unknown>, today: string): Promise<StoredDocument | null> {
  const current = await readDocument(db, id)
  if (!current) return null
  const kindField = fieldOf(body, 'kind')
  const kind = kindField.given ? kindOf(kindField.value) : current.kind
  if ((kind === 'notiz') !== (current.kind === 'notiz')) {
    throw new DocumentError(400, current.kind === 'notiz' ? 'Eine Notiz bleibt eine Notiz. Legen Sie die Datei bitte als neues Dokument ab.' : 'Ein Dokument mit Datei wird keine Notiz. Legen Sie die Notiz bitte neu an.')
  }
  const date = fieldOf(body, 'date').given ? dateOf(body.date) : current.date
  const title = fieldOf(body, 'title').given ? titleOf(body.title) : current.title
  const text = kind === 'notiz' && fieldOf(body, 'text').given ? noteOf(body.text) : current.text
  if (current.lockedUntil !== null && isLocked(current, today) && (kind !== current.kind || date !== current.date || title !== current.title || text !== current.text)) {
    throw new DocumentError(409, lockedSentence(current.lockedUntil))
  }
  const subjectGiven = ['unitId', 'tenancyId', 'equipmentId', 'workId', 'damageId'].some((k) => fieldOf(body, k).given)
  // Nennt der Rumpf nur einen Teil des Bezugs, gilt der Rest wie gespeichert nicht weiter: Der Bezug wird ganz neu gewählt.
  const subject: Subject | null = subjectGiven
    ? await resolveSubject(db, wantedProperty ?? current.propertyId, optionalId(body.unitId), optionalId(body.tenancyId), optionalId(body.equipmentId), optionalId(body.workId), optionalId(body.damageId))
    : null
  if (subject && current.propertyId !== null && subject.propertyId !== current.propertyId) {
    throw new DocumentError(409, 'Ein Dokument wechselt nicht in ein anderes Objekt. Legen Sie es dort bitte neu ab.')
  }
  const retainField = fieldOf(body, 'retainUntil')
  const retainUntil = retainField.given ? retainOf(retainField.value) : current.retainUntil
  // „Gilt dauerhaft“ und „gilt bis“ ordnen nur ein wie der Haken fürs Steuer-ZIP, auch unter Sperre. Nicht mehr dauerhaft
  // nimmt das Ende mit, wenn der Rumpf keines nennt.
  const permanentField = fieldOf(body, 'permanent')
  const permanent = permanentField.given ? permanentOf(permanentField.value, kind) : current.permanent
  const validField = fieldOf(body, 'validUntil')
  const validUntil = validField.given ? validUntilOf(validField.value, permanent, date)
    : permanent ? validUntilOf(current.validUntil, permanent, date) : null
  const next: StoredDocument = {
    ...current,
    kind,
    date,
    title,
    text,
    ...(subject ? { propertyId: subject.propertyId, unitId: subject.unitId, tenancyId: subject.tenancyId, equipmentId: subject.equipmentId, workId: subject.workId, damageId: subject.damageId, subjectLabel: subject.subjectLabel } : {}),
    inTaxZip: fieldOf(body, 'inTaxZip').given ? taxZipOf(body.inTaxZip, kind) : current.inTaxZip,
    retainUntil,
    retainRule: retainUntil === null ? null : retainField.given ? 'user' : current.retainRule,
    permanent,
    validUntil,
  }
  requireUnchanged('Das Dokument', current, next, body)
  const { id: _id, ...values } = next
  await db.update(documents).set(values).where(eq(documents.id, id))
  return next
}

// Löschen: unter Sperre nie; in der weichen Aufbewahrung nur mit `confirmed`. Liefert den Dateinamen für den Papierkorb.
export async function removeDocument(db: Executor, id: string, today: string, confirmed: boolean): Promise<{ file: string | null } | null> {
  const current = await readDocument(db, id)
  if (!current) return null
  if (current.lockedUntil !== null && isLocked(current, today)) throw new DocumentError(409, lockedSentence(current.lockedUntil))
  if (!confirmed && current.retainUntil !== null && isRetained(current, today)) throw new DocumentError(409, retainedSentence(current.retainUntil), { retained: true })
  await db.delete(documents).where(eq(documents.id, id))
  return { file: current.file }
}

// Wie viele Dokumente an einem Objekt hängen (Löschen eines Objekts, `propertyContents`).
export async function countDocumentsOf(db: Executor, propertyId: string): Promise<number> {
  return (await db.select({ id: documents.id }).from(documents).where(eq(documents.propertyId, propertyId))).length
}
// Wie viele an einer Wohnung oder ihren Mietverhältnissen hängen (Rückfrage beim Löschen der Wohnung).
export async function countDocumentsOfUnit(db: Executor, unitId: string): Promise<number> {
  const tenancyIds = (await db.select({ id: tenancies.id }).from(tenancies).where(eq(tenancies.unitId, unitId))).map((t) => t.id)
  const rows = await db.select({ id: documents.id }).from(documents)
    .where(or(eq(documents.unitId, unitId), ...tenancyIds.map((t) => eq(documents.tenancyId, t))))
  return rows.length
}

// Eine Wohnung zieht in ein anderes Objekt um (guardUnit): Ihre Dokumente und die ihrer Mietverhältnisse ziehen mit.
export async function moveDocumentsWithUnit(db: Executor, unitId: string, propertyId: string): Promise<void> {
  const tenancyIds = (await db.select({ id: tenancies.id }).from(tenancies).where(eq(tenancies.unitId, unitId))).map((t) => t.id)
  await db.update(documents).set({ propertyId }).where(or(eq(documents.unitId, unitId), ...tenancyIds.map((t) => eq(documents.tenancyId, t))))
}

// Ein Gerät wechselt die Wohnung oder eine Arbeit Gerät bzw. Ort (#801, PR 5): Die Dokumente daran ziehen mit, Wohnung
// und Bezug in Worten werden neu bestimmt. Ein Dokument an einer Arbeit folgt der Arbeit, eines nur am Gerät dem Gerät.
export async function followSubjects(db: Executor, equipmentIds: readonly string[], workIds: readonly string[]): Promise<void> {
  if (equipmentIds.length === 0 && workIds.length === 0) return
  const rows = await db.select({ id: documents.id, equipmentId: documents.equipmentId, workId: documents.workId }).from(documents)
    .where(or(...equipmentIds.map((e) => eq(documents.equipmentId, e)), ...workIds.map((w) => eq(documents.workId, w))))
  for (const r of rows) {
    const subject = await resolveSubject(db, null, null, null, r.workId === null ? r.equipmentId : null, r.workId)
    await db.update(documents).set({ propertyId: subject.propertyId, unitId: subject.unitId, equipmentId: subject.equipmentId, subjectLabel: subject.subjectLabel })
      .where(eq(documents.id, r.id))
  }
}

// Ein Schaden wechselt Wohnung oder Titel (#801, PR 7): Die Dokumente daran bekommen Wohnung und Bezug in Worten neu.
export async function followDamageDocuments(db: Executor, damageIds: readonly string[]): Promise<void> {
  if (damageIds.length === 0) return
  const rows = await db.select({ id: documents.id, damageId: documents.damageId }).from(documents).where(or(...damageIds.map((d) => eq(documents.damageId, d))))
  for (const r of rows) {
    const subject = await resolveSubject(db, null, null, null, null, null, r.damageId)
    await db.update(documents).set({ propertyId: subject.propertyId, unitId: subject.unitId, subjectLabel: subject.subjectLabel }).where(eq(documents.id, r.id))
  }
}

// Dokumente der Wohnung, deren Gerät oder Arbeit nicht (mehr) in ihr ist (ein Stand von vor dem Mitziehen, `followSubjects`).
// Sie blieben beim Verschieben der Wohnung am Gerät bzw. an der Arbeit des bisherigen Objekts hängen.
export async function countDocumentsAttachedElsewhere(db: Executor, unitId: string): Promise<number> {
  const viaEquipment = await db.select({ id: documents.id }).from(documents).innerJoin(equipment, eq(documents.equipmentId, equipment.id))
    .where(and(eq(documents.unitId, unitId), or(isNull(equipment.unitId), ne(equipment.unitId, unitId))))
  const viaWork = await db.select({ id: documents.id }).from(documents).innerJoin(works, eq(documents.workId, works.id))
    .where(and(eq(documents.unitId, unitId), or(isNull(works.unitId), ne(works.unitId, unitId))))
  const viaDamage = await db.select({ id: documents.id }).from(documents).innerJoin(damages, eq(documents.damageId, damages.id))
    .where(and(eq(documents.unitId, unitId), or(isNull(damages.unitId), ne(damages.unitId, unitId))))
  return new Set([...viaEquipment, ...viaWork, ...viaDamage].map((r) => r.id)).size
}

// Dokumente, deren Wohnung oder Mietverhältnis zu einem anderen Objekt gehört als das Dokument (Sicherheitsnetz des
// Rücksprungs und des Einspielens, `crossPropertyViolations`).
export async function documentViolations(db: Executor): Promise<string[]> {
  const viaUnit = await db.select({ title: documents.title }).from(documents).innerJoin(units, eq(documents.unitId, units.id))
    .where(or(isNull(documents.propertyId), ne(documents.propertyId, units.propertyId)))
  const viaTenancy = await db.select({ title: documents.title }).from(documents).innerJoin(tenancies, eq(documents.tenancyId, tenancies.id)).innerJoin(units, eq(tenancies.unitId, units.id))
    .where(or(isNull(documents.propertyId), ne(documents.propertyId, units.propertyId)))
  const viaEquipment = await db.select({ title: documents.title }).from(documents).innerJoin(equipment, eq(documents.equipmentId, equipment.id))
    .where(or(isNull(documents.propertyId), ne(documents.propertyId, equipment.propertyId)))
  const viaWork = await db.select({ title: documents.title }).from(documents).innerJoin(works, eq(documents.workId, works.id))
    .where(or(isNull(documents.propertyId), ne(documents.propertyId, works.propertyId)))
  const viaDamage = await db.select({ title: documents.title }).from(documents).innerJoin(damages, eq(documents.damageId, damages.id))
    .where(or(isNull(documents.propertyId), ne(documents.propertyId, damages.propertyId)))
  return [
    ...viaEquipment.map((d) => `Das Dokument „${d.title}“ hängt an einer Ausstattung eines anderen Objekts.`),
    ...viaDamage.map((d) => `Das Dokument „${d.title}“ hängt an einem Schaden eines anderen Objekts.`),
    ...viaWork.map((d) => `Das Dokument „${d.title}“ hängt an einer Arbeit eines anderen Objekts.`),
    ...viaUnit.map((d) => `Das Dokument „${d.title}“ hängt an einer Wohnung eines anderen Objekts.`),
    ...viaTenancy.map((d) => `Das Dokument „${d.title}“ hängt an einem Mietverhältnis eines anderen Objekts.`),
  ]
}

// Einträge „von Mietfuchs“ (#802, Entwurf 14.2): Was Mietfuchs erzeugt, steht beim Mietverhältnis als Dokument ohne Datei,
// mit Nummer; „Öffnen“ zeigt die Druckansicht aus dem gespeicherten Stand. Je ausdrücklichem Schritt eine Fassung
// (`generated_ref` = Art, Kennung des Schritts, Zeitpunkt, dazu nach `#` wohin die Druckansicht führt: `nk=<Zeitraum>` bzw.
// `heizung=<Anlage>|<Heizperiode>|<Zeitraum, in dem sie endet>`; ältere Einträge ohne Zusatz zeigen den Zeitraum der
// Seitenleiste). Jeder Schritt hat eine neue Kennung (Abschluss, Versand eines Verlangens), eine Sperre gegen doppelte
// Einträge braucht es deshalb nicht: Jede neue Fassung bekommt einen Eintrag. Vorschau und Druck rufen das nie. Ins
// Steuer-ZIP kommt der Eintrag immer (als Zeile im Inhaltsverzeichnis, mit PDF auch als Datei).
// Bezug: das Mietverhältnis, beim Brief an einen Dienstleister (#1228) die Arbeit oder das Objekt.
// `inTaxZip`: ein freier Brief (#1226) gehört nicht zur Steuer, alles andere ohne Angabe schon.
export type GeneratedRef = { kind: 'abrechnung' | 'schreiben', refId: string, at: string, tenancyId?: string, workId?: string, propertyId?: string, date: string, title: string, target?: string, inTaxZip?: boolean }

export async function fileGenerated(db: Executor, ref: GeneratedRef): Promise<StoredDocument> {
  const generatedRef = `${ref.kind}:${ref.refId}:${ref.at}${ref.target ? `#${ref.target}` : ''}`
  const subject = await resolveSubject(db, ref.propertyId ?? null, null, ref.tenancyId ?? null, null, ref.workId ?? null)
  const prepared = {
    kind: ref.kind, subject, date: ref.date, title: ref.title.slice(0, DOCUMENT_TITLE_MAX), text: null, inTaxZip: ref.inTaxZip ?? true,
    retainUntil: null, permanent: defaultPermanent(ref.kind), validUntil: null,
  }
  return insertDocument(db, newId(), prepared, null, ref.at, generatedRef)
}

// „PDF dazulegen“: nur an einen Eintrag „von Mietfuchs“, der noch keine Datei hat (sonst 409); die Nummer bleibt.
export async function attachGeneratedFile(db: Executor, id: string, file: DocumentFile): Promise<StoredDocument | null> {
  const current = await readDocument(db, id)
  if (!current) return null
  if (current.generatedRef === null) throw new DocumentError(409, 'Eine PDF lässt sich nur an einen Eintrag „von Mietfuchs“ dazulegen. Legen Sie die Datei bitte als neues Dokument ab.')
  if (current.file !== null) throw new DocumentError(409, 'An diesem Eintrag liegt schon eine PDF. Eine andere Fassung legen Sie bitte als neues Dokument ab.')
  await db.update(documents).set({ file: file.file, originalName: file.originalName, mimeType: file.mimeType, sizeBytes: file.sizeBytes, sha256: file.sha256 }).where(eq(documents.id, id))
  return { ...current, ...file }
}
