// Das Ablagefenster der Dokumente (#802, Entwurf 10.5 und 11), ohne DOM, damit es prüfbar bleibt (documentForm.test.ts).
// Das Fenster (components/DocumentDrawer.tsx) und die Listen rendern nur. Arten, Grenzen und Regeln stehen in
// shared/documents.ts, Sperre und Aufbewahrung prüft der Server noch einmal.
import { isFiledLetter } from '../../shared/freeLetter.ts'
import { defaultPermanent, DOCUMENT_KIND_LABELS, DOCUMENT_NOTE_MAX, DOCUMENT_TITLE_MAX, OFFERED_DOCUMENT_KINDS, inTaxZipByDefault, isLocked, isRetained, looksLikeInvoice } from '../../shared/documents.ts'
import type { Damage, DocumentKind, StoredDocument, Tenancy, Unit, WorkEntry } from '../../shared/types.ts'
import { WORK_KIND_LABELS } from '../../shared/works.ts'
import { fmtDate } from './api'
import { clipLabel } from './damageForm'
import type { Checked, Problem } from './formProblems'
import { unitText } from './unitText'

export type DocumentField = 'kind' | 'file' | 'date' | 'title' | 'text' | 'retainUntil' | 'validUntil' | 'place'

export type DocumentFormState = {
  // Leer beim Ablegen ohne passende Vorbelegung: Die Art ist dann zu wählen (Pflicht).
  kind: DocumentKind | ''
  // Eine selbst gewählte Art bleibt, wenn danach ein Bild gewählt wird.
  kindTouched?: boolean
  date: string
  title: string
  // Ein selbst eingegebener Titel bleibt, wenn danach eine Datei gewählt wird.
  titleTouched: boolean
  text: string
  inTaxZip: boolean
  // Ein selbst gesetzter Haken bleibt, wenn danach die Art wechselt.
  inTaxZipTouched: boolean
  // „Aufbewahren bis“ (weiche Aufbewahrung, Entwurf 11.3): leer heißt ohne; Löschen fragt bis dahin nach.
  retainUntil: string
  // „Gilt dauerhaft“ (Unterlagen, Entwurf 6): vorbelegt nach Art, ein selbst gesetzter Haken bleibt beim Wechsel der Art.
  permanent: boolean
  permanentTouched: boolean
  // „Gilt bis“: nur dauerhaft, leer heißt ohne Ende (der Mietvertrag endet ohnehin mit dem Mietverhältnis).
  validUntil: string
  // Ein selbst gesetztes Datum bleibt; sonst folgt es dem Kontext bzw. dem Dateinamen (documentBatch.ts).
  dateTouched?: boolean
  // Der Tag der Arbeit bzw. „bemerkt am“ des Schadens, an dem abgelegt wird; er geht dem Dateinamen vor.
  contextDate?: string | null
}

// Jeder Wert, den das Formular halten kann, steht in der Liste (client/CLAUDE.md, Selects).
export const DOCUMENT_KIND_OPTIONS: readonly { value: DocumentKind; label: string }[] =
  OFFERED_DOCUMENT_KINDS.map((value) => ({ value, label: DOCUMENT_KIND_LABELS[value] }))

export const documentKindLabel = (kind: DocumentKind): string => DOCUMENT_KIND_LABELS[kind]

// Ohne Art leer: Mietfuchs rät keine Art, die nicht aus dem Ort oder der Datei folgt (Praxisprüfung zu #802: vorher stand
// immer „Mietvertrag“ mit Haken fürs Steuer-ZIP, auch am Schaden, und ein Foto landete unter „Verträge“).
export function emptyDocumentForm(today: string, kind: DocumentKind | '' = '', contextDate: string | null = null): DocumentFormState {
  return {
    kind, kindTouched: false, date: contextDate ?? today, dateTouched: false, contextDate, title: '', titleTouched: false, text: '',
    inTaxZip: kind !== '' && inTaxZipByDefault(kind), inTaxZipTouched: false, retainUntil: '',
    permanent: kind !== '' && defaultPermanent(kind), permanentTouched: false, validUntil: '',
  }
}

