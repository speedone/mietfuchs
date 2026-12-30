// Das Formular „Zahlung anlegen“ im Mietkonto (#280), ohne DOM, damit es prüfbar bleibt
// (paymentForm.test.ts). Die Seite rendert nur.

import { takesPayment } from '../../shared/claims.ts'
import { CLAIM_WITH_ARREARS_LABEL } from './tenantClaimForm'
import type { Payment, PaymentKind, RentLedgerCredit, RentLedgerRow, SettlementClaim, Tenancy, TenantClaimView } from './types'
import type { Checked, Problem } from './formProblems'
import { fmtEuro, parseEuro } from './api'
import { monthLabel, parseMonthText } from './monthText'
import type { StaleFields } from './staleRecord'

// `designatedMonth`: der Monat laut Verwendungszweck (#281), wie im Monatsfeld eingegeben; leer heißt keine Bestimmung.
// `designatedSettlement` (#763): für welche Abrechnung eine Zahlung der Art „Abrechnung“ bestimmt ist (Schlüssel des Postens,
// `SettlementClaim.designation`); leer heißt nach der gesetzlichen Reihenfolge, die älteste zuerst.
// `designatedClaim` (#1035, #900): für welche sonstige Forderung eine Zahlung der Art „Forderung“ bestimmt ist
// (`TenantClaimView.designation`); bei dieser Art Pflicht.
export type PaymentForm = { tenancyId: string; date: string; amount: string; note: string; kind: PaymentKind; designatedMonth: string; designatedSettlement?: string; designatedClaim?: string }

// Die Arten einer Zahlung als Auswahl. Wie bei den übrigen Auswahlfeldern (CLAUDE.md, Selects)
// steht jeder Wert, den das Formular halten kann, in der Liste: Sonst zeigte der Browser den ersten
// Eintrag, und gespeichert würde etwas anderes als das Sichtbare.
export const PAYMENT_KIND_OPTIONS: readonly { value: PaymentKind; label: string }[] = [
  { value: 'rent', label: 'Miete' },
  { value: 'settlement', label: 'Nachzahlung oder Guthaben aus der Abrechnung' },
  { value: 'tenantClaim', label: 'Forderung (Kleinreparatur, Schaden …)' },
]

// Durchsicht S6: Nimmt ein Mietrückstand aus einem anderen Programm Zahlungen an, sagt „Forderung“, dass er darunter steht.
type ArrearsClaim = Pick<TenantClaimView, 'tenancyId' | 'kind' | 'designation'> & Partial<Pick<TenantClaimView, 'payable'>>
export const paymentKindOptions = (claims: readonly ArrearsClaim[], tenancyId: string): readonly { value: PaymentKind; label: string }[] =>
  claims.some((c) => c.kind === 'arrears' && takesPayment(c) && (tenancyId === '' || c.tenancyId === tenancyId))
    ? PAYMENT_KIND_OPTIONS.map((o) => (o.value === 'tenantClaim' ? { ...o, label: CLAIM_WITH_ARREARS_LABEL } : o)) : PAYMENT_KIND_OPTIONS

// In der Zeile der Tabelle nur Miete und Abrechnung (Durchsicht des Entwurfs S9): Eine Zahlung auf eine Forderung braucht
// ihre Forderung, die wählt man im Fenster „Zahlung bearbeiten“. Steht eine Zahlung schon auf „Forderung“, bleibt die Art
// in der Liste, damit das Sichtbare dem Gespeicherten entspricht.
export const rowKindOptions = (kind: PaymentKind): readonly { value: PaymentKind; label: string }[] =>
  PAYMENT_KIND_OPTIONS.filter((o) => o.value !== 'tenantClaim' || kind === 'tenantClaim')

export const PAYMENT_KIND_LABELS: Record<PaymentKind, string> = {
  rent: 'Miete',
  settlement: 'Abrechnung',
  tenantClaim: 'Forderung',
}

// Der Satz unter dem Betrag: Ein ausgezahltes Guthaben ist ein Abgang und steht mit Minus da. Ist das
// Guthaben mit der Miete verrechnet, ging weniger ein, als die Miete beträgt; gebucht wird trotzdem die
// volle Miete als Miete und das Guthaben mit Minus als Abrechnung (Durchsicht M1). Wer nur den
// Eingang als Miete bucht und das Guthaben dazu, hat den Monat offen und in der Steuer das Guthaben
// zweimal abgezogen: 600 € Eingang, gebucht 600 € Miete und −200 € Abrechnung, ergäbe 400 € Zufluss.
export const SETTLEMENT_AMOUNT_HINT =
  'Eine Nachzahlung des Mieters tragen Sie als positiven Betrag ein, ein ausgezahltes Guthaben mit Minus (z. B. -200,00). ' +
  'Das Mietkonto führt sie gesondert und verteilt sie nicht auf die Monate.'

