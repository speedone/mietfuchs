// Mehrere Dateien auf einmal ablegen und das Datum aus dem Kontext (Praxisrunde B zu #802, #801), ohne React, damit es in
// jedes Fenster und jeden Aufbau der Ablage passt (documentBatch.test.ts). Der Server nimmt je Aufruf eine Datei
// (`POST /api/documents`); das Fenster schickt je Datei einen Rumpf von hier, der Reihe nach, und meldet Fehler je Datei.
//
// Regeln:
// - Gemeinsam sind Art, Bezug, „Aufbewahren bis“ und der Haken fürs Steuer-ZIP, wenn er selbst gesetzt ist.
// - Titel je Datei aus ihrem Namen; nur bei einer einzigen Datei gilt der eingegebene Titel.
// - Datum: selbst gesetzt für alle; sonst der Tag aus dem Kontext (Arbeit: ihr Tag, Schaden: „bemerkt am“), sonst ein
//   eindeutiges Datum im Dateinamen, sonst das Datum des Formulars (heute).
// - Art: In einer gemischten Auswahl bleiben Bilder Fotos, die gewählte Art gilt den übrigen Dateien. Sind alle Dateien
//   Bilder, gilt die Art allen (vorbelegt „Foto“, solange nicht selbst gewählt).
import { inTaxZipByDefault } from '../../shared/documents.ts'
import type { DocumentKind } from '../../shared/types.ts'
import { documentFormBody, isImageFile, titleFromFileName, type DocumentBody, type DocumentField, type DocumentFormState } from './documentForm'
import type { Problem } from './formProblems'

export type FileInfo = { name: string; type: string }

const DAY_OK = (y: number, m: number, d: number): boolean => {
  if (y < 1900 || m < 1 || m > 12 || d < 1) return false
  return d <= new Date(Date.UTC(y, m, 0)).getUTCDate()
}

// Ein Datum im Dateinamen: `JJJJ-MM-TT` (auch mit _ oder .) oder `JJJJMMTT` als eigene Ziffernfolge. Nur ein gültiger Tag,
// nicht nach heute, und nur, wenn alle gefundenen Tage derselbe sind.
export function dateFromFileName(name: string, today: string): string | null {
  const found = new Set<string>()
  const add = (y: string, m: string, d: string) => {
    if (DAY_OK(Number(y), Number(m), Number(d))) found.add(`${y}-${m}-${d}`)
  }
  for (const m of name.matchAll(/(?<!\d)(\d{4})[-_.](\d{2})[-_.](\d{2})(?!\d)/g)) add(m[1] ?? '', m[2] ?? '', m[3] ?? '')
  for (const m of name.matchAll(/(?<!\d)(\d{4})(\d{2})(\d{2})(?!\d)/g)) add(m[1] ?? '', m[2] ?? '', m[3] ?? '')
  const days = [...found].filter((d) => d <= today)
  return found.size === 1 && days.length === 1 ? days[0] ?? null : null
}

// Der Tag, den der Ort nahelegt (Bezug wie `subjectOf`): an einer Arbeit ihr Tag, an einem Schaden „bemerkt am“.
export function contextDateOf(subject: string, ctx: { works?: readonly { id: string; doneOn: string }[]; damages?: readonly { id: string; noticedOn: string }[] }): string | null {
  const id = subject.slice(2)
  if (subject.startsWith('w:')) return ctx.works?.find((w) => w.id === id)?.doneOn ?? null
  if (subject.startsWith('d:')) return ctx.damages?.find((d) => d.id === id)?.noticedOn ?? null
  return null
}

// Das Datum einer Datei, solange es nicht selbst gesetzt ist.
const dateOf = (form: DocumentFormState, name: string, today: string): string =>
  form.dateTouched ? form.date : form.contextDate ?? dateFromFileName(name, today) ?? form.date