// Beim Ablegen: eine leere Wahl vorne, solange keine Art gewählt ist (wie das Feld „Ziel“; der angezeigte Wert ist der
// gespeicherte, client/CLAUDE.md).
export function newDocumentKindOptions(kind: DocumentKind | ''): readonly { value: DocumentKind | ''; label: string }[] {
  return kind === '' ? [{ value: '', label: 'Bitte wählen' }, ...DOCUMENT_KIND_OPTIONS] : DOCUMENT_KIND_OPTIONS
}

// Die Art, die der Ort nahelegt (Bezug wie `subjectOf`): am Schaden ein Foto, an einer Prüfung oder Wartung (Arbeit dieser
// Art oder „Dokument anlegen“ an einer Prüfpflicht) der Prüfnachweis, in der Akte eines Mietverhältnisses der Mietvertrag,
// solange keiner abgelegt ist. Sonst keine (die Art ist dann zu wählen). Rechnungen bietet die Ablage in 0.22 nicht an
// (`OFFERED_DOCUMENT_KINDS`), sie gehören in den Belegeingang; deshalb bei einer Reparatur keine Vorbelegung.
export function documentKindFor(subject: string, ctx: { works?: readonly Pick<WorkEntry, 'id' | 'kind'>[]; damages?: readonly Pick<Damage, 'id' | 'kind'>[]; duty?: boolean; contractFiled?: boolean } = {}): DocumentKind | '' {
  const [where, id] = [subject.slice(0, 2), subject.slice(2)]
  // An einer Meldung (#893) keine Vorbelegung: Ein Nachschlüssel braucht kein Foto (Durchsicht K1).
  if (where === 'd:') return ctx.damages?.find((d) => d.id === id)?.kind === 'request' ? '' : 'foto'
  if (where === 'w:') {
    const kind = ctx.works?.find((w) => w.id === id)?.kind
    return kind === 'inspection' || kind === 'maintenance' ? 'pruefnachweis' : ''
  }
  if (where === 'e:') return ctx.duty ? 'pruefnachweis' : ''
  if (where === 't:') return ctx.contractFiled === false ? 'mietvertrag' : ''
  return ''
}

const IMAGE_NAME = /\.(jpe?g|png|gif|webp|heic|heif|tiff?|bmp)$/i
export const isImageFile = (name: string, type: string): boolean => type.startsWith('image/') || IMAGE_NAME.test(name)

// Wie der Server (`titleFromName`): ohne Endung, Unterstriche als Leerzeichen.
export const titleFromFileName = (name: string): string =>
  name.normalize('NFC').replace(/\.[^.]{1,10}$/, '').replace(/_+/g, ' ').trim().slice(0, DOCUMENT_TITLE_MAX)

// Ein Bild wird ein Foto, solange die Art leer ist; der Haken folgt der Art. Eine Art, die der Ort vorbelegt
// (Mietvertrag in der Akte, Prüfnachweis an der Prüfung), bleibt: Das Handyfoto des Papiervertrags ist ein Mietvertrag.
export function withFile(form: DocumentFormState, fileName: string, type = ''): DocumentFormState {
  const titled = form.titleTouched ? form : { ...form, title: titleFromFileName(fileName) }
  if (form.kindTouched || form.kind !== '' || !isImageFile(fileName, type)) return titled
  return { ...titled, kind: 'foto', inTaxZip: form.inTaxZipTouched ? form.inTaxZip : inTaxZipByDefault('foto'), ...followPermanent(form, 'foto') }
}

// „Gilt dauerhaft“ folgt der Art, solange er nicht selbst gesetzt ist; nicht mehr dauerhaft nimmt das Ende mit.
function followPermanent(form: DocumentFormState, kind: DocumentKind): Pick<DocumentFormState, 'permanent' | 'validUntil'> {
  const permanent = form.permanentTouched ? form.permanent : defaultPermanent(kind)
  return { permanent, validUntil: permanent ? form.validUntil : '' }
}

