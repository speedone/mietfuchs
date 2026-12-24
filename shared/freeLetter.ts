// Freie Briefe (#1226, #1227, #1228): Betreff, Anrede, Text und Gruß, Platzhalter je Empfänger, Vorlagen und der fertige
// Brief, wie er gedruckt und auf Wunsch in den Unterlagen abgelegt wird. Eine Stelle für Server und Oberfläche; Prüfen und
// Einsetzen in letterTextSet.ts. Mietfuchs prüft den Inhalt freier Briefe nicht.
import { LETTER_LINE_MAX, normalizeText, textProblems, type LetterTextBlock, type LetterTextSet } from './letterTextSet.ts'
import type { FreeLetterAudience, FreeLetterBlock, FreeLetterContent, FreeLetterTexts } from './types.ts'

export const FREE_LETTER_AUDIENCES: readonly FreeLetterAudience[] = ['tenant', 'contractor']
export const FREE_LETTER_BODY_MAX = 10000
export const FREE_LETTER_NAME_MAX = 80
// So viele Briefe höchstens in einem Lauf (Ablage)
export const FREE_LETTER_MAX = 500
// Der Rumpf dazu: 500 Briefe zu 10.000 Zeichen, auch wenn jedes drei Bytes braucht, samt Briefkopf (server/src/index.ts)
export const FREE_LETTER_REQUEST_LIMIT = '20mb'

const BLOCKS: readonly LetterTextBlock<FreeLetterBlock>[] = [
  { id: 'subject', label: 'Betreff', when: 'fett über der Anrede', multiline: false, max: LETTER_LINE_MAX },
  { id: 'salutation', label: 'Anrede', when: 'über dem Text', multiline: false, max: LETTER_LINE_MAX },
  { id: 'body', label: 'Text', when: 'zwischen Anrede und Gruß', multiline: true, max: FREE_LETTER_BODY_MAX },
  { id: 'greeting', label: 'Gruß', when: 'über der Unterschrift', multiline: false, max: LETTER_LINE_MAX },
]
export const EMPTY_FREE_LETTER: FreeLetterTexts = { subject: '', salutation: '{Anrede}', body: '', greeting: 'Mit freundlichen Grüßen' }

export type TenantLetterField = 'Anrede' | 'Name' | 'Wohnung' | 'Objekt' | 'Datum'
export const TENANT_LETTER_SET: LetterTextSet<FreeLetterBlock, TenantLetterField> = {
  blocks: BLOCKS,
  fields: [
    { id: 'Anrede', label: 'Anrede beim Mietverhältnis, sonst „Guten Tag {Name},“', example: 'Guten Tag Erika Mustermann,', only: ['salutation'] },
    { id: 'Name', label: 'Name des Mieters', example: 'Erika Mustermann' },
    { id: 'Wohnung', label: 'Wohnung', example: 'EG links' },
    { id: 'Objekt', label: 'Anschrift des Objekts', example: 'Lindenweg 12, 12345 Musterstadt' },
    { id: 'Datum', label: 'Datum des Briefs', example: '30.12.2026' },
  ],
  required: ['subject', 'salutation', 'body', 'greeting'],
  defaults: EMPTY_FREE_LETTER,
}
// An einen Dienstleister (#1228). Die Angaben zur Arbeit gibt es nur aus einer Arbeit heraus; sonst nennt das Fenster sie als
// fehlend. **Kein Platzhalter nennt den Mieter**: Der Dienstleister braucht Ort und Arbeit, nicht, wer dort wohnt.
export type ContractorLetterField = 'Anrede' | 'Firma' | 'Ansprechpartner' | 'Kundennummer' | 'Datum' | 'Arbeit' | 'ArbeitAm' | 'Ort' | 'Beschreibung' | 'Rechnung'
export const CONTRACTOR_LETTER_SET: LetterTextSet<FreeLetterBlock, ContractorLetterField> = {
  blocks: BLOCKS,
  fields: [
    { id: 'Anrede', label: '„Guten Tag {Ansprechpartner},“, ohne ihn „Guten Tag,“', example: 'Guten Tag Frau Rohr,', only: ['salutation'] },
    { id: 'Firma', label: 'Name des Dienstleisters', example: 'Sanitär Muster GmbH' },
    { id: 'Ansprechpartner', label: 'Ansprechpartner beim Dienstleister', example: 'Frau Rohr' },
    { id: 'Kundennummer', label: 'Ihre Kundennummer dort', example: 'K-1042' },
    { id: 'Datum', label: 'Datum des Briefs', example: '30.12.2026' },
    { id: 'Arbeit', label: 'Aus der Arbeit: Art', example: 'Reparatur' },
    { id: 'ArbeitAm', label: 'Aus der Arbeit: Tag', example: '02.12.2026' },
    { id: 'Ort', label: 'Aus der Arbeit: Wohnung und Anschrift', example: 'EG links, Lindenweg 12, 12345 Musterstadt' },
    { id: 'Beschreibung', label: 'Aus der Arbeit: was gemacht wurde', example: 'Siphon im Bad getauscht' },
    { id: 'Rechnung', label: 'Aus der Arbeit: Nummer der verknüpften E-Rechnung', example: 'R-2026-118' },
  ],
  required: ['subject', 'salutation', 'body', 'greeting'],
  defaults: EMPTY_FREE_LETTER,
}
// Beginnt ein Brief aus einer Arbeit heraus: nur der Betreff, den Text schreibt der Vermieter selbst.
export const WORK_LETTER: FreeLetterTexts = { ...EMPTY_FREE_LETTER, subject: '{Arbeit} vom {ArbeitAm}, {Ort}' }
export const freeLetterSet = (audience: FreeLetterAudience): LetterTextSet<FreeLetterBlock, string> =>
  (audience === 'contractor' ? CONTRACTOR_LETTER_SET : TENANT_LETTER_SET) as LetterTextSet<FreeLetterBlock, string>