// Die Auswahl wechselt: Titel, Datum und Art folgen ihr, soweit nicht selbst gesetzt.
export function withFiles(form: DocumentFormState, files: readonly FileInfo[], today: string): DocumentFormState {
  const first = files[0]
  if (!first) return form
  const images = files.filter((f) => isImageFile(f.name, f.type)).length
  const title = form.titleTouched ? form.title : files.length === 1 ? titleFromFileName(first.name) : ''
  const date = form.dateTouched ? form.date : files.length === 1 ? dateOf(form, first.name, today) : form.contextDate ?? today
  let kind: DocumentKind | '' = form.kind
  if (!form.kindTouched && form.kind !== 'notiz') {
    if (images === files.length) kind = 'foto'
    else if (images > 0 && form.kind === 'foto') kind = ''
  }
  const inTaxZip = form.inTaxZipTouched ? form.inTaxZip : kind !== '' && inTaxZipByDefault(kind)
  return { ...form, title, date, kind, inTaxZip }
}

// Ein Satz unter der Auswahl, wenn Bilder anders abgelegt werden als die übrigen Dateien.
export function mixedKindHint(files: readonly FileInfo[]): string | null {
  const images = files.filter((f) => isImageFile(f.name, f.type)).length
  return images > 0 && images < files.length ? `Die ${images === 1 ? 'Bilddatei wird' : `${images} Bilder werden`} als Foto abgelegt; die Art gilt den übrigen Dateien.` : null
}

export type BatchEntry = { name: string; body: DocumentBody }

// Der Zusammenhang einer Auswahl, die teils gescheitert ist (Durchsicht S6): alle ursprünglich gewählten Dateien und das
// Formular beim ersten Versuch. Der neue Versuch rechnet Art, Titel und Datum je Datei aus diesem Zusammenhang, nicht aus
// den übrig gebliebenen Dateien allein (sonst verlöre ein Bild im gemischten Stapel „Foto“ und das Datum aus dem Namen).
// Was seitdem im Formular geändert wurde, gilt dagegen allen: dieselbe Regel wie beim ersten Ablegen, selbst Gesetztes gewinnt.
export type BatchOrigin = { files: readonly FileInfo[]; form: DocumentFormState }

// Je Datei ein Rumpf, geprüft wie eine einzelne Ablage; ohne Datei der Fehler am Feld „Datei“.
export function documentBatch(form: DocumentFormState, files: readonly FileInfo[], today: string, origin?: BatchOrigin): { bodies: BatchEntry[] } | { problems: Problem<DocumentField>[] } {
  const checked = documentFormBody(form, files.length > 0)
  if ('problems' in checked) return checked
  const chosen = origin?.files ?? files
  const images = chosen.filter((f) => isImageFile(f.name, f.type)).length
  const mixed = images > 0 && images < chosen.length
  const single = chosen.length === 1
  const since = origin?.form
  const kindSet = since !== undefined && form.kind !== since.kind
  const titleSet = since !== undefined && form.title !== since.title
  const dateSet = since !== undefined && form.date !== since.date
  const bodies = files.map((f): BatchEntry => {
    const kind: DocumentKind = !kindSet && mixed && isImageFile(f.name, f.type) ? 'foto' : checked.body.kind
    const title = single || (titleSet && files.length === 1) ? checked.body.title : titleFromFileName(f.name)
    const inTaxZip = form.inTaxZipTouched ? checked.body.inTaxZip : inTaxZipByDefault(kind) ? 'true' : 'false'
    const date = single || dateSet ? checked.body.date : dateOf(since ?? form, f.name, today)
    return { name: f.name, body: { ...checked.body, kind, title, inTaxZip, date } }
  })
  return { bodies }
}

// Was nach dem Anlegen gesagt wird (Knopf „Anlegen“): alles angelegt, oder wie viele, und je Datei der Grund.
export function batchOutcomeText(saved: number, failed: readonly { name: string; error: string }[]): string {
  if (failed.length === 0) return saved === 1 ? 'Dokument angelegt.' : `${saved} Dokumente angelegt.`
  const reasons = failed.map((f) => `„${f.name}“ (${f.error.replace(/\.$/, '')}.)`).join(', ')
  return `${saved} von ${saved + failed.length} Dateien angelegt. Nicht angelegt: ${reasons} Diese Dateien bleiben ausgewählt; Sie können es erneut versuchen.`
}
