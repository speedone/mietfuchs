// Umsatzsteuer am Mietverhältnis (#316, Plan S1-4.2) im Formular der Stammdaten: welche Fragen gestellt werden, in
// welcher Reihenfolge, und der Rumpf beim Speichern. Wortlaut aus der Spezifikation, Abschnitt 4 („Laden, Praxis,
// Büro“, Zeilen 2, 3, 4, 10, 11) und 15.16. Gerechnet wird nur im Server über shared/vat.ts.
//
// **Wer eine Wohnung vermietet, sieht nichts**: Gefragt wird nur an einer Einheit der Art Gewerbe oder Stellplatz, oder
// wenn das Mietverhältnis schon Umsatzsteuer trägt (aus einem Backup oder vor einem Umbau). Ohne Angabe geht kein Schlüssel mit.
//
// Zwei Arten (`VatMode`, #890): die Option (§ 9 UStG) an Gewerbe und der Stellplatz, dessen Vermietung kraft Gesetzes
// steuerpflichtig ist (§ 4 Nr. 12 Satz 2 UStG, Stufe `parking`), außer als Nebenleistung zu einer steuerfreien Vermietung
// an denselben Mieter in der Nähe (Abschnitt 4.12.2 Abs. 3 UStAE). Beim Stellplatz entfällt die Frage nach der Nutzung
// (§ 9 Abs. 2 UStG); Zuschlag, netto oder brutto und Ende fragt er wie die Option.
//
// Das Formular zeigt eine Option (ab Monat) und ihr Ende (ab Monat, mit Grund). Weitere Stufen, Bestätigungen anderer
// Jahre und Angaben zur Heizvorauszahlung bleiben unverändert in `keep` und gehen beim Speichern wieder mit.
import type { PrepaymentInvoicedStep, Tenancy, TenancyVatStep, UnitKind, VatConfirmation, VatEndReason, VatOnTop } from './types'
import type { Problem } from './formProblems'
import { parseMonthText } from './monthText'
import { scheduleMonthText } from './tenancyModel'
import { amountsBasisAt, keepAmountsBasis, standardRateAt } from '../../shared/vatConvert.ts'
import { parseEuro } from './api'
import { euro } from '../../shared/costItem.ts'

export type VatUsage = '' | 'yes' | 'no'
export type VatInvoicedAnswer = '' | 'yes' | 'no' | 'unknown'
export type VatForm = {
  agreed: 'no' | 'yes'
  from: string
  // Frage 3 für das Jahr `year`.
  year: number
  usage: VatUsage
  confirmedOn: string
  // Der gespeicherte Tag einer Antwort „Nein oder weiß nicht“ des Jahres; sie bekommt beim Speichern nicht jedes Mal den
  // heutigen (Durchsicht S1-4).
  savedNoOn: string
  onTop: '' | VatOnTop
  // Ob die Beträge der Staffeln netto erfasst sind (Umstieg bestätigt, 15.11); kommt aus der gespeicherten Stufe.
  amountsBasis: 'gross' | 'net'
  // Praxistest 0.22: Wie der Vermieter die Beträge oben eingetragen hat, gefragt nur beim ersten Eintragen der Option mit
  // „kommt hinzu“ (`asksEntered`). „netto“ geht als `amountsBasis 'net'` mit der Erklärung `vatEnteredNet` an den Server.
  entered: '' | 'net' | 'gross'
  // Ende der Umsatzsteuer (Frage 11, 15.16).
  until: string
  endReason: '' | VatEndReason
  consentOn: string
  // Grund für Monate, für die eine geltende Rechnung Steuer auswies, die nach dem Formular aber keine tragen (N2: Beginn
  // später, Option entfernt). Gespeichert als Stufe „steuerfrei“ ab dem ersten solchen Monat (`lostTaxOf`), vor der Option.
  lostReason: '' | VatEndReason
  lostConsentOn: string
  // Der Monat der gespeicherten Stufe mit diesem Grund (Durchsicht B2): Sie bleibt beim Speichern erhalten, auch wenn das
  // Archiv nicht geladen ist oder nach der Berichtigung keine Monate mehr fehlen; nur ein zurückgesetzter Grund entfernt sie.
  storedLostFrom?: string
  // Frage 10; gefragt erst bei der ersten Rechnung (S1-7), hier nur, wenn schon beantwortet.
  prepaymentInvoiced: VatInvoicedAnswer
  had: boolean
  // Die gespeicherte Steuerstaffel: Ob die Beträge eines Monats netto erfasst sind, bestimmt nur sie (der bestätigte
  // Umstieg), nie das Formular (`keepAmountsBasis`, Durchsicht S1-4).
  storedVat: TenancyVatStep[]
  keep: { vat: TenancyVatStep[]; confirmations: VatConfirmation[]; invoiced: PrepaymentInvoicedStep[] }
}
export type VatField = 'vatFrom' | 'vatOnTop' | 'vatEntered' | 'vatConfirmedOn' | 'vatUntil' | 'vatConsentOn' | 'vatLostConsentOn'
export type VatQuestion = 'agreed' | 'lostReason' | 'lostConsentOn' | 'usage' | 'onTop' | 'entered' | 'until' | 'prepaymentInvoiced' | 'endReason' | 'consentOn'