export const SETTLEMENT_OFFSET_HINT =
  'Hat der Mieter das Guthaben mit der Miete verrechnet, tragen Sie die Miete in voller Höhe als „Miete“ ein und das Guthaben mit Minus als „Abrechnung“, ' +
  'auch wenn weniger eingegangen ist. Zusammen ergeben beide den tatsächlichen Eingang.'

// Die Hinweise unter dem Formular. Bei „Abrechnung“ der Satz zum Vorzeichen; bei einem Guthaben
// (Betrag mit Minus) dazu der Satz zur Verrechnung mit der Miete.
export const CLAIM_PAYMENT_HINT =
  'Eine Zahlung auf eine Forderung ist keine Miete: Das Mietkonto verteilt sie nicht auf die Monate, und in der Abrechnung zählt sie nicht als Vorauszahlung.'

// Ein Mietrückstand aus einem anderen Programm kann Vorauszahlungen enthalten (Durchsicht S2): Dann gehören sie in die Abrechnung.
export const ARREARS_PAYMENT_HINT =
  'Diese Zahlung gilt einem Mietrückstand aus einem anderen Programm: Das Mietkonto verteilt sie nicht auf die Monate. ' +
  'Sind darin Vorauszahlungen, prüfen Sie in der Abrechnung ihres Zeitraums den Betrag bei „abzüglich geleisteter Vorauszahlungen“; Mietfuchs rechnet sie dort nicht von selbst ein.'

export function paymentFormHints(form: Pick<PaymentForm, 'kind' | 'amount'> & Partial<Pick<PaymentForm, 'designatedClaim'>>, claims: readonly ArrearsClaim[] = []): string[] {
  if (form.kind === 'tenantClaim') return [claims.some((c) => c.kind === 'arrears' && c.designation === form.designatedClaim) ? ARREARS_PAYMENT_HINT : CLAIM_PAYMENT_HINT]
  if (form.kind !== 'settlement') return []
  const cents = parseEuro(form.amount)
  return cents !== null && cents < 0 ? [SETTLEMENT_AMOUNT_HINT, SETTLEMENT_OFFSET_HINT] : [SETTLEMENT_AMOUNT_HINT]
}

// Hat im Jahr kein Mietverhältnis Tage, gibt es keine Miete zu buchen (Durchsicht M2b): Das Formular
// beginnt dann mit „Abrechnung“ und sagt warum.
export const noRentYearText = (year: number): string =>
  `In ${year} besteht kein Mietverhältnis; hier lassen sich nur Nachzahlungen oder Guthaben aus der Abrechnung erfassen.`

export function newPaymentForm(ledger: { rows: readonly Pick<RentLedgerRow, 'tenancyId'>[] } | null, date: string): PaymentForm {
  const rows = ledger?.rows ?? []
  if (rows.length === 0) return { ...emptyPaymentForm('', date), kind: 'settlement' }
  // Vorgewählt nur, wenn eindeutig (Bedienwege #991): Bei mehreren Mietern landete ein übersehener Betrag beim ersten.
  return emptyPaymentForm(rows.length === 1 ? rows[0]?.tenancyId ?? '' : '', date)
}

// Eine Miete für ein Mietverhältnis ohne Zeile im Mietkonto des Jahres (Durchsicht M2b): Das geht,
// etwa wenn nach Wahl eines ausgezogenen Mieters unter „Abrechnung“ zurück auf „Miete“ gestellt wurde
// oder die Dezembermiete nach dem Auszug im Januar einging. Im Mietkonto erschiene sie nicht, in der
// Steuer schon. Gespeichert wird deshalb erst nach Rückfrage.
// Eine Rückzahlung (Minus) an einen früheren Mieter mit Guthaben (#1288) ist der vorgesehene Weg und fragt nicht.
export function rentWithoutRow(form: Pick<PaymentForm, 'kind' | 'tenancyId'> & Partial<Pick<PaymentForm, 'amount'>>, ledger: { rows: readonly Pick<RentLedgerRow, 'tenancyId'>[]; creditOnly?: readonly Pick<RentLedgerCredit, 'tenancyId'>[] } | null): boolean {
  if ((parseEuro(form.amount ?? '') ?? 0) < 0 && (ledger?.creditOnly ?? []).some((c) => c.tenancyId === form.tenancyId)) return false
  return form.kind === 'rent' && form.tenancyId !== '' && !(ledger?.rows ?? []).some((r) => r.tenancyId === form.tenancyId)
}

export const rentWithoutRowQuestion = (year: number, tenantName: string): string =>
  `Das Mietverhältnis von ${tenantName} besteht in ${year} nicht. Als Miete erscheint die Zahlung im Mietkonto ${year} nicht, ` +
  'in der Steuerübersicht zählt sie als Zufluss. Ist es eine Nachzahlung oder ein Guthaben aus der Abrechnung, wählen Sie als Art „Abrechnung“.'