export function withKind(form: DocumentFormState, kind: DocumentKind): DocumentFormState {
  return { ...form, kind, kindTouched: true, inTaxZip: form.inTaxZipTouched ? form.inTaxZip : inTaxZipByDefault(kind), ...followPermanent(form, kind) }
}

// Der Haken „Gilt dauerhaft“ von Hand; ohne ihn gibt es kein Ende.
export function withPermanent(form: DocumentFormState, permanent: boolean): DocumentFormState {
  return { ...form, permanent, permanentTouched: true, validUntil: permanent ? form.validUntil : '' }
}

// Der Rumpf als Felder eines Formulars (multipart, deshalb Text). Der Bezug kommt vom Aufrufer dazu.
// „Gilt dauerhaft“ nur, wenn selbst gesetzt; sonst belegt ihn der Server nach der Art vor (dasselbe Ergebnis).
export type DocumentBody = { kind: DocumentKind; date: string; title: string; inTaxZip: 'true' | 'false'; text?: string; retainUntil?: string; permanent?: 'true' | 'false'; validUntil?: string }

const DAY = /^\d{4}-\d{2}-\d{2}$/

// Was Ablegen und Ändern gleich prüfen: Datum, Länge des Titels, Text der Notiz, „Aufbewahren bis“.
function commonProblems(form: DocumentFormState): Problem<DocumentField>[] {
  const problems: Problem<DocumentField>[] = []
  const note = form.kind === 'notiz'
  if (!DAY.test(form.date)) problems.push({ field: 'date', short: 'Datum fehlt', text: 'Dokument: Geben Sie das Datum des Dokuments ein.' })
  if (form.title.trim().length > DOCUMENT_TITLE_MAX) problems.push({ field: 'title', short: 'Titel zu lang', text: `Dokument: Der Titel hat mehr als ${DOCUMENT_TITLE_MAX} Zeichen.` })
  if (note && form.text.trim() === '') problems.push({ field: 'text', short: 'Text fehlt', text: 'Notiz: Schreiben Sie den Text der Notiz.' })
  if (note && form.text.trim().length > DOCUMENT_NOTE_MAX) problems.push({ field: 'text', short: 'Text zu lang', text: `Notiz: Der Text hat mehr als ${DOCUMENT_NOTE_MAX} Zeichen.` })
  if (form.retainUntil !== '' && !DAY.test(form.retainUntil)) {
    problems.push({ field: 'retainUntil', short: 'Datum ungültig', text: 'Dokument: „Aufbewahren bis“ ist kein Datum. Wählen Sie es im Kalender oder lassen Sie das Feld leer.' })
  }
  if (form.validUntil !== '') {
    if (!DAY.test(form.validUntil)) problems.push({ field: 'validUntil', short: 'Datum ungültig', text: 'Dokument: „Gilt bis“ ist kein Datum. Wählen Sie es im Kalender oder lassen Sie das Feld leer.' })
    else if (!form.permanent) problems.push({ field: 'validUntil', short: 'Nur dauerhaft', text: 'Dokument: „Gilt bis“ gibt es nur mit „Gilt dauerhaft“.' })
    else if (DAY.test(form.date) && form.validUntil < form.date) problems.push({ field: 'validUntil', short: 'Vor dem Datum', text: 'Dokument: „Gilt bis“ liegt vor dem Datum des Dokuments.' })
  }
  return problems
}

export function documentFormBody(form: DocumentFormState, hasFile: boolean): Checked<DocumentBody, DocumentField> {
  const note = form.kind === 'notiz'
  const problems: Problem<DocumentField>[] = []
  if (form.kind === '') problems.push({ field: 'kind', short: 'Art fehlt', text: 'Dokument: Wählen Sie die Art des Dokuments.' })
  if (!note && !hasFile) problems.push({ field: 'file', short: 'Datei fehlt', text: 'Dokument: Wählen Sie die Datei über „Datei“ aus.' })
  problems.push(...commonProblems(form))
  if (problems.length > 0 || form.kind === '') return { problems }
  const body: DocumentBody = { kind: form.kind, date: form.date, title: form.title.trim(), inTaxZip: form.inTaxZip ? 'true' : 'false' }
  if (note) body.text = form.text.trim()
  if (form.retainUntil !== '') body.retainUntil = form.retainUntil
  if (form.permanentTouched) body.permanent = form.permanent ? 'true' : 'false'
  if (form.permanent && form.validUntil !== '') body.validUntil = form.validUntil
  return { body }
}

