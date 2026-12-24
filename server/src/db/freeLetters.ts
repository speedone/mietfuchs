// Freie Briefe (#1226): Vorlagen (`free_letter_templates`, für alle Objekte) und abgelegte Briefe (`filed_letters`, je einer zu
// einem Eintrag „von Mietfuchs“ in den Unterlagen). Geprüft wird in shared/freeLetter.ts.
import { and, eq, like, sql } from 'drizzle-orm'
import { compareName } from '../../../shared/compareName.ts'
import { contractorKey, contractorNamed } from '../../../shared/contractors.ts'
import { FREE_LETTER_MAX, FREE_LETTER_TARGET, letterTextError, parseFreeLetterTemplate, parseLettersToFile, type FreeLetterTemplateInput } from '../../../shared/freeLetter.ts'
import { hasInvisible, REPORT_VIEW_NAME_INVISIBLE, viewWithName } from '../../../shared/reportViews.ts'
import type { FiledLetterContent, FiledLetterRef, FreeLetterContent, FreeLetterTemplate, FreeLetterTexts, LetterAddressee } from '../../../shared/types.ts'
import type { Executor } from './client.ts'
import { DocumentError, fileGenerated } from './documents.ts'
import { listContractors } from './contractors.ts'
import { documents, filedLetters, freeLetterTemplates, tenancies } from './schema.ts'

export const NO_FREE_LETTER_TEMPLATE = 'Diese Vorlage gibt es nicht (mehr). Bitte laden Sie die Seite neu.'

export async function listFreeLetterTemplates(db: Executor): Promise<FreeLetterTemplate[]> {
  return (await db.select().from(freeLetterTemplates)).sort((a, b) => compareName(a.name, b.name))
}

async function checked(db: Executor, body: Record<string, unknown>, ownId: string | null): Promise<FreeLetterTemplateInput> {
  const parsed = parseFreeLetterTemplate(body)
  if ('error' in parsed) throw new DocumentError(400, parsed.error)
  if (hasInvisible(parsed.template.name)) throw new DocumentError(400, REPORT_VIEW_NAME_INVISIBLE)
  const same = (await listFreeLetterTemplates(db)).filter((t) => t.audience === parsed.template.audience)
  const taken = viewWithName(same, parsed.template.name, ownId)
  if (taken) throw new DocumentError(409, `Eine Vorlage „${taken.name}“ gibt es schon. Bitte wählen Sie einen anderen Namen.`)
  return parsed.template
}

export async function insertFreeLetterTemplate(db: Executor, id: string, body: Record<string, unknown>): Promise<FreeLetterTemplate> {
  const row = { id, ...(await checked(db, body, null)) }
  await db.insert(freeLetterTemplates).values(row)
  return row
}

export async function updateFreeLetterTemplate(db: Executor, id: string, body: Record<string, unknown>): Promise<FreeLetterTemplate | null> {
  const [current] = await db.select().from(freeLetterTemplates).where(eq(freeLetterTemplates.id, id))
  if (!current) return null
  const next = await checked(db, { ...body, audience: current.audience }, id)
  await db.update(freeLetterTemplates).set(next).where(eq(freeLetterTemplates.id, id))
  return { id, ...next }
}

export async function removeFreeLetterTemplate(db: Executor, id: string): Promise<boolean> {
  return (await db.delete(freeLetterTemplates).where(eq(freeLetterTemplates.id, id)).returning({ id: freeLetterTemplates.id })).length > 0
}

// Derselbe Brief liegt heute schon mit anderem Text da: ersetzen oder dazulegen entscheidet der Vermieter (`same` im Rumpf).
export class SameLetterQuestion extends Error {
  status = 409
}

// Ob ein abgelegter Brief an genau diesen Empfänger ging: an einen Mieter nur, solange er auch noch an dessen Mietverhältnis hängt
// (umgehängte nicht). Ein Dienstleister gilt nach seiner Kennung, denn sein Name kann sich ändern und dann einer anderen Firma
// gehören; nach dem Namen nur, wo es keine Kennung zu vergleichen gibt.
type LetterTo = { tenancyId: string } | { contractor: string }
function addresseeCheck(directory: readonly { id: string; name: string }[], to: LetterTo): (a: LetterAddressee | null, tenancyId: string | null) => boolean {
  if ('tenancyId' in to) return (a, tenancyId) => a?.audience === 'tenant' && a.tenancyId === to.tenancyId && tenancyId === to.tenancyId
  const current = contractorNamed(directory, to.contractor)
  const key = contractorKey(to.contractor)
  return (a) => {
    if (a?.audience !== 'contractor') return false
    if (a.id !== null && (current || directory.some((c) => c.id === a.id))) return a.id === current?.id
    return key !== '' && contractorKey(a.name) === key
  }
}

