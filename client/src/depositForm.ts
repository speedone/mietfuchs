// Das Formular „Kautionsbuchung“ im Seitenfenster der Kaution (#228), ohne DOM, damit es prüfbar bleibt
// (depositForm.test.ts). Das Fenster rendert nur. Der Stand selbst kommt aus shared/deposit.ts.
import { depositDelta, type DepositState } from '../../shared/deposit.ts'
import { fmtEuro, parseEuro } from './api'
import { demandCents } from './claimLetter'
import type { Checked, Problem } from './formProblems'
import { DEPOSIT_STATUS_LABELS, type DepositEntry, type DepositEntryKind, type DepositPurpose, type DepositStatus, type Tenancy, type TenantClaimView } from './types'

// `claim` (#900): bei Schaden und Sonstigem wahlweise die Forderung (`designatedClaim`), leer heißt keine.
export type DepositFormState = { date: string; kind: DepositEntryKind; purpose: DepositPurpose | ''; amount: string; note: string; claim: string }
export type DepositField = 'date' | 'amount' | 'purpose'

export const DEPOSIT_KIND_LABELS: Record<DepositEntryKind, string> = {
  received: 'Eingang',
  interest: 'Ertrag (Zinsen)',
  applied: 'Verrechnung',
  refunded: 'Rückzahlung an den Mieter',
  handedOver: 'Übergabe an den Erwerber',
}
// Jeder Wert, den das Formular halten kann, steht in der Liste (client/CLAUDE.md, Selects). Die Übergabe an den Erwerber (#1169)
// nur, wo sie gebucht werden kann (`handOverProblem`, shared/archive.ts), oder wenn das Formular sie schon trägt.
export const depositKindOptions = (mayHandOver: boolean, current: DepositEntryKind): { value: DepositEntryKind; label: string }[] =>
  (['received', 'interest', 'applied', 'refunded', 'handedOver'] as const)
    .filter((value) => value !== 'handedOver' || mayHandOver || current === 'handedOver')
    .map((value) => ({ value, label: DEPOSIT_KIND_LABELS[value] }))

// Nach der Übergabe (#1169): Kann der Mieter die Kaution am Ende vom Erwerber nicht erlangen, zahlt der bisherige Vermieter
// sie zurück, auch wenn er sie weitergeleitet hat (§ 566a Satz 2 BGB; BGH VIII ZR 143/12, Rn. 17).
export const DEPOSIT_HANDED_OVER_TEXT = 'Sie haften weiter: Bekommt der Mieter die Kaution, soweit sie ihm zusteht, am Ende des Mietverhältnisses vom Erwerber nicht zurück, müssen Sie sie ihm zahlen (§ 566a BGB; BGH, Urteil vom 23.01.2013, VIII ZR 143/12). Bewahren Sie den Beleg der Übergabe auf.'
// Übergabe gebucht, das Objekt aber nicht (mehr) verkauft (Durchsicht S3)
export const DEPOSIT_HAND_OVER_CHECK_TEXT = 'Eine Übergabe der Kaution an den Erwerber ist gebucht, das Objekt ist aber nicht als verkauft oder übertragen archiviert. Fand die Übergabe nicht statt, löschen Sie die Buchung. Haben Sie die Kaution zurückbekommen, buchen Sie das als Eingang.'
// Rückfrage vor einer Übergabe nach einem Mietende vor dem Übergang (`handOverQuestion`), im Fenster und im Kontoauszug
export const HAND_OVER_QUESTION_TITLE = 'Kaution dem Erwerber übergeben?'
export const DEPOSIT_HAND_OVER_FIRST_TEXT = 'Das Objekt ist verkauft oder übertragen; laut Stammdaten haben Sie die Kaution erhalten, gebucht ist sie nicht. Buchen Sie zuerst den Eingang, dann können Sie die Übergabe an den Erwerber erfassen.'

// Die Zwecke einer Verrechnung. Mietrückstand und Nachzahlung legen eine gebundene Zahlung im Mietkonto an
// (server/src/db/deposits.ts); Schaden und Sonstiges nicht.
export const DEPOSIT_PURPOSE_LABELS: Record<DepositPurpose, string> = {
  rent: 'Mietrückstand',
  settlement: 'Nachzahlung aus der Abrechnung',
  damage: 'Schaden',
  other: 'Sonstiges',
}
export const DEPOSIT_PURPOSE_OPTIONS: readonly { value: DepositPurpose; label: string }[] =
  (['rent', 'settlement', 'damage', 'other'] as const).map((value) => ({ value, label: DEPOSIT_PURPOSE_LABELS[value] }))

