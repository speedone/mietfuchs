// Rechnung und E-Rechnung aus der Abrechnung eines Mieters mit Umsatzsteuer (#316, Plan S1-7.1; Spezifikation
// docs/superpowers/specs/2026-11-29-umsatzsteuer-design.md, Abschnitte 5.6, 6.3, 8).
//
// - **Das Modell ist die Rechnung** (Plan E8): `InvoiceModel` entsteht einmal beim Ausstellen, steht als JSON mit
//   Prüfsumme im Archiv (`issued_invoices`) und ändert sich nie. Die E-Rechnung (CII) wird aus ihm geschrieben
//   (`toCii`), die lesbare PDF setzt die Oberfläche aus der zurückgelesenen XML bzw., bei einem Kleinbetrag ohne
//   E-Rechnung, aus dem Modell (`GET /api/invoices/:number/model`).
// - **Ausgestellt wird beim Abschluss oder später** mit „Rechnung ausstellen“ (6.3 Nr. 3), Ausstellungsdatum der Tag.
//   Was fehlt, sperrt nur die Rechnung, nie den Abschluss (6.3 Nr. 2): `invoiceBlockers`.
// - **„Ja“ auf Frage 10 heißt immer Endrechnung** (E17, BMF-Entwurf zu E-Rechnungen, Rn. 3; § 14 Abs. 5 Satz 2 UStG):
//   Die vereinnahmten Vorauszahlungen werden mit Entgelt und Steuer abgesetzt (BT-113 brutto, BT-22 mit netto und
//   Steuer). Eine Restrechnung, die nur den Unterschied ausweist, schreibt Mietfuchs nicht.
// - **Kennung des Verkäufers** (E28): BT-29 ist die Steuernummer, BT-32 dieselbe, BT-31 die USt-IdNr.; ohne Steuernummer
//   genügt die USt-IdNr. für BR-CO-26.
import { createHash, randomInt } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { and, eq, isNotNull } from 'drizzle-orm'
import type { Executor } from './db/client.ts'
import { documents, issuedInvoices, properties, tenancies } from './db/schema.ts'
import { appendIssuedInvoice, readIssuedInvoices, type IssuedInvoiceRow } from './db/issuedInvoices.ts'
import { nextSerial } from './db/serials.ts'
import { documentFileName, documentsDir } from './documents.ts'
import { reachable, retentionLock } from './retention.ts'
import { en16931Violations, writeCii, type CiiInvoice, type CiiLine, type CiiVatGroup } from './eInvoice/write.ts'
import { viewEInvoice } from './eInvoice/index.ts'
import { largestRemainder, compareText } from '../../shared/apportion.ts'
import { newCode, nextFreeNumber } from '../../shared/invoiceNumber.ts'
import { chargeOf, eInvoiceDue, invoicePayableCents, confirmationFor, landlordStatusAt, prepaymentInvoicedAt, vatStepAt, vatTreatmentAt } from '../../shared/vat.ts'
import { kindAt } from '../../shared/unitKind.ts'
import { addMonths } from '../../shared/monthlyInfo.ts'
import { effectiveLandlord, entranceOf, unitAddress } from '../../shared/landlord.ts'
import { isVatInvoice, paysByDebit, payDayDaysOf, refundSpanText } from '../../shared/letter.ts'
import { MISSING_LANDLORD_NAME, MISSING_TAX_ID, missingLandlordAddress, splitAddress } from '../../shared/invoiceAddress.ts'
import { defaultPermanent } from '../../shared/documents.ts'
import { checkedParts, TODO } from './noticeParts.ts'
import type { BillingPeriod, EInvoiceAddress, EInvoiceView, PendingInvoice, InvoiceKind, InvoiceReason, LetterCorrection, LandlordVatStep, Property, Settings, Tenancy, Unit, Notice, PrepaymentInvoicedStep, Statement, StatementCharge, StatementInvoice, StatementLetter, TenancyVatStep } from '../../shared/types.ts'

// Grund einer Berichtigung: shared/types.ts (auch das Anschreiben nennt ihn).
export type { InvoiceReason } from '../../shared/types.ts'

export type InvoiceLine = { costItemId: string; label: string; grossCents: number; vatInCents: number; netCents: number }
export type InvoiceModel = {
  number: string
  kind: InvoiceKind
  issuedOn: string
  corrects: { number: string; date: string } | null
  reason: InvoiceReason | null
  seller: CiiInvoice['seller']
  buyer: CiiInvoice['buyer']
  periodStart: string
  periodEnd: string
  // Die Leistung in Worten für BT-22: Wohnung bzw. Einheit und Anschrift des Objekts.
  premises: string
  tenantName: string
  lines: InvoiceLine[]
  charge: StatementCharge
  eInvoice: boolean
  iban: string | null
  paymentDeadlineDays: number
  // Getrennte Heizkostenabrechnung (Weg d, E27): Art `H` und ihre Berichtigung. Fehlt in Modellen vor S1-7.3.
  heating?: boolean
  // V2: Steuer aus den Vorauszahlungen, die eine Berichtigung wegen Rücknahme oder Wegfall der Option nicht mehr absetzt
  // (in der berichtigten Rechnung abgesetzt, hier nicht). Fehlt in älteren Modellen und ohne solche Steuer.
  prepaymentVatRefundCents?: number
  // Durchsicht F1: Trägt die Berichtigung in den Vorauszahlungen weiter Steuer, die Monate, deren Steuer sie erstattet
  // (Monate der berichtigten Rechnung ohne Steuer in dieser). Fehlt, wenn die Vorauszahlungen ganz ohne Steuer abgesetzt sind.
  prepaymentVatRefundMonths?: string[]
  // N1: die Monate des Zeitraums, die beim Ausstellen Steuer trugen (`taxedMonthsOf`). Eine Berichtigung prüft je Monat,
  // ob einer davon die Steuer verliert und warum (`correctionPlan`). Fehlt in älteren Modellen; dann gilt die Summe.
  taxMonths?: string[]
  // #945: Der Mieter zahlt per SEPA-Lastschrift, wie das eingefrorene Anschreiben sagt (`StatementLetter.debit`). Dann
  // fordert die E-Rechnung nicht zur Überweisung auf (`toCii`). Fehlt bei Überweisung und in älteren Modellen.
  debit?: true
  // #966: Die Rechnung weist einen Zahlbetrag aus, weil sie nur die gezahlten Vorauszahlungen absetzt (§ 14 Abs. 5 Satz 2
  // UStG, I4b), das Anschreiben rechnet mit dem Soll und nennt ein Guthaben oder kein Ergebnis. Dann verweist BT-20 auf das
  // Anschreiben, ohne Zahlungsanweisung (`toCii`). Nur beim Ausstellen gesetzt; ein älteres Modell ohne den Merker ergibt
  // dieselbe XML wie bisher (die lesbare Fassung ohne E-Rechnung entsteht bei jedem Abruf aus dem Modell, `invoiceView`).
  paymentPerLetter?: true
  // #1049: Das Anschreiben nennt bei Überweisung `{Zahlungstag}` (Datum des Briefs plus diese Tage, `payDayDaysOf`). Dann
  // nennt BT-20 dasselbe Zahlungsziel (`payDayTerms`). Fehlt ohne den Platzhalter, bei Lastschrift und in älteren Modellen.
  payDayDays?: number
}

// Was die Rechnung außer der Abrechnung braucht. Vermieter nach Objekt vor Einstellungen (`effectiveLandlord`),
// Steuernummer und USt-IdNr. ebenso; der Empfänger nach E14: abweichende Anschrift des Mieters, sonst die des Objekts.
export type InvoiceContext = {
  landlord: { name: string; address: string; taxNumber: string | null; vatId: string | null; iban: string | null; smallBusiness: boolean; paymentDeadlineDays: number }
  buyer: { name: string; address: string }
  premises: string
  periodStart: string
  periodEnd: string
  // Antwort auf Frage 10 im Zeitraum (`prepaymentAnswerAt`), `null` ohne Antwort.
  prepaymentAnswer: PrepaymentInvoicedStep['answer'] | null
  // Kurzzeichen des Objekts, Rückfall für BT-29 ohne Steuernummer und ohne USt-IdNr. (nie ausgestellt, nur im Modell).
  propertyCode: string | null
  // Eine Stufe `parking` der Steuerstaffel gilt im Zeitraum (`parkingIn`): Ob der Mieter Unternehmer ist, fragt erst
  // Frage 4; bis dahin keine Rechnung (R5, `vat.invoice-parking`).
  parking: boolean
  // #945: Der Mieter zahlt per Lastschrift (wie das Anschreiben, `issueForSettlement`). Fehlt die Angabe, gilt Überweisung.
  debit?: boolean
  // #1049: Das Anschreiben nennt `{Zahlungstag}`, die Tage ab seinem Datum (`payDayDaysOf`, `issueForSettlement`).
  payDayDays?: number
}

// Gilt eine Stufe `parking` an einem Tag des Zeitraums? Eine Stufe gilt ab `from` bis vor der nächsten.
export function parkingIn(steps: readonly TenancyVatStep[] | undefined, from: string, to: string): boolean {
  const sorted = [...(steps ?? [])].sort((a, b) => compareText(a.from, b.from))
  return sorted.some((s, i) => s.treatment === 'parking' && compareText(s.from, to.slice(0, s.from.length)) <= 0
    && (i + 1 >= sorted.length || compareText(sorted[i + 1].from, from.slice(0, sorted[i + 1].from.length)) > 0))
}

// Befreiungsgrund der steuerfreien Gruppe (BT-120): die Vermietung ohne Option (§ 4 Nr. 12 Satz 1 Buchst. a UStG).
export const EXEMPTION_REASON = 'Steuerfrei nach § 4 Nr. 12 UStG'
export const PREPAYMENT_UNKNOWN_SENTENCE = 'Bitte sehen Sie im Mietvertrag nach oder fragen Sie Ihren Steuerberater.'

const filled = (s: string | null | undefined): s is string => typeof s === 'string' && s.trim() !== ''
const clean = (s: string | null | undefined): string | null => (filled(s) ? s.trim() : null)