// Legt je Brief einen Eintrag an; der an einen Dienstleister nennt im Titel, an wen. Derselbe Brief desselben Tages (ein zweiter
// Druck) bleibt ein Eintrag; mit gleichem Betreff und anderem Text ist er meist eine Korrektur, dann fragt das Fenster.
export async function fileLetters(db: Executor, body: Record<string, unknown>, at: string): Promise<string[]> {
  if (Array.isArray(body.letters) && body.letters.length > FREE_LETTER_MAX) throw new DocumentError(400, `Mietfuchs legt höchstens ${FREE_LETTER_MAX} Briefe auf einmal ab. Bitte drucken Sie in mehreren Durchgängen, etwa je Objekt.`)
  const letters = parseLettersToFile(body)
  if (!letters) throw new DocumentError(400, letterTextError(body) ?? 'Der Brief ist unvollständig oder zu lang und wurde nicht abgelegt.')
  const directory = await listContractors(db)
  const ids: string[] = []
  let asked = 0
  for (const { subject, contractor, date, content: letter, texts } of letters) {
    const tenant = 'tenancyId' in subject
    const addressee: LetterAddressee = tenant ? { audience: 'tenant', tenancyId: subject.tenancyId }
      : { audience: 'contractor', id: contractorNamed(directory, contractor ?? '')?.id ?? null, name: contractor ?? '' }
    const content: FiledLetterContent = { ...letter, addressee, ...(texts ? { texts } : {}) }
    const refId = tenant ? subject.tenancyId : 'workId' in subject ? subject.workId : subject.propertyId
    const title = `${tenant ? 'Brief' : `Brief an ${letter.head.recipient[0] ?? ''}`}: ${letter.subject.replace(/\s+/g, ' ').trim()}`
    const text = JSON.stringify(letter)
    const fits = addresseeCheck(directory, tenant ? { tenancyId: subject.tenancyId } : { contractor: contractor ?? '' })
    const filed = (await db.select({ id: documents.id, tenancyId: documents.tenancyId, file: documents.file, content: filedLetters.content }).from(filedLetters)
      .innerJoin(documents, eq(filedLetters.documentId, documents.id)).where(and(like(documents.generatedRef, `schreiben:${refId}:%`), eq(documents.date, date))))
      .filter((f) => fits(f.content.addressee ?? null, f.tenancyId))
    const same = filed.find((f) => JSON.stringify(printed(f.content)) === text)
    if (same) { ids.push(same.id); continue }
    // Liegt schon eine PDF dabei, bleibt der Eintrag, wie er ist
    const earlier = filed.findLast((f) => f.content.subject === letter.subject && f.file === null)
    if (earlier && body.same !== 'add') {
      if (body.same !== 'replace') { asked++; continue }
      await db.update(filedLetters).set({ content }).where(eq(filedLetters.documentId, earlier.id))
      ids.push(earlier.id)
      continue
    }
    const doc = await fileGenerated(db, { kind: 'schreiben', refId, at, ...subject, date, title, target: FREE_LETTER_TARGET, inTaxZip: false })
    await db.insert(filedLetters).values({ documentId: doc.id, content })
    ids.push(doc.id)
  }
  if (asked > 0) throw new SameLetterQuestion(asked === 1 ? 'Ein Brief mit diesem Betreff liegt für heute schon in den Unterlagen, mit anderem Text.' : `${asked} Briefe mit diesem Betreff liegen für heute schon in den Unterlagen, mit anderem Text.`)
  return ids
}
const printed = ({ addressee: _, texts: __, ...letter }: FiledLetterContent): FreeLetterContent => letter

// Abgelegte Briefe an genau diesen Empfänger, die jüngsten zuerst: nach dem festgehaltenen Empfänger, ohne ihn oder ohne den Text
// mit Platzhaltern nie.
export async function listFiledLetters(db: Executor, to: LetterTo): Promise<FiledLetterRef[]> {
  const fits = addresseeCheck('contractor' in to ? await listContractors(db) : [], to)
  // Nur der Empfänger aus dem Inhalt: Die Texte aller Briefe wären schnell mehrere Megabyte
  const rows = await db.select({
    id: documents.id, title: documents.title, date: documents.date, tenancyId: documents.tenancyId,
    addressee: sql<string | null>`json_extract(${filedLetters.content}, '$.addressee')`,
  }).from(filedLetters).innerJoin(documents, eq(filedLetters.documentId, documents.id)).where(sql`json_type(${filedLetters.content}, '$.texts') = 'object'`)
  return rows.filter((r) => fits(r.addressee === null ? null : JSON.parse(r.addressee) as LetterAddressee, r.tenancyId))
    .map(({ id, title, date }) => ({ id, title, date })).sort((a, b) => (a.date !== b.date ? (a.date < b.date ? 1 : -1) : a.id < b.id ? 1 : -1))
}

export async function readFiledLetter(db: Executor, documentId: string): Promise<(FreeLetterContent & { texts: FreeLetterTexts | null }) | null> {
  const [row] = await db.select({ content: filedLetters.content }).from(filedLetters).where(eq(filedLetters.documentId, documentId))
  return row ? { ...printed(row.content), texts: row.content.texts ?? null } : null
}

// Die Namen aller Mieter, auch früherer: Das Fenster warnt, wenn einer davon im Text steht und nicht der Empfänger ist. Gelöschte
// und umbenannte stehen noch an ihren abgelegten Briefen, und gerade die dienen als Ausgangstext.
export async function listTenantNames(db: Executor): Promise<string[]> {
  const current = await db.selectDistinct({ name: tenancies.tenantName }).from(tenancies)
  const filed = await db.selectDistinct({ name: sql<string | null>`json_extract(${filedLetters.content}, '$.head.recipient[0]')` }).from(filedLetters)
    .where(sql`json_extract(${filedLetters.content}, '$.addressee.audience') = 'tenant'`)
  return [...new Set([...current, ...filed].map((t) => t.name?.trim() ?? ''))].filter((n) => n !== '').sort(compareName)
}