// `parkingElsewhere` (Durchsicht M1): Gespeichert ist ein Stellplatz mit Umsatzsteuer, die Einheit hat aber nicht die Art
// Stellplatz. Dann rechnet Mietfuchs ohne Steuer (`parking-not-parking`); das Formular warnt und fragt nur Vereinbarung und
// Ende, damit sich die Stufe beenden oder entfernen lässt. Gespeichert bleibt sie `parking`, nie still eine Option.
export type VatMode = 'opted' | 'parking' | 'parkingElsewhere'
// Welche Art das Formular fragt: eine gespeicherte Stufe mit Umsatzsteuer entscheidet, ohne sie die Art der Einheit.
export function vatModeOf(f: Pick<VatForm, 'storedVat'>, unitKind: UnitKind | null): VatMode {
  if (f.storedVat.some((s) => s.treatment === 'parking')) return unitKind === 'stellplatz' ? 'parking' : 'parkingElsewhere'
  if (f.storedVat.some((s) => s.treatment === 'opted')) return 'opted'
  return unitKind === 'stellplatz' ? 'parking' : 'opted'
}
export const VAT_PARKING_ELSEWHERE = 'Für dieses Mietverhältnis ist ein Stellplatz mit Umsatzsteuer eingetragen, die Einheit ist aber keine Stellplatz-Einheit. Mietfuchs rechnet deshalb ohne Umsatzsteuer. Ist die Einheit ein Stellplatz, wählen Sie das an der Einheit bei „Was ist diese Einheit?“; sonst beenden Sie die Umsatzsteuer hier mit „Keine Umsatzsteuer mehr ab (optional)“ oder entfernen sie mit „Nein“.'

// ---------- Texte ----------

export const VAT_AGREED_LABEL = 'Ist im Mietvertrag Umsatzsteuer auf die Miete vereinbart?'
// #890: dieselbe Frage am Stellplatz. „Nein“ ist die Voreinstellung und das bisherige Verhalten.
export const VAT_PARKING_LABEL = 'Vermieten Sie den Stellplatz mit Umsatzsteuer?'
export const VAT_PARKING_NO_HINT = 'Nein, wenn derselbe Mieter bei Ihnen auch eine Wohnung oder andere Räume ohne Umsatzsteuer im selben Gebäudekomplex oder in unmittelbarer Nähe mietet. Mietet derselbe Mieter bei Ihnen auch eine Wohnung oder andere Räume ohne Umsatzsteuer im selben Gebäudekomplex oder in unmittelbarer Nähe, gehört der Stellplatz als Nebenleistung dazu und ist wie sie steuerfrei, auch mit eigenem Vertrag (Abschnitt 4.12.2 Abs. 3 UStAE). Mietet ein anderer den Stellplatz, auch ein Angehöriger, ist er keine Nebenleistung.'
// Rückfrage des Servers beim Speichern (409 mit `parkingStatus`): Ohne Status fragt Mietfuchs, statt still regelbesteuert
// zu setzen, denn beim Stellplatz ist auch der Kleinunternehmer möglich (§ 19 UStG). Den Satz liefert der Server.
export const PARKING_STATUS_TITLE = 'Kleinunternehmer oder regelbesteuert?'
export const PARKING_STATUS_REGULAR = 'Regelbesteuert'
export const PARKING_STATUS_SMALL_BUSINESS = 'Kleinunternehmer'
export const VAT_PARKING_YES_HINT = 'Die Vermietung von Stellplätzen ist steuerpflichtig (§ 4 Nr. 12 Satz 2 UStG); eine Option ist dafür nicht nötig. Sind Sie Kleinunternehmer (§ 19 UStG), berechnet Mietfuchs trotzdem keine Umsatzsteuer.'
export const VAT_ADVICE = 'Mietfuchs rechnet mit Ihren Angaben und ersetzt keine Steuerberatung. Ob Ihre Vermietung umsatzsteuerpflichtig und ob eine Option wirksam ist, klären Sie bitte mit Ihrem Steuerberater.'
export const VAT_NO_SMALL_BUSINESS = 'Wer Umsatzsteuer vereinbart, zahlt sie an das Finanzamt; Mietfuchs trägt Sie deshalb ab diesem Monat als regelbesteuert ein. Mit einer Option sind Sie kein Kleinunternehmer (§ 19 Abs. 1 Satz 2 UStG). Haben Sie auf die Kleinunternehmerregelung verzichtet? Sonst fragen Sie bitte Ihren Steuerberater.'
export const vatUsageLabel = (year: number): string => `Nutzt der Mieter die Räume ${year} nur für Geschäfte, bei denen er die Umsatzsteuer vom Finanzamt zurückbekommt?`
export const VAT_USAGE_HINT = 'Ärzte, Physiotherapeuten, Banken, Versicherungsvertreter und Kleinunternehmer meist nicht; Handel, Handwerk, Anwalts- und Steuerbüros meist ja.'
export const VAT_USAGE_NO_TEXT = 'Mietfuchs berechnet für dieses Mietverhältnis keine Umsatzsteuer. Eine Option ist nur zulässig, wenn der Mieter die Räume für Umsätze nutzt, die den Vorsteuerabzug nicht ausschließen (§ 9 Abs. 2 UStG). Weist eine Rechnung trotzdem Umsatzsteuer aus, schulden Sie den Betrag dem Finanzamt.'
export const VAT_ON_TOP_LABEL = 'Kommt die Umsatzsteuer zur vereinbarten Miete hinzu?'
export const VAT_ON_TOP_UNKNOWN = 'Bei „Weiß ich nicht“ rechnet Mietfuchs, als sei die Umsatzsteuer in der Miete enthalten.'
// #316, S1-4.4: „kommt hinzu“ allein lässt die Beträge brutto (E21); umgestellt wird erst mit Vorschau und Bestätigung.
export const VAT_ON_TOP_GROSS = 'Die Beträge der Staffeln bleiben, wie sie erfasst sind, und gelten bis zum Umstellen als Beträge einschließlich Umsatzsteuer. Nach dem Speichern stellen Sie sie in der Liste der Mietverhältnisse mit „Beträge auf netto umstellen …“ um.'
// Praxistest 0.22: Ohne gespeicherte Option fragt das Formular, wie die Beträge oben stehen, statt sie still als brutto zu
// nehmen. Mit gespeicherter Option bleibt es beim Umstieg mit Vorschau (`requireNetFromConversion` im Server).
// Durchsicht M1: auch, wenn der neue Beginn vor der frühesten gespeicherten Option liegt; dann gilt die Antwort nur für die
// Monate davor (`enteredBefore`). `start`: Einzug, für ein leeres Feld „ab Monat“.
// #890: ebenso ein Stellplatz mit Umsatzsteuer (jede Stufe außer „steuerfrei“).
export const earliestStoredOpted = (f: Pick<VatForm, 'storedVat'>): string | null =>
  f.storedVat.filter((s) => s.treatment !== 'exempt').map((s) => s.from).sort()[0] ?? null
