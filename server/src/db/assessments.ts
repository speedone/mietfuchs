// Die gespeicherten Auswertungen in der Datenbank (Belegbuchung, #170), Tabellen `assessments`
// und `assessment_lines` in schema.ts. Hier steht nur der Zugriff; was eine Buchung bedeutet,
// steht in bookingPlan.ts, und db/booking.ts verbindet beides.
import { and, asc, eq, isNotNull, isNull, sql } from 'drizzle-orm'
import type { PeriodKey, StoredAssessment, StoredAssessmentLine, UploadLinks } from '../../../shared/types.ts'
import { withoutBooked, type BookedLine, type LineChange, type NewLine } from '../assessment.ts'
import type { Database, Executor } from './client.ts'
import { assessmentLines, assessments } from './schema.ts'
import { periodsOfService, rulesOf } from '../../../shared/period.ts'
import { bookingPeriod, chosenOtherPeriod, movedPayment, ownPlace, paidYear, periodAfterPlacing as predictPeriod, placeLine, receiptBooking, requestedPeriodFor, serviceSplitOf, type PlacementChange } from '../../../shared/assessment.ts'
import { readHeatingPlants, readProperties } from './readable.ts'
import { readDay } from '../readableDays.ts'

// Die Tage einer Auswertung und ihrer Zeilen, wie alle Auswertungen sie lesen (#1374): Unlesbares zählt nicht, gespeichert
// bleibt es. Wer schreibt, schreibt nur die Felder, die sich ändern.
type ServiceDays = { serviceFrom: string | null; serviceTo: string | null }
const readableLine = <T extends ServiceDays>(l: T): T => ({ ...l, serviceFrom: readDay(l.serviceFrom), serviceTo: readDay(l.serviceTo) })
const readableHead = <T extends ServiceDays & { serviceStart: string | null; paidOn: string | null; invoiceDate: string | null }>(a: T): T =>
  ({ ...readableLine(a), serviceStart: readDay(a.serviceStart), paidOn: readDay(a.paidOn), invoiceDate: readDay(a.invoiceDate) })

export type AssessmentRecord = { assessment: StoredAssessment; lines: StoredAssessmentLine[] }
// Der gewählte Zeitraum entsteht hier aus dem gewählten Jahr und dem Objekt. Der Aufrufer darf einen
// Zeitraum mitschicken (die Seite, von der aus ausgewertet wurde, #208); er gilt nur, wenn es ihn für
// das Objekt gibt.
// Herkunft, Rechnungsnummer und Notizen (#189) sind freiwillig; ohne sie ist es eine KI-Auswertung.
export type NewAssessment = Omit<StoredAssessment, 'id' | 'createdAt' | 'nextIdx' | 'requestedPeriod' | 'source' | 'invoiceNumber' | 'eInvoiceNotes' | 'serviceFrom' | 'serviceTo' | 'serviceStart'>
  & Partial<Pick<StoredAssessment, 'source' | 'invoiceNumber' | 'eInvoiceNotes' | 'serviceFrom' | 'serviceTo' | 'serviceStart'>>
  & { lines: NewLine[]; requestedPeriod?: PeriodKey | null }