// Die Rückfrage dazu. Hat der frühere Mieter ein Guthaben (#1288), fehlt am ehesten das Minus.
export function rentWithoutRowConfirm(form: Pick<PaymentForm, 'tenancyId' | 'amount'>, ledger: Parameters<typeof rentWithoutRow>[1], year: number, tenantName: string): { title: string; message: string; confirmLabel: string } {
  const cents = parseEuro(form.amount) ?? 0
  return cents > 0 && (ledger?.creditOnly ?? []).some((c) => c.tenancyId === form.tenancyId)
    ? {
        title: 'Rückzahlung? Dann mit Minus.',
        message: `Ohne Minus sind ${fmtEuro(cents)} eine weitere Zahlung von ${tenantName}, und das Guthaben wächst. Haben Sie das Geld zurückgezahlt, brechen Sie ab und geben „-${centsText(cents)}“ ein.`,
        confirmLabel: 'Trotzdem als Eingang speichern',
      }
    : { title: 'Miete ohne Mietverhältnis im Jahr?', message: rentWithoutRowQuestion(year, tenantName), confirmLabel: 'Trotzdem als Miete speichern' }
}

// Gibt es im Jahr Zahlungen aus der Abrechnung (Durchsicht N1)? Gefragt wird nach den Zahlungen und
// nicht nach der Summe: +150 € und −150 € heben sich auf und sind trotzdem gebucht.
export function hasSettlementPayments(payments: readonly Pick<Payment, 'kind' | 'tenancyId' | 'date'>[], year: number, tenancyId?: string): boolean {
  return payments.some((p) => p.kind === 'settlement' && p.date.startsWith(`${year}-`) && (tenancyId === undefined || p.tenancyId === tenancyId))
}

// Die Rückfrage vor dem Umstellen der Art einer erfassten Zahlung (Durchsicht der Umstellung auf
// main). Die Auswahl in der Liste speichert nicht von selbst: Mit den Pfeiltasten wechselt ein
// Auswahlfeld seinen Wert schon beim Durchgehen der Tabelle, und jede Umstellung verschiebt den
// Betrag zwischen der Miete der Monate und „gesondert“. Der Satz sagt, was sich ändert.
export function kindChangeQuestion(p: Pick<Payment, 'date' | 'amountCents'>, kind: PaymentKind, dateText: string): { title: string; message: string } {
  const what = `Die Zahlung vom ${dateText} über ${fmtEuro(p.amountCents)}`
  return kind === 'settlement'
    ? {
        title: 'Als Abrechnung führen?',
        message: `${what} gilt dann als Nachzahlung oder Guthaben aus der Abrechnung. Das Mietkonto verteilt sie dann nicht mehr auf die Monate, sondern führt sie gesondert.`,
      }
    : {
        title: 'Als Miete führen?',
        message: `${what} gilt dann als Miete. Das Mietkonto verteilt sie dann nach § 366 BGB auf die offenen Monate: den Monat laut Verwendungszweck, sonst zuerst die Vorauszahlungen, dann die Miete, jeweils die ältesten zuerst.`,
      }
}

export function emptyPaymentForm(tenancyId: string, date: string): PaymentForm {
  return { tenancyId, date, amount: '', note: '', kind: 'rent', designatedMonth: '' }
}

// Welche Mietverhältnisse das Formular anbietet. Miete: die Zeilen des Mietkontos, also die
// Mietverhältnisse mit Tagen im Jahr. Abrechnung: dazu jedes übrige des Objekts, denn Nachzahlung
// und Guthaben kommen oft erst nach dem Auszug, im Jahr danach. Ein schon gewähltes bleibt in der
// Liste, damit das Sichtbare dem Gewählten entspricht.
export function paymentTenancyOptions(
  kind: PaymentKind,
  ledger: { rows: readonly Pick<RentLedgerRow, 'tenancyId' | 'tenantName' | 'unitName'>[] } | null,
  tenancies: readonly Pick<Tenancy, 'id' | 'tenantName' | 'unitId'>[],
  unitName: (unitId: string) => string,
  selected: string,
): { value: string; label: string }[] {
  const rows = (ledger?.rows ?? []).map((r) => ({ value: r.tenancyId, label: `${r.tenantName} · ${r.unitName}` }))
  const inRows = new Set(rows.map((r) => r.value))
  const others = tenancies
    // Nachzahlung, Guthaben und sonstige Forderungen (#1035) kommen oft erst nach dem Auszug.
    .filter((t) => !inRows.has(t.id) && (kind !== 'rent' || t.id === selected))
    .map((t) => ({ value: t.id, label: `${t.tenantName} · ${unitName(t.unitId)}` }))
  return [...rows, ...others]
}

// „Rückzahlung erfassen“ (#1288): zu viel gezahlte Miete eines früheren Mieters, vorbelegt mit dem ganzen Betrag und heute
export const rentRefundForm = (c: Pick<RentLedgerCredit, 'tenancyId' | 'creditCents'>, today: string): PaymentForm =>
  ({ ...emptyPaymentForm(c.tenancyId, today), amount: centsText(-c.creditCents), note: 'Rückzahlung zu viel gezahlter Miete' })
