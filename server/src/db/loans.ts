// Darlehen lesen und schreiben (#1148, Schritt 3; Tabellen in schema.ts, Regeln der Aufteilung in shared/loans.ts).
//
// **Ein Darlehen gehört keinem Objekt.** „Darlehen eines Objekts“ sind die, an denen es in irgendeiner Stufe der Aufteilung
// beteiligt ist; gelesen und geändert wird immer das ganze Darlehen. **Steuerübersicht, Abrechnung und Mietkonto lesen
// nichts davon**, deshalb steht es auch nicht im Bestand (`readStock`; Wächter darlehen-waechter.test.ts).
//
// Jahreswerte, Sondertilgungen und Belege haben eigene Routen: Das Fenster „Darlehen bearbeiten“ kennt nur die
// Stammdaten und schriebe sonst einen in einem zweiten Fenster eingetragenen Jahreswert zurück.
import { and, eq, inArray, isNotNull, sql } from 'drizzle-orm'
import type { Executor } from './client.ts'
import { assessmentLines, assessments, costItemFinancing, costItems, loanFiles, loanParts, loanRepayments, loans, loanSplits, loanTerms, loanYears, LOAN_REPAYMENT_KIND_VALUES, LOAN_TERM_KIND_VALUES, properties, units, uploads } from './schema.ts'
import { isFullDay } from '../../../shared/equipment.ts'
import { IBAN_LABELS } from '../../../shared/iban.ts'
import { LOAN_CENTS_MAX, LOAN_LABEL_MAX, LOAN_LENDER_MAX, LOAN_NOTE_MAX, LOAN_REPAYMENT_LABELS, LOAN_YEAR_MIN, loanPropertyIds, splitProblem, wholeSplit } from '../../../shared/loans.ts'
import { euroText } from '../../../shared/exportNames.ts'
import type { Loan, LoanFile, LoanPart, LoanRepayment, LoanRepaymentKind, LoanSplit, LoanTerm, LoanTermKind, LoanYear, UploadLoanLink } from '../../../shared/types.ts'
import { acceptIban } from '../iban.ts'
import { requireUnchanged } from './repository.ts'

export class LoanError extends Error {
  status: 400 | 404 | 409
  constructor(status: 400 | 404 | 409, message: string) {
    super(message)
    this.status = status
  }
}

export const NO_LOAN = 'Dieses Darlehen gibt es nicht (mehr). Bitte laden Sie die Seite neu.'
export const NO_LOAN_YEAR = 'Für dieses Jahr ist beim Darlehen nichts (mehr) eingetragen. Bitte laden Sie die Seite neu.'
export const NO_LOAN_REPAYMENT = 'Diese Zahlung gibt es beim Darlehen nicht (mehr). Bitte laden Sie die Seite neu.'
export const NO_LOAN_FILE = 'Dieser Beleg liegt nicht (mehr) beim Darlehen. Bitte laden Sie die Seite neu.'
export const RECEIPT_AT_LOAN = 'Der Beleg liegt noch bei einem Darlehen. Entfernen Sie ihn zuerst dort (Stammdaten → Objekt → Darlehen).'

const day = (iso: string): string => iso.split('-').reverse().join('.')

// ---------- Lesen ----------

const byFrom = (a: { validFrom: string | null }, b: { validFrom: string | null }): number =>
  (a.validFrom ?? '') < (b.validFrom ?? '') ? -1 : (a.validFrom ?? '') > (b.validFrom ?? '') ? 1 : 0