// Der Satz unter dem Zweck: was die Verrechnung anlegt, und was sie für die Steuer heißt. Ein Einbehalt für Schaden oder
// Sonstiges ist nach BFH, Urteil vom 11.07.2000, IX R 48/96, eine Einnahme aus Vermietung; Mietfuchs zählt ihn nicht
// selbst (Entscheidung des Betreibers vom 13.11.2026, Rechtsprüfung vor dem Release), sagt es aber.
export function depositPurposeHint(purpose: DepositPurpose | '', claim = ''): string | null {
  // #900: Mit gewählter Forderung legt die Verrechnung eine Zahlung der Art „Forderung“ an; die Steuer zählt sie wie eine
  // Zahlung darauf (BFH IX R 48/96, wie oben).
  if ((purpose === 'damage' || purpose === 'other') && claim !== '') return 'Mietfuchs legt dazu im Mietkonto eine Zahlung der Art „Forderung“ auf die gewählte Forderung an; sie mindert, was offen ist. Zählt die Forderung in der Steuer als Einnahme, zählt auch diese Verrechnung im Jahr der Buchung.'
  // #1119: ebenso ein Mietrückstand aus einem anderen Programm.
  if (purpose === 'rent' && claim !== '') return 'Mietfuchs legt dazu im Mietkonto eine Zahlung der Art „Forderung“ auf den gewählten Mietrückstand an; sie mindert, was offen ist, und ist keine Mietzahlung. In der Steuer zählt sie als Einnahme im Jahr der Buchung. Gleichen Sie den Rückstand auch in dem anderen Programm aus, zählen Sie ihn in der Steuer nur einmal.'
  switch (purpose) {
    // Ohne Bestimmung verteilt rentAllocation.ts nach § 366 Abs. 2 BGB, zuerst Vorauszahlungen (Abschlussdurchsicht G1).
    case 'rent': return 'Mietfuchs legt dazu im Mietkonto eine Mietzahlung an diesem Tag an; sie wird wie jede Mietzahlung auf die offenen Monate verteilt. Den Monat können Sie im Mietkonto bestimmen.'
    case 'settlement': return 'Mietfuchs legt dazu im Mietkonto eine Zahlung aus der Abrechnung an diesem Tag an.'
    case 'damage':
    case 'other': return 'Nach dem Bundesfinanzhof ist eine einbehaltene Kaution eine Einnahme aus Vermietung (Urteil vom 11.07.2000, IX R 48/96). Ohne gewählte Forderung zählt die Steuerübersicht sie nicht mit; tragen Sie sie selbst ein. Was Sie davon reparieren lassen, sind Werbungskosten.'
    case '': return null
  }
}

// Kaution in Raten (#1036): der Hinweis nach § 569 Abs. 2a BGB. Verzug setzt voraus, dass der Mieter die Verspätung zu
// vertreten hat (§ 286 Abs. 4 BGB); das prüft Mietfuchs nicht.
export const DEPOSIT_TERMINATION_TEXT = 'Der überfällige Teil der Kaution erreicht zwei Monatsmieten ohne Betriebskosten: Ist der Mieter damit in Verzug, kann das ein Grund zur fristlosen Kündigung sein, ohne vorherige Abmahnung (§ 569 Abs. 2a BGB). Zahlt er vorher alles, ist sie ausgeschlossen. Lassen Sie sich vor einer Kündigung beraten.'
export const DEPOSIT_RATES_TEXT = 'Eine Geldsumme darf der Mieter in drei gleichen Monatsraten zahlen, auch wenn im Vertrag nichts davon steht (§ 551 Abs. 2 BGB). Überfällig ist eine Rate hier erst, wenn auch eine am Fälligkeitstag beauftragte Überweisung da sein müsste.'
// „Eingang erfassen“ an einer Rate: der offene Rest dieser Rate, heute.
export const rateDepositForm = (rate: { cents: number; paidCents: number }, index: number, today: string): DepositFormState =>
  ({ ...emptyDepositForm(today), amount: ((rate.cents - rate.paidCents) / 100).toLocaleString('de-DE', { minimumFractionDigits: 2 }), note: `${index + 1}. Rate` })

