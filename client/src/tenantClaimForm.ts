// Formular „Forderung anlegen“ im Mietkonto (#900): Schaden, verlorener Schlüssel, Mietrückstand aus einem anderen
// Programm, Sonstiges. Entscheidungen ohne DOM (tenantClaimForm.test.ts); die Seite rendert nur. Die Prüfungen des Servers
// stehen in server/src/db/tenantClaims.ts.
import { monthSpanText } from '../../shared/heatingPeriod.ts'
import { claimNumberOf, claimNumberProblem } from '../../shared/claimNumber.ts'
import { dayInput, fmtEuro, parseEuro } from './api'
import type { Checked, Problem } from './formProblems'
import type { StoredClaimKind, TenantClaimView } from './types'

export type TenantClaimForm = {
  tenancyId: string
  kind: StoredClaimKind | ''
  date: string
  amount: string
  reason: string
  damageId: string
  taxable: boolean
  note: string
  // #1250, freiwillig
  number: string
}
export type TenantClaimField = 'tenancyId' | 'kind' | 'date' | 'amount' | 'reason' | 'note' | 'number'
export type TenantClaimBody = { tenancyId: string; kind: StoredClaimKind; date: string; amountCents: number; reason: string; damageId: string | null; taxable: boolean; note: string | null; number?: string | null; previousNumber?: string | null }

export const STORED_CLAIM_KIND_LABELS: Record<StoredClaimKind, string> = {
  damage: 'Schaden',
  key: 'Schlüssel',
  other: 'Sonstiges',
  arrears: 'Mietrückstand aus einem anderen Programm',
}

// Wie „Forderung“ bei Raten, Zahlung und Kontoauszug heißt, wenn es einen Mietrückstand aus einem anderen Programm gibt, der
// Zahlungen annimmt (#1119, Durchsicht S6): Sonst sucht man ihn unter „Mietrückstand“ oder „Miete“.
export const CLAIM_WITH_ARREARS_LABEL = 'Sonstige Forderung (auch Mietrückstand aus einem anderen Programm)'

// Die Arten zur Auswahl. Den Mietrückstand aus einem anderen Programm gibt es nur, solange das Objekt kein Mietkonto führt
// (sonst kommt der Rückstand von dort, der Server lehnt ab); eine gespeicherte bleibt wählbar, damit das Sichtbare dem
// Gespeicherten entspricht.
export function claimKindOptions(keepsLedger: boolean, selected: TenantClaimForm['kind']): { value: TenantClaimForm['kind']; label: string }[] {
  const kinds: StoredClaimKind[] = ['damage', 'key', 'other', ...(!keepsLedger || selected === 'arrears' ? (['arrears'] as const) : [])]
  return [{ value: '', label: 'Bitte wählen' }, ...kinds.map((k) => ({ value: k, label: STORED_CLAIM_KIND_LABELS[k] }))]
}

export function emptyClaimForm(tenancyId: string, today: string): TenantClaimForm {
  return { tenancyId, kind: '', date: today, amount: '', reason: '', damageId: '', taxable: true, note: '', number: '' }
}

export function claimFormOf(c: Pick<TenantClaimView, 'tenancyId' | 'kind' | 'date' | 'amountCents' | 'reason' | 'damageId' | 'taxable' | 'note' | 'number'>): TenantClaimForm {
  return {
    tenancyId: c.tenancyId, kind: c.kind === 'smallRepair' ? '' : c.kind, date: dayInput(c.date),
    amount: fmtEuro(c.amountCents).replace(/\s?€$/, ''), reason: c.reason ?? '', damageId: c.damageId ?? '', taxable: c.taxable ?? true, note: c.note ?? '', number: c.number ?? '',
  }
}

// `knownNumber`: beim Bearbeiten die Nummer, mit der das Fenster aufging. Unverändert geht keine mit, sonst löschte ein altes
// Fenster eine inzwischen gedruckte; geändert geht die bekannte mit, und der Server lehnt ab, wenn dort eine andere steht (#1250).
export function claimBody(form: TenantClaimForm, knownNumber?: string): Checked<TenantClaimBody, TenantClaimField> {
  const problems: Problem<TenantClaimField>[] = []
  if (form.tenancyId === '') problems.push({ field: 'tenancyId', text: 'Forderung: Wählen Sie das Mietverhältnis.', short: 'Mietverhältnis fehlt' })
  if (form.kind === '') problems.push({ field: 'kind', text: 'Forderung: Wählen Sie die Art der Forderung.', short: 'Art fehlt' })
  if (!/^\d{4}-\d{2}-\d{2}$/.test(form.date)) problems.push({ field: 'date', text: 'Forderung: Geben Sie den Tag der Forderung ein.', short: 'Datum fehlt' })
  const cents = parseEuro(form.amount)
  if (cents === null || cents <= 0) problems.push({ field: 'amount', text: 'Forderung: Geben Sie einen Betrag größer als 0 ein, etwa 250,00.', short: 'Betrag fehlt' })
  if (form.reason.trim() === '') problems.push({ field: 'reason', text: 'Forderung: Nennen Sie den Grund, etwa „Brandfleck im Parkett, Wohnzimmer“.', short: 'Grund fehlt' })
  const wrongNumber = claimNumberProblem(form.number)
  if (wrongNumber !== null) problems.push({ field: 'number', text: `Forderung: ${wrongNumber}`, short: 'Nummer prüfen' })
  if (problems.length > 0 || form.kind === '' || cents === null) return { problems }
  const number = claimNumberOf(form.number) || null
  return {
    body: {
      tenancyId: form.tenancyId, kind: form.kind, date: form.date, amountCents: cents, reason: form.reason.trim(),
      damageId: form.damageId === '' || form.kind === 'arrears' ? null : form.damageId, taxable: form.kind === 'arrears' ? true : form.taxable, note: form.note.trim() === '' ? null : form.note.trim(),
      ...(knownNumber === undefined ? { number } : number === (knownNumber || null) ? {} : { number, previousNumber: knownNumber || null }),
    },
  }
}