async function assemble(db: Executor, rows: (typeof loans.$inferSelect)[]): Promise<Loan[]> {
  if (rows.length === 0) return []
  const splits = await db.select().from(loanSplits).orderBy(sql`rowid`)
  const parts = await db.select().from(loanParts).orderBy(sql`rowid`)
  const terms = await db.select().from(loanTerms).orderBy(sql`rowid`)
  const years = await db.select().from(loanYears)
  const repayments = await db.select().from(loanRepayments).orderBy(sql`"date" DESC, rowid DESC`)
  const files = await db.select().from(loanFiles).orderBy(sql`rowid`)
  const names = new Map(files.length === 0 ? [] : (await db.select({ file: uploads.file, name: uploads.originalName }).from(uploads).where(inArray(uploads.file, files.map((f) => f.file)))).map((u) => [u.file, u.name]))
  const atItems = await filesAtCostItems(db, files.map((f) => f.file))
  return rows.map((row): Loan => ({
    ...row,
    splits: splits.filter((s) => s.loanId === row.id).sort(byFrom).map((s) => ({
      validFrom: s.validFrom,
      parts: parts.filter((p) => p.splitId === s.id).map((p) => ({ propertyId: p.propertyId, unitId: p.unitId, amountCents: p.amountCents })),
    })),
    terms: terms.filter((t) => t.loanId === row.id).sort(byFrom).map(({ id: _id, loanId: _loan, ...t }) => t),
    years: years.filter((y) => y.loanId === row.id).sort((a, b) => b.year - a.year).map(({ loanId: _loan, ...y }) => y),
    repayments: repayments.filter((r) => r.loanId === row.id).map(({ loanId: _loan, ...r }) => r),
    files: files.filter((f) => f.loanId === row.id).map((f): LoanFile => ({
      file: f.file, year: f.year, originalName: names.get(f.file) || f.file,
      inUse: atItems.has(f.file) || files.some((o) => o.file === f.file && o.loanId !== row.id),
    })),
  }))
}

export async function readLoan(db: Executor, id: string): Promise<Loan | null> {
  return (await assemble(db, await db.select().from(loans).where(eq(loans.id, id))))[0] ?? null
}
export async function allLoans(db: Executor): Promise<Loan[]> {
  return assemble(db, await db.select().from(loans).orderBy(sql`rowid`))
}
export async function listLoans(db: Executor, propertyId: string): Promise<Loan[]> {
  return (await allLoans(db)).filter((l) => loanPropertyIds(l).includes(propertyId))
}
// Die Objekte eines Darlehens, für `?property=` an den Routen (index.ts); leer, wenn es das Darlehen nicht gibt.
export async function propertiesOfLoan(db: Executor, id: string): Promise<string[]> {
  const rows = await db.select({ p: loanParts.propertyId }).from(loanParts).innerJoin(loanSplits, eq(loanParts.splitId, loanSplits.id)).where(eq(loanSplits.loanId, id)).orderBy(sql`loan_parts.rowid`)
  return [...new Set(rows.map((r) => r.p))]
}

// ---------- Belege ----------

async function filesAtCostItems(db: Executor, files: readonly string[]): Promise<Set<string>> {
  if (files.length === 0) return new Set()
  const direct = await db.select({ file: costItems.invoiceFile }).from(costItems).where(inArray(costItems.invoiceFile, [...files]))
  const booked = await db.select({ file: assessments.file }).from(assessmentLines).innerJoin(assessments, eq(assessments.id, assessmentLines.assessmentId))
    .where(and(inArray(assessments.file, [...files]), isNotNull(assessmentLines.costItemId)))
  return new Set([...direct, ...booked].flatMap((r) => (r.file === null ? [] : [r.file])))
}
export async function filesAtLoans(db: Executor, files: readonly string[] | null = null): Promise<Set<string>> {
  const rows = files === null ? await db.select({ file: loanFiles.file }).from(loanFiles) : files.length === 0 ? [] : await db.select({ file: loanFiles.file }).from(loanFiles).where(inArray(loanFiles.file, [...files]))
  return new Set(rows.map((r) => r.file))
}
// Je Beleg seine Darlehen mit Bezeichnung und Jahr des Auszugs, für `GET /api/uploads`.
export async function loanLinksByFile(db: Executor): Promise<Map<string, UploadLoanLink[]>> {
  const out = new Map<string, UploadLoanLink[]>()
  for (const l of await allLoans(db)) for (const f of l.files) out.set(f.file, [...(out.get(f.file) ?? []), { label: l.label, year: f.year, propertyIds: loanPropertyIds(l) }])
  return out
}
// Je Beleg die Objekte seiner Darlehen, für die Suche (searchIndex.ts).
export async function loanFileProperties(db: Executor): Promise<Map<string, Set<string>>> {
  const rows = await db.selectDistinct({ file: loanFiles.file, p: loanParts.propertyId }).from(loanFiles)
    .innerJoin(loanSplits, eq(loanSplits.loanId, loanFiles.loanId)).innerJoin(loanParts, eq(loanParts.splitId, loanSplits.id))
  const out = new Map<string, Set<string>>()
  for (const r of rows) out.set(r.file, (out.get(r.file) ?? new Set()).add(r.p))
  return out
}