// „Übergabe erfassen“ (#1169): alles, was laut Buchungen noch da ist, heute.
export const handOverDepositForm = (balanceCents: number, today: string): DepositFormState =>
  ({ ...emptyDepositForm(today), kind: 'handedOver', amount: (balanceCents / 100).toLocaleString('de-DE', { minimumFractionDigits: 2 }) })

export const emptyDepositForm = (today: string): DepositFormState => ({ date: today, kind: 'received', purpose: '', amount: '', note: '', claim: '' })

// Der Wechsel der Art: Eine Verrechnung bekommt sofort den ersten Zweck, damit das Auswahlfeld zeigt, was gesendet
// wird; jede andere Art hat keinen.
export function withKind(form: DepositFormState, kind: DepositEntryKind): DepositFormState {
  const first = DEPOSIT_PURPOSE_OPTIONS[0]?.value ?? ''
  return { ...form, kind, purpose: kind === 'applied' ? (form.purpose === '' ? first : form.purpose) : '', claim: kind === 'applied' ? form.claim : '' }
}

// Der Zweck wechselt: Zu „Mietrückstand“ gehört nur ein Mietrückstand aus einem anderen Programm, zu Schaden und Sonstigem
// jede andere Forderung (#1119, der Server lehnt sonst ab). Eine gewählte, die nicht passt, fällt weg.
export const withPurpose = (form: DepositFormState, purpose: DepositPurpose): DepositFormState =>
  ({ ...form, purpose, claim: (form.purpose === 'rent') === (purpose === 'rent') ? form.claim : '' })

// Eine gespeicherte Buchung als Formular, zum Ändern im Seitenfenster.
export const depositFormOf = (entry: DepositEntry): DepositFormState => ({
  date: entry.date,
  kind: entry.kind,
  purpose: entry.purpose ?? '',
  amount: (entry.amountCents / 100).toLocaleString('de-DE', { minimumFractionDigits: 2 }),
  note: entry.note ?? '',
  claim: entry.designatedClaim ?? '',
})

// Wie viel einer Verrechnung mit Miete über das hinausgeht, was laut Mietkonto heute offen ist (`openCents`). Beim
// Ändern einer solchen Verrechnung ist ihr bisheriger Betrag schon als Zahlung gebucht und zählt zum Offenen. Darüber
// hinaus wird die gebundene Zahlung eine Mietzahlung ohne offene Forderung, also eine Überzahlung im Mietkonto.
export function rentBeyondOpen(
  body: Pick<DepositEntryBody, 'kind' | 'purpose' | 'amountCents'> & Partial<Pick<DepositEntryBody, 'designatedClaim'>>,
  openCents: number | undefined,
  before: (Pick<DepositEntry, 'kind' | 'purpose' | 'amountCents'> & { designatedClaim?: string | null }) | null,
): { openCents: number; beyondCents: number } | null {
  if (openCents === undefined || body.kind !== 'applied' || body.purpose !== 'rent' || body.designatedClaim) return null
  const open = Math.max(0, openCents) + (before && before.kind === 'applied' && before.purpose === 'rent' && !before.designatedClaim ? before.amountCents : 0)
  return body.amountCents > open ? { openCents: open, beyondCents: body.amountCents - open } : null
}

// Verrechnung mit einer Forderung in Raten über ihren fälligen Teil hinaus (Bedienprüfung #1036, S1): Mit Gestundetem lässt
// sich nicht aufrechnen (§ 387 BGB); einvernehmlich geht es, deshalb eine Rückfrage und keine Sperre.
export function claimBeyondDue(body: Pick<DepositEntryBody, 'kind' | 'amountCents' | 'designatedClaim'>, claims: readonly Pick<TenantClaimView, 'designation' | 'openCents' | 'installmentPlanId' | 'installmentOverdueCents'>[], before: Pick<DepositEntry, 'kind' | 'amountCents' | 'designatedClaim'> | null = null): { dueCents: number } | null {
  if (body.kind !== 'applied' || body.designatedClaim === null) return null
  const claim = claims.find((c) => c.designation === body.designatedClaim)
  if (!claim || claim.installmentPlanId === undefined) return null
  // Beim Ändern zählt der bisherige Betrag derselben Verrechnung zum fälligen Teil.
  const dueCents = demandCents(claim) + (before?.kind === 'applied' && before.designatedClaim === body.designatedClaim ? before.amountCents : 0)
  return body.amountCents > dueCents ? { dueCents } : null
}