// Der gewählte Zeitraum (#208): aus dem gewählten Jahr nach den Regeln des Objekts, sobald es ein Objekt gibt (G-B7).
// Das gewählte Jahr ist das Jahr der Seite, also das, in dem ihr Zeitraum beginnt (`startYearOf`); gemeint ist deshalb der
// Zeitraum, der darin beginnt (`periodStartingIn`, #985). Vorher galt der mit der größten Überschneidung des Jahres: Bei
// Oktober bis September und nach einem Rumpf (01.08.–31.12.2026) war dann der Vorgänger gewählt, und eine Rechnung dafür
// buchte grün in den falschen Zeitraum. Ohne Objekt keiner; das Jahr bleibt dann stehen und ergibt beim Zuordnen den
// Zeitraum (Durchsicht von #222, I1). Ein fester 'JJJJ-01' wäre bei einem anderen Rhythmus ein verwaister Schlüssel, und
// jedes spätere Backup lehnte das Wiederherstellen ab (Nachprüfung von #222).
// `sent`: ein mitgeschickter Zeitraum (die Seite, von der aus ausgewertet wurde), nur wenn es ihn für das Objekt gibt und
// er im gewählten Jahr beginnt; so bleibt der zweite Zeitraum eines Jahres gewählt, das mit einem Rumpf beginnt.
async function requestedPeriodOf(db: Executor, propertyId: string | null, requestedYear: number | null, sent: unknown = null): Promise<PeriodKey | null> {
  if (propertyId === null) return null
  return requestedPeriodFor(rulesOf((await readProperties(db)).find((p) => p.id === propertyId)), requestedYear, sent)
}

async function linesOf(db: Executor, assessmentId: string): Promise<StoredAssessmentLine[]> {
  return (await db.select().from(assessmentLines).where(eq(assessmentLines.assessmentId, assessmentId)).orderBy(asc(assessmentLines.idx))).map(readableLine)
}

export async function readAssessment(db: Executor, id: string): Promise<AssessmentRecord | null> {
  const [assessment] = await db.select().from(assessments).where(eq(assessments.id, id))
  return assessment ? { assessment: readableHead(assessment), lines: await linesOf(db, assessment.id) } : null
}

export async function readAssessmentOfFile(db: Executor, file: string): Promise<AssessmentRecord | null> {
  const [assessment] = await db.select().from(assessments).where(eq(assessments.file, file))
  return assessment ? { assessment: readableHead(assessment), lines: await linesOf(db, assessment.id) } : null
}

// Die Rechnungsnummern aller Auswertungen, die eine tragen (E-Rechnung, #189): Dieselbe Rechnung in einem zweiten
// Beleg erkennt die Ampel daran, über alle Objekte, denn eine Rechnung gehört nur einmal in die Kosten.
// `order` ist die rowid: Doppel ist nur die später ausgewertete (erneutes Auswerten ändert sie nicht, anders als `createdAt`).
export type InvoiceNumberRow = { file: string, vendor: string | null, invoiceNumber: string, invoiceDate: string | null, order: number }
export async function invoiceNumbers(db: Executor): Promise<InvoiceNumberRow[]> {
  const rows = await db.select({
    file: assessments.file, vendor: assessments.vendor, invoiceNumber: assessments.invoiceNumber, invoiceDate: assessments.invoiceDate,
    order: sql<number>`rowid`,
  }).from(assessments).where(isNotNull(assessments.invoiceNumber))
  return rows.flatMap((r) => (r.invoiceNumber === null ? [] : [{ ...r, invoiceNumber: r.invoiceNumber, order: Number(r.order) }]))
}

// Die Auswertungen eines Objekts, älteste zuerst.
export async function listAssessments(db: Executor, propertyId: string): Promise<AssessmentRecord[]> {
  const rows = await db.select().from(assessments).where(eq(assessments.propertyId, propertyId)).orderBy(asc(assessments.createdAt), asc(sql`rowid`))
  const out: AssessmentRecord[] = []
  for (const assessment of rows) out.push({ assessment: readableHead(assessment), lines: await linesOf(db, assessment.id) })
  return out
}

async function insertLines(db: Executor, assessmentId: string, lines: readonly NewLine[], start: number, reassessed: boolean): Promise<void> {
  if (lines.length === 0) return
  await db.insert(assessmentLines).values(lines.map((l, i) => ({
    ...l, assessmentId, idx: start + i, booking: null, costItemId: null, dismissed: false, reassessed,
  })))
}