export function asksEntered(f: Pick<VatForm, 'agreed' | 'onTop' | 'storedVat' | 'from'>, start = ''): boolean {
  if (f.agreed !== 'yes' || f.onTop !== 'yes') return false
  const earliest = earliestStoredOpted(f)
  if (earliest === null) return true
  const parsed = parseMonthText(f.from)
  const from = parsed.kind === 'month' ? parsed.key : parsed.kind === 'empty' && start !== '' ? start.slice(0, 7) : null
  return from !== null && from < earliest
}
export const VAT_ENTERED_LABEL = 'Wie haben Sie Kaltmiete und Vorauszahlungen oben eingetragen?'
// Durchsicht S1: neutral; die eigenen Beträge in beiden Lesarten stehen am Feld (`enteredReadings`).
export const VAT_ENTERED_HINT = 'Steht oben der Betrag ohne oder mit Umsatzsteuer? Maßgeblich ist, wie er im Mietvertrag steht.'
type AmountRow = { from: string; amount: string }
// Die Beträge oben im Monat des Beginns, je in beiden Lesarten mit dem Satz dieses Monats; dazu, ob die Antwort rückwirkend
// gilt (Beginn vor dem laufenden Monat). Leer, solange kein Monat oder kein Betrag feststeht.
export function enteredReadings(f: Pick<VatForm, 'from'>, ctx: { start: string; today: string; baseRents: readonly AmountRow[]; prepayments: readonly AmountRow[] }): string[] {
  const parsed = parseMonthText(f.from)
  const month = parsed.kind === 'month' ? parsed.key : parsed.kind === 'empty' && /^\d{4}-\d{2}/.test(ctx.start) ? ctx.start.slice(0, 7) : null
  if (month === null) return []
  const rate = standardRateAt(month)
  const at = (rows: readonly AmountRow[]): number | null => {
    let cents: number | null = null
    rows.forEach((r, i) => {
      const p = parseMonthText(r.from)
      const from = p.kind === 'month' ? p.key : i === 0 ? ctx.start.slice(0, 7) : null
      const amount = parseEuro(r.amount)
      if (from !== null && amount !== null && from <= month) cents = amount
    })
    return cents
  }
  const line = (label: string, cents: number | null): string[] => {
    if (cents === null || cents <= 0 || rate === 0) return []
    const onTop = Math.round((cents * rate) / 100)
    const inside = Math.round((cents * rate) / (100 + rate))
    return [`${label} netto gelesen: ${euro(cents)} + ${rate} % = ${euro(cents + onTop)} im Monat; brutto gelesen: ${euro(cents)}, darin ${euro(inside)} Umsatzsteuer.`]
  }
  const past = month < ctx.today.slice(0, 7) ? [`Die Antwort gilt rückwirkend für ${scheduleMonthText(month)} bis heute.`] : []
  return [...line('Kaltmiete', at(ctx.baseRents)), ...line('Vorauszahlung', at(ctx.prepayments)), ...past]
}
export const VAT_ENTERED_NET = 'Ab dem Monat der Umsatzsteuer rechnet Mietfuchs sie zu diesen Beträgen hinzu: Aus 1.000,00 € Kaltmiete werden bei 19 % 1.190,00 €, die der Mieter zahlt.'
export const VAT_ENTERED_OPTIONS: readonly { value: VatForm['entered']; label: string }[] = [
  { value: '', label: 'Bitte wählen' },
  { value: 'net', label: 'Netto, die Umsatzsteuer kommt hinzu' },
  { value: 'gross', label: 'Brutto, einschließlich Umsatzsteuer' },
]
export const onTopHint = (f: Pick<VatForm, 'agreed' | 'onTop' | 'amountsBasis' | 'entered' | 'storedVat' | 'from'>): string | undefined =>
  f.onTop === 'unknown' ? VAT_ON_TOP_UNKNOWN
    : asksEntered(f) ? (f.entered === 'gross' ? VAT_ON_TOP_GROSS : undefined)
    : f.onTop === 'yes' && f.amountsBasis === 'gross' ? VAT_ON_TOP_GROSS : undefined