// Verrechnung mit einem Mietrückstand aus einem anderen Programm über seinen offenen Rest hinaus (Durchsicht K1): Was darüber
// liegt, tilgt nichts und stünde als „zu viel gezahlt“ an der Forderung. Nur dort; bei Schaden und Sonstigem wie bisher.
export function arrearsBeyondRest(body: Pick<DepositEntryBody, 'kind' | 'amountCents' | 'designatedClaim'>, claims: readonly Pick<TenantClaimView, 'designation' | 'openCents' | 'kind'>[], before: Pick<DepositEntry, 'kind' | 'amountCents' | 'designatedClaim'> | null = null): { restCents: number; beyondCents: number } | null {
  if (body.kind !== 'applied' || body.designatedClaim === null) return null
  const claim = claims.find((c) => c.designation === body.designatedClaim)
  if (claim?.kind !== 'arrears') return null
  const restCents = Math.max(0, claim.openCents + (before?.kind === 'applied' && before.designatedClaim === body.designatedClaim ? before.amountCents : 0))
  return body.amountCents > restCents ? { restCents, beyondCents: body.amountCents - restCents } : null
}

export type DepositEntryBody = { tenancyId: string; date: string; kind: DepositEntryKind; amountCents: number; purpose: DepositPurpose | null; note: string; designatedClaim: string | null }

export function depositEntryBody(form: DepositFormState, tenancyId: string): Checked<DepositEntryBody, DepositField> {
  const problems: Problem<DepositField>[] = []
  if (form.date === '') problems.push({ field: 'date', short: 'Datum fehlt', text: 'Kautionsbuchung: Geben Sie das Datum ein, an dem das Geld geflossen ist.' })
  const cents = parseEuro(form.amount)
  if (form.amount.trim() === '') problems.push({ field: 'amount', short: 'Kein Betrag', text: 'Kautionsbuchung: Geben Sie den Betrag ein.' })
  else if (cents === null || cents <= 0) problems.push({ field: 'amount', short: 'Betrag größer als 0', text: 'Kautionsbuchung: Der Betrag ist größer als 0. Die Richtung ergibt die Art, etwa „Rückzahlung an den Mieter“.' })
  if (form.kind === 'applied' && form.purpose === '') problems.push({ field: 'purpose', short: 'Bitte wählen', text: 'Kautionsbuchung: Geben Sie an, womit Sie verrechnen.' })
  if (problems.length > 0 || cents === null) return { problems }
  const withClaim = form.kind === 'applied' && form.purpose !== '' && form.purpose !== 'settlement' && form.claim !== ''
  return { body: { tenancyId, date: form.date, kind: form.kind, amountCents: cents, purpose: form.kind === 'applied' && form.purpose !== '' ? form.purpose : null, note: form.note.trim(), designatedClaim: withClaim ? form.claim : null } }
}

// Der Betrag, wie er auf den Stand wirkt: Verrechnung, Rückzahlung und Übergabe mindern.
export const signedCents = depositDelta

export const depositKindText = (entry: Pick<DepositEntry, 'kind' | 'purpose'>): string =>
  entry.kind === 'applied' && entry.purpose ? `${DEPOSIT_KIND_LABELS.applied} (${DEPOSIT_PURPOSE_LABELS[entry.purpose]})` : DEPOSIT_KIND_LABELS[entry.kind]