export const RENT_REFUND_NOTICE =
  'Eine Rückzahlung steht mit Minus da. War es nur ein Teil, ändern Sie den Betrag; der Rest bleibt als Guthaben stehen. ' +
  'Haben Sie das Guthaben mit einer Nachzahlung verrechnet, erfassen Sie diese zusätzlich mit demselben Betrag ohne Minus als „Nachzahlung oder Guthaben aus der Abrechnung“. ' +
  'Haben Sie es zusammen mit der Kaution ausgezahlt, gehört hierher nur der Teil für die Miete.'

export type PaymentBody = Pick<Payment, 'tenancyId' | 'date' | 'amountCents' | 'kind'> & { note?: string; designatedMonth?: string; designatedSettlement?: string; designatedClaim?: string }

// Der Rumpf für POST /api/payments, oder die Angaben, die fehlen, je mit Feld (#346, Schritt 3). Vorher
// stand dort ein Sammelsatz „Bitte Mietverhältnis, Datum und einen Betrag angeben.“, der nicht sagte, welches
// Feld gemeint ist (UI-Durchsicht M5).
export type PaymentField = 'tenancyId' | 'date' | 'amount' | 'designatedMonth' | 'designatedClaim'
export function paymentBody(form: PaymentForm): Checked<PaymentBody, PaymentField> {
  const cents = parseEuro(form.amount)
  const problems: Problem<PaymentField>[] = []
  if (!form.tenancyId) problems.push({ field: 'tenancyId', short: 'Mietverhältnis fehlt', text: 'Mietverhältnis: Wählen Sie, von wem die Zahlung kommt.' })
  if (!/^\d{4}-\d{2}-\d{2}$/.test(form.date)) problems.push({ field: 'date', short: 'Datum fehlt', text: 'Datum: Geben Sie den Tag ein, an dem das Geld eingegangen ist.' })
  if (!form.amount.trim()) problems.push({ field: 'amount', short: 'Betrag fehlt', text: 'Betrag: Geben Sie den eingegangenen Betrag ein, etwa 1.000,00.' })
  else if (cents === null) problems.push({ field: 'amount', short: 'Kein Betrag', text: 'Betrag: Geben Sie den Betrag als Zahl ein, etwa 1.000,00.' })
  else if (cents === 0) problems.push({ field: 'amount', short: 'Betrag ist 0', text: 'Betrag: Eine Zahlung über 0,00 € gibt es nicht; geben Sie den eingegangenen Betrag ein.' })
  // Den Monat laut Verwendungszweck gibt es nur an einer Miete (#281); bei „Abrechnung“ ist das Feld ausgeblendet, und
  // ein stehengebliebener Wert geht nicht mit (der Server lehnte ihn ab).
  const month = form.kind === 'rent' ? parseMonthText(form.designatedMonth) : { kind: 'empty' as const }
  if (month.kind === 'invalid') problems.push({ field: 'designatedMonth', short: month.short, text: `Für Monat: ${month.text}` })
  if (form.kind === 'tenantClaim' && (form.designatedClaim ?? '') === '') problems.push({ field: 'designatedClaim', short: 'Forderung fehlt', text: 'Für Forderung: Wählen Sie, auf welche Forderung der Mieter gezahlt hat.' })
  if (problems.length > 0 || cents === null) return { problems }
  return {
    body: {
      tenancyId: form.tenancyId, date: form.date, amountCents: cents, kind: form.kind, note: form.note.trim() || undefined,
      ...(month.kind === 'month' ? { designatedMonth: month.key } : {}),
      // Nur an einer Zahlung der Art „Abrechnung“; bei „Miete“ geht eine stehengebliebene Wahl nicht mit.
      ...(form.kind === 'settlement' && (form.designatedSettlement ?? '') !== '' ? { designatedSettlement: form.designatedSettlement } : {}),
      // Nur an einer Zahlung der Art „Forderung“ (#1035).
      ...(form.kind === 'tenantClaim' && (form.designatedClaim ?? '') !== '' ? { designatedClaim: form.designatedClaim } : {}),
    },
  }
}

// Die Bestätigung nach dem Anlegen (nur POST), mit dem Verb des Knopfs.
// Liegt sie in einem anderen Jahr als dem gezeigten, sagt die Meldung, wo sie steht (wie `editSavedText`): Sonst
// verschwand sie ohne Hinweis und wurde doppelt erfasst (Bedienwege #991).
export function savedText(body: Pick<PaymentBody, 'amountCents' | 'kind'> & { date?: string }, shownYear?: number): string {
  const text = body.kind === 'tenantClaim'
    ? body.amountCents < 0 ? `Erstattung auf die Forderung über ${fmtEuro(-body.amountCents)} angelegt.` : `Zahlung auf die Forderung über ${fmtEuro(body.amountCents)} angelegt.`
    : body.kind === 'settlement'
    ? body.amountCents < 0
      ? `Guthaben aus der Abrechnung über ${fmtEuro(-body.amountCents)} angelegt.`
      : `Nachzahlung aus der Abrechnung über ${fmtEuro(body.amountCents)} angelegt.`
    : body.amountCents < 0 ? `Rückzahlung über ${fmtEuro(-body.amountCents)} angelegt.` : `Zahlung über ${fmtEuro(body.amountCents)} angelegt.`
  const year = body.date?.slice(0, 4)
  return shownYear !== undefined && year !== undefined && year !== String(shownYear)
    ? `${text} Sie steht im Jahr ${year} und erscheint unter ${shownYear} nicht.`
    : text
}