export const VAT_UNTIL_LABEL = 'Keine Umsatzsteuer mehr ab (optional)'
export const vatEndReasonLabel = (month: string): string => `Warum fällt ab ${month} keine Umsatzsteuer mehr an?`
export const VAT_END_REASON_HINTS: Record<VatEndReason, string> = {
  usageLeft: 'Die Option ist ab dann nicht mehr zulässig. Die Umsatzsteuer aus Rechnungen für die Zeit danach können Sie berichtigen (§ 14c Abs. 1 UStG).',
  withdrawn: 'Die Umsatzsteuer aus Rechnungen für die Zeit danach schulden Sie weiter, bis das Finanzamt der Berichtigung zugestimmt hat (§ 14c Abs. 1 Satz 3 UStG). Tragen Sie das Datum der Zustimmung ein, sobald Sie es haben.',
  contractEnd: 'Die Umsatzsteuer endet mit dem Vertrag; ausgestellte Rechnungen bleiben richtig.',
  misentered: 'Die Rechnung hat für diese Monate Umsatzsteuer gesondert ausgewiesen, und das gilt gegenüber dem Finanzamt als Ausübung der Option (UStAE 9.1 Abs. 3 Sätze 6 und 7). Berichtigt wird deshalb wie bei einer Rücknahme erst nach Zustimmung des Finanzamts (§ 14c Abs. 1 Satz 3 UStG); bis dahin schulden Sie die ausgewiesene Steuer. Tragen Sie das Datum der Zustimmung ein, sobald Sie es haben.',
}
// N2: Frage 11 für Monate vor dem Beginn bzw. ohne Option, die eine geltende Rechnung mit Steuer umfasst.
export const vatLostReasonLabel = (month: string): string => `Warum fällt ab ${scheduleMonthText(month)} keine Umsatzsteuer an, obwohl eine Rechnung sie ausweist?`
// Durchsicht 5: dieselbe Frage zur gespeicherten Stufe, wenn keine geladene Rechnung die Steuer ausweist.
export const vatStoredLostReasonLabel = (month: string): string => `Warum fällt ab ${scheduleMonthText(month)} keine Umsatzsteuer an?`
export const lostTaxMissingHint = (a: { count: number; vatCents: number }): string =>
  `${a.count === 1 ? 'Eine ausgestellte Rechnung weist' : `${a.count} ausgestellte Rechnungen weisen`} für diese Monate Umsatzsteuer aus (insgesamt ${euro(a.vatCents)}). Ohne Grund berichtigt Mietfuchs sie nicht; sie bleiben maßgeblich.`
// R1: Ohne Grund berichtigt Mietfuchs eine ausgestellte Rechnung mit Steuer nicht (Rücknahme braucht die Zustimmung des
// Finanzamts, § 14c Abs. 1 Satz 3 UStG; ein Wegfall nicht, Satz 2).
export const endReasonMissingHint = (a: { count: number; vatCents: number }): string =>
  `Für diese Zeit ${a.count === 1 ? 'ist eine Rechnung' : `sind ${a.count} Rechnungen`} mit ${euro(a.vatCents)} Umsatzsteuer ausgestellt. Ohne Grund berichtigt Mietfuchs sie nicht; sie bleiben maßgeblich.`
export const VAT_CONSENT_LABEL = 'Zustimmung des Finanzamts vom'
export const VAT_INVOICED_LABEL = 'Enthält Ihr Mietvertrag (oder ein Nachtrag) die Angaben einer Rechnung: Ihre Steuernummer, eine Nummer, die monatlichen Beträge netto mit Umsatzsteuer?'
// #316 (S1-7.1; Spezifikation 15.14, 15.9, Plan E18): Nur ein unbedingter Ausweis ist eine Rechnung (UStAE 14.1 Abs. 18
// Satz 3; BFH XI B 33/12 Rn. 12). Ab 2027 genügt ein Vertrag als Rechnung nur in der Übergangszeit des § 27 Abs. 38 Nr. 2 UStG.
export const VAT_INVOICED_HINT = 'Ja nur, wenn der Vertrag die Umsatzsteuer als festen Betrag ausweist. Eine Klausel „zuzüglich Umsatzsteuer, sofern der Vermieter optiert“ ist kein Ausweis (UStAE 14.1 Abs. 18 Satz 3). Ab 2027 genügt ein Vertrag als Rechnung nur unter den Voraussetzungen des § 27 Abs. 38 Nr. 2 UStG. Mit „Weiß ich nicht“ oder ohne Antwort stellt Mietfuchs keine Rechnung aus.'

export const VAT_AGREED_OPTIONS: readonly { value: VatForm['agreed']; label: string }[] = [
  { value: 'no', label: 'Nein' },
  { value: 'yes', label: 'Ja, ab Monat …' },
]
export const VAT_PARKING_OPTIONS: readonly { value: VatForm['agreed']; label: string }[] = [
  { value: 'no', label: 'Nein: gehört zur Wohnung oder zu Räumen desselben Mieters' },
  { value: 'yes', label: 'Ja, ab Monat …: steuerpflichtig vermietet' },
]
// Am Stellplatz endet die Steuer, wenn er zur Nebenleistung wird oder der Vertrag endet. Gespeichert als `usageLeft`
// (Wegfall, § 14c Abs. 1 Satz 2 UStG, keine Zustimmung des Finanzamts) bzw. `contractEnd`.
export const VAT_PARKING_END_REASON_OPTIONS: readonly { value: '' | VatEndReason; label: string }[] = [
  { value: '', label: 'Bitte wählen' },
  { value: 'usageLeft', label: 'Gehört ab dann zu Räumen desselben Mieters' },
  { value: 'contractEnd', label: 'Mietverhältnis endet' },
]
export const VAT_PARKING_LOST_REASON_OPTIONS: readonly { value: '' | VatEndReason; label: string }[] = [
  { value: '', label: 'Bitte wählen' },
  { value: 'usageLeft', label: 'Gehörte zu Räumen desselben Mieters' },
]
// Durchsicht K2: Ein gespeicherter Grund, den die Liste des Stellplatzes nicht anbietet (Rücknahme, falsch eingetragen; aus
// einem Backup oder vor einem Umbau), steht als eigene Option da, damit das Feld den gespeicherten Wert zeigt.
const STORED_REASON_LABELS: Record<VatEndReason, string> = {
  usageLeft: 'Nutzung ohne Vorsteuerabzug (gespeichert)',
  withdrawn: 'Option zurückgenommen (gespeichert)',
  contractEnd: 'Mietverhältnis endet',
  misentered: 'Falsch eingetragen (gespeichert)',
}
const withStored = (options: readonly { value: '' | VatEndReason; label: string }[], current: '' | VatEndReason): readonly { value: '' | VatEndReason; label: string }[] =>
  current === '' || options.some((o) => o.value === current) ? options : [...options, { value: current, label: STORED_REASON_LABELS[current] }]