// Die Marke zum Stand. Einen gespeicherten Wert „abgerechnet“ gibt es nicht: Er ergibt sich aus `zurückgezahlt`, wenn
// etwas verrechnet wurde. Ebenso „an den Erwerber übergeben“ (#1169), sobald etwas übergeben ist: Zurückgezahlt ist dann nichts.
export const HANDED_OVER_STATUS = 'an den Erwerber übergeben'
// Der Status, wie ihn Spalte und Filter (#1252) nennen; die Kennung steht in gespeicherten Filtern und Ansichten
export type DepositStanding = 'unpaid' | 'partial' | 'received' | 'accounted' | 'returned' | 'handedOver'
export const DEPOSIT_STANDINGS: readonly { id: DepositStanding; label: string }[] = [
  { id: 'unpaid', label: DEPOSIT_STATUS_LABELS.offen }, { id: 'partial', label: DEPOSIT_STATUS_LABELS.teilweise }, { id: 'received', label: DEPOSIT_STATUS_LABELS.erhalten },
  { id: 'accounted', label: 'abgerechnet' }, { id: 'returned', label: DEPOSIT_STATUS_LABELS['zurückgezahlt'] }, { id: 'handedOver', label: HANDED_OVER_STATUS },
]
const STANDING_OF: Record<DepositStatus, DepositStanding> = { offen: 'unpaid', teilweise: 'partial', erhalten: 'received', 'zurückgezahlt': 'returned' }
export const depositStanding = (state: DepositState): DepositStanding =>
  state.derived && state.status === 'zurückgezahlt' ? (state.handedOverCents > 0 ? 'handedOver' : state.appliedCents > 0 ? 'accounted' : 'returned') : STANDING_OF[state.status]
export const depositStatusLabel = (state: DepositState): string => { const id = depositStanding(state); return DEPOSIT_STANDINGS.find((s) => s.id === id)?.label ?? '' }

// Mehr eingegangen als vereinbart ist meist eine doppelt erfasste Zahlung (von Hand, umgebucht, aus dem Kontoauszug).
// Auch in der Übersicht der Kautionen (#886). Was dem Erwerber übergeben ist, zählt nicht mit: Kam es zurück, ist es ein
// zweiter Eingang (#1169).
export const DEPOSIT_OVER_TEXT = 'Eingegangen ist mehr als vereinbart; prüfen Sie, ob ein Eingang doppelt erfasst ist.'
export const receivedOverAgreed = (state: DepositState, tenancy: Pick<Tenancy, 'depositCents'>): boolean =>
  tenancy.depositCents !== undefined && tenancy.depositCents !== null && tenancy.depositCents > 0 && state.receivedCents - state.handedOverCents > tenancy.depositCents

// Der Stand in einem Satz, für den Kopf des Seitenfensters.
export function depositStateText(state: DepositState, tenancy: Pick<Tenancy, 'depositCents'>): string {
  if (!state.derived) return `Noch keine Kautionsbuchung. Es gilt der Stand aus den Stammdaten: ${DEPOSIT_STATUS_LABELS[state.status]}.`
  if (state.status === 'zurückgezahlt') {
    const parts = [`eingegangen ${fmtEuro(state.receivedCents)}`]
    if (state.interestCents > 0) parts.push(`Erträge ${fmtEuro(state.interestCents)}`)
    if (state.appliedCents > 0) parts.push(`verrechnet ${fmtEuro(state.appliedCents)}`)
    if (state.refundedCents > 0) parts.push(`ausgezahlt ${fmtEuro(state.refundedCents)}`)
    if (state.handedOverCents > 0) parts.push(`dem Erwerber übergeben ${fmtEuro(state.handedOverCents)}`)
    return `Die Kaution ist ${depositStatusLabel(state)}: ${parts.join(', ')}.`
  }
  const parts: string[] = []
  if (tenancy.depositCents !== undefined) parts.push(`vereinbart ${fmtEuro(tenancy.depositCents)}`)
  parts.push(`eingegangen ${fmtEuro(state.receivedCents)}`)
  if (state.interestCents > 0) parts.push(`Erträge ${fmtEuro(state.interestCents)}`)
  // Praxistest vor 0.18.0: Ohne Verrechnetes und Ausgezahltes ging die Zeile rechnerisch nicht auf.
  if (state.appliedCents > 0) parts.push(`verrechnet ${fmtEuro(state.appliedCents)}`)
  if (state.refundedCents > 0) parts.push(`ausgezahlt ${fmtEuro(state.refundedCents)}`)
  if (state.handedOverCents > 0) parts.push(`dem Erwerber übergeben ${fmtEuro(state.handedOverCents)}`)
  parts.push(`bei Ihnen liegen ${fmtEuro(state.balanceCents)}`)
  const text = parts.join(', ')
  const over = receivedOverAgreed(state, tenancy) ? ` ${DEPOSIT_OVER_TEXT}` : ''
  return `${text.charAt(0).toUpperCase()}${text.slice(1)}.${over}`
}