// ---------- Vorlage ----------

export type FreeLetterTemplateInput = { audience: FreeLetterAudience; name: string } & FreeLetterTexts

const record = (x: unknown): Record<string, unknown> | null => (x !== null && typeof x === 'object' && !Array.isArray(x) ? (x as Record<string, unknown>) : null)

// Eine Vorlage aus einem Rumpf, geprüft; mit Satz, wenn etwas nicht stimmt (der Server antwortet damit 400).
export function parseFreeLetterTemplate(input: unknown): { template: FreeLetterTemplateInput } | { error: string } {
  const body = record(input)
  const audience = FREE_LETTER_AUDIENCES.find((a) => a === body?.audience)
  if (!body || !audience) return { error: 'Für wen die Vorlage ist, fehlt (Mieter oder Dienstleister).' }
  const name = typeof body.name === 'string' ? body.name.trim().replace(/\s+/g, ' ') : ''
  if (name === '') return { error: 'Bitte geben Sie der Vorlage einen Namen.' }
  if (name.length > FREE_LETTER_NAME_MAX) return { error: `Der Name der Vorlage hat höchstens ${FREE_LETTER_NAME_MAX} Zeichen.` }
  const texts: FreeLetterTexts = { ...EMPTY_FREE_LETTER }
  const set = freeLetterSet(audience)
  for (const { id, label } of set.blocks) {
    const value = body[id]
    if (typeof value !== 'string') return { error: `${label}: Der Text fehlt.` }
    texts[id] = normalizeText(value)
    const problems = textProblems(set, id, texts[id])
    if (problems.length > 0) return { error: `${label}: ${problems.join(' ')}` }
  }
  if (texts.body === '') return { error: 'Bitte schreiben Sie erst einen Text.' }
  return { template: { audience, name, ...texts } }
}

// ---------- Fertiger Brief ----------

const LINE = 500
const isDay = (x: unknown): x is string => typeof x === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(x) && !Number.isNaN(Date.parse(x)) && new Date(x).toISOString().startsWith(x)
const text = (x: unknown, max: number): string | null => (typeof x === 'string' && x.length <= max ? x : null)

// Der Brief, wie er gedruckt wurde, zum Ablegen: nur die erwarteten Felder in ihren Grenzen, sonst `null`.
export function parseFreeLetterContent(input: unknown): FreeLetterContent | null {
  const c = record(input)
  const h = record(c?.head)
  if (!c || !h || !Array.isArray(h.recipient) || !Array.isArray(h.info) || h.recipient.length > 12 || h.info.length > 20) return null
  const recipient = h.recipient.map((l) => text(l, LINE))
  const info = h.info.map((r) => {
    const row = record(r)
    const value = text(row?.value, LINE)
    const label = row?.label === null ? null : text(row?.label, LINE)
    return value === null || (label === null && row?.label !== null) ? null : { label, value }
  })
  const [sender, senderAddress, returnLine] = [text(h.sender, LINE), text(h.senderAddress, LINE), text(h.returnLine, 2 * LINE)]
  // Nach dem Einsetzen darf ein Text länger sein als seine Vorlage
  const [subject, salutation, body, greeting, signature] = [text(c.subject, 4 * LINE), text(c.salutation, 4 * LINE), text(c.body, 4 * FREE_LETTER_BODY_MAX), text(c.greeting, 4 * LINE), text(c.signature, LINE)]
  if (sender === null || senderAddress === null || returnLine === null || subject === null || salutation === null || body === null || greeting === null || signature === null) return null
  if (recipient.some((l) => l === null) || recipient.length === 0 || info.some((r) => r === null) || subject.trim() === '' || body.trim() === '') return null
  return {
    head: { sender, senderAddress, returnLine, recipient: recipient.filter((l) => l !== null), info: info.filter((r) => r !== null) },
    subject, salutation, body, greeting, signature,
  }
}