// ---------- Bearbeiten (Durchsicht S5, Entwurf 12.2) ----------

// Das Formular aus dem gespeicherten Dokument; Titel und Haken gelten als gesetzt, sie folgen keiner Datei und Art mehr.
export function formFromDocument(doc: StoredDocument): DocumentFormState {
  return {
    kind: doc.kind, kindTouched: true, date: doc.date, title: doc.title, titleTouched: true, text: doc.text ?? '',
    inTaxZip: doc.inTaxZip, inTaxZipTouched: true, retainUntil: doc.retainUntil ?? '',
    permanent: doc.permanent, permanentTouched: true, validUntil: doc.validUntil ?? '',
  }
}

// Eine Datei wird keine Notiz und eine Notiz keine Datei (der Server lehnt es ab); die Auswahl enthält die gespeicherte Art.
export function editKindOptions(kind: DocumentKind): readonly { value: DocumentKind; label: string }[] {
  if (kind === 'notiz') return [{ value: 'notiz', label: DOCUMENT_KIND_LABELS.notiz }]
  const options = DOCUMENT_KIND_OPTIONS.filter((o) => o.value !== 'notiz')
  return options.some((o) => o.value === kind) ? options : [...options, { value: kind, label: DOCUMENT_KIND_LABELS[kind] }]
}

// Der gespeicherte Bezug als Auswahl.
// Gerät und Arbeit (#801, PR 5) gehen vor: Sie bestimmen die Wohnung selbst.
export const subjectOf = (doc: Pick<StoredDocument, 'unitId' | 'tenancyId'> & Partial<Pick<StoredDocument, 'equipmentId' | 'workId' | 'damageId'>>): string =>
  doc.damageId ? `d:${doc.damageId}` : doc.workId ? `w:${doc.workId}` : doc.equipmentId ? `e:${doc.equipmentId}`
    : doc.tenancyId !== null ? `t:${doc.tenancyId}` : doc.unitId !== null ? `u:${doc.unitId}` : 'p'

// Die Auswahl enthält den gespeicherten Bezug immer (client/CLAUDE.md, Selects), notfalls mit dem Bezug in Worten.
export function subjectsWith(options: readonly SubjectOption[], doc: Pick<StoredDocument, 'unitId' | 'tenancyId' | 'subjectLabel'> & Partial<Pick<StoredDocument, 'equipmentId' | 'workId' | 'damageId'>>): readonly SubjectOption[] {
  const value = subjectOf(doc)
  return options.some((o) => o.value === value) ? options : [...options, { value, label: doc.subjectLabel }]
}

// Beim Ändern beide Felder, sonst bliebe ein bisheriger Bezug stehen.
export function subjectBody(value: string): { unitId: string | null; tenancyId: string | null; equipmentId: string | null; workId: string | null; damageId: string | null } {
  const fields = subjectFields(value)
  return { unitId: fields.unitId ?? null, tenancyId: fields.tenancyId ?? null, equipmentId: fields.equipmentId ?? null, workId: fields.workId ?? null, damageId: fields.damageId ?? null }
}

export type DocumentEditBody = { kind: DocumentKind; date: string; title: string; inTaxZip: boolean; retainUntil: string | null; permanent: boolean; validUntil: string | null; text?: string }