export const parkingEndReasonOptions = (current: '' | VatEndReason) => withStored(VAT_PARKING_END_REASON_OPTIONS, current)
export const parkingLostReasonOptions = (current: '' | VatEndReason) => withStored(VAT_PARKING_LOST_REASON_OPTIONS, current)
export const VAT_PARKING_END_REASON_HINTS: Partial<Record<VatEndReason, string>> = {
  usageLeft: 'Mietet derselbe Mieter bei Ihnen auch eine Wohnung oder andere Räume ohne Umsatzsteuer in der Nähe, ist der Stellplatz ab dann Nebenleistung und steuerfrei (Abschnitt 4.12.2 Abs. 3 UStAE). Die Umsatzsteuer aus Rechnungen für die Zeit danach können Sie berichtigen (§ 14c Abs. 1 UStG). Haben Sie für den Stellplatz Vorsteuer aus Bau, Kauf oder größeren Arbeiten abgezogen, kann sie für zehn Jahre zu berichtigen sein (§ 15a UStG); das rechnet Mietfuchs nicht.',
  contractEnd: VAT_END_REASON_HINTS.contractEnd,
}
export const VAT_USAGE_OPTIONS: readonly { value: VatUsage; label: string }[] = [
  { value: '', label: 'keine Angabe' },
  { value: 'yes', label: 'Ja, bestätigt am …' },
  { value: 'no', label: 'Nein oder weiß nicht' },
]
export const VAT_ON_TOP_OPTIONS: readonly { value: '' | VatOnTop; label: string }[] = [
  { value: '', label: 'Bitte wählen' },
  { value: 'yes', label: 'Ja' },
  { value: 'no', label: 'Nein, enthalten' },
  { value: 'unknown', label: 'Weiß ich nicht' },
]
export const VAT_END_REASON_OPTIONS: readonly { value: '' | VatEndReason; label: string }[] = [
  { value: '', label: 'Bitte wählen' },
  { value: 'usageLeft', label: 'Nutzung ohne Vorsteuerabzug' },
  { value: 'withdrawn', label: 'Option zurückgenommen' },
  { value: 'contractEnd', label: 'Mietverhältnis endet' },
]
export const VAT_LOST_REASON_OPTIONS: readonly { value: '' | VatEndReason; label: string }[] = [
  { value: '', label: 'Bitte wählen' },
  { value: 'misentered', label: 'Falsch eingetragen: Die Option bestand in diesen Monaten nie' },
  { value: 'usageLeft', label: 'Nutzung ohne Vorsteuerabzug' },
  { value: 'withdrawn', label: 'Option zurückgenommen' },
]
export const VAT_INVOICED_OPTIONS: readonly { value: VatInvoicedAnswer; label: string }[] = [
  { value: '', label: 'keine Angabe' },
  { value: 'yes', label: 'Ja' },
  { value: 'no', label: 'Nein' },
  { value: 'unknown', label: 'Weiß ich nicht' },
]

// ---------- Formular ----------

export function vatFormOf(t: Pick<Tenancy, 'vat' | 'vatConfirmations' | 'prepaymentInvoiced'>, year: number): VatForm {
  const steps = [...(t.vat ?? [])].sort((a, b) => (a.from < b.from ? -1 : a.from > b.from ? 1 : 0))
  // Die Stufe mit Umsatzsteuer: Option oder Stellplatz (#890).
  const opted = steps.find((s) => s.treatment !== 'exempt')
  const parking = opted?.treatment === 'parking'
  // Durchsicht K2: Am Stellplatz steht auch ein Ende mit fremdem Grund sichtbar da (`parkingEndReasonOptions`).
  const end = opted === undefined ? undefined : steps.find((s) => s.from > opted.from && s.treatment === 'exempt')
  const shownEnd = end
  // Durchsicht 6: nur mit einem Grund, den die Frage anbietet; eine Stufe mit Vertragsende (Import, Wiederherstellen) bleibt,
  // wie sie ist, in `keep`, statt als „Bitte wählen“ zu erscheinen.
  const lost = steps.find((s) => s.treatment === 'exempt' && VAT_LOST_REASON_OPTIONS.some((o) => o.value !== '' && o.value === s.endReason) && (opted === undefined || s.from < opted.from))
  // Die Bestätigung der Nutzung gehört nur zur Option; beim Stellplatz bleibt jede in `keep`.
  const confirmation = opted === undefined || parking ? undefined : (t.vatConfirmations ?? []).find((c) => c.year === year && c.answer !== 'partial')
  const invoiced = opted === undefined ? undefined : (t.prepaymentInvoiced ?? []).find((p) => (p.scope ?? 'all') === 'all' && p.from === opted.from)
  return {
    agreed: opted === undefined ? 'no' : 'yes',
    from: opted === undefined ? '' : scheduleMonthText(opted.from),
    year,
    usage: confirmation?.answer === 'yes' || confirmation?.answer === 'no' ? confirmation.answer : '',
    confirmedOn: confirmation?.answer === 'yes' ? confirmation.confirmedOn : '',
    savedNoOn: confirmation?.answer === 'no' ? confirmation.confirmedOn : '',
    onTop: opted?.onTop ?? '',
    amountsBasis: opted?.amountsBasis ?? 'gross',
    entered: '',
    until: shownEnd === undefined ? '' : scheduleMonthText(shownEnd.from),
    endReason: shownEnd?.endReason ?? '',
    consentOn: shownEnd?.consentOn ?? '',
    lostReason: lost?.endReason ?? '',
    lostConsentOn: lost?.consentOn ?? '',
    storedLostFrom: lost?.from ?? '',
    prepaymentInvoiced: invoiced?.answer ?? '',
    had: (t.vat?.length ?? 0) + (t.vatConfirmations?.length ?? 0) + (t.prepaymentInvoiced?.length ?? 0) > 0,
    storedVat: steps,
    keep: {
      vat: steps.filter((s) => s !== opted && s !== shownEnd && s !== lost),
      confirmations: (t.vatConfirmations ?? []).filter((c) => c !== confirmation),
      invoiced: (t.prepaymentInvoiced ?? []).filter((p) => p !== invoiced),
    },
  }
}