// Woran der Brief in den Unterlagen hängt: am Mietverhältnis, an der Arbeit oder, an einen Dienstleister ohne Arbeit, am Objekt
export type LetterSubject = { tenancyId: string } | { workId: string } | { propertyId: string }
function subjectOf(row: Record<string, unknown>): LetterSubject | null {
  const id = (k: string): string | null => (typeof row[k] === 'string' && row[k] !== '' ? row[k] : null)
  const [tenancyId, workId, propertyId] = [id('tenancyId'), id('workId'), id('propertyId')]
  if ([tenancyId, workId, propertyId].filter((x) => x !== null).length !== 1) return null
  return tenancyId !== null ? { tenancyId } : workId !== null ? { workId } : propertyId !== null ? { propertyId } : null
}
// `contractor`: der Dienstleister, an den er geht; fehlt genau dann, wenn er am Mietverhältnis hängt
export type LetterToFile = { subject: LetterSubject; contractor: string | null; date: string; content: FreeLetterContent; texts: FreeLetterTexts | null }
// Der Text mit Platzhaltern eines Laufs; `undefined`, wenn er nicht stimmt
function textsToFile(input: unknown, set: LetterTextSet<FreeLetterBlock, string>): FreeLetterTexts | null | undefined {
  if (input === undefined || input === null) return null
  const row = record(input)
  const out: FreeLetterTexts = { ...EMPTY_FREE_LETTER }
  for (const { id } of set.blocks) {
    const value = row?.[id]
    if (typeof value !== 'string') return undefined
    out[id] = normalizeText(value)
    if (textProblems(set, id, out[id]).length > 0) return undefined
  }
  return out
}
// Woran die Texte eines abgelehnten Laufs scheitern, als Satz wie im Fenster; `null`, wenn es nicht an ihnen liegt
export function letterTextError(input: unknown): string | null {
  const body = record(input)
  const texts = record(body?.texts)
  const first = record(Array.isArray(body?.letters) ? body.letters[0] : null)
  const set = freeLetterSet(typeof first?.contractor === 'string' ? 'contractor' : 'tenant')
  for (const { id, label } of set.blocks) {
    const value = texts?.[id]
    const problems = typeof value === 'string' ? textProblems(set, id, normalizeText(value)) : []
    if (problems.length > 0) return `${label}: ${problems.join(' ')}`
  }
  return null
}
export function parseLettersToFile(input: unknown): LetterToFile[] | null {
  const body = record(input)
  const letters = body?.letters
  if (!Array.isArray(letters) || letters.length === 0 || letters.length > FREE_LETTER_MAX) return null
  const out: LetterToFile[] = []
  for (const l of letters) {
    const row = record(l)
    const content = parseFreeLetterContent(row?.content)
    const subject = row ? subjectOf(row) : null
    if (!row || !content || !subject || !isDay(row.date)) return null
    const contractor = typeof row.contractor === 'string' && row.contractor.trim() !== '' && row.contractor.length <= LINE ? row.contractor.trim() : null
    if (('tenancyId' in subject) !== (contractor === null)) return null
    const texts = textsToFile(body?.texts, freeLetterSet(contractor === null ? 'tenant' : 'contractor'))
    if (texts === undefined) return null
    out.push({ subject, contractor, date: row.date, content, texts })
  }
  return out
}

// Der Zusatz im Bezug eines Eintrags „von Mietfuchs“, an dem ein abgelegter Brief zu erkennen ist (db/documents.ts)
export const FREE_LETTER_TARGET = 'brief'
export const isFiledLetter = (d: { generatedRef: string | null }): boolean => d.generatedRef?.endsWith(`#${FREE_LETTER_TARGET}`) ?? false