// ---------- Prüfen ----------

type Body = Record<string, unknown>
const given = (body: Body, key: string): boolean => Object.hasOwn(body, key)
const isObject = (x: unknown): x is Body => x !== null && typeof x === 'object' && !Array.isArray(x)
const blank = (x: unknown): boolean => x === undefined || x === null || x === ''

function textOf(value: unknown, max: number, what: string): string | null {
  if (blank(value)) return null
  if (typeof value !== 'string') throw new LoanError(400, `${what} ist kein Text.`)
  const t = value.trim()
  if (t.length > max) throw new LoanError(400, `${what} ist zu lang (höchstens ${max.toLocaleString('de-DE')} Zeichen).`)
  return t === '' ? null : t
}
function dayOf(value: unknown, what: string): string | null {
  if (blank(value)) return null
  if (typeof value !== 'string' || !isFullDay(value)) throw new LoanError(400, `${what} ist kein Tag in der Form JJJJ-MM-TT. Bitte wählen Sie ihn im Kalender.`)
  return value
}
function centsOf(value: unknown, what: string, zero: boolean): number | null {
  if (blank(value)) return null
  if (typeof value !== 'number' || !Number.isInteger(value)) throw new LoanError(400, `${what} ist kein Betrag in ganzen Cent.`)
  if (value < 0 || (!zero && value === 0)) throw new LoanError(400, `${what} muss ${zero ? 'null oder mehr' : 'größer als null'} sein.`)
  if (value > LOAN_CENTS_MAX) throw new LoanError(400, `${what} ist zu hoch (höchstens ${euroText(LOAN_CENTS_MAX)}). Bitte prüfen Sie die Eingabe.`)
  return value
}
export function loanYearOf(value: unknown, today: string): number {
  const year = typeof value === 'string' && /^\d{4}$/.test(value) ? Number(value) : value
  if (typeof year !== 'number' || !Number.isInteger(year) || year < LOAN_YEAR_MIN) throw new LoanError(400, 'Bitte geben Sie das Jahr vierstellig an, etwa 2025.')
  if (year > Number(today.slice(0, 4))) throw new LoanError(400, `Das Jahr ${year} liegt in der Zukunft. Jahreswerte stehen erst im Jahresauszug der Bank.`)
  return year
}

async function splitsOf(db: Executor, value: unknown): Promise<LoanSplit[]> {
  if (!Array.isArray(value)) throw new LoanError(400, 'Die Aufteilung des Darlehens ist unlesbar. Bitte laden Sie die Seite neu.')
  const known = new Set((await db.select({ id: properties.id }).from(properties)).map((p) => p.id))
  const unitProperty = new Map((await db.select({ id: units.id, p: units.propertyId }).from(units)).map((u) => [u.id, u.p]))
  return value.map((s: unknown): LoanSplit => {
    if (!isObject(s) || !Array.isArray(s.parts)) throw new LoanError(400, 'Die Aufteilung des Darlehens ist unlesbar. Bitte laden Sie die Seite neu.')
    return {
      validFrom: dayOf(s.validFrom, 'Der Tag, ab dem eine Aufteilung gilt,'),
      parts: s.parts.map((p: unknown): LoanPart => {
        if (!isObject(p) || typeof p.propertyId !== 'string' || p.propertyId === '') throw new LoanError(400, 'Zu welchem Objekt gehört dieser Teil des Darlehens? Bitte wählen Sie ein Objekt.')
        if (!known.has(p.propertyId)) throw new LoanError(400, 'Ein Objekt der Aufteilung gibt es nicht (mehr). Bitte laden Sie die Seite neu.')
        const unitId = typeof p.unitId === 'string' && p.unitId !== '' ? p.unitId : null
        if (unitId !== null && unitProperty.get(unitId) !== p.propertyId) throw new LoanError(400, 'Eine Wohnung der Aufteilung gibt es in diesem Objekt nicht (mehr). Bitte laden Sie die Seite neu.')
        return { propertyId: p.propertyId, unitId, amountCents: centsOf(p.amountCents, 'Der Betrag eines Teils', false) }
      }),
    }
  }).sort(byFrom)
}