export function documentEditBody(form: DocumentFormState): Checked<DocumentEditBody, DocumentField> {
  const problems: Problem<DocumentField>[] = []
  if (form.title.trim() === '') problems.push({ field: 'title', short: 'Titel fehlt', text: 'Dokument: Geben Sie dem Dokument einen Titel.' })
  if (form.kind === '') problems.push({ field: 'kind', short: 'Art fehlt', text: 'Dokument: Wählen Sie die Art des Dokuments.' })
  problems.push(...commonProblems(form))
  if (problems.length > 0 || form.kind === '') return { problems }
  const body: DocumentEditBody = { kind: form.kind, date: form.date, title: form.title.trim(), inTaxZip: form.inTaxZip, retainUntil: form.retainUntil === '' ? null : form.retainUntil, permanent: form.permanent, validUntil: form.permanent && form.validUntil !== '' ? form.validUntil : null }
  if (form.kind === 'notiz') body.text = form.text.trim()
  return { body }
}

// Beschriftungen für „Inzwischen geändert: …“ (staleText).
export const DOCUMENT_STALE_FIELDS = {
  kind: 'Art', date: 'Datum', title: 'Titel', text: 'Text', inTaxZip: 'Steuer-ZIP', retainUntil: 'Aufbewahren bis', permanent: 'Gilt dauerhaft', validUntil: 'Gilt bis',
  unitId: 'Bezug', tenancyId: 'Bezug', equipmentId: 'Bezug', workId: 'Bezug', damageId: 'Bezug', subjectLabel: 'Bezug', lockedUntil: 'Sperre',
} as const

export const INVOICE_HINT = 'Rechnungen zu Kosten gehören in den Belegeingang; nur dort werden sie gebucht.'

// #765 Punkt 5: Eine Rechnung soll nicht als „Sonstiges“ an den Kosten vorbei abgelegt werden.
export function invoiceHint(kind: DocumentKind | '', fileName: string | null): string | null {
  return kind === 'sonstiges' && fileName !== null && looksLikeInvoice(fileName) ? INVOICE_HINT : null
}

// Gesperrt (§ 14b UStG): Satz am Schloss, „Löschen“ entfällt.
export function lockText(doc: Pick<StoredDocument, 'lockedUntil'>, today: string): string | null {
  return doc.lockedUntil !== null && isLocked(doc, today) ? `Aufbewahren mindestens bis ${fmtDate(doc.lockedUntil)} (§ 14b UStG)` : null
}

export function documentDeleteQuestion(doc: Pick<StoredDocument, 'title' | 'file' | 'retainUntil'>, today: string): string {
  const parts = [`„${doc.title}“ wird gelöscht.`]
  if (doc.retainUntil !== null && isRetained(doc, today)) parts.push(`Sie wollten es bis ${fmtDate(doc.retainUntil)} aufbewahren.`)
  parts.push(doc.file !== null
    ? 'Die Datei liegt danach zwölf Monate im Papierkorb; im Verlauf (Einstellungen, Reiter „Verlauf“) lässt sich das Löschen zurücknehmen.'
    : 'Im Verlauf (Einstellungen, Reiter „Verlauf“) lässt sich das Löschen zurücknehmen.')
  return parts.join(' ')
}

// Neueste zuerst, am selben Tag die zuletzt abgelegte zuerst (Zeichen für Zeichen, nicht nach der Locale).
export function sortedDocuments<T extends Pick<StoredDocument, 'date' | 'createdAt' | 'id'>>(docs: readonly T[]): T[] {
  return [...docs].sort((a, b) => (a.date !== b.date ? (a.date < b.date ? 1 : -1) : a.createdAt !== b.createdAt ? (a.createdAt < b.createdAt ? 1 : -1) : a.id < b.id ? -1 : 1))
}

// „Ehemalige Mieter“: Mietverhältnisse, deren Ende vor heute liegt.
export function formerTenancyIds(tenancies: readonly Pick<Tenancy, 'id' | 'end'>[], today: string): Set<string> {
  return new Set(tenancies.filter((t) => t.end !== null && t.end < today).map((t) => t.id))
}

// Wo die Datei zu sehen ist; der Server liefert Bilder und PDF zum Ansehen, alles andere als Download.
export const documentFileUrl = (id: string): string => `/api/documents/${encodeURIComponent(id)}/file`

