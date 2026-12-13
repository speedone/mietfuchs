// Die Angaben der Umsatzsteuer (#316, Stufe 1, Plan S1-4.1) beim Speichern: lesen, prüfen, schreiben. Gerechnet wird
// damit nur über shared/vat.ts (`vatTreatmentAt`), aufgelöst im Schnappschuss.
//
// **Abgelehnt, nicht still geradegerückt**: Eine Angabe zur Steuer, die nicht passt, ist eine 400 mit Satz. Fiele sie
// still weg, rechnete Mietfuchs ohne Steuer weiter, und niemand merkte es. Einzige Ausnahme wie bei allen Staffeln:
// Zwei Stufen zum selben Stichtag, dann gilt die letzte (server/src/schedule.ts).
import { eq } from 'drizzle-orm'
import type { LandlordVatStep, PrepaymentInvoicedStep, Tenancy, TenancyVatStep, VatByRate, VatConfirmation } from '../../../shared/types.ts'
import type { Executor } from './client.ts'
import {
  AMOUNTS_BASES, LANDLORD_VAT_STATUSES, PREPAYMENT_INVOICED_ANSWERS, propertyVatStatus, tenancyPrepaymentInvoiced, tenancyVat,
  tenancyVatConfirmations, VAT_END_REASONS, VAT_ON_TOP, VAT_TREATMENTS, vatStatus,
} from './schema.ts'
import { compareText } from '../apportion.ts'
import { netWithoutConversion } from '../../../shared/vatConvert.ts'
import { vatStepAt } from '../../../shared/vat.ts'

// Eine Ablehnung beim Speichern einer Angabe zur Umsatzsteuer. `details` trägt bei einer Rückfrage (409) die Liste,
// die die Oberfläche zeigt (E6: Statuswechsel, der Mietverhältnisse mit Umsatzsteuer berührt).
export class VatDataError extends Error {
  status: 400 | 404 | 409
  details: Record<string, unknown> | undefined
  constructor(status: 400 | 404 | 409, message: string, details?: Record<string, unknown>) {
    super(message)
    this.status = status
    this.details = details
  }
}

const RELOAD = 'Bitte laden Sie die Seite neu und versuchen Sie es noch einmal.'
const isMonth = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(v)
const isDay = (v: unknown): v is string => {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false
  const d = new Date(`${v}T00:00:00Z`)
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v
}
const oneOf = <T extends string>(list: readonly T[], v: unknown): T | undefined => list.find((x) => x === v)
const record = (v: unknown): Record<string, unknown> | null => (typeof v === 'object' && v !== null && !Array.isArray(v) ? v as Record<string, unknown> : null)
const list = (v: unknown, what: string): unknown[] => {
  if (!Array.isArray(v)) throw new VatDataError(400, `${what} ist eine Liste. ${RELOAD}`)
  return v
}
// Je Stichtag der letzte, nach Stichtag sortiert (dieselbe Regel wie jede Staffel).
function lastPerKey<T>(entries: readonly T[], key: (e: T) => string): T[] {
  const byKey = new Map<string, T>()
  for (const e of entries) byKey.set(key(e), e)
  return [...byKey.entries()].sort(([a], [b]) => compareText(a, b)).map(([, e]) => e)
}

const STEP_TEXT = `Eine Stufe der Umsatzsteuer braucht einen Monat (JJJJ-MM), die Behandlung (steuerfrei, Stellplatz oder Option) und die Angabe zum Zuschlag. ${RELOAD}`