function termsOf(value: unknown): LoanTerm[] {
  if (!Array.isArray(value)) throw new LoanError(400, 'Die Konditionen des Darlehens sind unlesbar. Bitte laden Sie die Seite neu.')
  const terms = value.map((t: unknown): LoanTerm => {
    if (!isObject(t)) throw new LoanError(400, 'Die Konditionen des Darlehens sind unlesbar. Bitte laden Sie die Seite neu.')
    const rate = blank(t.rateMilli) ? null : t.rateMilli
    if (rate !== null && (typeof rate !== 'number' || !Number.isInteger(rate) || rate < 0 || rate > 100_000)) throw new LoanError(400, 'Der Sollzins ist unlesbar oder zu hoch. Geben Sie ihn in Prozent ein, mit höchstens drei Nachkommastellen, etwa 3,125.')
    const kind = blank(t.repaymentKind) ? null : t.repaymentKind
    if (kind !== null && !(LOAN_TERM_KIND_VALUES as readonly unknown[]).includes(kind)) throw new LoanError(400, 'Bitte wählen Sie die Art der Tilgung aus der Liste.')
    return {
      validFrom: dayOf(t.validFrom, 'Der Tag, ab dem Konditionen gelten,'),
      rateMilli: rate, paymentCents: centsOf(t.paymentCents, 'Die Rate', true),
      repaymentKind: kind as LoanTermKind | null, fixedUntil: dayOf(t.fixedUntil, 'Das Ende der Zinsbindung'),
    }
  // Eine Stufe ohne jede Angabe sagt nichts; das Formular schickt sie, wenn das einzige Feld geleert ist.
  }).filter((t) => t.rateMilli !== null || t.paymentCents !== null || t.repaymentKind !== null || t.fixedUntil !== null).sort(byFrom)
  terms.forEach((t, i) => {
    if (i > 0 && t.validFrom === terms[i - 1]?.validFrom) throw new LoanError(400, 'Zwei Stufen der Konditionen gelten ab demselben Tag. Bitte ändern Sie einen der Tage.')
  })
  return terms
}

type Core = Pick<Loan, 'label' | 'lender' | 'iban' | 'amountCents' | 'paidOutOn' | 'firstPaymentOn' | 'endsOn' | 'note' | 'splits' | 'terms'>
const coreOf = (l: Core): Core => ({ label: l.label, lender: l.lender, iban: l.iban, amountCents: l.amountCents, paidOutOn: l.paidOutOn, firstPaymentOn: l.firstPaymentOn, endsOn: l.endsOn, note: l.note, splits: l.splits, terms: l.terms })