// Art und Monat laut Verwendungszweck einer erfassten Zahlung als Entwurf (#281, #309): Gesendet wird nur, was sich
// geändert hat (PUT ergänzt nach Anwesenheit eines Schlüssels); leer entfernt den Monat. Eine Zahlung aus der
// Abrechnung gilt dem Saldo, nicht einem Monat: Wer auf „Abrechnung“ umstellt, entfernt einen eingetragenen Monat mit.
// `settlement` (#763): die gewählte Abrechnung im Fenster; fehlt es (Entwurf der Zeile), bleibt die gespeicherte, außer die
// Art wechselt auf Miete, dann geht sie weg (eine Miete gilt Monaten).
// `claim` (#1035): die gewählte Forderung; bei der Art „Forderung“ Pflicht, sonst geht eine gespeicherte weg.
export type PaymentDraft = { kind: PaymentKind; month: string; settlement?: string; claim?: string }
export type PaymentChange = { kind?: PaymentKind; designatedMonth?: string | null; designatedSettlement?: string | null; designatedClaim?: string | null }

export function paymentChangeBody(p: Pick<Payment, 'kind' | 'designatedMonth' | 'designatedSettlement' | 'designatedClaim'>, draft: PaymentDraft): { body: PaymentChange } | { problem: string } {
  const saved = p.designatedMonth ?? null
  const savedSettlement = p.designatedSettlement ?? null
  const savedClaim = p.designatedClaim ?? null
  const body: PaymentChange = {}
  if (draft.kind !== p.kind) body.kind = draft.kind
  if (draft.kind === 'tenantClaim') {
    if (saved !== null) body.designatedMonth = null
    if (savedSettlement !== null) body.designatedSettlement = null
    const next = draft.claim !== undefined ? draft.claim : savedClaim ?? ''
    if (next === '') return { problem: 'Für Forderung: Wählen Sie, auf welche Forderung der Mieter gezahlt hat.' }
    if (next !== savedClaim) body.designatedClaim = next
    return { body }
  }
  if (savedClaim !== null) body.designatedClaim = null
  if (draft.kind === 'settlement') {
    if (saved !== null) body.designatedMonth = null
    if (draft.settlement !== undefined) {
      const next = draft.settlement === '' ? null : draft.settlement
      if (next !== savedSettlement) body.designatedSettlement = next
    }
    return { body }
  }
  if (savedSettlement !== null) body.designatedSettlement = null
  const month = parseMonthText(draft.month)
  if (month.kind === 'invalid') return { problem: `Für Monat: ${month.text}` }
  const next = month.kind === 'month' ? month.key : null
  if (next !== saved) body.designatedMonth = next
  return { body }
}

// Die Hilfe am Feld (Entwurf E3).
export const DESIGNATED_MONTH_HINT =
  'Nennt der Mieter in der Überweisung einen Monat, tragen Sie ihn hier ein. Sonst verteilt Mietfuchs die Zahlung nach § 366 BGB: ' +
  'zuerst offene Vorauszahlungen, dann die Miete, jeweils die ältesten zuerst. ' +
  'Ging eine Miete zurück oder erstatten Sie zu viel Gezahltes (Betrag mit Minus), tragen Sie den Monat ein, für den die Zahlung kam: Mietfuchs rechnet dann, als wäre sie um diesen Betrag nie gekommen. ' +
  'Ohne Monat sind die zuletzt bezahlten Monate wieder offen.'

// ---------- Berichtigen (#764): Datum, Betrag und Notiz einer erfassten Zahlung ----------

// Art und Monat laut Verwendungszweck bleiben ein Entwurf in der Zeile (PaymentDraft); das Fenster „Zahlung bearbeiten“
// ändert Datum, Betrag und Notiz. Das Mietverhältnis einer Zahlung ändert sich nicht: Eine falsch zugeordnete
// Zahlung wird gelöscht und neu angelegt.
export const PAYMENT_TENANCY_FIXED_HINT =
  'Das Mietverhältnis einer Zahlung lässt sich nicht ändern. Ist die Zahlung falsch zugeordnet, löschen Sie sie und legen Sie sie neu an.'

export const PAYMENT_BANK_LOCK_HINT =
  'Diese Zahlung ist einem Kontoumsatz zugeordnet; Datum und Betrag gelten so, wie die Bank sie meldet. ' +
  'Um sie zu ändern, lösen Sie im Mietkonto im Reiter „Kontoauszug“ die Zuordnung mit „Lösen …“ (Antwort „Lösen und Zahlung löschen“) ' +
  'und buchen den Umsatz danach neu, bei Bedarf aufgeteilt.'