// Speichert eine Auswertung, und zwar **nur nach Erfolg** der KI (die Route ruft es erst dann).
// Gibt es zu dem Beleg schon eine, ersetzt die neue nur die offenen und verworfenen Zeilen.
// Gebuchte bleiben mit ihren Nummern; neue Zeilen bekommen Nummern, die es in dieser Auswertung
// noch nie gab, damit eine offene Vorschau in einem anderen Tab nicht still eine andere Zeile
// meint. Objekt und Jahr folgen der neuen Auswertung nur, solange nichts gebucht ist.
export async function saveAssessment(db: Database, input: NewAssessment, ids: { id: string; now: string }): Promise<AssessmentRecord> {
  const { lines, requestedPeriod: sent, ...fields } = input
  const head = {
    ...fields, source: fields.source ?? 'ki', invoiceNumber: fields.invoiceNumber ?? null, eInvoiceNotes: fields.eInvoiceNotes ?? [],
    serviceFrom: fields.serviceFrom ?? null, serviceTo: fields.serviceTo ?? null, serviceStart: fields.serviceStart ?? null,
    requestedPeriod: await requestedPeriodOf(db, fields.propertyId, fields.requestedYear, sent),
  }
  const current = await readAssessmentOfFile(db, input.file)
  await db.transaction(async (tx) => {
    if (!current) {
      await tx.insert(assessments).values({ ...head, id: ids.id, createdAt: ids.now, nextIdx: lines.length })
      await insertLines(tx, ids.id, lines, 0, false)
      return
    }
    const id = current.assessment.id
    const booked = current.lines.filter((l) => l.costItemId !== null)
    // Ab der Hochwassermarke, nicht ab dem höchsten vorhandenen: Eine ersetzte Zeile hinterließe sonst
    // ihre Nummer wieder frei.
    const next = Math.max(current.assessment.nextIdx, current.lines.reduce((max, l) => Math.max(max, l.idx + 1), 0))
    await tx.delete(assessmentLines).where(and(eq(assessmentLines.assessmentId, id), isNull(assessmentLines.costItemId)))
    // `withoutBooked` erkennt nur Zeilen, die einer gebuchten gleichen. Eine von Hand berichtigte
    // oder von der KI anders aufgeteilte käme sonst als neue, grüne Zeile wieder; deshalb sind die
    // Zeilen einer erneuten Auswertung neben gebuchten gekennzeichnet (Integrationsdurchsicht, H1).
    const added = withoutBooked(lines, booked)
    await insertLines(tx, id, added, next, booked.length > 0)
    // Der Leistungszeitraum bestimmt den Zielzeitraum (#983) und zieht deshalb mit dem Jahr: Sind Zeilen gebucht, bleibt er,
    // sonst bekämen die übrigen Zeilen ein anderes Ziel als die gebuchten. Ebenso ein Leistungsbeginn ohne Ende (#1028).
    // Ein Jahr der Zahlung oder ein Zahlungsdatum, das der Nutzer angegeben hat, bleibt (#1033): Der Beleg sagt es nicht.
    const paymentKept = current.assessment.byPayment && (current.assessment.paidOn !== null || current.assessment.year !== paidYear(current.assessment))
    const placement = booked.length > 0 ? {} : { propertyId: head.propertyId, year: paymentKept ? current.assessment.year : current.assessment.byPayment ? paidYear(head) : head.year, requestedYear: head.requestedYear, requestedPeriod: head.requestedPeriod, serviceFrom: head.serviceFrom, serviceTo: head.serviceTo, serviceStart: head.serviceStart }
    await tx.update(assessments).set({
      detectedYear: head.detectedYear, vendor: head.vendor, invoiceDate: head.invoiceDate, totalGrossCents: head.totalGrossCents,
      amountsAdjusted: head.amountsAdjusted, laborFromTotal: head.laborFromTotal, source: head.source, invoiceNumber: head.invoiceNumber,
      eInvoiceNotes: head.eInvoiceNotes, createdAt: ids.now, nextIdx: next + added.length, ...placement,
    }).where(eq(assessments.id, id))
  })
  const saved = await readAssessmentOfFile(db, input.file)
  if (!saved) throw new Error('Die Auswertung ist nach dem Speichern nicht auffindbar.')
  return saved
}