// Verschmilzt nach Anwesenheit des Schlüssels: Ein fehlender lässt stehen, `null` leert.
async function prepare(db: Executor, wantedProperty: string | null, body: Body, current: Loan | null): Promise<Core> {
  const label = given(body, 'label') || !current ? textOf(body.label, LOAN_LABEL_MAX, 'Die Bezeichnung') : current.label
  if (label === null) throw new LoanError(400, 'Bitte geben Sie dem Darlehen eine Bezeichnung, etwa „Hausbank 2019“.')
  const pick = <K extends keyof Core>(key: K, read: () => Core[K]): Core[K] | null => (given(body, key) ? read() : current?.[key] ?? null)
  const paidOutOn = pick('paidOutOn', () => dayOf(body.paidOutOn, 'Der Tag der Auszahlung'))
  const firstPaymentOn = pick('firstPaymentOn', () => dayOf(body.firstPaymentOn, 'Der Tag der ersten Rate'))
  if (paidOutOn !== null && firstPaymentOn !== null && firstPaymentOn < paidOutOn) throw new LoanError(400, 'Die erste Rate liegt vor der Auszahlung. Bitte prüfen Sie beide Tage.')
  const endsOn = pick('endsOn', () => dayOf(body.endsOn, 'Das Ende des Darlehens'))
  if (paidOutOn !== null && endsOn !== null && endsOn < paidOutOn) throw new LoanError(400, 'Das Ende des Darlehens liegt vor der Auszahlung. Bitte prüfen Sie beide Tage.')
  const amountCents = pick('amountCents', () => centsOf(body.amountCents, 'Der Darlehensbetrag', false))
  let splits: LoanSplit[]
  if (given(body, 'splits')) splits = await splitsOf(db, body.splits)
  else if (current) splits = current.splits
  else {
    if (wantedProperty === null) throw new LoanError(400, 'Zu welchem Objekt gehört das Darlehen? Bitte wählen Sie ein Objekt.')
    splits = wholeSplit(wantedProperty)
  }
  const problem = splitProblem(amountCents, splits)
  if (problem !== null) throw new LoanError(400, problem)
  return {
    label, amountCents, paidOutOn, firstPaymentOn, endsOn, splits,
    lender: pick('lender', () => textOf(body.lender, LOAN_LENDER_MAX, 'Der Name der Bank')),
    iban: pick('iban', () => acceptIban(body.iban, current?.iban, IBAN_LABELS.loan) || null),
    note: pick('note', () => textOf(body.note, LOAN_NOTE_MAX, 'Die Notiz')),
    terms: given(body, 'terms') ? termsOf(body.terms) : current?.terms ?? [],
  }
}

// ---------- Schreiben ----------
// Jede Funktion prüft alles, bevor sie schreibt, und schreibt in einer Transaktion des Aufrufers (`writeLoan` in index.ts).

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b)

async function writeSplits(db: Executor, id: string, splits: readonly LoanSplit[], newId: () => string): Promise<void> {
  await db.delete(loanSplits).where(eq(loanSplits.loanId, id))
  for (const s of splits) {
    const splitId = newId()
    await db.insert(loanSplits).values({ id: splitId, loanId: id, validFrom: s.validFrom })
    for (const p of s.parts) await db.insert(loanParts).values({ id: newId(), splitId, ...p })
  }
}
async function writeTerms(db: Executor, id: string, terms: readonly LoanTerm[], newId: () => string): Promise<void> {
  await db.delete(loanTerms).where(eq(loanTerms.loanId, id))
  for (const t of terms) await db.insert(loanTerms).values({ id: newId(), loanId: id, ...t })
}

export async function insertLoan(db: Executor, wantedProperty: string | null, body: Body, newId: () => string): Promise<Loan> {
  const { splits, terms, ...row } = await prepare(db, wantedProperty, body, null)
  // Mit gewähltem Objekt muss es beteiligt sein, sonst verschwände das eben angelegte Darlehen aus seiner Karte.
  if (wantedProperty !== null && !loanPropertyIds({ splits }).includes(wantedProperty)) throw new LoanError(400, 'Das gewählte Objekt ist an diesem Darlehen nicht beteiligt. Bitte tragen Sie für dieses Objekt einen Teil ein.')
  const id = newId()
  await db.insert(loans).values({ id, ...row })
  await writeSplits(db, id, splits, newId)
  await writeTerms(db, id, terms, newId)
  return readLoan(db, id) as Promise<Loan>
}

export async function updateLoan(db: Executor, id: string, body: Body, newId: () => string): Promise<Loan | null> {
  const current = await readLoan(db, id)
  if (!current) return null
  const next = await prepare(db, null, body, current)
  // Nur die Stammdaten: Ein inzwischen eingetragener Jahreswert macht das Fenster nicht alt.
  const seen = isObject(body.ifUnchanged) ? { ifUnchanged: coreOf(body.ifUnchanged as Core) } : {}
  requireUnchanged(`Das Darlehen „${current.label}“`, coreOf(current), next, seen)
  const { splits, terms, ...row } = next
  await db.update(loans).set(row).where(eq(loans.id, id))
  if (!same(splits, current.splits)) await writeSplits(db, id, splits, newId)
  if (!same(terms, current.terms)) await writeTerms(db, id, terms, newId)
  return readLoan(db, id)
}