// Eine gesetzliche Frist für die Abrechnung der Kaution gibt es nicht; der BGH verlangt eine angemessene, nicht allgemein
// bestimmbare (Urteil vom 24.07.2019, VIII ZR 141/17). Entscheidung des Betreibers vom 13.11.2026: keine Zahl nennen.
export const DEPOSIT_DEADLINE_TEXT = 'Rechnen Sie die Kaution in angemessener Frist ab; eine feste Frist gibt es nicht, sie hängt vom Einzelfall ab (BGH, Urteil vom 24.07.2019, VIII ZR 141/17).'

// Bei einer Sicherheit, die nicht beim Vermieter liegt, fließt kein Geld; der Satz erklärt, wozu die Buchungen dann sind.
export const NO_MONEY_FORM_TEXT = 'Bei dieser Form fließt kein Geld an Sie; Buchungen brauchen Sie nur, wenn Sie die Sicherheit in Anspruch nehmen.'
export const formWithoutMoney = (tenancy: Pick<Tenancy, 'depositForm'>): boolean => tenancy.depositForm === 'pledged' || tenancy.depositForm === 'guarantee'

// Der Einbehalt beim Auszug (#228, Teil 2) als Formular: Betrag und Grund, am Mietverhältnis gespeichert. Beide leer
// heißt keiner; ein Betrag braucht einen Grund (wie der Server).
export type DepositHoldForm = { amount: string; note: string }
export type DepositHoldField = 'holdAmount' | 'holdNote'
export const holdFormOf = (t: Pick<Tenancy, 'depositHoldCents' | 'depositHoldNote'>): DepositHoldForm => ({
  amount: t.depositHoldCents !== undefined ? (t.depositHoldCents / 100).toLocaleString('de-DE', { minimumFractionDigits: 2 }) : '',
  note: t.depositHoldNote ?? '',
})
export function holdBody(form: DepositHoldForm): Checked<{ depositHoldCents: number | null; depositHoldNote: string | null }, DepositHoldField> {
  const note = form.note.trim()
  if (form.amount.trim() === '') return { body: { depositHoldCents: null, depositHoldNote: note === '' ? null : note } }
  const cents = parseEuro(form.amount)
  const problems: Problem<DepositHoldField>[] = []
  if (cents === null || cents <= 0) problems.push({ field: 'holdAmount', short: 'Betrag größer als 0', text: 'Einbehalt: Geben Sie einen Betrag größer als 0 ein oder lassen Sie das Feld leer.' })
  if (note === '') problems.push({ field: 'holdNote', short: 'Grund fehlt', text: 'Einbehalt: Nennen Sie den Grund, etwa „Betriebskosten 2025“.' })
  if (problems.length > 0 || cents === null) return { problems }
  return { body: { depositHoldCents: cents, depositHoldNote: note } }
}

// Solange das Mietverhältnis läuft, darf der Vermieter die Kaution nur für unbestrittene oder rechtskräftig festgestellte
// Forderungen verwenden (BGH, Urteil vom 07.05.2014, VIII ZR 234/13). Ob eine Forderung strittig ist, weiß Mietfuchs nicht;
// es fragt deshalb nur nach, bei einer neuen Verrechnung bis zum Mietende oder einer Buchung, die neu zur Verrechnung wird.
export const APPLIED_DURING_TENANCY_TEXT = 'Solange das Mietverhältnis läuft, dürfen Sie die Kaution nur für unbestrittene oder rechtskräftig festgestellte Forderungen verwenden (BGH, Urteil vom 07.05.2014, VIII ZR 234/13).'
export function appliedDuringTenancy(body: { kind: DepositEntry['kind']; date: string }, tenancyEnd: string | null, before: { kind: DepositEntry['kind'] } | null): boolean {
  if (body.kind !== 'applied' || before?.kind === 'applied') return false
  return tenancyEnd === null || body.date <= tenancyEnd
}