export async function writeLine(db: Executor, assessmentId: string, idx: number, change: LineChange): Promise<void> {
  await db.update(assessmentLines).set(change).where(and(eq(assessmentLines.assessmentId, assessmentId), eq(assessmentLines.idx, idx)))
}

// Alle gebuchten Zeilen aller Auswertungen, mit ihrem Beleg. Die Summenregel rechnet über alle
// Belege, die an einer Position hängen.
export async function bookedLines(db: Executor): Promise<BookedLine[]> {
  const rows = await db.select({ line: assessmentLines, file: assessments.file })
    .from(assessmentLines)
    .innerJoin(assessments, eq(assessments.id, assessmentLines.assessmentId))
    .where(isNotNull(assessmentLines.costItemId))
    .orderBy(asc(assessments.createdAt), asc(assessmentLines.idx))
  return rows.map((r) => ({ ...readableLine(r.line), file: r.file }))
}

export async function forgetAssessment(db: Executor, file: string): Promise<void> {
  await db.delete(assessments).where(eq(assessments.file, file))
}

// Objekt und Jahr ändern, beides nur, solange keine Zeile gebucht ist: Sonst hingen Zeilen einer
// Auswertung an Positionen zweier Objekte oder eines anderen Jahres, und ein weiteres Verknüpfen
// mit derselben Position scheiterte an der Jahresprüfung des Planers. Ein von Hand gesetztes Jahr
// ist zugleich das gewählte: Wer es ausdrücklich setzt, hat über die Abweichung entschieden.
//
// `period` (#1029, Nachprüfung S1): der am Beleg gewählte Zeitraum. Er wird der gewählte, wenn er zu Objekt und Jahr passt
// (`requestedPeriodOf`), sonst gilt die Regel oben; so landet ein Beleg mit Rumpf und neuem Rhythmus im gewählten.
export async function placeAssessment(db: Database, id: string, change: { year?: number; propertyId?: string | null; period?: PeriodKey; byPayment?: boolean; paidOn?: string | null }): Promise<'ok' | 'missing' | 'booked'> {
  const current = await readAssessment(db, id)
  if (!current) return 'missing'
  // Nach Zahlung oder nach Leistungszeitraum (#1033): Das Jahr der Buchung folgt dem Rechnungsdatum und beim Zurückwählen
  // wieder dem Beleg; mit Zahlungsdatum (`paidOn`) diesem. Das gewählte Jahr bleibt, die Ampel sagt also weiter, wenn der Beleg woandershin kommt als gewählt.
  if (change.byPayment !== undefined) {
    const paidOn = change.byPayment ? change.paidOn ?? null : null
    if (change.byPayment === current.assessment.byPayment && (change.paidOn === undefined || paidOn === current.assessment.paidOn)) return 'ok'
    if (current.lines.some((l) => l.costItemId !== null)) return 'booked'
    const year = change.byPayment ? paidYear({ ...current.assessment, invoiceDate: paidOn ?? current.assessment.invoiceDate }) : current.assessment.detectedYear ?? current.assessment.year
    await db.update(assessments).set({ byPayment: change.byPayment, paidOn, year }).where(eq(assessments.id, id))
    return 'ok'
  }
  const moves = (change.propertyId !== undefined && change.propertyId !== current.assessment.propertyId) ||
    (change.year !== undefined && change.year !== current.assessment.year)
  if (moves && current.lines.some((l) => l.costItemId !== null)) return 'booked'
  if (change.year === undefined && change.propertyId === undefined) return 'ok'
  const { period, byPayment: _byPayment, paidOn: _paidOn, ...placement } = change
  const propertyId = change.propertyId !== undefined ? change.propertyId : current.assessment.propertyId
  // Ein von Hand gesetztes Jahr ist zugleich das gewählte, mit oder ohne Objekt. Der gewählte
  // Zeitraum folgt aus Jahr und Objekt (#208). Beginnt der bisher gewählte im neuen Jahr und bleibt das Objekt, bleibt er
  // (#985, Durchsicht M1): Beginnen zwei Zeiträume im selben Jahr (Rumpf und neuer Rhythmus), wählte das Jahr sonst den
  // ersten, und der Weg aus dem gelben Satz („das Jahr der Buchung auf … ändern“) buchte grün in den Rumpf.
  const requestedYear = change.year !== undefined ? change.year : current.assessment.requestedYear
  const kept = period ?? (propertyId === current.assessment.propertyId ? current.assessment.requestedPeriod : null)
  const rules = propertyId === null ? null : rulesOf((await readProperties(db)).find((p) => p.id === propertyId))
  const { paidOn, year } = movedPayment(rules, current.assessment, change)
  await db.update(assessments).set({ ...placement, year, ...(paidOn === current.assessment.paidOn ? {} : { paidOn }), requestedYear, requestedPeriod: await requestedPeriodOf(db, propertyId, requestedYear, kept) }).where(eq(assessments.id, id))
  return 'ok'
}