export async function saveLoanYear(db: Executor, id: string, yearValue: unknown, body: Body, today: string): Promise<Loan | null> {
  const loan = await readLoan(db, id)
  if (!loan) return null
  const year = loanYearOf(yearValue, today)
  const current: LoanYear = loan.years.find((y) => y.year === year) ?? { year, interestCents: null, principalCents: null, balanceCents: null }
  const pick = (key: 'interestCents' | 'principalCents' | 'balanceCents', what: string): number | null => (given(body, key) ? centsOf(body[key], what, true) : current[key])
  const next: LoanYear = {
    year, interestCents: pick('interestCents', 'Die Zinsen'), principalCents: pick('principalCents', 'Die Tilgung'), balanceCents: pick('balanceCents', 'Die Restschuld'),
  }
  requireUnchanged(`Der Jahreswert ${year} von „${loan.label}“`, current, next, body)
  const empty = next.interestCents === null && next.principalCents === null && next.balanceCents === null
  // Alle drei geleert: Das Jahr hat keine Werte mehr, der Auszug bleibt (die Rückfrage stellt das Fenster).
  if (empty && loan.years.some((y) => y.year === year)) return removeLoanYear(db, id, year)
  if (empty) throw new LoanError(400, 'Bitte tragen Sie mindestens einen Wert ein: Zinsen, Tilgung oder Restschuld. Steht im Auszug null Euro, tragen Sie 0 ein.')
  await db.insert(loanYears).values({ loanId: id, ...next }).onConflictDoUpdate({ target: [loanYears.loanId, loanYears.year], set: next })
  return readLoan(db, id)
}
export async function removeLoanYear(db: Executor, id: string, yearValue: unknown): Promise<Loan | null> {
  const loan = await readLoan(db, id)
  if (!loan) return null
  const year = Number(yearValue)
  if (!loan.years.some((y) => y.year === year)) throw new LoanError(404, NO_LOAN_YEAR)
  await db.delete(loanYears).where(and(eq(loanYears.loanId, id), eq(loanYears.year, year)))
  return readLoan(db, id)
}

// Ein Kreis (A löst B ab, B löst A ab), auch über mehrere Darlehen: Der Satz dazu, sonst `null`. Aus einem Backup kann trotzdem
// einer kommen; jedes Darlehen wird deshalb nur einmal besucht.
async function payoffCircle(db: Executor, loanId: string, newLoanId: string): Promise<string | null> {
  const links = await db.select({ from: loanRepayments.loanId, to: loanRepayments.newLoanId }).from(loanRepayments).where(isNotNull(loanRepayments.newLoanId))
  const later = new Set([newLoanId])
  for (const id of later) for (const l of links) if (l.from === id && l.to !== null) later.add(l.to)
  if (!later.has(loanId)) return null
  const names = new Map((await db.select({ id: loans.id, label: loans.label }).from(loans)).map((l) => [l.id, l.label]))
  const direct = links.some((l) => l.from === newLoanId && l.to === loanId)
  return `Das neue Darlehen „${names.get(newLoanId) ?? ''}“ wurde laut Ihren Angaben selbst ${direct ? '' : 'über weitere Darlehen '}durch „${names.get(loanId) ?? ''}“ abgelöst. Bitte wählen Sie das Darlehen, das danach kam, oder lassen Sie die Angabe leer.`
}