// Die Fragen in der Reihenfolge, in der die Antworten etwas entscheiden (Abschnitt 4). Frage 2 nur bei Gewerbe;
// Frage 10 (Rechnungen über die Vorauszahlungen) steht mit jeder Option, denn ohne Antwort stellt Mietfuchs keine Rechnung
// aus (#316, S1-7.1, Spezifikation 15.14). Frage 11 nur, wenn für die Zeit nach dem Ende schon Rechnungen ausgestellt sind (`issuedAfter`) oder
// ein Grund gespeichert ist.
// Frage 11 ohne Ende (N2) nur mit `lost` (`lostTaxOf`), auch bei „Nein“.
export type LostTax = { from: string; count: number; vatCents: number }
// Durchsicht F4, 4: Geht die gespeicherte Stufe mit Grund beim Speichern mit (`lostStep` in `vatBody`: ohne Option immer, mit
// Option nur vor ihrem Beginn)? Genau dann steht die Frage im Formular, sichtbar und änderbar; „Bitte wählen“ entfernt sie.
export function storedLostKept(f: Pick<VatForm, 'agreed' | 'from' | 'storedLostFrom'>, start: string): boolean {
  const stored = f.storedLostFrom ?? ''
  if (stored === '') return false
  if (f.agreed === 'no') return true
  const parsed = parseMonthText(f.from)
  const from = parsed.kind === 'month' ? parsed.key : parsed.kind === 'empty' ? start.slice(0, 7) : null
  return from === null || stored < from
}
export function vatQuestions(f: VatForm, ctx: { unitKind: UnitKind | null; issuedAfter: { count: number; vatCents: number } | null; lost?: LostTax | null; start?: string }): VatQuestion[] {
  const lostQuestions: VatQuestion[] = ctx.lost || storedLostKept(f, ctx.start ?? '') ? ['lostReason', ...(f.lostReason === 'withdrawn' || f.lostReason === 'misentered' ? ['lostConsentOn' as const] : [])] : []
  const mode = vatModeOf(f, ctx.unitKind)
  if (ctx.unitKind !== 'gewerbe' && ctx.unitKind !== 'stellplatz' && mode !== 'parkingElsewhere' && f.agreed === 'no' && lostQuestions.length === 0) return []
  if (f.agreed === 'no') return ['agreed', ...lostQuestions]
  // Durchsicht M1: an einer Einheit, die kein Stellplatz ist, nur Vereinbarung und Ende.
  if (mode === 'parkingElsewhere') {
    const out: VatQuestion[] = ['agreed', ...lostQuestions, 'until']
    if (f.until.trim() !== '' && (ctx.issuedAfter !== null || f.endReason !== '')) out.push('endReason')
    if (out.includes('endReason') && f.endReason === 'withdrawn') out.push('consentOn')
    return out
  }
  // #890: Beim Stellplatz keine Frage nach der Nutzung (§ 9 Abs. 2 UStG gilt nur für die Option).
  const usage: VatQuestion[] = mode === 'parking' ? [] : ['usage']
  const out: VatQuestion[] = ['agreed', ...lostQuestions, ...usage, 'onTop', ...(asksEntered(f, ctx.start ?? '') ? ['entered' as const] : []), 'until']
  if (f.until.trim() !== '' && (ctx.issuedAfter !== null || f.endReason !== '')) out.push('endReason')
  if (out.includes('endReason') && f.endReason === 'withdrawn') out.push('consentOn')
  out.push('prepaymentInvoiced')
  return out
}

// Eine geltende Rechnung des Mietverhältnisses aus dem Archiv (`GET /api/tenancies/:id/invoices`, Durchsicht Recht S1-7, R1).
export type TenancyInvoiceInfo = { number: string; kind: 'B' | 'H' | 'D' | 'K'; periodStart: string; periodEnd: string; outputVatCents: number; taxMonths?: string[] }