// Die Steuerstaffel des Mietverhältnisses (`TenancyVatStep[]`); `null` oder leer entfernt sie.
export function readVatSteps(v: unknown): TenancyVatStep[] | undefined {
  if (v === null || v === undefined) return undefined
  const steps = list(v, 'Die Steuerstaffel').map((x): TenancyVatStep => {
    const r = record(x)
    const treatment = oneOf(VAT_TREATMENTS, r?.treatment)
    const onTop = oneOf(VAT_ON_TOP, r?.onTop)
    if (!r || !isMonth(r.from) || treatment === undefined || onTop === undefined) throw new VatDataError(400, STEP_TEXT)
    const amountsBasis = r.amountsBasis === undefined || r.amountsBasis === null ? 'gross' : oneOf(AMOUNTS_BASES, r.amountsBasis)
    if (amountsBasis === undefined) throw new VatDataError(400, `Ob die Beträge brutto oder netto erfasst sind, ist unbekannt. ${RELOAD}`)
    const area = r.optedAreaM2 ?? null
    if (area !== null && (typeof area !== 'number' || !Number.isFinite(area) || area < 0)) throw new VatDataError(400, 'Die Fläche mit Option ist eine Zahl ab 0.')
    const endReason = r.endReason === undefined || r.endReason === null || r.endReason === '' ? null : oneOf(VAT_END_REASONS, r.endReason)
    if (endReason === undefined) throw new VatDataError(400, `Der Grund für das Ende der Umsatzsteuer ist unbekannt. ${RELOAD}`)
    if (endReason !== null && treatment !== 'exempt') throw new VatDataError(400, 'Ein Grund für das Ende gehört nur zu einer Stufe „steuerfrei“.')
    const consentOn = r.consentOn === undefined || r.consentOn === null || r.consentOn === '' ? null : r.consentOn
    if (consentOn !== null && (!isDay(consentOn) || (endReason !== 'withdrawn' && endReason !== 'misentered'))) {
      throw new VatDataError(400, 'Der Tag der Zustimmung des Finanzamts gehört nur zur Rücknahme der Option oder zu einem falsch eingetragenen Beginn und ist ein Datum (JJJJ-MM-TT).')
    }
    return { from: r.from, treatment, onTop, amountsBasis, optedAreaM2: area, endReason, consentOn }
  })
  const out = lastPerKey(steps, (s) => s.from)
  return out.length > 0 ? out : undefined
}

// Netto erfasste Beträge (`amountsBasis: 'net'`) setzt nur der bestätigte Umstieg (`PUT /api/tenancies/:id/vat-convert`),
// und nur für die Monate, die er umgestellt hat (Durchsicht S1-4). Ein gewöhnliches Speichern, das die Option vorzieht
// oder ein neues Mietverhältnis mit „netto“ anlegt, erklärte brutto erfasste Beträge zu netto: Die Steuer käme ein zweites
// Mal hinzu. Der Umstieg selbst kennzeichnet seinen Rumpf mit `VAT_CONVERSION` (kein JSON-Rumpf kann das).
//
// Ausnahme (Praxistest 0.22): Trägt der Vermieter die Option zum ersten Mal ein (keine gespeicherte Stufe mit Option) oder
// zieht er ihren Beginn vor (Durchsicht M1, nur die Monate davor), fragt das Formular, ob die Beträge netto oder brutto stehen; „netto“ schickt `vatEnteredNet: true`. Dann sind die Beträge eben
// eingegeben und netto gemeint, nichts wird umgedeutet. Angenommen wird netto so nur in Monaten mit Option und Zuschlag,
// ebenso mit einem Stellplatz mit Umsatzsteuer (#890).
export const VAT_CONVERSION = Symbol('vat-conversion')
export function requireNetFromConversion(before: Pick<Tenancy, 'vat'> | null, after: Pick<Tenancy, 'vat'>, body: unknown): void {
  if (typeof body === 'object' && body !== null && Reflect.get(body, VAT_CONVERSION) === true) return
  const declared = typeof body === 'object' && body !== null && Reflect.get(body, 'vatEnteredNet') === true
  // Durchsicht M1: auch für Monate vor der frühesten gespeicherten Option (vorgezogener Beginn), und nur für sie.
  // #890: ein Stellplatz mit Umsatzsteuer (Stufe `parking`) wie die Option.
  const earliest = (before?.vat ?? []).filter((s) => s.treatment !== 'exempt').map((s) => s.from).sort()[0] ?? null
  const months = netWithoutConversion(before?.vat, after.vat).filter((m) => {
    if (!declared || (earliest !== null && m >= earliest)) return true
    const step = vatStepAt(after.vat, m)
    return !(step !== null && step.treatment !== 'exempt' && step.onTop === 'yes')
  })
  const first = months[0]
  if (first === undefined) return
  const month = `${first.slice(5, 7)}/${first.slice(0, 4)}`
  throw new VatDataError(400, `Ab ${month} sind die Beträge nicht auf netto umgestellt. Netto erfasst sind sie erst, wenn Sie sie in der Liste der Mietverhältnisse mit „Beträge auf netto umstellen …“ umstellen. Gespeichert wurde nichts. ${RELOAD}`)
}