// Ein Eintrag „von Mietfuchs“ ohne PDF (#802, Entwurf 14.2) öffnet die Druckansicht aus dem gespeicherten Stand: eine
// Abrechnung die Seite Abrechnung des Objekts in ihrem Zeitraum (Zusatz `#nk=<Zeitraum>` im Bezug), bei Weg d die
// Heizkostenabrechnung der Anlage im Zeitraum, in dem die Heizperiode endet (`#heizung=<Anlage>|<Heizperiode>|<Zeitraum>`,
// db/documents.ts); ein älterer Eintrag ohne Zusatz den Zeitraum der Seitenleiste. Ein Schreiben zur Mieterhöhung öffnet
// das Fenster „Mieterhöhung“ des Mietverhältnisses mit seinen Verlangen, eines zur Freigabe der Kaution (#899) das Fenster
// „Kaution“. Mit PDF öffnet der Link die Datei, dann `null`.
export type GeneratedTarget = {
  tab: 'abrechnung' | 'stammdaten'
  propertyId: string | null
  period: string | null
  focus: { kind: 'rentIncrease'; tenancyId: string } | { kind: 'deposit'; tenancyId: string } | { kind: 'heatingSettlement'; id: string } | null
}
const KEY = /^\d{4}-\d{2}$/
export function generatedTarget(d: Pick<StoredDocument, 'generatedRef' | 'file' | 'tenancyId' | 'propertyId' | 'kind'>): GeneratedTarget | null {
  // Ein abgelegter freier Brief (#1226) öffnet sein eigenes Fenster (FiledLetterDrawer), keine Seite.
  if (d.generatedRef === null || d.file !== null || isFiledLetter(d)) return null
  // Das Schreiben zur Freigabe der Kaution (#899, Zusatz `#kaution`) öffnet das Fenster der Kaution; der Brief ist fester
  // Text und zeigt dort den Stand von heute.
  if (d.generatedRef.startsWith('schreiben:') && d.generatedRef.endsWith('#kaution') && d.tenancyId !== null) return { tab: 'stammdaten', propertyId: d.propertyId, period: null, focus: { kind: 'deposit', tenancyId: d.tenancyId } }
  if (d.generatedRef.startsWith('schreiben:') && d.tenancyId !== null) return { tab: 'stammdaten', propertyId: d.propertyId, period: null, focus: { kind: 'rentIncrease', tenancyId: d.tenancyId } }
  const target = d.generatedRef.split('#')[1] ?? ''
  const nk = /^nk=(.+)$/.exec(target)?.[1]
  if (nk && KEY.test(nk)) return { tab: 'abrechnung', propertyId: d.propertyId, period: nk, focus: null }
  const [plant, heatingPeriod, period] = (/^heizung=(.+)$/.exec(target)?.[1] ?? '').split('|')
  if (plant && heatingPeriod && period && KEY.test(heatingPeriod) && KEY.test(period)) {
    return { tab: 'abrechnung', propertyId: d.propertyId, period, focus: { kind: 'heatingSettlement', id: `${plant}|${heatingPeriod}` } }
  }
  return { tab: 'abrechnung', propertyId: d.propertyId, period: null, focus: null }
}

// Der Bezug eines neuen Dokuments als Auswahl: `p` das Objekt, `u:<Wohnung>`, `t:<Mietverhältnis>`, dazu `e:<Gerät>` und
// `w:<Arbeit>` (#801, PR 5; angeboten von der Seite Ausstattung & Wartung, `equipmentSubjectOptions`). Den Bezug in Worten
// (ohne Mieternamen) setzt der Server; hier sieht der Vermieter den Namen, damit er wählen kann.
export type SubjectOption = { value: string; label: string }

export function subjectOptions(
  propertyName: string,
  units: readonly Pick<Unit, 'id' | 'name'>[],
  tenancies: readonly Pick<Tenancy, 'id' | 'unitId' | 'tenantName' | 'start' | 'end'>[],
): SubjectOption[] {
  const unitName = new Map(units.map((u) => [u.id, u.name]))
  return [
    { value: 'p', label: `Objekt ${propertyName.trim() || 'ohne Namen'}` },
    ...units.map((u) => ({ value: `u:${u.id}`, label: unitText(u.name) })),
    ...tenancies.map((t) => ({
      value: `t:${t.id}`,
      label: `${t.tenantName} (${unitName.get(t.unitId) ?? '-'}), ${t.end ? `${fmtDate(t.start)} bis ${fmtDate(t.end)}` : `seit ${fmtDate(t.start)}`}`,
    })),
  ]
}