// N2: Monate mit Steuer laut geltender Rechnung (`taxMonths`), die nach dem Formular vor dem Beginn der Option liegen oder
// ohne Option sind. Monate ab dem Ende fragt `issuedAfterOf`. `null`: nichts verloren (oder Rechnung ohne `taxMonths`).
// Durchsicht B4: Monate vor dem Beginn oder nach dem Ende des Mietverhältnisses (`start`, `end`) zählen nicht; ein korrigierter
// Einzug ist kein Ende der Option (der Server berichtigt sie mit `reopen`, `lostCause` in server/src/invoice.ts).
export function lostTaxOf(invoices: readonly TenancyInvoiceInfo[], f: Pick<VatForm, 'agreed' | 'from'>, start: string, end: string | null = null): LostTax | null {
  const parsed = parseMonthText(f.from)
  const from = parsed.kind === 'month' ? parsed.key : parsed.kind === 'empty' ? start.slice(0, 7) : null
  if (f.agreed === 'yes' && from === null) return null
  const within = (m: string): boolean => m >= start.slice(0, 7) && (end === null || end === '' || m <= end.slice(0, 7))
  const lostIn = (i: TenancyInvoiceInfo): string[] => (i.taxMonths ?? []).filter((m) => within(m) && (f.agreed === 'no' || (from !== null && m < from)))
  const hit = invoices.filter((i) => i.outputVatCents > 0 && lostIn(i).length > 0)
  if (hit.length === 0) return null
  const first = hit.flatMap(lostIn).sort()[0] ?? null
  return first === null ? null : { from: first, count: hit.length, vatCents: hit.reduce((a, i) => a + i.outputVatCents, 0) }
}

// Rechnungen mit Steuer, deren Zeitraum bis in den Monat des Endes (`until`, Text des Monatsfelds) oder danach reicht. Für
// sie entscheidet der Grund, ob und wie Mietfuchs berichtigt (§ 14c Abs. 1 UStG); ohne Grund berichtigt der Server nicht.
export function issuedAfterOf(invoices: readonly TenancyInvoiceInfo[], until: string): { count: number; vatCents: number } | null {
  const parsed = parseMonthText(until)
  if (parsed.kind !== 'month') return null
  const hit = invoices.filter((i) => i.outputVatCents > 0 && i.periodEnd.slice(0, 7) >= parsed.key)
  return hit.length === 0 ? null : { count: hit.length, vatCents: hit.reduce((a, i) => a + i.outputVatCents, 0) }
}