export const paymentEditNotes = (p: { fromBank?: true }): string[] =>
  p.fromBank ? [PAYMENT_TENANCY_FIXED_HINT, PAYMENT_BANK_LOCK_HINT] : [PAYMENT_TENANCY_FIXED_HINT]

export const centsText = (cents: number): string => (cents / 100).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

export function paymentToForm(p: Pick<Payment, 'tenancyId' | 'date' | 'amountCents' | 'note' | 'kind' | 'designatedMonth' | 'designatedSettlement' | 'designatedClaim'>): PaymentForm {
  return { tenancyId: p.tenancyId, date: p.date, amount: centsText(p.amountCents), note: p.note ?? '', kind: p.kind, designatedMonth: p.designatedMonth ?? '', designatedSettlement: p.designatedSettlement ?? '', designatedClaim: p.designatedClaim ?? '' }
}

// Was beim Öffnen des Fensters in der Zahlung stand, beim Namen genannt, wenn ein anderes Fenster sie inzwischen geändert hat.
export const PAYMENT_STALE_FIELDS: StaleFields = {
  date: 'Datum',
  amountCents: { label: 'Betrag', now: (v) => (typeof v === 'number' ? fmtEuro(v) : null) },
  note: 'Notiz',
  kind: 'Art',
  designatedMonth: 'Monat laut Verwendungszweck',
  designatedSettlement: 'Für Abrechnung',
  designatedClaim: 'Für Forderung',
}

export type PaymentUpdate = { date?: string; amountCents?: number; note?: string | null; kind?: PaymentKind; designatedMonth?: string | null; designatedSettlement?: string | null; designatedClaim?: string | null }

// Der Rumpf für PUT /api/payments/:id: nur, was sich geändert hat, mit derselben Prüfung wie beim Anlegen. Ist die Zahlung
// einem Kontoumsatz zugeordnet (`lockedAmountDate`), bleiben Datum und Betrag, wie sie sind (der Server lehnt sonst ab).
// Art und Monat laut Verwendungszweck sind Teil des Fensters (`paymentChangeBody`).
export function paymentUpdateBody(
  p: Pick<Payment, 'date' | 'amountCents' | 'note' | 'kind' | 'designatedMonth' | 'designatedSettlement' | 'designatedClaim'>,
  form: PaymentForm,
  opts: { lockedAmountDate: boolean },
): Checked<PaymentUpdate, PaymentField> {
  const checked = paymentBody(form)
  if ('problems' in checked) {
    const problems = checked.problems.filter((x) => !(opts.lockedAmountDate && (x.field === 'date' || x.field === 'amount')))
    if (problems.length > 0) return { problems }
  }
  const body: PaymentUpdate = {}
  if (!opts.lockedAmountDate && 'body' in checked) {
    if (checked.body.date !== p.date) body.date = checked.body.date
    if (checked.body.amountCents !== p.amountCents) body.amountCents = checked.body.amountCents
  }
  const note = form.note.trim()
  if (note !== (p.note ?? '')) body.note = note === '' ? null : note
  const change = paymentChangeBody(p, { kind: form.kind, month: form.designatedMonth, ...(form.designatedSettlement !== undefined ? { settlement: form.designatedSettlement } : {}), ...(form.designatedClaim !== undefined ? { claim: form.designatedClaim } : {}) })
  if ('body' in change) Object.assign(body, change.body)
  return { body }
}

// Eine Miete, die nach der Änderung in einem Jahr ohne Tage des Mietverhältnisses liegt (wie `rentWithoutRow` beim
// Anlegen): Im Mietkonto dieses Jahres erschiene sie nicht, in der Steuerübersicht zählt sie als Zufluss.
export function rentOutsideYear(p: Pick<Payment, 'kind' | 'date'>, t: Pick<Tenancy, 'start' | 'end'>): boolean {
  if (p.kind !== 'rent' || !/^\d{4}-/.test(p.date)) return false
  const year = p.date.slice(0, 4)
  return t.start.slice(0, 4) > year || (t.end !== null && t.end.slice(0, 4) < year)
}

// Die Meldung nach dem Speichern: Rutscht die Zahlung in ein anderes Jahr, steht sie nicht mehr in der gezeigten Liste.
export function editSavedText(body: { date?: string }, shownYear: number): string {
  const year = body.date?.slice(0, 4)
  return year !== undefined && year !== String(shownYear)
    ? `Zahlung gespeichert. Sie steht jetzt im Jahr ${year} und erscheint unter ${shownYear} nicht mehr.`
    : 'Zahlung gespeichert.'
}

// ---------- Für Abrechnung (#763, § 366 Abs. 1 BGB) ----------

