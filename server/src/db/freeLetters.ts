// Freie Briefe (#1226): Vorlagen (`free_letter_templates`, für alle Objekte) und abgelegte Briefe (`filed_letters`, je einer zu
// einem Eintrag „von Mietfuchs“ in den Unterlagen). Geprüft wird in shared/freeLetter.ts.
import { and, eq, like } from 'drizzle-orm'
import { compareName } from '../../../shared/compareName.ts'
import { FREE_LETTER_TARGET, parseFreeLetterTemplate, parseLettersToFile, type FreeLetterTemplateInput } from '../../../shared/freeLetter.ts'
import { hasInvisible, REPORT_VIEW_NAME_INVISIBLE, viewWithName } from '../../../shared/reportViews.ts'
import type { FreeLetterContent, FreeLetterTemplate } from '../../../shared/types.ts'
import type { Executor } from './client.ts'
import { DocumentError, fileGenerated } from './documents.ts'
import { documents, filedLetters, freeLetterTemplates } from './schema.ts'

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

// Legt je Brief einen Eintrag an; der an einen Dienstleister nennt im Titel, an wen. Derselbe Brief desselben Tages (ein zweiter Druck) bleibt ein Eintrag.
export async function fileLetters(db: Executor, body: Record<string, unknown>, at: string): Promise<string[]> {
  const letters = parseLettersToFile(body)
  if (!letters) throw new DocumentError(400, 'Der Brief ist unvollständig oder zu lang und wurde nicht abgelegt.')
  const ids: string[] = []
  for (const { subject, date, content } of letters) {
    const tenant = 'tenancyId' in subject
    const refId = tenant ? subject.tenancyId : 'workId' in subject ? subject.workId : subject.propertyId
    const text = JSON.stringify(content)
    const filed = await db.select({ id: documents.id, content: filedLetters.content }).from(filedLetters)
      .innerJoin(documents, eq(filedLetters.documentId, documents.id)).where(and(like(documents.generatedRef, `schreiben:${refId}:%`), eq(documents.date, date)))
    const same = filed.find((f) => JSON.stringify(f.content) === text)
    if (same) { ids.push(same.id); continue }
    const doc = await fileGenerated(db, { kind: 'schreiben', refId, at, ...subject, date, title: `${tenant ? 'Brief' : `Brief an ${content.head.recipient[0] ?? ''}`}: ${content.subject.replace(/\s+/g, ' ').trim()}`, target: FREE_LETTER_TARGET, inTaxZip: false })
    await db.insert(filedLetters).values({ documentId: doc.id, content })
    ids.push(doc.id)
  }
  return ids
}

export async function readFiledLetter(db: Executor, documentId: string): Promise<FreeLetterContent | null> {
  const [row] = await db.select({ content: filedLetters.content }).from(filedLetters).where(eq(filedLetters.documentId, documentId))
  return row?.content ?? null
}