// Hinweise im Fenster, je nach Art.
export const CLAIM_AMOUNT_HINT = 'Den Betrag setzen Sie selbst, etwa nach Rechnung oder Kostenvoranschlag. Einen Abzug „neu für alt“ für ältere Sachen rechnet Mietfuchs nicht.'
// Rn. 20 des Urteils: Ein Schaden entsteht erst, wenn der Vermieter die Anlage austauschen darf und es tatsächlich tut.
export const KEY_AMOUNT_HINT = 'Den Betrag setzen Sie selbst, etwa nach der Rechnung. Den Austausch einer Schließanlage können Sie erst verlangen, wenn sie tatsächlich ausgetauscht ist, nicht schon nach einem Kostenvoranschlag (BGH, Urteil vom 05.03.2014, VIII ZR 205/13).'
export const CLAIM_TAX_HINT = 'Ersetzt der Mieter Kosten, die Sie als Werbungskosten absetzen (Reparatur, neues Schloss), ist seine Zahlung eine Einnahme. Ersetzt er einen Wertverlust, den Sie nicht beseitigen lassen, ist sie es in der Regel nicht, außer der Schaden hat zu einer Absetzung für außergewöhnliche Abnutzung (AfaA) geführt. Behalten Sie dafür die Kaution ein, zählt die Verrechnung immer. Im Zweifel fragen Sie Ihre Steuerberatung.'
export const ARREARS_HINT = 'Nur, wenn Sie die Miete nicht in Mietfuchs führen: Tragen Sie den Rückstand mit dem Stand des Tages ein und ändern Sie ihn, wenn sich etwas tut. Zahlungen darauf erfassen Sie in dem anderen Programm; hier geht das erst mit der Angabe „Die Mieten ziehe ich in einem anderen Programm ein“ am Objekt.'
// Mit der Angabe am Objekt (#1119) nimmt die Forderung Zahlungen an. Jede steht nur einmal: sonst zählte sie in der Steuer doppelt.
export const ARREARS_PAYABLE_HINT = 'Tragen Sie den Rückstand aus dem anderen Programm mit dem Stand des Tages ein. Sie können ihn hier in Raten vereinbaren, Zahlungen darauf erfassen und ihn mit der Kaution verrechnen. Zahlt der Mieter stattdessen dort, mindern Sie hier den Betrag; mit Ratenvereinbarung löschen Sie diese zuerst. Erfassen Sie jede Zahlung nur an einer Stelle, sonst zählt sie in der Steuer doppelt.'
// Nur ohne die Angabe am Objekt (#1119): Mit ihr löst eine hier erfasste Miete die Forderung nicht ab.
export const ARREARS_ENDS_HINT = 'Sobald Sie hier Mieten erfassen, kommt der Rückstand aus dem Mietkonto, und diese Forderung zählt nicht mehr.'
export const SUPERSEDED_TEXT = 'Zählt nicht mit: Den Rückstand dieser Zeit nennt das Mietkonto. Löschen Sie diese Forderung, wenn Sie sie nicht mehr brauchen.'

// `from` (#1119): Bis zum Monat davor führt das Mietkonto die Mieten; ein Rückstand aus diesen Monaten steht schon darin.
export const arrearsFromHint = (from: string): string => `Tragen Sie hier nur ein, was das Mietkonto nicht führt: Rückstände ab ${monthSpanText([from])} oder von vor dem Beginn des Mietkontos. Was dazwischen offen ist, steht dort schon und zählte sonst doppelt.`

// `elsewhere`: Am Objekt steht der Mieteinzug in einem anderen Programm.
export function claimFormHints(form: Pick<TenantClaimForm, 'kind'>, from?: string, elsewhere = from !== undefined): string[] {
  if (form.kind === 'arrears') return [elsewhere ? ARREARS_PAYABLE_HINT : `${ARREARS_HINT} ${ARREARS_ENDS_HINT}`, ...(from === undefined ? [] : [arrearsFromHint(from)])]
  if (form.kind === '') return []
  return [form.kind === 'key' ? KEY_AMOUNT_HINT : CLAIM_AMOUNT_HINT]
}

export const claimSavedText = (body: Pick<TenantClaimBody, 'kind' | 'amountCents'>, isNew: boolean): string =>
  `Forderung (${STORED_CLAIM_KIND_LABELS[body.kind]}) über ${fmtEuro(body.amountCents)} ${isNew ? 'angelegt' : 'gespeichert'}.`