// Die Geräte als Bezug (#801, PR 5): eingebaute, ein ausgebautes nur, wenn es gewählt ist; mit der Wohnung in Klammern.
export function equipmentSubjectOptions(
  units: readonly Pick<Unit, 'id' | 'name'>[],
  equipment: readonly { id: string; label: string; unitId: string | null; removedOn?: string | null }[],
  chosen = '',
): SubjectOption[] {
  const unitName = new Map(units.map((u) => [u.id, u.name]))
  return equipment
    .filter((e) => !e.removedOn || chosen === `e:${e.id}`)
    .map((e) => ({ value: `e:${e.id}`, label: `${e.label} (${e.unitId ? unitText(unitName.get(e.unitId) ?? '-') : 'Ganzes Haus'})` }))
}

// Die Arbeiten als Bezug (#801, PR 5), die jüngste zuerst: Art, Tag und Ort („Wartung vom 04.03.2026, Gastherme“).
export function workSubjectOptions(
  units: readonly Pick<Unit, 'id' | 'name'>[],
  equipment: readonly { id: string; label: string }[],
  works: readonly Pick<WorkEntry, 'id' | 'kind' | 'doneOn' | 'unitId' | 'equipmentId'>[],
): SubjectOption[] {
  const unitName = new Map(units.map((u) => [u.id, u.name]))
  const eqLabel = new Map(equipment.map((e) => [e.id, e.label]))
  return works
    .slice()
    .sort((a, b) => (a.doneOn === b.doneOn ? (a.id < b.id ? -1 : 1) : a.doneOn < b.doneOn ? 1 : -1))
    .map((w) => {
      const where = w.equipmentId ? eqLabel.get(w.equipmentId) ?? 'Gerät'
        : w.unitId ? unitText(unitName.get(w.unitId) ?? '-') : 'Ganzes Haus'
      return { value: `w:${w.id}`, label: `${WORK_KIND_LABELS[w.kind]} vom ${fmtDate(w.doneOn)}, ${where}` }
    })
}

// Die Schäden als Bezug (#801, PR 7), der jüngste zuerst: Titel und Tag („Balkontür beschädigt, 02.11.2026“).
export function damageSubjectOptions(damages: readonly (Pick<Damage, 'id' | 'title' | 'noticedOn'> & Partial<Pick<Damage, 'kind'>>)[]): SubjectOption[] {
  return damages
    .slice()
    .sort((a, b) => (a.noticedOn === b.noticedOn ? (a.id < b.id ? -1 : 1) : a.noticedOn < b.noticedOn ? 1 : -1))
    .map((d) => ({ value: `d:${d.id}`, label: `${d.kind === 'request' ? 'Meldung' : 'Schaden'}: ${clipLabel(d.title, 21)}` }))
}

// Die Felder des Bezugs im Rumpf.
export function subjectFields(value: string): { unitId?: string; tenancyId?: string; equipmentId?: string; workId?: string; damageId?: string } {
  if (value.startsWith('d:')) return { damageId: value.slice(2) }
  if (value.startsWith('e:')) return { equipmentId: value.slice(2) }
  if (value.startsWith('w:')) return { workId: value.slice(2) }
  if (value.startsWith('u:')) return { unitId: value.slice(2) }
  if (value.startsWith('t:')) return { tenancyId: value.slice(2) }
  return {}
}

// „Belege für die Steuer“ (#802, Entwurf 11.5): ohne Haken „Verträge und Dokumente mitnehmen“ `documents=0`.
export const taxReceiptsPath = (year: number, withDocuments: boolean): string =>
  `/api/receipts/tax/${year}${withDocuments ? '' : '?documents=0'}`