// Euro mit Tausenderpunkt und Komma, ohne Locale der Laufzeit (#70).
export function euro(cents: number): string {
  const a = Math.abs(cents)
  const whole = String(Math.floor(a / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, '.')
  return `${cents < 0 ? '-' : ''}${whole},${String(a % 100).padStart(2, '0')} €`
}
const day = (iso: string): string => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}`

// Frage 10 im Zeitraum (E27, wie calc.ts `statementCharge`): die letzte Stufe für die Betriebskosten, die bis zum Ende
// des Zeitraums beginnt.
export function prepaymentAnswerAt(steps: readonly PrepaymentInvoicedStep[] | undefined, periodEnd: string, scope: 'operating' | 'heating' = 'operating'): PrepaymentInvoicedStep['answer'] | null {
  return prepaymentInvoicedAt(steps, periodEnd, scope)?.answer ?? null
}

// Anschrift aus einem Freitext: shared/invoiceAddress.ts (dieselbe Regel für das Feld der Einstellungen).
export { splitAddress }

// #1014: Die Hinweise zur Umsatzsteuer kommen gegliedert wie die der Berechnung (makeNotice in calc.ts): Der Text trägt
// Marken an den Satzanfängen (`${TODO}`, shared/noticeParts.ts), `text` ist er ohne Marken, Wort für Wort wie vor #1014.
// Der Satz zur Steuerberatung schließt den Schritt ab (Durchsicht: als Befund rückte er vor „Dafür muss …“).
type VatDraft = Omit<Notice, 'text' | 'finding' | 'todo' | 'reason'> & { marked: string }
function vatNotice({ marked, ...rest }: VatDraft): Notice {
  const { text, finding, todo, reason } = checkedParts(rest.code, marked)
  return { ...rest, text, finding, ...(todo ? { todo } : {}), ...(reason ? { reason } : {}) }
}

const missingDraft = (st: Statement, missing: string[]): VatDraft => ({
  code: 'vat.invoice-data-missing', level: 'warning', title: 'Rechnung noch nicht ausgestellt',
  marked: `${st.tenantName}: Rechnung noch nicht ausgestellt: Es fehlt ${missing.join(', ')}. Eine Rechnung braucht diese Angaben (§ 14 Abs. 4 Nr. 1 und 2 UStG). ${TODO}Der Abschluss gilt trotzdem; ausstellen können Sie die Rechnung danach auf der Seite Abrechnung.`,
  subject: { kind: 'tenancy', id: st.tenancyId },
})

// Die E-Rechnung verletzte Regeln der EN 16931 (beim Ausstellen geprüft); derselbe Code wie fehlende Angaben.
export const violationsNotice = (st: Statement, violations: readonly string[]): Notice => vatNotice({
  ...missingDraft(st, []),
  marked: `${st.tenantName}: Rechnung noch nicht ausgestellt: Die E-Rechnung verletzte die Regeln ${violations.join(', ')} der EN 16931. ${TODO}Bitte prüfen Sie die Angaben zur Umsatzsteuer am Mietverhältnis.`,
})

// Was das Ausstellen sperrt (6.3 Nr. 2), nie den Abschluss. Leer für einen Mieter ohne Rechnung (Wohnung, ohne
// steuerpflichtigen Monat).
// `correction`: eine Berichtigung (Art K). Auch ohne Steuer braucht sie die Angaben einer Rechnung; die Frage nach der
// Rechnung über die Vorauszahlungen nur, wenn sie Steuer ausweist.
export function invoiceBlockers(st: Statement, ctx: InvoiceContext, correction = false): Notice[] {
  return blockerDrafts(st, ctx, correction).map(vatNotice)
}
function blockerDrafts(st: Statement, ctx: InvoiceContext, correction: boolean): VatDraft[] {
  if (!isVatInvoice(st) && !correction) return []
  const out: VatDraft[] = []
  const missing: string[] = []
  if (!filled(ctx.landlord.name)) missing.push(MISSING_LANDLORD_NAME)
  const sellerGap = missingLandlordAddress(ctx.landlord.address)
  if (sellerGap !== null) missing.push(sellerGap)
  if (!filled(ctx.landlord.taxNumber) && !filled(ctx.landlord.vatId)) missing.push(MISSING_TAX_ID)
  if (!filled(ctx.buyer.name)) missing.push('der Name des Mieters')
  const buyer = splitAddress(ctx.buyer.address)
  if (!filled(ctx.buyer.address) || buyer.postcode === '' || buyer.lines.length === 0) missing.push('die vollständige Anschrift des Mieters (Anschrift des Objekts, Anschrift des Eingangs an der Wohnung oder abweichende Anschrift am Mietverhältnis)')
  if (missing.length > 0) out.push(missingDraft(st, missing))
  // R5: Beim Stellplatz hängen Form und Inhalt der Rechnung daran, ob der Mieter ihn als Unternehmer mietet (E-Rechnung
  // nur an Unternehmer, sonst der Hinweis auf seine Aufbewahrungspflicht). Das fragt erst Frage 4; bis dahin nichts
  // ausstellen statt eine E-Rechnung an einen Verbraucher ohne diesen Hinweis.
  if (ctx.parking) {
    out.push({
      code: 'vat.invoice-parking', level: 'warning', title: 'Rechnung noch nicht ausgestellt',
      marked: `${st.tenantName}: Rechnung noch nicht ausgestellt: Für einen Stellplatz mit Umsatzsteuer hängen Form und Inhalt der Rechnung davon ab, ob der Mieter ihn als Unternehmer mietet (§ 14 Abs. 2 Satz 2 und § 14 Abs. 4 Satz 1 Nr. 9 UStG). Diese Angabe kann Mietfuchs noch nicht erfassen. ${TODO}Bitte stellen Sie die Rechnung selbst aus oder fragen Sie Ihren Steuerberater.`,
      subject: { kind: 'tenancy', id: st.tenancyId },
    })
  }
  if (isVatInvoice(st) && (ctx.prepaymentAnswer === null || ctx.prepaymentAnswer === 'unknown')) {
    out.push({
      code: 'vat.prepayment-invoice-unknown', level: 'warning', title: 'Rechnung noch nicht ausgestellt',
      marked: `${st.tenantName}: Rechnung noch nicht ausgestellt: Ob die Vorauszahlungen schon mit Umsatzsteuer in Rechnung gestellt sind (etwa im Mietvertrag mit festem Betrag und ausgewiesener Steuer), ist ${ctx.prepaymentAnswer === null ? 'nicht beantwortet' : 'mit „Weiß ich nicht“ beantwortet'}. Davon hängt ab, wie die Rechnung die Vorauszahlungen absetzt (§ 14 Abs. 5 Satz 2 UStG). ${TODO}${PREPAYMENT_UNKNOWN_SENTENCE}`,
      subject: { kind: 'tenancy', id: st.tenancyId },
    })
  }
  return out
}

function linesOf(st: Pick<Statement, 'rows'>): InvoiceLine[] {
  return st.rows.filter((r) => r.shareCents !== 0).map((r) => {
    const vatInCents = r.inputVatCents ?? 0
    return { costItemId: r.costItemId, label: r.description && r.description !== r.category ? `${r.category}: ${r.description}` : r.category, grossCents: r.shareCents, vatInCents, netCents: r.shareCents - vatInCents }
  })
}

// Das Modell zur Abrechnung `st`; `number` und `issuedOn` vergibt `issueInvoice`.
// Eine Berichtigung (`kind 'K'`) nennt ihren Grund; ist die berichtigte Rechnung eine E-Rechnung, ist es die Berichtigung
// auch (`eInvoice: true`), selbst wenn sie keine Steuer mehr ausweist (vorsichtige Auslegung: dieselbe Form wie die
// Rechnung, auf die sie sich bezieht, § 31 Abs. 5 UStDV).
// `prev` ist die berichtigte Rechnung: Ihre abgesetzte Steuer aus den Vorauszahlungen gegen die neue ergibt
// `prepaymentVatRefundCents`.
export type ModelExtra = { reason?: InvoiceReason | null; eInvoice?: boolean; heating?: boolean; prev?: Pick<InvoiceModel, 'charge'> & Partial<Pick<InvoiceModel, 'taxMonths'>>; taxMonths?: readonly string[] }
export function invoiceModelOf(st: Statement, ctx: InvoiceContext, number: string, issuedOn: string, corrects: InvoiceModel['corrects'], kind: InvoiceKind = 'B', extra: ModelExtra = {}): InvoiceModel {
  if (!st.charge && corrects === null) throw new Error('Rechnung ohne Umsatzsteuer')
  const charge = chargeOf(st)
  const taxNumber = clean(ctx.landlord.taxNumber)
  const vatId = clean(ctx.landlord.vatId)
  const reason = extra.reason ?? null
  const refund = extra.prev && (reason === 'withdrawn' || reason === 'usageLeft' || reason === 'misentered') ? extra.prev.charge.prepayment.vatCents - charge.prepayment.vatCents : 0
  return {
    number, kind, issuedOn, corrects, reason: extra.reason ?? null,
    seller: { name: ctx.landlord.name.trim(), address: splitAddress(ctx.landlord.address), id: taxNumber ?? (vatId === null ? ctx.propertyCode : null), vatId, taxNumber },
    buyer: { name: ctx.buyer.name.trim(), address: splitAddress(ctx.buyer.address) },
    periodStart: ctx.periodStart, periodEnd: ctx.periodEnd, premises: ctx.premises, tenantName: st.tenantName,
    lines: linesOf(st),
    charge,
    eInvoice: extra.eInvoice === true || eInvoiceDue(charge, { taxable: charge.byRate.length > 0, smallBusiness: ctx.landlord.smallBusiness, recipientIsBusiness: true, issuedOn }),
    iban: clean(ctx.landlord.iban),
    paymentDeadlineDays: ctx.landlord.paymentDeadlineDays || 30,
    ...(kind === 'H' || extra.heating === true ? { heating: true } : {}),
    ...(refund > 0 ? { prepaymentVatRefundCents: refund } : {}),
    ...refundMonthsOf(refund, extra.prev?.taxMonths, extra.taxMonths, charge.prepayment.vatCents),
    ...(extra.taxMonths !== undefined ? { taxMonths: [...extra.taxMonths] } : {}),
    ...(ctx.debit === true ? { debit: true as const } : {}),
    ...(ctx.debit !== true && ctx.payDayDays !== undefined ? { payDayDays: ctx.payDayDays } : {}),
    ...(invoicePayableCents(charge) > 0 && charge.balance.grossCents >= 0 ? { paymentPerLetter: true as const } : {}),
  }
}

// Durchsicht F1, 1 und 7: die Monate der berichtigten Rechnung, die in der Berichtigung keine Steuer mehr tragen, sobald beide
// Listen bekannt sind (auch wenn die K keine Steuer mehr trägt: Trug die Rechnung nur Juli bis Dezember Steuer, ist das „ab
// Juli“, nicht der ganze Zeitraum). Leer heißt „Monate nicht zu nennen“: unbekannt, obwohl die K weiter Steuer trägt, oder die
// K gewinnt zugleich Monate mit Steuer (dann ist der Betrag eine Differenz, die keine Monatsliste trifft). Fehlt das Feld,
// gilt der ganze Zeitraum (unbekannte Monate, K ohne Steuer in den Vorauszahlungen).
function refundMonthsOf(refund: number, before: readonly string[] | undefined, now: readonly string[] | undefined, keptVatCents: number): { prepaymentVatRefundMonths?: string[] } {
  if (refund <= 0) return {}
  if (before === undefined || now === undefined) return keptVatCents > 0 ? { prepaymentVatRefundMonths: [] } : {}
  const was = new Set(before)
  if (now.some((m) => !was.has(m))) return { prepaymentVatRefundMonths: [] }
  const kept = new Set(now)
  return { prepaymentVatRefundMonths: before.filter((m) => !kept.has(m)) }
}

// Alle Monate des Zeitraums (inklusive Grenzen).
function periodMonths(start: string, end: string): string[] {
  const out: string[] = []
  for (let m = start.slice(0, 7); m <= end.slice(0, 7); m = addMonths(m, 1)) out.push(m)
  return out
}

// Die Monate der Erstattung als Text für den Brief, oder null: der Satz ohne Monate (ganzer Zeitraum, Monate nicht zu
// nennen oder unbekannt; Durchsicht 2).
export const refundSpanOf = (m: Pick<InvoiceModel, 'prepaymentVatRefundMonths' | 'periodStart' | 'periodEnd'>): string | null => {
  const months = m.prepaymentVatRefundMonths
  if (months === undefined || months.length === 0) return null
  const lost = new Set(months)
  if (periodMonths(m.periodStart, m.periodEnd).every((x) => lost.has(x))) return null
  return refundSpanText(months, m.periodStart, m.periodEnd)
}

// ---------- Berichtigung, Rücknahme, Wegfall (S1-7.2, Spezifikation 5.6, 15.16, Plan E10) ----------
//
// Ob eine neue Rechnung entsteht, entscheidet das Archiv, nicht der Verlauf: Gibt es für Mieter und Zeitraum schon eine
// Rechnung, ist jede neue Fassung eine Berichtigung (Art K) mit Bezug auf die geltende (UStAE 14.11 Abs. 1). Eine neue
// Fassung entsteht nur, wenn sich der Inhalt der Rechnung ändert (Beträge, Zeilen); ein Abschluss mit denselben Zahlen
// lässt die Rechnung gelten (eine zweite Rechnung über dieselbe Leistung wäre überflüssig). Guthaben oder Zahlungen nach
// dem Abschluss ändern die Abrechnung nicht und sind keine Berichtigung (UStAE 14.11 Abs. 4).

// `start`/`end` (Durchsicht B4): Monate außerhalb des Mietverhältnisses verlieren ihre Steuer nicht durch ein Ende der Option.
type VatOfTenancy = Pick<Tenancy, 'vat' | 'vatConfirmations'> & Partial<Pick<Tenancy, 'start' | 'end'>>
export type CorrectionPlan = { action: 'keep' } | { action: 'issue'; reason: InvoiceReason } | { action: 'blocked'; notices: Notice[] }

// Der Inhalt einer Rechnung, an dem eine Berichtigung hängt: Beträge und Zeilen, nicht Nummer, Datum oder Anschrift.
// Von den Vorauszahlungen zählt das Soll (vereinnahmt und offen, je mit Steuer) und die Antwort auf Frage 10, nicht, wie
// viel davon vereinnahmt ist (Durchsicht Recht S1-7, R3): Eine Zahlung nach dem Ausstellen ist keine Berichtigung (UStAE
// 14.11 Abs. 4), und die Rechnung setzt die bis zu ihrem Tag vereinnahmten Teilentgelte ab (§ 14 Abs. 5 Satz 2 UStG).
export function invoiceContentKey(charge: StatementCharge, lines: readonly InvoiceLine[]): string {
  const c = charge
  const p = c.prepayment
  return JSON.stringify([
    c.costsCents, c.netCents, c.exemptCents, c.outputVatCents, c.assignedInputVatCents,
    c.byRate.map((r) => [r.rate, r.netCents, r.vatCents, r.included === true]),
    [p.grossCents + p.openGrossCents, p.vatCents + p.openVatCents, p.invoiced],
    lines.map((l) => [l.label, l.grossCents, l.vatInCents]),
  ])
}

// Ist das Papier des Stands die Rechnung (N3)? Eine andere Frage als die nach der Berichtigung: Der Stand trägt die Nummer
// nur, wenn **jeder** Betrag der Rechnung gleich ist, also zum Inhalt (`invoiceContentKey`) auch die abgesetzten
// Vorauszahlungen (gezahlt, brutto und Steuer, und das offene Soll) und der Zahlbetrag. Eine Zahlung nach dem Ausstellen
// berichtigt nichts (R3), aber der Stand zählt sie mit und druckt andere Beträge; trüge er die Nummer, gäbe es zwei
// Papiere mit derselben Nummer und verschiedenen Beträgen (§ 14 Abs. 4 Satz 1 Nr. 4 UStG: einmalig vergebene Nummer).
// Bewusst nicht gewählt: den Rechnungsteil des Stands aus dem Modell zu nehmen; Ergebniskasten, Anschreiben und Zahlbetrag
// folgen dem Stand, das Papier widerspräche sich dann selbst. Der Stand trägt dann `invoiceStanding` (R2).
export function invoicePaperKey(charge: StatementCharge, lines: readonly InvoiceLine[]): string {
  const p = charge.prepayment
  return JSON.stringify([invoiceContentKey(charge, lines), p.grossCents, p.vatCents, p.openGrossCents, p.openVatCents, invoicePayableCents(charge)])
}
export const matchesInvoice = (model: Pick<InvoiceModel, 'charge' | 'lines'>, st: Statement): boolean =>
  invoicePaperKey(model.charge, model.lines) === invoicePaperKey(chargeOf(st), linesOf(st))

// Der Stand mit der geltenden Rechnung aus dem Archiv (R2): `invoice` nur bei gleichem Inhalt, sonst `invoiceStanding`
// (das Papier ist keine Rechnung, die Rechnung aus dem Archiv bleibt maßgeblich). Ohne Rechnung im Archiv unverändert.
export function withArchivedInvoice(st: Statement, archived: ArchivedInvoice | undefined): Statement {
  if (!archived) return st
  const { invoice: _invoice, invoiceStanding: _standing, ...rest } = st
  return matchesInvoice(archived.model, st)
    ? { ...rest, invoice: archived.invoice }
    : { ...rest, invoiceStanding: { number: archived.invoice.number, issuedOn: archived.model.issuedOn } }
}

// D3: Jeder Leser eines eingefrorenen Stands nimmt die geltende Rechnung aus dem Archiv, nur bei gleichem Inhalt (dieselbe
// Regel wie `withArchivedInvoice`): Abrechnung, Anschreiben (`{Rechnungsnummer}`, Zweck des QR-Codes), Export, Übersicht.
// Ein Mieter ohne Zeile im Archiv behält, was eingefroren ist.
export function withArchivedInvoices(statements: unknown, archive: ReadonlyMap<string, ArchivedInvoice>): unknown {
  return Array.isArray(statements) ? (statements as Statement[]).map((st) => withArchivedInvoice(st, archive.get(st.tenancyId))) : statements
}
// Die Nummer im Anschreiben folgt der geltenden Rechnung; ohne passende Rechnung leer (der Druck trägt dann den Vermerk).
// Ist die geltende Rechnung eine Berichtigung und trägt der Stand sie, dazu `correction` (`letterCorrectionOf`).
export function withArchivedLetters(letters: unknown, statements: unknown, archive: ReadonlyMap<string, ArchivedInvoice>): unknown {
  if (letters === null || typeof letters !== 'object' || !Array.isArray(statements)) return letters
  const out: Record<string, unknown> = { ...(letters as Record<string, unknown>) }
  for (const st of statements as Statement[]) {
    const letter = out[st.tenancyId]
    if (!archive.has(st.tenancyId) || letter === null || typeof letter !== 'object') continue
    const values: unknown = Reflect.get(letter, 'values')
    if (values === null || typeof values !== 'object') continue
    // #316 (S1-7.2): der Absatz zur Berichtigung, nie eingefroren (StatementLetter.correction).
    const { correction: _frozen, ...rest } = letter as Record<string, unknown>
    const correction = letterCorrectionOf(st, archive.get(st.tenancyId))
    out[st.tenancyId] = { ...rest, values: { ...values, Rechnungsnummer: st.invoice?.number ?? '' }, ...(correction ? { correction } : {}) }
  }
  return out
}
// Je Mieter mit Zeile im Archiv die geltende Rechnung zum eingefrorenen Stand (`null`: sie passt nicht, R2), für Leser
// mit verkürzten Zeilen (Übersicht), und die Nummer, die eine Abweichung zu berichtigen hätte (auch die nicht passende).
export function archivedInvoiceMaps(statements: unknown, archive: ReadonlyMap<string, ArchivedInvoice>): { invoices: Map<string, StatementInvoice | null>; numbers: Map<string, string> } {
  const invoices = new Map<string, StatementInvoice | null>()
  const numbers = new Map<string, string>()
  const overlaid = withArchivedInvoices(statements, archive)
  if (!Array.isArray(overlaid)) return { invoices, numbers }
  for (const st of overlaid as Statement[]) {
    if (!archive.has(st.tenancyId)) continue
    invoices.set(st.tenancyId, st.invoice ?? null)
    const n = st.invoice?.number ?? st.invoiceStanding?.number
    if (n) numbers.set(st.tenancyId, n)
  }
  return { invoices, numbers }
}

function monthsBetween(start: string, end: string): string[] {
  const out: string[] = []
  let [y, m] = [Number(start.slice(0, 4)), Number(start.slice(5, 7))]
  const last = end.slice(0, 7)
  for (;;) {
    const key = `${y}-${String(m).padStart(2, '0')}`
    if (key > last) return out
    out.push(key)
    m += 1
    if (m > 12) { m = 1; y += 1 }
  }
}

// Die Stufen „Ende der Umsatzsteuer“ mit Grund, die in einem Monat des Zeitraums gelten.
export function endStepsIn(steps: readonly TenancyVatStep[] | undefined, periodStart: string, periodEnd: string): TenancyVatStep[] {
  const out: TenancyVatStep[] = []
  for (const month of monthsBetween(periodStart, periodEnd)) {
    const step = vatStepAt(steps, month)
    if (step && step.treatment === 'exempt' && step.endReason !== null && !out.includes(step)) out.push(step)
  }
  return out
}

// Was der Mieter für ein Jahr des Zeitraums zu Frage 3 (Räume nur für Umsätze mit Vorsteuerabzug?) geantwortet hat; je Jahr
// die Bestätigung, die auch `vatTreatmentAt` nimmt (die des Jahres, sonst die letzte frühere; Durchsicht B5).
const answeredIn = (t: VatOfTenancy | null, periodStart: string, periodEnd: string, answer: 'no' | 'partial'): boolean => {
  for (let y = Number(periodStart.slice(0, 4)); y <= Number(periodEnd.slice(0, 4)); y++) {
    if (confirmationFor(t?.vatConfirmations, y)?.answer === answer) return true
  }
  return false
}
const refusedIn = (t: VatOfTenancy | null, periodStart: string, periodEnd: string): boolean => answeredIn(t, periodStart, periodEnd, 'no')

const STEUERBERATUNG = 'Mietfuchs rechnet mit Ihren Angaben und ersetzt keine Steuerberatung.'

// `vat.option-withdrawn` (Spezifikation 6.6, 15.16): Option zurückgenommen, die Rechnung weist Steuer aus, die Zustimmung
// des Finanzamts fehlt. Die Steuer bleibt geschuldet (§ 14c Abs. 1 Satz 3 mit Abs. 2 Sätze 3 bis 5 UStG).
function withdrawnNotice(prev: InvoiceModel, tenantName: string, tenancyId: string): Notice {
  return vatNotice({
    code: 'vat.option-withdrawn', level: 'warning', title: 'Option zurückgenommen: Berichtigung erst nach Zustimmung des Finanzamts',
    marked: `${tenantName}: Sie haben die Option zur Umsatzsteuer zurückgenommen. Die Rechnung Nr. ${prev.number} vom ${day(prev.issuedOn)} weist ${euro(prev.charge.outputVatCents)} Umsatzsteuer aus; diese schulden Sie weiter, bis das Finanzamt der Berichtigung zugestimmt hat (§ 14c Abs. 1 Satz 3, Abs. 2 Sätze 3 bis 5 UStG). ${TODO}Dafür muss erstens der Mieter die Vorsteuer daraus nicht abgezogen oder an das Finanzamt zurückgezahlt haben, zweitens beantragen Sie die Berichtigung schriftlich beim Finanzamt, drittens stimmt das Finanzamt zu. Tragen Sie dann am Mietverhältnis den Tag der Zustimmung ein; beim nächsten Abschluss stellt Mietfuchs die Berichtigung aus. Bis dahin bleibt die Rechnung maßgeblich, auch wenn Sie die Abrechnung wieder öffnen und neu abschließen. ${STEUERBERATUNG}`,
    subject: { kind: 'tenancy', id: tenancyId },
  })
}

// `vat.option-withdrawn` für Monate, die „falsch eingetragen“ sind (N2): Die Rechnung hat für sie Umsatzsteuer gesondert
// ausgewiesen, und damit gilt die Option als ausgeübt (UStAE 9.1 Abs. 3 Sätze 6, 7). Sie zu berichtigen heißt, sie
// rückgängig zu machen: Die Steuer bleibt geschuldet, bis das Finanzamt zugestimmt hat (§ 14c Abs. 1 Satz 3, Abs. 2
// Sätze 3 bis 5 UStG, UStAE 9.1 Abs. 4 Satz 2, 14c.1 Abs. 11). Fehlten die Voraussetzungen der Option, ist der Weg der
// Wegfall (`usageLeft`, § 14c Abs. 1 Satz 2 UStG).
function misenteredNotice(prev: InvoiceModel, tenantName: string, tenancyId: string): Notice {
  return vatNotice({
    code: 'vat.option-withdrawn', level: 'warning', title: 'Falsch eingetragen: Berichtigung erst nach Zustimmung des Finanzamts',
    marked: `${tenantName}: Laut Ihren Angaben bestand die Option zur Umsatzsteuer für Monate der Rechnung Nr. ${prev.number} vom ${day(prev.issuedOn)} nicht. Die Rechnung weist dafür aber Umsatzsteuer gesondert aus, und das gilt gegenüber dem Finanzamt als Ausübung der Option (UStAE 9.1 Abs. 3 Sätze 6 und 7). Die Berichtigung macht sie rückgängig: Die ausgewiesene Steuer (insgesamt ${euro(prev.charge.outputVatCents)}) schulden Sie weiter, bis das Finanzamt der Berichtigung zugestimmt hat (§ 14c Abs. 1 Satz 3, Abs. 2 Sätze 3 bis 5 UStG, UStAE 9.1 Abs. 4 Satz 2). ${TODO}Tragen Sie dann am Mietverhältnis den Tag der Zustimmung ein; beim nächsten Abschluss stellt Mietfuchs die Berichtigung aus. Nutzt der Mieter die Räume nicht für Umsätze mit Vorsteuerabzug, war die Option nicht zulässig; wählen Sie dann „Nutzung ohne Vorsteuerabzug“ (§ 14c Abs. 1 Satz 2 UStG, ohne Zustimmung). ${STEUERBERATUNG}`,
    subject: { kind: 'tenancy', id: tenancyId },
  })
}

// `vat.option-partial-correction` (Durchsicht B5): Der Mieter nutzt die Räume nur teilweise für Umsätze mit Vorsteuerabzug.
// Der Verzicht gilt nur, „soweit“ er sie so nutzt (§ 9 Abs. 2 Satz 1 UStG; Teiloption, UStAE 9.1 Abs. 6); für den übrigen
// Anteil ist die Steuer unrichtig ausgewiesen und ohne Zustimmung zu berichtigen (§ 14c Abs. 1 Satz 2 UStG), für den Rest
// bleibt sie geschuldet. Stufe 1 rechnet den Anteil nicht (der Monat fällt ganz auf steuerfrei zurück, `option-partial`);
// eine Berichtigung auf 0 € Steuer wiese zu wenig aus. Deshalb keine Berichtigung, die Rechnung bleibt maßgeblich.
function partialNotice(prev: InvoiceModel, tenantName: string, tenancyId: string): Notice {
  return vatNotice({
    code: 'vat.option-partial-correction', level: 'warning', title: 'Teilweise Nutzung: Berichtigung von Hand',
    marked: `${tenantName}: Laut Ihren Angaben nutzt der Mieter die Räume nur teilweise für Umsätze mit Vorsteuerabzug. Die Option gilt dann nur für diesen Teil (§ 9 Abs. 2 UStG); für den übrigen Teil weist die Rechnung Nr. ${prev.number} vom ${day(prev.issuedOn)} die Umsatzsteuer unrichtig aus und ist ohne Zustimmung des Finanzamts zu berichtigen (§ 14c Abs. 1 Satz 2 UStG). Den Anteil kann Mietfuchs noch nicht rechnen und berichtigt deshalb nicht; die Rechnung bleibt maßgeblich. ${TODO}Bitte berichtigen Sie sie mit Ihrem Steuerberater. ${STEUERBERATUNG}`,
    subject: { kind: 'tenancy', id: tenancyId },
  })
}

// `vat.option-end-reason` (Durchsicht Recht S1-7, R1): Die Option endet für Monate der Rechnung ohne Grund, oder die
// Steuerstaffel ist entfernt. Ob eine Rücknahme (Zustimmung des Finanzamts nötig) oder ein Wegfall beim Mieter vorliegt,
// entscheidet über den Weg der Berichtigung; ohne Grund berichtigt Mietfuchs nicht.
function endReasonNotice(prev: InvoiceModel, tenantName: string, tenancyId: string): Notice {
  return vatNotice({
    code: 'vat.option-end-reason', level: 'warning', title: 'Ende der Umsatzsteuer: Grund fehlt',
    marked: `${tenantName}: Laut Ihren Angaben fällt für Monate der Rechnung Nr. ${prev.number} vom ${day(prev.issuedOn)} keine Umsatzsteuer mehr an. Die Rechnung weist ${euro(prev.charge.outputVatCents)} Umsatzsteuer aus; Mietfuchs berichtigt sie erst, wenn der Grund feststeht, und bis dahin bleibt sie maßgeblich. ${TODO}Haben Sie die Option zurückgenommen, schulden Sie die Steuer, bis das Finanzamt der Berichtigung zugestimmt hat (§ 14c Abs. 1 Satz 3, Abs. 2 Sätze 3 bis 5 UStG); tragen Sie dann den Tag der Zustimmung ein. Nutzt der Mieter die Räume nicht mehr für Umsätze mit Vorsteuerabzug, berichtigen Sie ohne Zustimmung (§ 14c Abs. 1 Satz 2, § 17 Abs. 1 UStG). Wählen Sie den Grund am Mietverhältnis unter „Umsatzsteuer“ (Stammdaten). ${STEUERBERATUNG}`,
    subject: { kind: 'tenancy', id: tenancyId },
  })
}

// Anteil des steuerfreien Teils an den Kosten (vor der Steuer), aus `splitCharge`: Er hängt nur an den Monaten mit
// Steuer, nicht an den Beträgen (bis auf die Rundung eines Cents).
const exemptShare = (c: StatementCharge, lines: readonly InvoiceLine[]): { exempt: number; sum: number } =>
  ({ exempt: c.exemptCents, sum: lines.reduce((a, l) => a + l.grossCents, 0) })

// Fallen gegenüber `prev` Monate mit Steuer weg (mehr als die Rundung), und endet die Option dort ohne Grund (Stufe
// steuerfrei ohne `endReason`, kein Schritt mehr für einen Monat, oder die Staffel ist entfernt)?
function endsWithoutReason(prev: InvoiceModel, charge: StatementCharge, lines: readonly InvoiceLine[], steps: readonly TenancyVatStep[] | null | undefined): boolean {
  const a = exemptShare(prev.charge, prev.lines)
  const b = exemptShare(charge, lines)
  if (a.sum > 0 && b.sum > 0) {
    const lost = b.exempt * a.sum - a.exempt * b.sum > (a.sum + b.sum) / 2 + 1
    if (!lost) return false
  }
  if ((steps ?? []).length === 0) return true
  return monthsBetween(prev.periodStart, prev.periodEnd).some((month) => {
    const step = vatStepAt(steps ?? [], month)
    return step === null || (step.treatment === 'exempt' && step.endReason === null)
  })
}

// Warum ein Monat, der in der Rechnung Steuer trug, sie jetzt nicht mehr trägt (N1): nach der Stufe der Staffel in diesem
// Monat. `missing`: kein Grund (Stufe steuerfrei ohne `endReason`, keine Stufe, Staffel entfernt); `other`: ein Grund, der
// keinen eigenen Weg hat (Ende des Mietverhältnisses, Status, Art der Einheit), berichtigt wie nach dem Wiederöffnen.
type LostCause = 'withdrawn' | 'usageLeft' | 'misentered' | 'partial' | 'missing' | 'other'
function lostCause(tenancy: VatOfTenancy | null, month: string): { cause: LostCause; step: TenancyVatStep | null } {
  const step = vatStepAt(tenancy?.vat ?? [], month)
  // Durchsicht B4: Vor dem Beginn oder nach dem Ende des Mietverhältnisses (korrigierter Einzug, Steuerbeginn mitgezogen)
  // gibt es den Monat für den Mieter nicht; das ist eine andere Änderung, kein Ende der Option.
  if ((tenancy?.start && month < tenancy.start.slice(0, 7)) || (tenancy?.end && month > tenancy.end.slice(0, 7))) return { cause: 'other', step }
  if (step === null) return { cause: 'missing', step }
  if (step.treatment === 'exempt') {
    if (step.endReason === 'withdrawn') return { cause: 'withdrawn', step }
    if (step.endReason === 'usageLeft') return { cause: 'usageLeft', step }
    if (step.endReason === 'misentered') return { cause: 'misentered', step }
    if (step.endReason === null) return { cause: 'missing', step }
    return { cause: 'other', step }
  }
  // Durchsicht B5: dieselbe Bestätigung wie `vatTreatmentAt` (die des Jahres, sonst die letzte frühere).
  const answer = step.treatment === 'opted' ? confirmationFor(tenancy?.vatConfirmations, Number(month.slice(0, 4)))?.answer : undefined
  if (answer === 'no') return { cause: 'usageLeft', step }
  if (answer === 'partial') return { cause: 'partial', step }
  return { cause: 'other', step }
}

// Was beim nächsten Abschluss mit der geltenden Rechnung `prev` geschieht, wenn die Abrechnung jetzt `st` ergibt.
// `taxedNow`: die Monate, die nach den Angaben von heute Steuer tragen (`taxedMonthsOf`). Mit `prev.taxMonths` entscheidet
// je Monat, nicht die Summe (N1): Verliert ein Monat der Rechnung seine Steuer ohne Grund oder durch eine Rücknahme ohne
// Zustimmung, wird nicht berichtigt, auch wenn höhere Kosten die Steuer insgesamt steigen lassen.
// `debitNow` (#945): der Zahlungsweg des Anschreibens (`debitOf`). Ändert er die Zahlungsangabe der Rechnung (BG-16 mit
// IBAN, BT-20), ist das eine Änderung ihres Inhalts wie ein anderer Betrag: Die Rechnung forderte sonst zur Überweisung
// auf, während der Brief den Einzug ankündigt (oder umgekehrt). Bei einem Guthaben oder ohne Zahlbetrag schreibt sie für
// beide Wege dasselbe, dann keine Berichtigung. Verglichen wird nur mit anderem `debit`; `paymentPerLetter` bleibt, wie er
// im Modell steht (ein älteres Modell ohne ihn bekommt so keine Berichtigung). Ohne Angabe wie bisher.
function paymentChanges(prev: InvoiceModel, debitNow: boolean | undefined): boolean {
  if (debitNow === undefined || (prev.debit === true) === debitNow) return false
  const { debit: _was, ...rest } = prev
  const before = toCii(prev)
  const after = toCii(debitNow ? { ...rest, debit: true } : rest)
  return before.iban !== after.iban || before.paymentTerms !== after.paymentTerms
}
export function correctionPlan(prev: InvoiceModel, st: Statement, tenancy: VatOfTenancy | null, taxedNow?: ReadonlySet<string>, debitNow?: boolean): CorrectionPlan {
  const charge = chargeOf(st)
  const lines = linesOf(st)
  if (!paymentChanges(prev, debitNow) && invoiceContentKey(prev.charge, prev.lines) === invoiceContentKey(charge, lines)) return { action: 'keep' }
  if (prev.taxMonths !== undefined && taxedNow !== undefined) {
    const lost = prev.taxMonths.filter((m) => !taxedNow.has(m)).map((m) => lostCause(tenancy, m))
    const notices: Notice[] = []
    if (lost.some((l) => l.cause === 'missing')) notices.push(endReasonNotice(prev, st.tenantName, st.tenancyId))
    if (lost.some((l) => l.cause === 'withdrawn' && (l.step?.consentOn ?? null) === null)) notices.push(withdrawnNotice(prev, st.tenantName, st.tenancyId))
    if (lost.some((l) => l.cause === 'misentered' && (l.step?.consentOn ?? null) === null)) notices.push(misenteredNotice(prev, st.tenantName, st.tenancyId))
    if (lost.some((l) => l.cause === 'partial')) notices.push(partialNotice(prev, st.tenantName, st.tenancyId))
    if (notices.length > 0) return { action: 'blocked', notices }
    if (lost.some((l) => l.cause === 'withdrawn')) return { action: 'issue', reason: 'withdrawn' }
    if (lost.some((l) => l.cause === 'misentered')) return { action: 'issue', reason: 'misentered' }
    if (lost.some((l) => l.cause === 'usageLeft')) return { action: 'issue', reason: 'usageLeft' }
    return { action: 'issue', reason: 'reopen' }
  }
  // Ältere Modelle ohne `taxMonths`: nach der Summe der Steuer.
  const taxDown = charge.outputVatCents < prev.charge.outputVatCents
  const ends = endStepsIn(tenancy?.vat, prev.periodStart, prev.periodEnd)
  const withdrawn = ends.find((e) => e.endReason === 'withdrawn')
  const usageLeft = ends.some((e) => e.endReason === 'usageLeft') || refusedIn(tenancy, prev.periodStart, prev.periodEnd)
  // R1: Ohne Grund nie eine Berichtigung, die Steuer senkt (die Oberfläche speichert das Ende ohne Grund).
  if (taxDown && !withdrawn && !usageLeft && endsWithoutReason(prev, charge, lines, tenancy?.vat)) {
    return { action: 'blocked', notices: [endReasonNotice(prev, st.tenantName, st.tenancyId)] }
  }
  if (taxDown && withdrawn) {
    // Plan E10: Wiederöffnen geht, die Berichtigung erst mit dem Tag der Zustimmung.
    if (withdrawn.consentOn === null) return { action: 'blocked', notices: [withdrawnNotice(prev, st.tenantName, st.tenancyId)] }
    return { action: 'issue', reason: 'withdrawn' }
  }
  if (taxDown && usageLeft) return { action: 'issue', reason: 'usageLeft' }
  return { action: 'issue', reason: 'reopen' }
}

// Hinweise zu einer geltenden Rechnung im abgeschlossenen Stand `st`, ohne dass neu abgeschlossen wird: die Warnung zur
// Rücknahme ohne Zustimmung, und das Angebot der Berichtigung, wenn die Option unwirksam geworden ist (Wegfall, § 14c
// Abs. 1 Satz 2 UStG, ohne Zustimmung) oder das Finanzamt der Rücknahme zugestimmt hat.
export function standingNotices(prev: InvoiceModel, st: Statement, tenancy: VatOfTenancy | null, taxedNow?: ReadonlySet<string>, debitNow?: boolean): Notice[] {
  if (prev.charge.outputVatCents <= 0) return []
  const ends = endStepsIn(tenancy?.vat, prev.periodStart, prev.periodEnd)
  const withdrawn = ends.find((e) => e.endReason === 'withdrawn')
  const plan = correctionPlan(prev, st, tenancy, taxedNow, debitNow)
  if (withdrawn && withdrawn.consentOn === null) return [withdrawnNotice(prev, st.tenantName, st.tenancyId)]
  if (plan.action === 'blocked') return plan.notices
  const reopen = 'Öffnen Sie die Abrechnung wieder und schließen Sie sie neu ab: Mietfuchs stellt dann die Berichtigung aus.'
  if (plan.action === 'issue') return []
  if (withdrawn) {
    return [vatNotice({
      code: 'vat.option-withdrawn', level: 'hint', title: 'Berichtigung nach Zustimmung des Finanzamts möglich',
      marked: `${st.tenantName}: Das Finanzamt hat der Berichtigung der Rechnung Nr. ${prev.number} am ${day(withdrawn.consentOn ?? prev.issuedOn)} zugestimmt (§ 14c Abs. 1 Satz 3, Abs. 2 Satz 5 UStG). ${TODO}${reopen} ${STEUERBERATUNG}`,
      subject: { kind: 'tenancy', id: st.tenancyId },
    })]
  }
  if (ends.some((e) => e.endReason === 'usageLeft') || refusedIn(tenancy, prev.periodStart, prev.periodEnd)) {
    return [vatNotice({
      code: 'vat.option-refused', level: 'warning', title: 'Rechnung mit Umsatzsteuer berichtigen',
      marked: `${st.tenantName}: Laut Ihren Angaben ist die Option zur Umsatzsteuer für diesen Zeitraum nicht mehr wirksam (§ 9 Abs. 2 UStG). Die Rechnung Nr. ${prev.number} vom ${day(prev.issuedOn)} weist ${euro(prev.charge.outputVatCents)} Umsatzsteuer aus, die Sie schulden, bis Sie die Rechnung berichtigen; einer Zustimmung des Finanzamts bedarf es dafür nicht (§ 14c Abs. 1 Satz 2, § 17 Abs. 1 UStG). ${TODO}${reopen} ${STEUERBERATUNG}`,
      subject: { kind: 'tenancy', id: st.tenancyId },
    })]
  }
  if (answeredIn(tenancy, prev.periodStart, prev.periodEnd, 'partial')) return [partialNotice(prev, st.tenantName, st.tenancyId)]
  return []
}

// Der Text über die Vorauszahlungen (BT-22). Mit Rechnung über die Vorauszahlungen werden Entgelt und Steuer abgesetzt
// (§ 14 Abs. 5 Satz 2 UStG), sonst nur der gezahlte Betrag.
export function prepaymentNote(c: StatementCharge): string {
  const p = c.prepayment
  return p.invoiced
    ? `Abgesetzt sind die vereinnahmten Vorauszahlungen (§ 14 Abs. 5 Satz 2 UStG): Vorauszahlungen netto ${euro(p.netCents)}, Umsatzsteuer ${euro(p.vatCents)}, brutto ${euro(p.grossCents)}.`
    : `Abgesetzt sind die gezahlten Vorauszahlungen von ${euro(p.grossCents)}.`
}

// V2: Endet die Option für den Zeitraum (Rücknahme oder Wegfall), war auch die Steuer in den Vorauszahlungen unrichtig
// ausgewiesen (Mietvertrag oder Rechnung über die Vorauszahlungen). Die Steuerschuld entfällt nur, wenn auch dieser
// Ausweis berichtigt wird (§ 14c Abs. 1 Satz 3 UStG, UStAE 9.1 Abs. 4 Satz 2, 14c.1 Abs. 11), und die Berichtigung kann
// mehrere Ausweise zusammenfassen, wenn erkennbar ist, welche Beträge sie betrifft (UStAE 14c.1 Abs. 7 Satz 3). Den
// Betrag schuldet der Mieter nicht mehr: Er geht zurück (UStAE 14c.1 Abs. 5 Satz 4), in Mietfuchs als Guthaben im
// Mietkonto, dessen Soll ohne Steuer rechnet. Die Berichtigung setzt deshalb nur das Entgelt der Vorauszahlungen ab.
// N2: Bei falsch eingetragenen Monaten sagt der Satz zusätzlich, dass die Berichtigung erst mit der Rückzahlung wirkt
// (UStAE 14c.1 Abs. 5 Satz 4): Der Mieter hat die zu viel ausgewiesene Steuer gezahlt und kann sie zurückverlangen.
export function prepaymentRefundNote(m: Pick<InvoiceModel, 'prepaymentVatRefundCents' | 'prepaymentVatRefundMonths' | 'periodStart' | 'periodEnd'> & { reason?: InvoiceModel['reason'] }): string | null {
  const cents = m.prepaymentVatRefundCents ?? 0
  if (cents <= 0) return null
  const repaid = m.reason === 'misentered' ? ' Die Berichtigung wirkt, sobald Ihnen der Betrag zurückgezahlt oder gutgeschrieben ist (UStAE 14c.1 Abs. 5 Satz 4).' : ''
  // Durchsicht F1: Tragen andere Monate weiter Steuer, nennt der Satz die Monate der Erstattung (wie der Brief).
  // Durchsicht 2: Monate nicht zu nennen, aber nicht der ganze Zeitraum: BT-22 sagt, welche gemeint sind.
  const span = refundSpanOf(m) ?? (m.prepaymentVatRefundMonths?.length === 0 ? 'für die Monate, in denen keine Umsatzsteuer mehr anfällt,' : null)
  if (span !== null) return `Die in den Vorauszahlungen ${span} ausgewiesene und gezahlte Umsatzsteuer von ${euro(cents)} wird hiermit ebenfalls berichtigt (§ 14c Abs. 1 UStG); abgesetzt sind diese Vorauszahlungen ohne Steuer. Der Betrag wird Ihnen erstattet bzw. im Mietkonto gutgeschrieben.${repaid}`
  return `Die in den Vorauszahlungen für ${day(m.periodStart)} bis ${day(m.periodEnd)} ausgewiesene und gezahlte Umsatzsteuer von ${euro(cents)} wird hiermit ebenfalls berichtigt (§ 14c Abs. 1 UStG); abgesetzt sind nur die Vorauszahlungen ohne Steuer. Der Betrag wird Ihnen erstattet bzw. im Mietkonto gutgeschrieben.${repaid}`
}

// Die Netto-Zeilen einer Gruppe: der Betrag der Gruppe nach den Zeilenbeträgen geteilt (Restcent nach Kennung).
function spread(totalCents: number, lines: InvoiceLine[]): number[] {
  const weights = lines.map((l) => l.grossCents)
  const sum = weights.reduce((a, b) => a + b, 0)
  if (lines.length === 0) return []
  if (sum === 0) return lines.map((_, i) => (i === 0 ? totalCents : 0))
  return largestRemainder(totalCents, weights.map((w) => (totalCents * w) / sum), lines.map((l, i) => `${String(i).padStart(4, '0')}:${l.costItemId}`))
}

// Der Bezug der Berichtigung (§ 31 Abs. 5 UStDV, UStAE 14.11 Abs. 1): Nummer und Datum der berichtigten Rechnung, dazu
// der Grund, wo das Gesetz einen eigenen Weg vorsieht (§ 14c Abs. 1 UStG).
export function correctionNote(m: Pick<InvoiceModel, 'corrects' | 'reason'>): string {
  const ref = m.corrects ? `Berichtigung der Rechnung Nr. ${m.corrects.number} vom ${day(m.corrects.date)}.` : ''
  const why = m.reason === 'withdrawn'
    ? ' Die Option zur Umsatzsteuer ist zurückgenommen; das Finanzamt hat der Berichtigung zugestimmt (§ 14c Abs. 1 Satz 3, Abs. 2 Satz 5 UStG).'
    // #890, Durchsicht S2: Der Text zu `usageLeft` gilt nur für die Option (§ 9 Abs. 2 UStG). Am Stellplatz mit Umsatzsteuer
    // heißt derselbe Grund, dass er Nebenleistung einer steuerfreien Vermietung wird; Rechnungen dafür (Stufe B) brauchen einen
    // eigenen Text. Bis dahin stellt Mietfuchs für Stellplätze keine Rechnung aus (shared/guides.ts, Lücke der Garage).
    : m.reason === 'usageLeft'
      ? ' Die Voraussetzungen des Verzichts auf die Steuerbefreiung (§ 9 Abs. 2 UStG) sind entfallen; die Umsatzsteuer wird berichtigt (§ 14c Abs. 1 Satz 2, § 17 Abs. 1 UStG).'
      : m.reason === 'misentered'
        ? ' Für einen Teil des Zeitraums war die Vermietung steuerfrei (§ 4 Nr. 12 UStG); die dafür ausgewiesene Umsatzsteuer wird berichtigt, das Finanzamt hat zugestimmt (§ 14c Abs. 1 Satz 3, Abs. 2 Satz 5 UStG).'
        : ''
  return `${ref}${why} Diese Rechnung ersetzt die berichtigte.`
}

const percent = (rate: number): string => `${String(rate).replace('.', ',')} %`

// #945: BT-20 bei Lastschrift (`toCii`).
export const DEBIT_TERMS = 'Der Betrag wird per SEPA-Lastschrift eingezogen; den Tag des Einzugs nennt Ihnen das Anschreiben der Abrechnung.'
export const SEE_LETTER_TERMS = 'Zur Zahlung beachten Sie bitte das Anschreiben der Abrechnung.'
// #1049: BT-20, wenn das Anschreiben bei Überweisung `{Zahlungstag}` nennt: dasselbe Zahlungsziel, ohne Datum. Das Datum
// des Briefs (Versanddatum, sonst Druck) steht beim Ausstellen nicht fest; ein Tag in der Rechnung wiche dann vom Brief
// ab. Aus demselben Grund kein BT-9 (Fälligkeitsdatum): EN 16931 verlangt bei einem Zahlbetrag BT-9 oder BT-20
// (BR-CO-25), BT-20 allein genügt. Die Zeile beginnt nicht mit „#“ (XRechnung BR-DE-18 liest solche Zeilen als Skonto).
export const payDayTerms = (days: number): string => `Zahlbar bis zu dem Tag, den das Anschreiben der Abrechnung nennt: ${days} Tage nach dem Datum des Anschreibens.`

export function toCii(m: InvoiceModel): CiiInvoice {
  const c = m.charge
  // Je Satz eine Gruppe S (BR-S-08 verlangt eine je Satz); „enthalten“ und „zuzüglich“ desselben Satzes zusammen.
  const rates = new Map<number, { netCents: number; vatCents: number }>()
  for (const r of c.byRate) {
    const g = rates.get(r.rate) ?? { netCents: 0, vatCents: 0 }
    rates.set(r.rate, { netCents: g.netCents + r.netCents, vatCents: g.vatCents + r.vatCents })
  }
  const groups: { category: 'S' | 'E'; rate: number; netCents: number; vatCents: number }[] = [
    ...[...rates.entries()].sort((a, b) => a[0] - b[0]).map(([rate, g]) => ({ category: 'S' as const, rate, ...g })),
    ...(c.exemptCents !== 0 ? [{ category: 'E' as const, rate: 0, netCents: c.exemptCents, vatCents: 0 }] : []),
  ]
  const several = groups.length > 1
  const base: InvoiceLine[] = m.lines.length > 0 ? m.lines : [{ costItemId: 'betriebskosten', label: 'Betriebskosten', grossCents: c.costsCents, vatInCents: 0, netCents: c.costsCents }]
  const lines: CiiLine[] = []
  for (const g of groups) {
    const parts = spread(g.netCents, base)
    const own = base.map((l, i) => ({ l, cents: parts[i] })).filter((x) => x.cents !== 0)
    const kept = own.length > 0 ? own : [{ l: base[0], cents: 0 }]
    for (const { l, cents } of kept) {
      lines.push({
        id: String(lines.length + 1),
        name: several ? `${l.label} (${g.category === 'E' ? 'steuerfrei' : percent(g.rate)})` : l.label,
        netCents: cents,
        vat: { category: g.category, rateBasisPoints: Math.round(g.rate * 100) },
      })
    }
  }
  const vatGroups: CiiVatGroup[] = groups.map((g) => ({
    category: g.category, rateBasisPoints: Math.round(g.rate * 100), basisCents: g.netCents, taxCents: g.vatCents,
    exemptionReason: g.category === 'E' ? EXEMPTION_REASON : null,
  }))
  const lineNet = lines.reduce((a, l) => a + l.netCents, 0)
  const payable = invoicePayableCents(c)
  const debit = m.debit === true
  const perLetter = m.paymentPerLetter === true
  const notes = [
    ...(m.corrects ? [correctionNote(m)] : []),
    `Umlage der ${m.kind === 'H' || m.heating ? 'Heizkosten' : 'Betriebskosten'} für ${m.premises}, Abrechnungszeitraum ${day(m.periodStart)} bis ${day(m.periodEnd)}.${c.byRate.length > 0 ? ' Steuerpflichtig durch Verzicht auf die Steuerbefreiung (§ 9 Abs. 1 UStG).' : ''}`,
    prepaymentNote(c),
    ...[prepaymentRefundNote(m)].filter((n): n is string => n !== null),
    // Hinweis auf die Steuerbefreiung im Text (§ 14 Abs. 4 Satz 1 Nr. 8 UStG, § 33 Satz 1 Nr. 4 UStDV): Die Rechnung ohne
    // E-Rechnung und die lesbare Fassung zeigen BT-120 nicht, nur die Bemerkungen.
    ...(c.exemptCents !== 0 ? [c.byRate.length > 0 ? `Der übrige Teil (${euro(c.exemptCents)}) ist steuerfrei nach § 4 Nr. 12 UStG.` : 'Die Leistung ist steuerfrei nach § 4 Nr. 12 UStG.'] : []),
  ]
  return {
    typeCode: m.corrects ? '384' : '380',
    number: m.number,
    issueDate: m.issuedOn,
    seller: m.seller,
    buyer: m.buyer,
    periodStart: m.periodStart,
    periodEnd: m.periodEnd,
    precedingInvoice: m.corrects,
    dueDate: null,
    // V1: Bei einem Guthaben zahlt der Mieter nichts; keine Zahlungsanweisung (BG-16) mit der IBAN des Vermieters, und
    // BT-20 sagt wie das Anschreiben, dass erstattet oder verrechnet wird.
    // #945: Bei Lastschrift ebenso keine Zahlungsanweisung (Zahlungsart 59 verlangte BG-19 mit Mandatsreferenz und
    // Gläubiger-ID, die Mietfuchs nicht kennt; BG-16 ist im Kernformat der EN 16931 optional). BT-20 nennt keinen Tag: Den
    // nennt allein das Anschreiben als Vorabankündigung, gerechnet vom Datum des Briefs, das sich nach dem Ausstellen noch
    // ändert. Den Einzug kündigt BT-20 nur an, wenn auch der Brief eine Nachzahlung nennt (`balance`, I4a); setzt die
    // Rechnung offene Vorauszahlungen nicht ab (I4b), kann sie zahlbar sein, wo der Brief ein Guthaben nennt.
    // #966: Ebenso bei Überweisung, wenn der Merker `paymentPerLetter` steht; BT-115 bleibt der Zahlbetrag der Rechnung.
    paymentTerms: payable > 0
      ? (debit ? (payable === -c.balance.grossCents ? DEBIT_TERMS : SEE_LETTER_TERMS)
        : perLetter ? SEE_LETTER_TERMS
          : m.payDayDays !== undefined ? payDayTerms(m.payDayDays) : `Zahlbar innerhalb von ${m.paymentDeadlineDays} Tagen nach Zugang der Rechnung.`)
      : payable < 0 ? `Guthaben von ${euro(-payable)} zu Ihren Gunsten; es wird Ihnen erstattet bzw. verrechnet.` : null,
    notes,
    lines,
    vatGroups,
    totals: { lineNet, taxExclusive: lineNet, tax: c.outputVatCents, taxInclusive: c.costsCents, prepaid: c.prepayment.grossCents, payable },
    iban: payable > 0 && !debit && !perLetter ? m.iban : null,
  }
}

// Fingerabdruck des Modells im Archiv: SHA-256 über das JSON, wie es gespeichert wird.
export const modelFingerprint = (json: string): string => createHash('sha256').update(json).digest('hex')

// Die Nummer der Rechnung im Zeitraum: Kalenderjahr als Jahreszahl, sonst der Schlüssel des Zeitraums.
export const invoicePeriodPart = (periodKey: string, calendar: boolean): string => (calendar ? periodKey.slice(0, 4) : periodKey)

// Die Kurzzeichen einer Nummer: das erste Glied (Objekt) und das vorletzte (Mietverhältnis); der Zeitraum dazwischen kann
// selbst einen Bindestrich tragen (`2025-04`).
export function codesOfNumber(number: string): { propertyCode: string; tenancyCode: string } | null {
  const parts = number.split('-')
  if (parts.length < 5) return null
  return { propertyCode: parts[0] ?? '', tenancyCode: parts[parts.length - 2] ?? '' }
}

// Kurzzeichen des Objekts und des Mietverhältnisses, beim ersten Bedarf vergeben (5.2) und nie geändert. D5: Fehlt es
// am Datensatz (eine Sicherung von vor dem Ausstellen ist eingespielt, das Archiv blieb), gilt das der jüngsten Rechnung
// im Archiv; ein neues meidet auch die Kurzzeichen des Archivs.
async function codesFor(db: Executor, propertyId: string, tenancyId: string, random: () => number): Promise<{ propertyCode: string; tenancyCode: string }> {
  const [p] = await db.select({ code: properties.code }).from(properties).where(eq(properties.id, propertyId))
  const [t] = await db.select({ code: tenancies.code }).from(tenancies).where(eq(tenancies.id, tenancyId))
  let propertyCode = p?.code ?? null
  let tenancyCode = t?.code ?? null
  if (propertyCode === null || tenancyCode === null) {
    const archived = (await readIssuedInvoices(db)).flatMap((r) => { const c = codesOfNumber(r.number); return c ? [{ r, c }] : [] })
    const newestOf = (match: (r: IssuedInvoiceRow) => boolean) => archived.filter(({ r }) => match(r)).at(-1)?.c ?? null
    if (propertyCode === null) {
      const known = newestOf((r) => r.propertyId === propertyId)?.propertyCode ?? null
      const others = archived.filter(({ r }) => r.propertyId !== propertyId).map(({ c }) => c.propertyCode)
      const taken = new Set([...(await db.select({ code: properties.code }).from(properties).where(isNotNull(properties.code))).map((r) => r.code ?? ''), ...others])
      propertyCode = known !== null && !(await db.select({ id: properties.id }).from(properties).where(eq(properties.code, known))).length ? known : newCode(taken, random)
      await db.update(properties).set({ code: propertyCode }).where(eq(properties.id, propertyId))
    }
    if (tenancyCode === null) {
      const known = newestOf((r) => r.tenancyId === tenancyId)?.tenancyCode ?? null
      const others = archived.filter(({ r }) => r.tenancyId !== tenancyId).map(({ c }) => c.tenancyCode)
      const taken = new Set([...(await db.select({ code: tenancies.code }).from(tenancies).where(isNotNull(tenancies.code))).map((r) => r.code ?? ''), ...others])
      tenancyCode = known !== null && !(await db.select({ id: tenancies.id }).from(tenancies).where(eq(tenancies.code, known))).length ? known : newCode(taken, random)
      await db.update(tenancies).set({ code: tenancyCode }).where(eq(tenancies.id, tenancyId))
    }
  }
  return { propertyCode, tenancyCode }
}

export type IssueInput = {
  statement: Statement
  ctx: InvoiceContext
  at: string                 // Zeitpunkt (ISO, UTC)
  issuedOn: string           // Tag der Ausstellung: der örtliche Tag von `at`; er gilt für Rechnungsdatum, Nummer und Sperre
  propertyId: string
  periodKey: string
  calendar: boolean
  dataDir: string
  newId: () => string
  random?: () => number
  // Getrennte Heizkostenabrechnung (Weg d, E27): die Anlage; Art `H` statt `B`.
  plantId?: string | null
  // Berichtigung (S1-7.2): die geltende Rechnung aus dem Archiv und der Grund; Art `K`.
  correction?: { prev: InvoiceModel; reason: InvoiceReason } | null
  // N1: die Monate mit Steuer (`taxedMonthsOf`), festgehalten im Modell.
  taxMonths?: readonly string[]
  // N5: Hier trägt `issueInvoice` jede geschriebene Datei ein; rollt die Transaktion zurück, räumt `transactionRemovingOnRollback` sie.
  written?: string[]
}
export type IssueResult = { number: string; invoice: StatementInvoice; model: InvoiceModel } | { blockers: Notice[] }

// Stellt die Rechnung aus: Nummer, Archivzeile mit Modell und Sperre, bei E-Rechnung die XML als Dokument `e-rechnung`
// (gesperrt wie die Zeile). Verletzt die erzeugte XML eine Geschäftsregel der EN 16931 (etwa eine herausgerechnete Steuer,
// deren Rundung BR-S-09 nicht trifft), wird nicht ausgestellt; die Regel steht im Hinweis. Die Datei wird vor dem
// Eintrag geschrieben; rollt die Transaktion danach zurück, räumt sie `transactionRemovingOnRollback` (N5, B1), wenn der Aufrufer `written` reicht.
export async function issueInvoice(db: Executor, input: IssueInput): Promise<IssueResult> {
  const st = input.statement
  const correction = input.correction ?? null
  const heating = (input.plantId ?? null) !== null
  const blockers = invoiceBlockers(st, input.ctx, correction !== null)
  if (blockers.length > 0) return { blockers }
  const kind: InvoiceKind = correction ? 'K' : heating ? 'H' : 'B'
  const { propertyCode, tenancyCode } = await codesFor(db, input.propertyId, st.tenancyId, input.random ?? (() => randomInt(0, 1_000_000) / 1_000_000))
  const taken = new Set((await db.select({ number: issuedInvoices.number }).from(issuedInvoices)).map((r) => r.number))
  const number = nextFreeNumber({ propertyCode, kind, period: invoicePeriodPart(input.periodKey, input.calendar), tenancyCode, issuedOn: input.issuedOn, at: input.at }, taken)
  const corrects = correction ? { number: correction.prev.number, date: correction.prev.issuedOn } : null
  const model = invoiceModelOf(st, { ...input.ctx, propertyCode }, number, input.issuedOn, corrects, kind, {
    reason: correction?.reason ?? null, eInvoice: correction?.prev.eInvoice === true, heating, ...(correction ? { prev: correction.prev } : {}),
    ...(input.taxMonths !== undefined ? { taxMonths: input.taxMonths } : {}),
  })
  const cii = toCii(model)
  const violations = en16931Violations(cii)
  if (violations.length > 0) {
    return { blockers: [violationsNotice(st, violations)] }
  }
  const json = JSON.stringify(model)
  await appendIssuedInvoice(db, {
    number, kind, propertyId: input.propertyId, tenancyId: st.tenancyId, period: input.periodKey, plantId: input.plantId ?? null,
    issuedAt: input.at, issuedOn: input.issuedOn, corrects: corrects?.number ?? null, reason: model.reason, fingerprint: modelFingerprint(json), model: json, eInvoice: model.eInvoice,
  })
  let eInvoiceFile: string | null = null
  if (model.eInvoice) {
    const xml = writeCii(cii)
    const id = input.newId()
    eInvoiceFile = documentFileName(id, `E-Rechnung ${number}.xml`)
    fs.mkdirSync(documentsDir(input.dataDir), { recursive: true })
    const target = path.join(documentsDir(input.dataDir), eInvoiceFile)
    fs.writeFileSync(target, xml)
    input.written?.push(target)
    try {
      await insertInvoiceDocument(db, { id, kind: 'e-rechnung', file: eInvoiceFile, content: Buffer.from(xml), mimeType: 'application/xml', number, st, propertyId: input.propertyId, issuedOn: input.issuedOn, at: input.at, title: `E-Rechnung ${number}` })
    } catch (e) {
      fs.rmSync(target, { force: true }) // D1: keine Datei ohne Zeile
      throw e
    }
  }
  return { number, invoice: { number, kind, issuedAt: input.at, corrects: corrects?.number ?? null, eInvoiceFile }, model }
}

// Ein Dokument zur Rechnung (`e-rechnung` oder `rechnung`), gesperrt wie die Archivzeile.
// Verweise auf Objekt, Wohnung und Mietverhältnis nur, solange es sie gibt (`reachable`, wie beim Zurückholen gesperrter
// Zeilen; D1): Die lesbare Fassung kann nach dem Löschen des Mietverhältnisses abgelegt werden, der Bezug in Worten bleibt.
export async function insertInvoiceDocument(db: Executor, d: { id: string; kind: 'e-rechnung' | 'rechnung'; file: string; content: Buffer; mimeType: string; number: string; st: { tenancyId: string | null; unitId: string | null; tenantName: string; unitName: string }; propertyId: string; issuedOn: string; at: string; title: string }): Promise<void> {
  const lock = retentionLock(d.issuedOn)
  const refs = await reachable(db, { propertyId: d.propertyId, unitId: d.st.unitId, tenancyId: d.st.tenancyId, equipmentId: null, workId: null, damageId: null })
  await db.insert(documents).values({
    id: d.id, ...refs,
    subjectLabel: `${d.st.tenantName}, ${d.st.unitName}`, kind: d.kind, date: d.issuedOn, title: d.title.slice(0, 200),
    file: d.file, originalName: d.file.slice(17), mimeType: d.mimeType, sizeBytes: d.content.length,
    sha256: createHash('sha256').update(d.content).digest('hex'), text: null, issuedInvoiceNumber: d.number,
    lockedUntil: lock.lockedUntil, lockRule: lock.lockRule, retainUntil: null, retainRule: null, inTaxZip: false,
    createdAt: d.at, folderId: null, serial: await nextSerial(db), permanent: defaultPermanent(d.kind), validUntil: null, generatedRef: null,
  })
}

// Die geltende Rechnung je Mietverhältnis eines Zeitraums aus dem Archiv (das Archiv ist die Wahrheit, nicht der
// eingefrorene Stand): die jüngste Zeile, samt Modell und Datei der E-Rechnung. Betriebskosten (`plantId` null: Art B
// und ihre Berichtigungen) und je Anlage die getrennte Heizkostenabrechnung (Art H und ihre Berichtigungen) getrennt.
// `previousBalanceCents`: bei einer Berichtigung das Ergebnis der berichtigten Rechnung (`charge.balance.grossCents` ihres
// Modells, positiv Guthaben), für den Absatz im Anschreiben (`letterCorrectionOf`). Fehlt ohne berichtigte Zeile.
export type ArchivedInvoice = { invoice: StatementInvoice; model: InvoiceModel; previousBalanceCents?: number }

// Das Ergebnis der Rechnung, die `r` berichtigt, aus denselben Zeilen (Objekt, Zeitraum, Anlage).
function previousBalanceOf(rows: readonly { number: string; model: string }[], corrects: string | null): { previousBalanceCents?: number } {
  if (corrects === null) return {}
  const prev = rows.find((x) => x.number === corrects)
  if (!prev) return {}
  const cents = (JSON.parse(prev.model) as Partial<InvoiceModel>).charge?.balance?.grossCents
  return typeof cents === 'number' && Number.isSafeInteger(cents) ? { previousBalanceCents: cents } : {}
}

// Der Absatz zur Berichtigung im Anschreiben (#316, S1-7.2): nur, wenn der Stand die geltende Rechnung trägt und sie eine
// Berichtigung ist (`st.invoice` aus `withArchivedInvoice`, also gleicher Inhalt). Weicht der Stand ab (R2), sagt der
// Vermerk, welche Rechnung maßgeblich ist, und der Brief nennt keine Berichtigung.
export function letterCorrectionOf(st: Pick<Statement, 'invoice'>, archived: ArchivedInvoice | undefined): LetterCorrection | null {
  const corrects = archived?.model.corrects
  if (!archived || !corrects || archived.invoice.kind !== 'K' || st.invoice?.number !== archived.invoice.number || archived.previousBalanceCents === undefined) return null
  return {
    number: archived.invoice.number, corrects: corrects.number, correctsOn: corrects.date, issuedOn: archived.model.issuedOn, reason: archived.model.reason ?? null,
    previousBalanceCents: archived.previousBalanceCents, prepaymentVatRefundCents: archived.model.prepaymentVatRefundCents ?? 0,
    ...((span) => (span === null ? {} : { prepaymentVatRefundSpan: span }))(refundSpanOf(archived.model)),
  }
}

// Die geltenden Zeilen des Archivs: die, die keine andere per `corrects` berichtigt (nicht nach Zeitpunkt, D6: eine
// zurückgestellte Uhr ergäbe sonst die berichtigte als geltende). Dauerrechnungen (Art D) bleiben außen vor.
export function currentInvoiceRows<R extends { number: string; corrects: string | null; kind: string }>(rows: readonly R[]): R[] {
  const corrected = new Set(rows.map((r) => r.corrects).filter((c): c is string => c !== null))
  return rows.filter((r) => r.kind !== 'D' && !corrected.has(r.number))
}

// Die geltenden Rechnungen eines Mietverhältnisses (Frage 11 in den Stammdaten, R1): Zeitraum und ausgewiesene Steuer.
// `taxMonths` (N2): die Monate mit Steuer laut Rechnung, nur in Modellen ab N1; die Stammdaten fragen danach, warum einer
// davon nach den Angaben im Formular keine Steuer mehr trägt (Frage 11 auch ohne Ende).
export type TenancyInvoice = { number: string; kind: InvoiceKind; periodStart: string; periodEnd: string; outputVatCents: number; taxMonths?: string[] }
export async function tenancyInvoices(db: Executor, tenancyId: string): Promise<TenancyInvoice[]> {
  return currentInvoiceRows(await readIssuedInvoices(db, tenancyId)).map((r) => {
    const m = JSON.parse(r.model) as InvoiceModel
    return { number: r.number, kind: r.kind, periodStart: m.periodStart, periodEnd: m.periodEnd, outputVatCents: m.charge.outputVatCents, ...(m.taxMonths ? { taxMonths: m.taxMonths } : {}) }
  })
}
// Dieselbe Auswahl ohne Datenbank, aus den Zeilen des Archivs (N4, `closedBalancesOf`); ohne Namen der Dateien.
export type ArchiveRow = Pick<IssuedInvoiceRow, 'number' | 'kind' | 'propertyId' | 'tenancyId' | 'period' | 'plantId' | 'issuedAt' | 'corrects' | 'model'>
export function archiveFromRows(all: readonly ArchiveRow[], propertyId: string, periodKey: string, plantId: string | null): Map<string, ArchivedInvoice> {
  const out = new Map<string, ArchivedInvoice>()
  const here = all.filter((r) => r.propertyId === propertyId && r.period === periodKey && r.plantId === plantId && r.kind !== 'D')
  for (const r of currentInvoiceRows(here)) {
    out.set(r.tenancyId, { invoice: { number: r.number, kind: r.kind, issuedAt: r.issuedAt, corrects: r.corrects, eInvoiceFile: null }, model: JSON.parse(r.model) as InvoiceModel, ...previousBalanceOf(here, r.corrects) })
  }
  return out
}
export async function archivedInvoices(db: Executor, propertyId: string, periodKey: string, plantId: string | null = null): Promise<Map<string, ArchivedInvoice>> {
  // D6: geltend ist je Mietverhältnis die Rechnung, die keine andere berichtigt (`currentInvoiceRows`), nicht die mit dem
  // spätesten Zeitpunkt; nach einem Zurückstellen der Uhr kann eine Berichtigung früher datiert sein als ihre Vorgängerin.
  const here = (await readIssuedInvoices(db)).filter((r) => r.propertyId === propertyId && r.period === periodKey && r.plantId === plantId && r.kind !== 'D')
  const rows = currentInvoiceRows(here)
  const files = await db.select({ number: documents.issuedInvoiceNumber, file: documents.file }).from(documents).where(and(eq(documents.kind, 'e-rechnung'), isNotNull(documents.issuedInvoiceNumber)))
  const fileOf = new Map(files.map((f) => [f.number ?? '', f.file]))
  const out = new Map<string, ArchivedInvoice>()
  for (const r of rows) {
    out.set(r.tenancyId, {
      invoice: { number: r.number, kind: r.kind, issuedAt: r.issuedAt, corrects: r.corrects, eInvoiceFile: fileOf.get(r.number) ?? null },
      model: JSON.parse(r.model) as InvoiceModel,
      ...previousBalanceOf(here, r.corrects),
    })
  }
  return out
}
// Je Mietverhältnis der Tag der geltenden Rechnung (R3, für `SettlementOptions.invoiceReceiptsUntil`).
export const invoiceDatesOf = (archive: ReadonlyMap<string, ArchivedInvoice>): Map<string, string> =>
  new Map([...archive].map(([id, a]) => [id, a.model.issuedOn]))
export async function invoicesOfPeriod(db: Executor, propertyId: string, periodKey: string, plantId: string | null = null): Promise<Map<string, StatementInvoice>> {
  return new Map([...(await archivedInvoices(db, propertyId, periodKey, plantId))].map(([k, v]) => [k, v.invoice]))
}

// ---------- Ausstellen beim Abschluss und mit „Rechnung ausstellen“ ----------

export type ContextStock = { settings: Settings; properties: readonly Property[]; tenancies: readonly Tenancy[]; units?: readonly Unit[]; landlordVatStatus?: readonly LandlordVatStep[] }

// Die Monate von `period`, in denen das Mietverhältnis nach den Angaben von heute Steuer trägt: dieselbe Auflösung wie
// der Schnappschuss (`withVatMonths` in snapshot.ts: Art der Einheit und Status am Ersten), nur Monate des
// Mietverhältnisses. Das Modell hält sie beim Ausstellen fest (`taxMonths`), die Berichtigung vergleicht je Monat (N1).
export function taxedMonthsOf(stock: ContextStock, propertyId: string, tenancyId: string, period: Pick<BillingPeriod, 'from' | 'to'>): string[] {
  const t = stock.tenancies.find((x) => x.id === tenancyId)
  if (!t || (t.vat ?? []).length === 0) return []
  const property = stock.properties.find((p) => p.id === propertyId)
  const steps = property?.ownVatEntity === true ? property.vatStatus : stock.landlordVatStatus
  const unit = stock.units?.find((u) => u.id === t.unitId)
  const parent = unit?.parentUnitId ? stock.units?.find((u) => u.id === unit.parentUnitId) : undefined
  return monthsBetween(period.from, period.to).filter((m) => {
    if (m < t.start.slice(0, 7) || (t.end !== null && m > t.end.slice(0, 7))) return false
    const day = `${m}-01`
    return vatTreatmentAt(t, unit ? kindAt(unit, day, parent) : null, landlordStatusAt(steps, day), m).taxable
  })
}

// Was eine Rechnung an `st` außer der Abrechnung braucht, aus dem Bestand (Spezifikation 5.6, E14, E28). `heating`: die
// getrennte Heizkostenabrechnung, Frage 10 dann für die Heizvorauszahlung (E27).
// `debit` (#945): Der Mieter zahlt per Lastschrift, wie das Anschreiben sagt (`issueForSettlement`).
export function invoiceContextOf(stock: ContextStock, propertyId: string, period: BillingPeriod, st: Pick<Statement, 'tenancyId' | 'tenantName' | 'unitName'>, issuedOn: string, heating = false, debit = false, payDayDays: number | null = null): InvoiceContext {
  const property = stock.properties.find((p) => p.id === propertyId) ?? null
  const tenancy = stock.tenancies.find((t) => t.id === st.tenancyId) ?? null
  // #964: Anschrift der Wohnung (bei einem Zimmer die seiner Wohnung) vor der des Objekts (ohne Einheiten im Bestand die
  // des Objekts wie bisher)
  const where = unitAddress(entranceOf(stock.units?.find((u) => u.id === tenancy?.unitId), stock.units ?? []), property)
  const landlord = effectiveLandlord(property, stock.settings)
  const taxNumber = clean(property?.taxNumber) ?? (clean(property?.vatId) === null ? clean(stock.settings.taxNumber) : null)
  const vatId = clean(property?.vatId) ?? (clean(property?.taxNumber) === null ? clean(stock.settings.vatId) : null)
  const steps = property?.ownVatEntity ? property.vatStatus : stock.landlordVatStatus
  return {
    landlord: { name: landlord.landlordName ?? '', address: landlord.landlordAddress, taxNumber, vatId, iban: landlord.iban, smallBusiness: landlordStatusAt(steps, issuedOn) === 'smallBusiness', paymentDeadlineDays: landlord.paymentDeadlineDays ?? 30 },
    buyer: { name: tenancy?.tenantName ?? st.tenantName, address: clean(tenancy?.correspondenceAddress) ?? where },
    premises: [st.unitName, where].filter(filled).join(', '),
    periodStart: period.from, periodEnd: period.to,
    prepaymentAnswer: prepaymentAnswerAt(tenancy?.prepaymentInvoiced, period.to, heating ? 'heating' : 'operating'),
    propertyCode: property?.code ?? null,
    parking: parkingIn(tenancy?.vat, period.from, period.to),
    ...(debit ? { debit: true } : {}),
    ...(payDayDays !== null ? { payDayDays } : {}),
  }
}

const isCalendar = (p: BillingPeriod): boolean => p.from.slice(5) === '01-01' && p.to.slice(5) === '12-31' && p.from.slice(0, 4) === p.to.slice(0, 4)

export type { PendingInvoice }
// #945, Durchsicht S1: die eingefrorenen Anschreiben einer abgeschlossenen Abrechnung (nur der Zahlungsweg). Mit ihnen
// folgt „Rechnung ausstellen“ dem Brief, nicht dem heutigen Mietverhältnis; ohne (Abschluss im selben Vorgang) gilt die
// Regel, nach der das Anschreiben gerade einfriert (`paysByDebit`, wie `lettersOf`).
// #1049: dazu Text der Nachzahlung und Zahlungsfrist (`payDayDaysOf`).
export type FrozenLetters = Readonly<Record<string, Partial<Pick<StatementLetter, 'debit' | 'texts' | 'values'>> | undefined>>
// Auch das Lesen eines Abschlusses nimmt die Anschreiben von hier (`withArchivedLetters`).
export const frozenLettersOf = (stand: object): FrozenLetters | undefined => {
  const letters: unknown = Reflect.get(stand, 'letters')
  return letters !== null && typeof letters === 'object' ? letters as FrozenLetters : undefined
}
// Der Zahlungsweg des Anschreibens: eingefroren, sonst die Regel, nach der es gerade einfriert.
export const debitOf = (letters: FrozenLetters | undefined, tenancyId: string, tenancy: Pick<Tenancy, 'paymentMethod'> | null): boolean =>
  letters ? letters[tenancyId]?.debit === true : paysByDebit(tenancy)
export type IssueOutcome = { statements: Statement[]; issued: string[]; pending: PendingInvoice[] }
// `invoiceCharges`: je Mietverhältnis mit Rechnung im Archiv `charge` mit den Vorauszahlungen zum Tag dieser Rechnung
// (`SettlementOptions.invoiceReceiptsUntil`, R3); die Berichtigung nimmt sie statt der des Stands. Fehlt sie (Ausstellen
// aus dem eingefrorenen Stand), gilt `charge` des Stands, also die Zahlungen bis zum Abschluss.
// `openLetters` (#1049): beim Abschluss die Anschreiben, wie sie gleich einfrieren; nur für `{Zahlungstag}` gelesen (der
// Zahlungsweg folgt dort weiter `paysByDebit`). Nach dem Abschluss gelten die eingefrorenen `letters` für beides.
export type IssueScope = { stock: ContextStock; propertyId: string; period: BillingPeriod; statements: readonly Statement[]; at: string; issuedOn: string; dataDir: string; newId: () => string; only?: readonly string[]; plantId?: string | null; invoiceCharges?: ReadonlyMap<string, StatementCharge>; written?: string[]; letters?: FrozenLetters; openLetters?: FrozenLetters }

// N5 (Durchsicht nach R1-D6): Die XML einer E-Rechnung entsteht im Vorgang, bevor er festgeschrieben ist. Scheitert danach
// etwas im selben Vorgang (eine weitere Rechnung, das Einfrieren), rollt die Datenbank zurück, die Datei bliebe ohne Zeile
// liegen. `run` bekommt die Liste, in die `issueInvoice` schreibt; bei einem Fehler gehen diese Dateien weg (D1).

// Durchsicht B1: Die Dateien einer Rechnung gehen nur weg, wenn die Transaktion, in der sie entstanden, zurückrollt. Ein
// Fehler nach dem COMMIT (Nummern der Belege, Ordner, Journal in db/open.ts) lässt sie stehen: Zeile und Dokument sind dann
// festgeschrieben, und eine gesperrte Rechnung ohne Datei darf es nicht geben.
export async function transactionRemovingOnRollback<T, X>(db: { transaction: <R>(fn: (tx: X) => Promise<R>) => Promise<R> }, written: string[], work: (tx: X) => Promise<T>): Promise<T> {
  const from = written.length
  try {
    return await db.transaction(work)
  } catch (e) {
    for (const file of written.splice(from)) fs.rmSync(file, { force: true })
    throw e
  }
}

// Stellt je Mieter aus, was das Archiv verlangt (S1-7.2): ohne Rechnung im Archiv die erste (nur mit Steuer,
// `isVatInvoice`), mit Rechnung im Archiv eine Berichtigung, wenn sich ihr Inhalt geändert hat (`correctionPlan`); nach
// Rücknahme der Option ohne Zustimmung keine (E10). Gibt die Abrechnungen mit `invoice` zurück, wie sie einfrieren.
export async function issueForSettlement(db: Executor, o: IssueScope): Promise<IssueOutcome> {
  const plantId = o.plantId ?? null
  const existing = await archivedInvoices(db, o.propertyId, o.period.key, plantId)
  const issued: string[] = []
  const pending: PendingInvoice[] = []
  const statements: Statement[] = []
  for (const st of o.statements) {
    const have = existing.get(st.tenancyId)
    const tenancy = o.stock.tenancies.find((t) => t.id === st.tenancyId) ?? null
    const taxMonths = taxedMonthsOf(o.stock, o.propertyId, st.tenancyId, o.period)
    const debit = debitOf(o.letters, st.tenancyId, tenancy)
    const plan: CorrectionPlan | null = have ? correctionPlan(have.model, st, tenancy, new Set(taxMonths), debit) : null
    const wanted = have ? plan?.action === 'issue' : isVatInvoice(st)
    if (plan?.action === 'blocked') pending.push({ tenancyId: st.tenancyId, tenantName: st.tenantName, notices: plan.notices })
    if (!wanted || (o.only !== undefined && !o.only.includes(st.tenancyId))) {
      statements.push(withArchivedInvoice(st, have))
      continue
    }
    const asOfPrev = have ? o.invoiceCharges?.get(st.tenancyId) : undefined
    const r = await issueInvoice(db, {
      statement: asOfPrev ? { ...st, charge: asOfPrev } : st, ctx: invoiceContextOf(o.stock, o.propertyId, o.period, st, o.issuedOn, plantId !== null, debit, debit ? null : payDayDaysOf((o.letters ?? o.openLetters)?.[st.tenancyId])), at: o.at, issuedOn: o.issuedOn,
      propertyId: o.propertyId, periodKey: o.period.key, calendar: isCalendar(o.period), dataDir: o.dataDir, newId: o.newId, plantId,
      correction: have && plan?.action === 'issue' ? { prev: have.model, reason: plan.reason } : null, taxMonths,
      ...(o.written ? { written: o.written } : {}),
    })
    if ('blockers' in r) {
      pending.push({ tenancyId: st.tenancyId, tenantName: st.tenantName, notices: r.blockers })
      statements.push(withArchivedInvoice(st, have))
    } else {
      issued.push(r.number)
      // N3: Eine Berichtigung rechnet mit den Vorauszahlungen zum Tag der berichtigten Rechnung (`asOfPrev`); weicht der
      // Stand davon ab, trägt er die Nummer nicht.
      statements.push(withArchivedInvoice(st, { invoice: r.invoice, model: r.model }))
    }
  }
  return { statements, issued, pending }
}

// Abgeschlossen mit geändertem Inhalt: Die Berichtigung steht aus (Befund), dahinter, was ihr Ausstellen sperrt. `text`
// hängt die Texte der Sperren an (wie vor #1014). Die Sperren sind der Schritt der Berichtigung („zu tun“), jede ganz und
// in ihrer Reihenfolge, damit ihr Befund vor ihrem eigenen Schritt steht (Durchsicht: getrennt in alle Befunde, dann alle
// Schritte, verlor jeder Schritt seine Sperre). Keine Marke über die Grenze zweier Hinweise (ein Name, der klein beginnt,
// ist für die Satzgrenze kein Satzanfang).
export function correctionDueNotice(st: Statement, number: string, blockers: readonly Notice[]): Notice {
  const own = checkedParts('vat.invoice-correction-due', `${st.tenantName}: Die Abrechnung weicht von der Rechnung Nr. ${number} ab; die Berichtigung (UStAE 14.11 Abs. 1) ist noch nicht ausgestellt.`)
  const todo = blockers.map((n) => n.text.trim()).filter((t) => t !== '').join(' ')
  return {
    code: 'vat.invoice-correction-due', level: 'warning', title: 'Berichtigung noch nicht ausgestellt',
    text: [own.text, todo].filter((t) => t !== '').join(' '),
    finding: own.finding,
    ...(todo ? { todo } : {}),
    subject: { kind: 'tenancy', id: st.tenancyId },
  }
}

// Was beim Lesen einer Abrechnung zur Rechnung zu sagen ist (6.3 Nr. 2, 4): ohne Rechnung im Archiv, was das Ausstellen
// sperrt (offen: was beim Abschluss warten würde, nur wenn etwas fehlt); mit Rechnung im Archiv die Sperre der
// Berichtigung (`vat.option-withdrawn`), das Angebot der Berichtigung (`vat.option-refused`) oder, abgeschlossen mit
// geändertem Inhalt, dass „Rechnung ausstellen“ die Berichtigung ausstellt.
export function pendingInvoices(stock: ContextStock, propertyId: string, period: BillingPeriod, statements: readonly Statement[], archive: ReadonlyMap<string, ArchivedInvoice>, issuedOn: string, o: { closed: boolean; heating?: boolean; letters?: FrozenLetters }): PendingInvoice[] {
  const out: PendingInvoice[] = []
  for (const st of statements) {
    const have = archive.get(st.tenancyId)
    const tenancy = stock.tenancies.find((t) => t.id === st.tenancyId) ?? null
    let notices: Notice[]
    if (!have) {
      if (!isVatInvoice(st)) continue
      notices = invoiceBlockers(st, invoiceContextOf(stock, propertyId, period, st, issuedOn, o.heating === true))
      if (!o.closed && notices.length === 0) continue
    } else {
      const taxedNow = new Set(taxedMonthsOf(stock, propertyId, st.tenancyId, period))
      const debit = debitOf(o.letters, st.tenancyId, tenancy)
      const plan = correctionPlan(have.model, st, tenancy, taxedNow, debit)
      if (plan.action === 'blocked') notices = plan.notices
      else if (plan.action === 'issue' && o.closed) {
        notices = [correctionDueNotice(st, have.invoice.number, invoiceBlockers(st, invoiceContextOf(stock, propertyId, period, st, issuedOn, o.heating === true), true))]
      } else notices = o.closed ? standingNotices(have.model, st, tenancy, taxedNow, debit) : []
      if (notices.length === 0) continue
    }
    out.push({ tenancyId: st.tenancyId, tenantName: st.tenantName, notices })
  }
  return out
}

// Die Dokumente einer Rechnung (E-Rechnung und lesbare Fassung).
export async function invoiceDocuments(db: Executor, number: string): Promise<{ kind: string; file: string | null }[]> {
  return db.select({ kind: documents.kind, file: documents.file }).from(documents).where(eq(documents.issuedInvoiceNumber, number))
}

// Die Ansicht für die lesbare Fassung (Plan E8): bei einer E-Rechnung aus der abgelegten XML zurückgelesen, sonst aus dem
// Modell über dieselbe Form (die Rechnung bis 250,00 € ist dann das PDF selbst).
export function invoiceView(model: InvoiceModel, xml: Buffer | null): EInvoiceView | null {
  return viewEInvoice(xml ?? Buffer.from(writeCii(toCii(model)), 'utf8'))
}