const isDay = (v: string): boolean => /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`))
export type VatBody = { vat?: TenancyVatStep[] | null; vatConfirmations?: VatConfirmation[] | null; prepaymentInvoiced?: PrepaymentInvoicedStep[] | null; vatEnteredNet?: true }

// Der Rumpf: die drei Listen ganz, wie jede Staffel. Ohne Option und ohne Gespeichertes geht nichts mit, sodass ein
// Mietverhältnis ohne Umsatzsteuer gespeichert wird wie bisher. `today` gilt als Tag einer neuen Antwort „Nein oder weiß nicht“.
// `lostFromArchive` (N2): erster Monat aus `lostTaxOf`; mit Grund geht dort eine Stufe „steuerfrei“ mit, sonst nichts. Ohne
// ihn (Archiv nicht geladen, nichts mehr verloren) gilt der Monat der gespeicherten Stufe (Durchsicht B2).
// `unitKind` (#890): die Art der Einheit am Beginn; am Stellplatz schreibt „Ja“ eine Stufe `parking` (`vatModeOf`).
export function vatBody(f: VatForm, start: string, today: string, lostFromArchive: string | null = null, unitKind: UnitKind | null = null): { body: VatBody } | { problems: Problem<VatField>[] } {
  // Durchsicht M1: Auch an einer Einheit, die kein Stellplatz ist, bleibt eine gespeicherte Stufe `parking`.
  const mode = vatModeOf(f, unitKind) === 'opted' ? 'opted' as const : 'parking' as const
  const lostFrom = lostFromArchive ?? ((f.storedLostFrom ?? '') !== '' ? f.storedLostFrom ?? null : null)
  const keepEmpty = f.keep.vat.length + f.keep.confirmations.length + f.keep.invoiced.length === 0
  if (f.agreed === 'no' && !f.had && keepEmpty) return { body: {} }
  const listOrNull = <T>(xs: T[]): T[] | null => (xs.length > 0 ? xs : null)
  const problems: Problem<VatField>[] = []
  const lostConsent = f.lostReason === 'withdrawn' || f.lostReason === 'misentered' ? f.lostConsentOn.trim() : ''
  if (lostFrom !== null && lostConsent !== '' && !isDay(lostConsent)) problems.push({ field: 'vatLostConsentOn', short: 'Kein Datum', text: 'Umsatzsteuer: Der Tag der Zustimmung des Finanzamts ist ein Datum.' })
  const lostStep = (before: string | null): TenancyVatStep[] => lostFrom === null || f.lostReason === '' || (before !== null && lostFrom >= before) ? [] :
    [{ from: lostFrom, treatment: 'exempt', onTop: 'no', amountsBasis: f.amountsBasis, optedAreaM2: null, endReason: f.lostReason, consentOn: lostConsent === '' ? null : lostConsent }]
  if (f.agreed === 'no') {
    if (problems.length > 0) return { problems }
    const lost = lostStep(null)
    const vat = lost.length === 0 ? f.keep.vat : keepAmountsBasis(f.storedVat, [...f.keep.vat.filter((s) => s.from !== lostFrom), ...lost])
    return { body: { vat: listOrNull(vat), vatConfirmations: listOrNull(f.keep.confirmations), prepaymentInvoiced: listOrNull(f.keep.invoiced) } }
  }
  const fromParse = parseMonthText(f.from)
  const from = fromParse.kind === 'month' ? fromParse.key : fromParse.kind === 'empty' ? start.slice(0, 7) : null
  if (fromParse.kind === 'invalid') problems.push({ field: 'vatFrom', short: fromParse.short, text: `Umsatzsteuer: ${fromParse.text}` })
  if (f.onTop === '') problems.push({ field: 'vatOnTop', short: 'Bitte wählen', text: 'Umsatzsteuer: Wählen Sie, ob die Umsatzsteuer zur vereinbarten Miete hinzukommt.' })
  const asked = asksEntered(f, start)
  const enteredNet = asked && f.entered === 'net'
  if (asked && f.entered === '') problems.push({ field: 'vatEntered', short: 'Bitte wählen', text: 'Umsatzsteuer: Wählen Sie, ob Sie Kaltmiete und Vorauszahlungen netto oder brutto eingetragen haben.' })
  if (mode === 'opted' && f.usage === 'yes' && !isDay(f.confirmedOn)) problems.push({ field: 'vatConfirmedOn', short: 'Datum fehlt', text: 'Umsatzsteuer: Geben Sie an, wann der Mieter die Nutzung bestätigt hat.' })
  const untilParse = parseMonthText(f.until)
  const until = untilParse.kind === 'month' ? untilParse.key : null
  if (untilParse.kind === 'invalid') problems.push({ field: 'vatUntil', short: untilParse.short, text: `Umsatzsteuer, Ende: ${untilParse.text}` })
  else if (until !== null && from !== null && until <= from) problems.push({ field: 'vatUntil', short: 'Vor dem Beginn', text: 'Umsatzsteuer: Das Ende muss nach dem Monat liegen, ab dem die Umsatzsteuer vereinbart ist.' })
  if (f.consentOn.trim() !== '' && !isDay(f.consentOn)) problems.push({ field: 'vatConsentOn', short: 'Kein Datum', text: 'Umsatzsteuer: Der Tag der Zustimmung des Finanzamts ist ein Datum.' })
  if (problems.length > 0 || from === null || f.onTop === '') return { problems }
  const lost = lostStep(from)
  const own = new Set([from, ...(until === null ? [] : [until]), ...lost.map((s) => s.from)])
  const endReason = until === null ? null : f.endReason === '' ? null : f.endReason
  // Die Grundlage der Beträge je Monat aus der gespeicherten Staffel, nicht aus `f.amountsBasis`: Eine vorgezogene Option
  // ist in den Monaten vor dem Umstieg brutto erfasst.
  // Netto eingetragen (Praxistest 0.22): Die Option trägt netto; ohne gespeicherte Option gibt es keine umgestellten Monate.
  const kept: TenancyVatStep[] = keepAmountsBasis(f.storedVat, [
    ...f.keep.vat.filter((s) => !own.has(s.from)),
    ...lost,
    { from, treatment: mode, onTop: f.onTop, amountsBasis: f.amountsBasis, optedAreaM2: null, endReason: null, consentOn: null },
    ...(until === null ? [] : [{ from: until, treatment: 'exempt' as const, onTop: 'no' as const, amountsBasis: f.amountsBasis, optedAreaM2: null, endReason, consentOn: endReason === 'withdrawn' && f.consentOn.trim() !== '' ? f.consentOn : null }]),
  ])
  // Durchsicht M1: bei vorgezogenem Beginn nur die Monate vor der frühesten gespeicherten Option.
  // Dafür bekommt der gespeicherte Beginn eine eigene Stufe mit seiner gespeicherten Angabe, auch wenn sie dieselbe ist wie
  // die der neuen Monate (sonst trüge die neue Stufe „netto“ auch über die gespeicherten Monate).
  const earliest = earliestStoredOpted(f)
  const covering = earliest === null ? null : [...kept].reverse().find((s) => s.from <= earliest) ?? null
  const split = enteredNet && earliest !== null && covering !== null && covering.from < earliest && covering.treatment !== 'exempt'
    ? [...kept, { ...covering, from: earliest, amountsBasis: amountsBasisAt(f.storedVat, earliest) }].sort((a, b) => (a.from < b.from ? -1 : a.from > b.from ? 1 : 0))
    : kept
  const vat = enteredNet ? split.map((s) => (s.treatment !== 'exempt' && (earliest === null || s.from < earliest) ? { ...s, amountsBasis: 'net' as const } : s)) : kept
  // Beim Stellplatz bleiben die Bestätigungen, wie sie sind (`vatFormOf` legt sie alle in `keep`).
  const confirmations: VatConfirmation[] = mode === 'parking' ? [...f.keep.confirmations] : [
    ...f.keep.confirmations.filter((c) => c.year !== f.year),
    ...(f.usage === 'yes' ? [{ year: f.year, answer: 'yes' as const, areaM2: null, confirmedOn: f.confirmedOn }] : []),
    ...(f.usage === 'no' ? [{ year: f.year, answer: 'no' as const, areaM2: null, confirmedOn: f.savedNoOn !== '' ? f.savedNoOn : today }] : []),
  ].sort((a, b) => a.year - b.year)
  const invoiced: PrepaymentInvoicedStep[] = [
    ...f.keep.invoiced.filter((p) => !((p.scope ?? 'all') === 'all' && p.from === from)),
    ...(f.prepaymentInvoiced === '' ? [] : [{ from, answer: f.prepaymentInvoiced }]),
  ]
  return { body: { vat, vatConfirmations: listOrNull(confirmations), prepaymentInvoiced: listOrNull(invoiced), ...(enteredNet ? { vatEnteredNet: true as const } : {}) } }
}