// Der Zeitraum, in den die Auswertung des Belegs nach `placeAssessment` mit `change` (und einem geänderten Rechnungsdatum)
// buchte, ohne zu schreiben (#1029, Nachprüfung S1); null ohne Auswertung, ohne Objekt oder mit gebuchter Zeile. Die Regel
// steht in shared/assessment.ts (`periodAfterPlacing`), die Oberfläche fragt sie mit `UploadLinks.assessment.placement`.
export async function periodAfterPlacing(db: Executor, file: string, change: PlacementChange): Promise<PeriodKey | null> {
  const current = await readAssessmentOfFile(db, file)
  if (!current || current.lines.some((l) => l.costItemId !== null)) return null
  const rules = new Map((await readProperties(db)).map((p) => [p.id, rulesOf(p)]))
  return predictPeriod((id) => rules.get(id) ?? rulesOf(undefined), current.assessment, change)
}

// Das Rechnungsdatum des Belegs, am Beleg korrigiert (Kostenformular, #490 PR 3, Durchsicht K3): Die Auswertung desselben
// Belegs übernimmt es, auch wenn schon Zeilen gebucht sind. Gebuchte Positionen tragen ihr Jahr der Zahlung selbst; das
// Datum gilt für die Zeilen, die noch offen sind, und es gibt nur eine Wahrheit über das Datum des Belegs.
export async function followInvoiceDate(db: Database, id: string, invoiceDate: string | null): Promise<void> {
  await db.update(assessments).set({ invoiceDate }).where(eq(assessments.id, id))
}

// Je Position die Belege, die über gebuchte Zeilen an ihr hängen, für „hat einen Beleg“ (shared/receiptCover.ts)
export async function bookedFiles(db: Executor): Promise<Map<string, string[]>> {
  const rows = await db.select({ itemId: assessmentLines.costItemId, file: assessments.file }).from(assessmentLines).innerJoin(assessments, eq(assessments.id, assessmentLines.assessmentId))
  const out = new Map<string, string[]>()
  for (const { itemId, file } of rows) if (itemId !== null) out.set(itemId, [...(out.get(itemId) ?? []), file])
  return out
}