// Die Bestätigungen je Jahr (Frage 3). „Nur in einem Teil der Räume“ (`partial`) gehört zur Teiloption in Stufe 2 und
// wird noch nicht angenommen (Plan E4).
export function readVatConfirmations(v: unknown): VatConfirmation[] | undefined {
  if (v === null || v === undefined) return undefined
  const rows = list(v, 'Die Bestätigungen der Nutzung').map((x): VatConfirmation => {
    const r = record(x)
    if (r?.answer === 'partial') throw new VatDataError(400, 'Eine Option nur für einen Teil der Räume rechnet Mietfuchs noch nicht. Bitte wählen Sie „Ja“ oder „Nein oder weiß nicht“.')
    const answer = r?.answer === 'yes' || r?.answer === 'no' ? r.answer : undefined
    const year = r?.year
    if (!r || typeof year !== 'number' || !Number.isInteger(year) || year < 1900 || year > 2200 || answer === undefined || !isDay(r.confirmedOn)) {
      throw new VatDataError(400, `Eine Bestätigung der Nutzung braucht das Jahr, die Antwort und den Tag der Bestätigung (JJJJ-MM-TT). ${RELOAD}`)
    }
    return { year, answer, areaM2: null, confirmedOn: r.confirmedOn }
  })
  const out = lastPerKey(rows, (c) => String(c.year))
  return out.length > 0 ? out : undefined
}

// Ob über die Vorauszahlungen Rechnungen bestehen (Frage 10), ab Monat und je Umfang (E27).
export function readPrepaymentInvoiced(v: unknown): PrepaymentInvoicedStep[] | undefined {
  if (v === null || v === undefined) return undefined
  const rows = list(v, 'Die Angaben zu Rechnungen über die Vorauszahlungen').map((x): PrepaymentInvoicedStep => {
    const r = record(x)
    const answer = oneOf(PREPAYMENT_INVOICED_ANSWERS, r?.answer)
    const scope = r?.scope === undefined || r.scope === null || r.scope === 'all' ? 'all' : r.scope === 'heating' ? 'heating' : undefined
    if (!r || !isMonth(r.from) || answer === undefined || scope === undefined) {
      throw new VatDataError(400, `Die Angabe zu Rechnungen über die Vorauszahlungen braucht einen Monat (JJJJ-MM) und die Antwort. ${RELOAD}`)
    }
    return { from: r.from, answer, ...(scope === 'heating' ? { scope } : {}) }
  })
  const out = lastPerKey(rows, (p) => `${p.scope ?? 'all'}|${p.from}`)
  return out.length > 0 ? out : undefined
}

// Der Status des Vermieters ab Tag (Einstellungen oder Objekt mit eigenem Status).
export function readLandlordVatSteps(v: unknown): LandlordVatStep[] | undefined {
  if (v === null || v === undefined) return undefined
  const rows = list(v, 'Der Status zur Umsatzsteuer').map((x): LandlordVatStep => {
    const r = record(x)
    const status = oneOf(LANDLORD_VAT_STATUSES, r?.status)
    if (!r || !isDay(r.from) || status === undefined) {
      throw new VatDataError(400, `Eine Stufe des Status zur Umsatzsteuer braucht einen Tag (JJJJ-MM-TT) und den Status (keine, Kleinunternehmer oder regelbesteuert). ${RELOAD}`)
    }
    return { from: r.from, status }
  })
  const out = lastPerKey(rows, (s) => s.from)
  return out.length > 0 ? out : undefined
}

// Steuernummer und USt-IdNr.: Text, höchstens 40 Zeichen; leer heißt keine.
export function readTaxIdentifier(v: unknown, what: string): string | null {
  if (v === null || v === undefined) return null
  if (typeof v !== 'string') throw new VatDataError(400, `${what} ist ein Text.`)
  const text = v.trim()
  if (text === '') return null
  if (text.length > 40) throw new VatDataError(400, `${what} hat höchstens 40 Zeichen. Bitte prüfen Sie, ob versehentlich mehr eingefügt wurde.`)
  return text
}