// Die Auswahl „Für Abrechnung“ einer Zahlung der Art „Abrechnung“: leer (die älteste zuerst) und die abgeschlossenen
// Abrechnungen dieses Mietverhältnisses mit ihrem offenen Rest; eine gespeicherte Wahl, die es nicht mehr gibt (wieder
// geöffnet), steht trotzdem darin, damit der angezeigte Wert dem gespeicherten entspricht.
export const NO_SETTLEMENT_DESIGNATION = 'nach der gesetzlichen Reihenfolge (die älteste zuerst)'
// Die Auswahl „Für Forderung“ (#1035, #900): die sonstigen Forderungen dieses Mietverhältnisses mit offenem Rest, dazu die
// schon gewählte (auch beglichen). Eine gewählte, die es nicht mehr gibt, steht mit Satz da, damit das Sichtbare dem
// Gespeicherten entspricht. Ohne Leereintrag als Wert: „Bitte wählen“ ist leer und gilt als fehlend.
export const NO_CLAIM_CHOSEN = 'Bitte wählen'

// Ein anderes Mietverhältnis im Formular: Die gewählte Forderung gehört zum bisherigen und fällt weg (Durchsicht S2 zu
// #1035), sonst stünde sie als „gibt es so nicht mehr“ da und das Speichern scheiterte.
export function withPaymentTenancy<F extends { tenancyId: string; designatedClaim?: string }>(form: F, tenancyId: string): F {
  return tenancyId === form.tenancyId ? form : { ...form, tenancyId, ...(form.designatedClaim !== undefined ? { designatedClaim: '' } : {}) }
}
// `direction` (Kontoauszug, Integrationsdurchsicht 0.27.0, K4 und S1): Ein Eingang zahlt nur auf eine offene Forderung, ein
// Ausgang erstattet nur eine zu viel gezahlte. Ohne Angabe (Zahlungsfenster, Vorzeichen frei) beide.
export function claimDesignationOptions(
  claims: readonly (Pick<TenantClaimView, 'tenancyId' | 'designation' | 'label' | 'openCents'> & Partial<Pick<TenantClaimView, 'kind' | 'payable'>>)[],
  tenancyId: string,
  selected: string,
  direction?: 'in' | 'out',
): { value: string; label: string }[] {
  const fits = (openCents: number): boolean => (direction === 'in' ? openCents > 0 : direction === 'out' ? openCents < 0 : openCents !== 0)
  // Auf einen Mietrückstand aus einem anderen Programm nur mit der Angabe am Objekt (#900, #1119; der Server lehnt sonst ab).
  const own = claims.filter((c) => c.tenancyId === tenancyId && (c.designation === selected || (fits(c.openCents) && takesPayment(c))))
    .map((c) => ({ value: c.designation, label: `${c.label} (${c.openCents > 0 ? `offen ${fmtEuro(c.openCents)}` : c.openCents < 0 ? `zu viel gezahlt, zu erstatten ${fmtEuro(-c.openCents)}` : 'beglichen'})` }))
  const missing = selected !== '' && !own.some((o) => o.value === selected) ? [{ value: selected, label: 'eine Forderung, die es so nicht mehr gibt' }] : []
  return [{ value: '', label: NO_CLAIM_CHOSEN }, ...own, ...missing]
}