// Je Beleg mit Auswertung: die Positionen, an denen gebuchte Zeilen hängen, und ob noch eine Zeile
// offen ist. Belege ohne Auswertung fehlen in der Liste; für sie gilt weiter `invoice_file`.
//
// Dazu der Zeitraum, in den die Auswertung bucht, und die Zeiträume, deren Positionen beim Zuordnen im Eingang in Frage
// kommen (#1029, #1030; `bookingPeriod`, dieselbe Regel wie Ansicht und Planer): der Zielzeitraum, der gewählte, wenn nur
// das Rechnungsdatum woandershin bucht (`chosenOtherPeriod`, #985 S1), und jeder Zeitraum eines Leistungszeitraums, den das
// Buchen nach Tagen teilte (#1027; ohne Kostenart, denn der Eingang ordnet den ganzen Beleg zu). Nur ohne gebuchte Zeile:
// Ein Beleg mit gebuchter Zeile steht nicht im Posteingang, seine Zeiträume sagen die Positionen.
export async function uploadLinks(db: Executor): Promise<Map<string, UploadLinks>> {
  const all = (await db.select().from(assessments)).map(readableHead)
  const lines = (await db.select().from(assessmentLines)).map(readableLine)
  const rules = new Map((await readProperties(db)).map((p) => [p.id, rulesOf(p)]))
  const plants = await readHeatingPlants(db)
  const links = new Map<string, UploadLinks>()
  for (const stored of all) {
    const a = receiptBooking(stored)
    const own = lines.filter((l) => l.assessmentId === a.id)
    const bookedCents: Record<string, number> = {}
    for (const l of own) if (l.costItemId) bookedCents[l.costItemId] = (bookedCents[l.costItemId] ?? 0) + (l.amountCents ?? 0)
    const r = a.propertyId === null ? undefined : rules.get(a.propertyId)
    const periods: PeriodKey[] = []
    const add = (key: PeriodKey) => { if (!periods.includes(key)) periods.push(key) }
    if (r && Object.keys(bookedCents).length === 0) {
      const target = bookingPeriod(r, a)
      periods.push(target.key)
      const chosen = chosenOtherPeriod(r, a, target)
      if (chosen) periods.push(chosen.key)
      if (a.serviceFrom && Number(a.serviceFrom.slice(0, 4)) === a.year) {
        for (const p of periodsOfService(r, a.serviceFrom, a.serviceTo)) add(p.key)
      }
      // Zeilen mit eigenem Leistungszeitraum (#1033)
      const heating = plants.filter((p) => p.propertyId === a.propertyId)
      for (const l of own) {
        const at = placeLine(r, heating, { ...stored, siblings: own }, l)
        if (ownPlace(at)) for (const p of serviceSplitOf(r, at.a, l.category) ?? [at.target]) add(p.key)
      }
    }
    links.set(a.file, {
      bookedItemIds: Object.keys(bookedCents),
      bookedCents,
      assessment: {
        id: a.id, propertyId: a.propertyId, open: own.some((l) => l.costItemId === null && !l.dismissed), period: periods[0] ?? null, periods,
        ...(r && Object.keys(bookedCents).length === 0 ? { placement: {
          propertyId: a.propertyId, year: a.year, requestedYear: a.requestedYear, requestedPeriod: a.requestedPeriod,
          invoiceDate: a.invoiceDate, serviceFrom: stored.serviceFrom, serviceTo: stored.serviceTo, serviceStart: stored.serviceStart,
          ...(stored.byPayment ? { byPayment: true, paidOn: stored.paidOn } : {}),
        } } : {}),
      },
    })
  }
  return links
}

// Je Beleg, was die Auswertung vom Kopf der Rechnung gelesen hat, für den Posteingang der Schnittstelle (#1304)
export type AssessmentHead = Pick<StoredAssessment, 'vendor' | 'invoiceDate' | 'totalGrossCents'>
export async function assessmentHeads(db: Executor): Promise<Map<string, AssessmentHead>> {
  const rows = await db.select({ file: assessments.file, vendor: assessments.vendor, invoiceDate: assessments.invoiceDate, totalGrossCents: assessments.totalGrossCents }).from(assessments)
  return new Map(rows.map(({ file, ...head }) => [file, head]))
}