// Die enthaltene Steuer einer Kostenposition: Cent oder `null` (nicht angegeben), wahlweise je Satz; die Summe je Satz
// muss die Steuer treffen, und die Steuer liegt zwischen 0 und dem Betrag (bei einer Gutschrift spiegelbildlich).
export type InputVat = { inputVatCents: number | null; inputVatByRate: VatByRate[] | null; invoiceDate: string | null }
export function readInputVatCents(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null
  if (typeof v !== 'number' || !Number.isInteger(v)) throw new VatDataError(400, 'Die enthaltene Umsatzsteuer ist ein Betrag in Cent.')
  return v
}
export function readInputVatByRate(v: unknown): VatByRate[] | null {
  if (v === null || v === undefined) return null
  const rows = list(v, 'Die Umsatzsteuer je Satz').map((x): VatByRate => {
    const r = record(x)
    if (!r || typeof r.rate !== 'number' || !Number.isFinite(r.rate) || r.rate <= 0 || r.rate > 100
      || typeof r.netCents !== 'number' || !Number.isInteger(r.netCents) || typeof r.vatCents !== 'number' || !Number.isInteger(r.vatCents)) {
      throw new VatDataError(400, `Die Umsatzsteuer je Satz braucht Satz, Entgelt und Steuer in Cent. ${RELOAD}`)
    }
    return { rate: r.rate, included: r.included === true, netCents: r.netCents, vatCents: r.vatCents }
  })
  return rows.length > 0 ? rows : null
}
export function readInvoiceDate(v: unknown): string | null {
  if (v === null || v === undefined || v === '') return null
  if (!isDay(v)) throw new VatDataError(400, 'Das Rechnungsdatum ist ein Datum (JJJJ-MM-TT). Bitte wählen Sie es im Kalender.')
  return v
}
// Der Sinn der drei Angaben zusammen, nach dem Verschmelzen mit dem gespeicherten Stand.
export function inputVatProblem(amountCents: number, vat: InputVat): string | null {
  const cents = vat.inputVatCents
  if (cents === null) return vat.inputVatByRate === null ? null : 'Die Umsatzsteuer je Satz braucht auch die Summe der Steuer.'
  const inRange = amountCents >= 0 ? cents >= 0 && cents <= amountCents : cents <= 0 && cents >= amountCents
  if (!inRange) return 'Die enthaltene Umsatzsteuer liegt zwischen 0 € und dem Betrag der Rechnung.'
  if (vat.inputVatByRate !== null && vat.inputVatByRate.reduce((s, r) => s + r.vatCents, 0) !== cents) {
    return 'Die Umsatzsteuer je Satz ergibt zusammen nicht die enthaltene Umsatzsteuer. Bitte prüfen Sie die Teilbeträge.'
  }
  return null
}

// ---------- Schreiben ----------

// Die drei Listen eines Mietverhältnisses, ganz ersetzt wie jede Staffel.
export async function writeTenancyVat(db: Executor, t: Pick<Tenancy, 'id' | 'vat' | 'vatConfirmations' | 'prepaymentInvoiced'>): Promise<void> {
  await db.delete(tenancyVat).where(eq(tenancyVat.tenancyId, t.id))
  await db.delete(tenancyVatConfirmations).where(eq(tenancyVatConfirmations.tenancyId, t.id))
  await db.delete(tenancyPrepaymentInvoiced).where(eq(tenancyPrepaymentInvoiced.tenancyId, t.id))
  const steps = t.vat ?? []
  if (steps.length > 0) {
    await db.insert(tenancyVat).values(steps.map((s) => ({
      tenancyId: t.id, from: s.from, treatment: s.treatment, onTop: s.onTop, amountsBasis: s.amountsBasis ?? 'gross',
      optedAreaM2: s.optedAreaM2, endReason: s.endReason, consentOn: s.consentOn,
    })))
  }
  const confirmations = t.vatConfirmations ?? []
  if (confirmations.length > 0) {
    await db.insert(tenancyVatConfirmations).values(confirmations.map((c) => ({ tenancyId: t.id, year: c.year, answer: c.answer, areaM2: c.areaM2, confirmedOn: c.confirmedOn })))
  }
  const invoiced = t.prepaymentInvoiced ?? []
  if (invoiced.length > 0) {
    await db.insert(tenancyPrepaymentInvoiced).values(invoiced.map((p) => ({ tenancyId: t.id, from: p.from, scope: p.scope ?? 'all', answer: p.answer })))
  }
}

export async function writeLandlordVatStatus(db: Executor, steps: readonly LandlordVatStep[]): Promise<void> {
  await db.delete(vatStatus)
  if (steps.length > 0) await db.insert(vatStatus).values(steps.map((s) => ({ from: s.from, status: s.status })))
}

export async function writePropertyVatStatus(db: Executor, propertyId: string, steps: readonly LandlordVatStep[]): Promise<void> {
  await db.delete(propertyVatStatus).where(eq(propertyVatStatus.propertyId, propertyId))
  if (steps.length > 0) await db.insert(propertyVatStatus).values(steps.map((s) => ({ propertyId, from: s.from, status: s.status })))
}