async function repaymentOf(db: Executor, loanId: string, body: Body, current: LoanRepayment | null, today: string): Promise<Omit<LoanRepayment, 'id'>> {
  const kind = given(body, 'kind') || !current ? body.kind : current.kind
  if (!(LOAN_REPAYMENT_KIND_VALUES as readonly unknown[]).includes(kind)) throw new LoanError(400, 'Bitte wählen Sie „Sondertilgung“, „Tilgungszuschuss“ oder „Ablösung“.')
  const what = LOAN_REPAYMENT_LABELS[kind as LoanRepaymentKind]
  const date = given(body, 'date') || !current ? dayOf(body.date, `Der Tag (${what})`) : current.date
  if (date === null) throw new LoanError(400, `An welchem Tag war es (${what})? Bitte wählen Sie ihn im Kalender.`)
  if (date > today) throw new LoanError(400, `Der Tag (${what}) liegt in der Zukunft. Bitte tragen Sie die Zahlung ein, wenn die Bank sie gebucht hat.`)
  const amountCents = given(body, 'amountCents') || !current ? centsOf(body.amountCents, `Der Betrag (${what})`, false) : current.amountCents
  if (amountCents === null) throw new LoanError(400, `Bitte tragen Sie den Betrag ein (${what}).`)
  // Das neue Darlehen gibt es nur bei einer Ablösung; wechselt die Art, fällt der Verweis weg.
  const wanted = given(body, 'newLoanId') ? body.newLoanId : current?.newLoanId ?? null
  const newLoanId = kind === 'payoff' && typeof wanted === 'string' && wanted !== '' ? wanted : null
  if (newLoanId === loanId) throw new LoanError(400, 'Ein Darlehen löst sich nicht selbst ab. Bitte wählen Sie das neue Darlehen oder lassen Sie die Angabe leer.')
  if (newLoanId !== null && (await db.select({ id: loans.id }).from(loans).where(eq(loans.id, newLoanId))).length === 0) throw new LoanError(400, 'Das neue Darlehen gibt es nicht (mehr). Bitte laden Sie die Seite neu.')
  // Nur eine neue Angabe: Betrag und Tag einer Zahlung bleiben auch in einem Kreis aus einem Backup änderbar.
  const circle = newLoanId === null || newLoanId === current?.newLoanId ? null : await payoffCircle(db, loanId, newLoanId)
  if (circle !== null) throw new LoanError(400, circle)
  return { kind: kind as LoanRepaymentKind, date, amountCents, newLoanId }
}
export async function insertLoanRepayment(db: Executor, id: string, repaymentId: string, body: Body, today: string): Promise<Loan | null> {
  if (!(await readLoan(db, id))) return null
  await db.insert(loanRepayments).values({ id: repaymentId, loanId: id, ...await repaymentOf(db, id, body, null, today) })
  return readLoan(db, id)
}
export async function updateLoanRepayment(db: Executor, id: string, repaymentId: string, body: Body, today: string): Promise<Loan | null> {
  const loan = await readLoan(db, id)
  if (!loan) return null
  const current = loan.repayments.find((r) => r.id === repaymentId)
  if (!current) throw new LoanError(404, NO_LOAN_REPAYMENT)
  const next = await repaymentOf(db, id, body, current, today)
  requireUnchanged(`Die Zahlung vom ${day(current.date)}`, current, { id: repaymentId, ...next }, body)
  await db.update(loanRepayments).set(next).where(eq(loanRepayments.id, repaymentId))
  return readLoan(db, id)
}
export async function removeLoanRepayment(db: Executor, id: string, repaymentId: string): Promise<Loan | null> {
  const loan = await readLoan(db, id)
  if (!loan) return null
  if (!loan.repayments.some((r) => r.id === repaymentId)) throw new LoanError(404, NO_LOAN_REPAYMENT)
  await db.delete(loanRepayments).where(eq(loanRepayments.id, repaymentId))
  return readLoan(db, id)
}