export function settlementDesignationOptions(
  claims: readonly (Pick<SettlementClaim, 'tenancyId' | 'designation' | 'label' | 'openCents' | 'dueCents'> & Partial<Pick<SettlementClaim, 'designatedPayment'>>)[],
  tenancyId: string,
  selected: string,
): { value: string; label: string }[] {
  // Ein Posten ohne eigenes Ergebnis (nur nachgezahlte Vorauszahlungen, #790) lässt sich nicht bestimmen (der Server lehnt ab).
  // Zeigt eine Zahlung schon auf ihn (Ergebnis 0 nach dem Wiederöffnen, Durchsicht B4), steht er mit seinem Namen da und
  // lässt sich auch für eine weitere wählen (zweite Durchsicht, 1: die Rückzahlung); sonst zeigte das Feld „nicht mehr
  // abgeschlossen“.
  // Der Rest kann gegen das Ergebnis stehen (zugeordnete Zahlung, Durchsicht B1): dann zurückzufordern bzw. zu erstatten.
  const state = (c: (typeof claims)[number]): string => {
    if (c.openCents === 0) return c.dueCents < 0 ? 'erstattet' : 'beglichen'
    const against = c.dueCents === 0 || Math.sign(c.openCents) !== Math.sign(c.dueCents)
    return `${!against ? 'offen' : c.openCents > 0 ? 'zurückzufordern' : 'zu erstatten'} ${fmtEuro(Math.abs(c.openCents))}`
  }
  const own = claims.filter((c) => c.tenancyId === tenancyId && (c.dueCents !== 0 || c.designatedPayment === true || (selected !== '' && c.designation === selected))).map((c) => ({
    value: c.designation,
    label: `${c.label} (${state(c)})`,
  }))
  const missing = selected !== '' && !own.some((o) => o.value === selected) ? [{ value: selected, label: 'eine Abrechnung, die nicht mehr abgeschlossen ist' }] : []
  return [{ value: '', label: NO_SETTLEMENT_DESIGNATION }, ...own, ...missing]
}
// Durchsicht des Zweigs, B2: Eine zugeordnete Zahlung zählt ganz bei ihrem Posten (server/src/settlementClaims.ts, Regel 2).
// Geht sie gegen das, was dort ohne sie offen ist (eine Zahlung des Mieters bei einem Guthaben, eine Auszahlung bei einer
// Nachzahlung oder bei ausgeglichenem Posten) oder darüber hinaus, fragt das Mietkonto vorher. Die Rückzahlung eines zu viel ausgezahlten
// Guthabens geht in Richtung des Rests und fragt nicht. Gerechnet wird nichts anders; `null` heißt keine Frage.
export function designationDirectionQuestion(
  claim: Pick<SettlementClaim, 'label' | 'tenantName' | 'openCents' | 'payments'> | undefined,
  payment: { id?: string; amountCents: number },
): { title: string; message: string; confirmLabel: string } | null {
  if (!claim || payment.amountCents === 0) return null
  const ownPart = payment.id === undefined ? 0 : claim.payments.filter((p) => p.paymentId === payment.id).reduce((a, p) => a + p.cents, 0)
  const before = claim.openCents + ownPart
  // Fragt auch, wenn die Zahlung in derselben Richtung über den Rest hinausgeht (zweite Durchsicht, 8): Der Überschuss ist
  // danach zu erstatten bzw. zurückzufordern. Genau der Rest oder weniger fragt nicht.
  if (payment.amountCents > 0 ? payment.amountCents <= before : payment.amountCents >= before) return null
  const name = claim.tenantName
  const rest = (cents: number, now: boolean): string => cents === 0 ? 'ist sie ausgeglichen'
    : cents > 0 ? `schuldet ${name} Ihnen${now ? ' noch' : ''} ${fmtEuro(cents)}` : `schulden Sie ${name}${now ? ' noch' : ''} ${fmtEuro(-cents)}`
  const what = payment.amountCents > 0 ? `Die Zahlung von ${name} über ${fmtEuro(payment.amountCents)}` : `Die Auszahlung an ${name} über ${fmtEuro(-payment.amountCents)}`
  return {
    title: 'Zahlung dieser Abrechnung zuordnen?',
    message: `Für die ${claim.label} ${rest(before, true)}. ${what} zählt dort ganz; danach ${rest(before - payment.amountCents, false)}. ` +
      'Gehört sie zu einer anderen Abrechnung oder ist sie eine Miete, wählen Sie bei „Für Abrechnung“ eine andere oder keine. ' +
      // Zweite Durchsicht, 2: der Fall nach dem Wiederöffnen (eine Auszahlung des alten Guthabens, jetzt eine Nachzahlung).
      'Wurde die Abrechnung nach dieser Zahlung wieder geöffnet und neu abgeschlossen, ist die Zuordnung richtig.',
    confirmLabel: 'Trotzdem zuordnen',
  }
}
export const SETTLEMENT_DESIGNATION_HINT =
  'Nennt der Mieter in der Überweisung die Abrechnung, wählen Sie sie hier. Sonst gleicht die Zahlung die älteste offene Abrechnung aus.'
// Die Zeile einer Zahlung, deren Abrechnung nicht mehr abgeschlossen ist: Sie zählt nach der gesetzlichen Reihenfolge.
export const STALE_DESIGNATION_TEXT =
  'Die Abrechnung, für die diese Zahlung bestimmt ist, ist nicht mehr abgeschlossen; bis zum erneuten Abschluss zählt die Zahlung für die älteste offene Abrechnung.'

// #1013: Vermerk an einer gebundenen Buchung der Aufrechnung im Anschreiben (`fromOffset`); geändert wird sie nur über das
// Versanddatum der Abrechnung.
export const OFFSET_PAYMENT_NOTE = 'aus der Aufrechnung im Anschreiben zur Abrechnung; sie entsteht und entfällt mit dem Versanddatum der Abrechnung'

// #1013, Durchsicht S2: Aufrechnungen, die ihren Monat nicht getilgt haben, weil er beim Versand schon bezahlt war
// (`RentLedgerRow.offsetMissed`). Den Betrag rechnet die Tilgung gegen ältere offene Grundmiete an, sonst ist er Überzahlung.
export function offsetMissedText(missed: readonly { month: string; cents: number }[]): string | null {
  if (missed.length === 0) return null
  const tail = ' Mietfuchs rechnet den Betrag gegen ältere offene Grundmiete an, sonst steht er als Überzahlung im Mietkonto.'
  const [only] = missed
  if (missed.length === 1 && only) return `Die Aufrechnung für ${monthLabel(only.month)} ging ins Leere, der Monat war beim Versand schon bezahlt (${fmtEuro(only.cents)}).${tail}`
  const parts = missed.map((m) => `${monthLabel(m.month)} (${fmtEuro(m.cents)})`)
  return `Die Aufrechnung für ${parts.slice(0, -1).join(', ')} und ${parts.at(-1)} ging ins Leere, die Monate waren beim Versand schon bezahlt.${tail}`
}