// Hängt einen vorhandenen Beleg an; liegt er schon dort, ändert sich nur sein Jahr. Dass die Datei da ist und kein
// Zählerfoto, prüft die Route.
export async function attachLoanFile(db: Executor, id: string, file: string, yearValue: unknown, today: string): Promise<Loan | null> {
  const loan = await readLoan(db, id)
  if (!loan) return null
  const year = blank(yearValue) ? null : loanYearOf(yearValue, today)
  await db.insert(loanFiles).values({ loanId: id, file, year }).onConflictDoUpdate({ target: [loanFiles.loanId, loanFiles.file], set: { year } })
  return readLoan(db, id)
}
// Die Belege, die nach dem Entfernen nirgends mehr hängen; sie legt die Route in den Papierkorb.
export type LoanFilesRemoved = { orphaned: string[] }
export async function detachLoanFile(db: Executor, id: string, file: string): Promise<LoanFilesRemoved | null> {
  const loan = await readLoan(db, id)
  if (!loan) return null
  const there = loan.files.find((f) => f.file === file)
  if (!there) throw new LoanError(404, NO_LOAN_FILE)
  await db.delete(loanFiles).where(and(eq(loanFiles.loanId, id), eq(loanFiles.file, file)))
  return { orphaned: there.inUse ? [] : [file] }
}
export async function removeLoan(db: Executor, id: string): Promise<LoanFilesRemoved | null> {
  const loan = await readLoan(db, id)
  if (!loan) return null
  // Andere Finanzierungskosten bleiben welche, nur ohne Darlehen; die Zuordnung der Zinsen geht mit (CASCADE).
  await db.update(costItemFinancing).set({ loanId: null }).where(and(eq(costItemFinancing.loanId, id), eq(costItemFinancing.decision, 'other')))
  await db.delete(loans).where(eq(loans.id, id))
  return { orphaned: loan.files.filter((f) => !f.inUse).map((f) => f.file) }
}

// ---------- Wohnung und Objekt ----------

const partsOf = (db: Executor) => db.select({ id: loanParts.id, splitId: loanParts.splitId, loanId: loanSplits.loanId, propertyId: loanParts.propertyId, unitId: loanParts.unitId, amountCents: loanParts.amountCents })
  .from(loanParts).innerJoin(loanSplits, eq(loanParts.splitId, loanSplits.id))

export async function countLoansOf(db: Executor, propertyId: string): Promise<number> {
  return new Set((await partsOf(db).where(eq(loanParts.propertyId, propertyId))).map((p) => p.loanId)).size
}
export async function countLoansOfUnit(db: Executor, unitId: string): Promise<number> {
  return new Set((await partsOf(db).where(eq(loanParts.unitId, unitId))).map((p) => p.loanId)).size
}
// Vor dem Löschen einer Wohnung: Ihr Teil fällt auf das Objekt zurück, damit die Teile weiter das Ganze ergeben. Hat das
// Objekt in derselben Stufe schon einen Teil, werden beide einer.
export async function releaseLoanUnit(db: Executor, unitId: string): Promise<void> {
  for (const p of await partsOf(db).where(eq(loanParts.unitId, unitId))) {
    const [own] = (await partsOf(db).where(and(eq(loanParts.splitId, p.splitId), eq(loanParts.propertyId, p.propertyId)))).filter((o) => o.unitId === null)
    if (own) {
      await db.update(loanParts).set({ amountCents: (own.amountCents ?? 0) + (p.amountCents ?? 0) }).where(eq(loanParts.id, own.id))
      await db.delete(loanParts).where(eq(loanParts.id, p.id))
    } else await db.update(loanParts).set({ unitId: null }).where(eq(loanParts.id, p.id))
  }
}

// Wiederherstellen und Rücksprung: was kein Fremdschlüssel sieht.
export async function loanViolations(db: Executor): Promise<string[]> {
  const out: string[] = []
  const unitProperty = new Map((await db.select({ id: units.id, p: units.propertyId }).from(units)).map((u) => [u.id, u.p]))
  for (const l of await allLoans(db)) {
    if (l.splits.some((s) => s.parts.some((p) => p.unitId !== null && unitProperty.get(p.unitId) !== p.propertyId))) out.push(`Das Darlehen „${l.label}“ verweist auf eine Wohnung eines anderen Objekts.`)
    const problem = splitProblem(l.amountCents, l.splits)
    if (problem !== null) out.push(`Aufteilung des Darlehens „${l.label}“: ${problem}`)
  }
  return out
}
