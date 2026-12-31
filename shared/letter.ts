// Das Anschreiben zur Abrechnung (#415): Bausteine, Platzhalter, Vorgabetexte und das Einsetzen der
// Werte. Eine Stelle für Server und Oberfläche: Der Server setzt die Werte ein und friert das Ergebnis
// mit dem Abschluss ein, die Oberfläche zeigt beim Bearbeiten dieselbe Vorschau, und beide prüfen
// mit derselben Funktion, ob ein Text nur bekannte Platzhalter enthält.
//
// Die Vorlagen sind bewusst ohne Logik: Ein Baustein ist Text mit Platzhaltern wie `{Betrag}`, mehr
// nicht. Welcher Baustein erscheint (Guthaben oder Nachzahlung, Anpassung oder keine), entscheidet
// Mietfuchs in `chooseLetterBlocks`. Beträge und Daten formatiert Mietfuchs.
import type { AdjustRules, LetterDates, CostItem, DepositEntry, InvoiceReason, LetterCorrection, LetterOffset, Statement, StatementCharge, LetterAdjustment, LetterAdjustmentMode, LetterBlock, LetterField, LetterTexts, Property, Settings, Settlement, StatementLetter, SuggestionScaling, TakenConflict, TakenStep, Tenancy, TenancyLetter, Unit, UnitKind } from './types.ts'
import { euro } from './costItem.ts'
import { DEFAULT_ADJUST_RULES, steppedSuggestion, withheldInfo } from './adjustRules.ts'
import { checkIban, formatIban } from './iban.ts'
import { depositState } from './deposit.ts'
import { depositMayPassToAcquirer } from './archive.ts'
import { effectiveLandlord, entranceOf, footerLine, premisesOf, recipientLines, returnLine, unitAddress } from './landlord.ts'
import { rateAtMonth } from './monthRate.ts'
import { secondPrepaymentLabel } from './heatingModel.ts'
import { addMonths, monthName } from './monthlyInfo.ts'
import { addDaysStrict } from './holidays.ts'
import { isNonResidential, unitNounOf } from './unitKind.ts'
import { creditDateOf, DEFAULT_ADJUST_FROM_MONTHS, FALLBACK_DEADLINE_DAYS, payDateOf } from './letterDates.ts'

export type LetterBlockInfo = { id: LetterBlock; label: string; when: string; multiline: boolean }

// In der Reihenfolge, in der sie im Brief stehen.
export const LETTER_BLOCKS: readonly LetterBlockInfo[] = [
  { id: 'subject', label: 'Betreff', when: 'immer, fett über der Anrede', multiline: false },
  { id: 'salutation', label: 'Anrede', when: 'immer', multiline: false },
  { id: 'intro', label: 'Einleitung', when: 'immer', multiline: true },
  { id: 'credit', label: 'Guthaben', when: 'nur bei einem Guthaben, solange das Mietverhältnis läuft', multiline: true },
  // #691: Nach dem Auszug gibt es keine nächste Mietzahlung, mit der sich verrechnen ließe.
  { id: 'creditMovedOut', label: 'Guthaben nach dem Auszug', when: 'nur bei einem Guthaben, wenn das Mietverhältnis im Zeitraum oder vor dem Brief endet', multiline: true },
  // #1013: nie vorgewählt; erscheint nur, wenn beim Mieter die Aufrechnung gewählt ist und sie möglich ist.
  { id: 'creditOffset', label: 'Guthaben mit Aufrechnung', when: 'nur bei einem Guthaben, wenn beim Mieter die Aufrechnung gewählt ist und am Tag des Briefs Grundmiete fälliger Monate offen ist', multiline: true },
  { id: 'backPayment', label: 'Nachzahlung', when: 'nur bei einer Nachzahlung', multiline: true },
  // #945: Zahlt der Mieter per SEPA-Lastschrift, kündigt dieser Baustein den Einzug an (die Abrechnung als Vorabankündigung).
  { id: 'backPaymentDebit', label: 'Nachzahlung bei Lastschrift', when: 'nur bei einer Nachzahlung, wenn der Mieter per Lastschrift zahlt (Zahlungsweg beim Mietverhältnis)', multiline: true },
  { id: 'balanced', label: 'Ausgeglichen', when: 'nur, wenn weder Nachzahlung noch Guthaben entsteht', multiline: true },
  { id: 'adjustSuggestion', label: 'Anpassung der Vorauszahlung (Vorschlag)', when: 'nur, wenn der Vorschlag von Mietfuchs angekündigt wird', multiline: true },
  { id: 'adjustCustom', label: 'Anpassung der Vorauszahlung (eigener Betrag)', when: 'nur, wenn ein eigener Betrag angekündigt wird', multiline: true },
  { id: 'receipts', label: 'Belegeinsicht', when: 'wenn keine Belegkopien mitgedruckt werden', multiline: true },
  { id: 'attachments', label: 'Belege beigefügt', when: 'wenn Belegkopien mitgedruckt werden', multiline: true },
  { id: 'closing', label: 'Schluss', when: 'immer', multiline: true },
  { id: 'greeting', label: 'Gruß', when: 'immer', multiline: false },
  { id: 'signature', label: 'Unterschrift', when: 'immer, unter dem Gruß', multiline: true },
  // #624: kein Absatz; steht im Zahlungs-QR-Code und im Kasten daneben (chooseLetterBlocks nimmt ihn nie auf)
  { id: 'paymentPurpose', label: 'Verwendungszweck (QR-Code)', when: 'nur bei einer Nachzahlung, im QR-Code; steht nicht im Brieftext', multiline: false },
]
export const LETTER_BLOCK_IDS: readonly LetterBlock[] = LETTER_BLOCKS.map((b) => b.id)
export const isLetterBlock = (x: unknown): x is LetterBlock => typeof x === 'string' && (LETTER_BLOCK_IDS as readonly string[]).includes(x)
export const blockLabel = (b: LetterBlock): string => LETTER_BLOCKS.find((x) => x.id === b)?.label ?? b

export type LetterFieldInfo = { id: LetterField; label: string; example: string; only?: readonly LetterBlock[] }

// #903: die Bitte um die Bankverbindung, wortgleich mit dem Satz vor #903 (ohne IBAN am Mietverhältnis), und mit IBAN deren
// Endung im Wortlaut des Briefs zur Kaution (client/src/depositLetter.ts). Beides setzt den Satz nach „überwiesen;“ fort.
export const ASK_ACCOUNT = 'bitte teilen Sie dafür Ihre Bankverbindung mit.'
// Durchsicht S2: nur bei einer gültigen IBAN; ein freier Text im Feld („siehe Mietvertrag“) ergäbe sonst eine falsche Endung.
export function tenantAccountText(iban: string | null | undefined): string {
  const check = checkIban(iban ?? '')
  const own = check.ok ? check.iban : ''
  return own === '' ? ASK_ACCOUNT : `als Ihre Bankverbindung ist das Konto mit der IBAN-Endung ${own.slice(-4)} hinterlegt. Bitte teilen Sie mit, falls der Betrag auf ein anderes Konto gehen soll.`
}
// #897 Punkt 2: der Satz zur Kaution nach dem Auszug. Bewusst ohne Rechtsfolge: Dass die Kaution auch eine Nachforderung aus
// der Abrechnung sichert, gilt nach BGH VIII ZR 71/05 nur ohne eingeschränkten Sicherungszweck und nicht für preisgebundenen
// Wohnraum (§ 9 Abs. 5 Satz 1 WoBindG); beides kennt Mietfuchs nicht. Deshalb kein Wort zu Verrechnung oder Einbehalt.
export const DEPOSIT_SENTENCE = 'Über Ihre Kaution wird gesondert abgerechnet.'
// #945: das Konto, von dem eingezogen wird. Mit gültiger IBAN am Mietverhältnis nur deren Endung (wie `tenantAccountText`).
export function debitAccountText(iban: string | null | undefined): string {
  const check = checkIban(iban ?? '')
  return check.ok ? `von Ihrem Konto mit der IBAN-Endung ${check.iban.slice(-4)}` : 'von Ihrem Konto'
}
// #945: der Tag des Einzugs einer Nachzahlung bei Lastschrift, gerechnet vom Datum des Briefs: die Zahlungsfrist (ohne
// Angabe 30 Tage), aber nie weniger als 14 Kalendertage. Die Vorabankündigung (Pre-Notification) muss nach dem SEPA-Regelwerk
// spätestens 14 Kalendertage vor dem Fälligkeitstag versandt sein, sofern Zahlungspflichtiger und Zahlungsempfänger nichts
// anderes vereinbart haben (SEPA Core Direct Debit Scheme Rulebook EPC016-06, Abschnitt 4.3 und PT-04.02; sie darf Teil einer
// Rechnung sein). Fällt der Tag nicht auf einen Bankarbeitstag, wird am nächsten verrechnet (dort Abschnitt 4.3.2); Mietfuchs
// verschiebt ihn deshalb nicht.
export const DEBIT_MIN_DAYS = 14
// #945: Zahlt der Mieter per Lastschrift? Dieselbe Regel für das Anschreiben (`lettersOf`) und die Rechnung, die im selben
// Vorgang entsteht (server/src/invoice.ts `issueForSettlement`).
export const paysByDebit = (tenancy: Partial<Pick<Tenancy, 'paymentMethod'>> | null | undefined): boolean => tenancy?.paymentMethod === 'lastschrift'
export function debitDateOf(letterDate: string, deadlineDays: number | null | undefined): string {
  const days = Math.max(deadlineDays && deadlineDays > 0 ? deadlineDays : 30, DEBIT_MIN_DAYS)
  return addDaysStrict(letterDate, days)
}

// #1049: Nennt das Anschreiben bei Überweisung `{Zahlungstag}`, die Zahlungsfrist in Tagen ab dem Datum des Briefs (wie
// `payDateOf`: ohne Angabe 30), sonst `null`. Für BT-20 der Rechnung (`issueForSettlement`); der Ergebniskasten fragt
// dieselbe Bedingung in `payOnOf` (client/src/letterView.ts) mit der Frist des Kastens. Bei Lastschrift gilt der eigene
// Baustein, der Text der Nachzahlung wird nicht gedruckt.
export function payDayDaysOf(letter: Partial<Pick<StatementLetter, 'texts' | 'values' | 'debit'>> | null | undefined): number | null {
  if (!letter || letter.debit === true || letter.texts?.backPayment?.includes('{Zahlungstag}') !== true) return null
  const days = Number(letter.values?.Zahlungsfrist)
  return days > 0 ? days : FALLBACK_DEADLINE_DAYS
}

// Die feste Liste der Platzhalter. `only`: nur in diesen Bausteinen (der neue Betrag gibt es nur, wo
// eine Anpassung angekündigt wird). `example` füllt die Vorschau der Vorlage ohne einen Mieter.
export const LETTER_FIELDS: readonly LetterFieldInfo[] = [
  { id: 'Name', label: 'Name des Mieters', example: 'Erika Mustermann' },
  { id: 'Wohnung', label: 'Wohnung', example: 'EG links' },
  { id: 'Objekt', label: 'Objekt', example: 'Lindenweg 12' },
  { id: 'Abrechnung', label: 'Bezeichnung der Abrechnung', example: 'Betriebskostenabrechnung 2025' },
  { id: 'Zeitraum', label: 'Zeitraum des Mieters', example: '01.01.2025 – 31.12.2025' },
  { id: 'Kosten', label: 'Ihre Kosten', example: '1.240,00 €' },
  { id: 'Vorauszahlungen', label: 'Ihre Vorauszahlungen', example: '1.200,00 €' },
  { id: 'Betrag', label: 'Betrag der Nachzahlung oder des Guthabens', example: '40,00 €' },
  { id: 'Zahlungsfrist', label: 'Zahlungsfrist in Tagen', example: '30' },
  { id: 'IBAN', label: 'IBAN des Vermieters', example: 'DE02 1203 0000 0000 2020 51' },
  { id: 'Konto', label: '„auf das Konto …“ samt Kontoinhaber, leer ohne IBAN', example: 'auf das Konto DE02 1203 0000 0000 2020 51 (Max Vermieter)' },
  { id: 'Vermieter', label: 'Name des Vermieters', example: 'Max Vermieter' },
  // Teil 2: die Anrede beim Mietverhältnis, ohne Angabe „Guten Tag {Name},“.
  { id: 'Anrede', label: 'Anrede beim Mietverhältnis, sonst „Guten Tag {Name},“', example: 'Guten Tag Erika Mustermann,' },
  // #1011: die Mieternummer beim Mietverhältnis, leer ohne; etwa im Verwendungszweck, damit die Zahlung zuzuordnen ist.
  { id: 'Mieternummer', label: 'Mieternummer beim Mietverhältnis, leer ohne', example: '4711' },
  { id: 'Vorauszahlungsart', label: 'Art der Vorauszahlung', example: 'monatliche Betriebskostenvorauszahlung', only: ['adjustSuggestion', 'adjustCustom'] },
  // #762: die Rate im Monat vor der neuen Vorauszahlung (`prepaymentBeforeFrom`), nicht die am Ende des Zeitraums
  { id: 'VorauszahlungBisher', label: 'monatliche Vorauszahlung bisher (im Monat vor der neuen)', example: '100,00 €' },
  { id: 'VorauszahlungNeu', label: 'monatliche Vorauszahlung neu', example: '105,00 €', only: ['adjustSuggestion', 'adjustCustom'] },
  // #317: der Monat, ab dem die neue Vorauszahlung gilt („Januar 2027“).
  { id: 'AnpassungAb', label: 'Monat, ab dem die neue Vorauszahlung gilt', example: 'Januar 2027', only: ['adjustSuggestion', 'adjustCustom'] },
  { id: 'Grundlage', label: 'Wie der Vorschlag entsteht', example: 'ein Zwölftel Ihrer Jahreskosten, gerundet', only: ['adjustSuggestion'] },
  // #704: nur bei zwei Staffeln (Heizung und übrige Betriebskosten) in einer Gesamtabrechnung, sonst leer.
  { id: 'Aufteilung', label: 'Satz zu den Teilen für Heizung und übrige Betriebskosten, leer ohne getrennte Vorauszahlung', example: 'Davon entfallen 125,00 € auf Heizung und Warmwasser (bisher 120,00 €) und 167,00 € auf die übrigen Betriebskosten (bisher 180,00 €).', only: ['adjustSuggestion', 'adjustCustom'] },
  { id: 'AnzahlBelege', label: 'Zahl der beigefügten Belege', example: '3 Belege', only: ['attachments'] },
  { id: 'Datum', label: 'Datum des Briefs', example: '15.03.2026' },
  // #316 (S1-6b): nur bei einem Mieter mit Umsatzsteuer gefüllt, sonst leer (wie {Konto} ohne IBAN). Die Nummer entsteht mit
  // dem Abschluss, die Steuernummer kommt vom Objekt, sonst aus den Einstellungen.
  { id: 'Rechnungsnummer', label: 'Nummer der Rechnung, leer ohne Umsatzsteuer oder vor dem Abschluss', example: 'LW-2026-B-0001' },
  { id: 'SteuernummerVermieter', label: 'Ihre Steuernummer oder USt-IdNr., leer ohne Umsatzsteuer', example: '12/345/67890' },
  { id: 'ErgebnisNetto', label: 'Nachzahlung oder Guthaben netto, leer ohne Umsatzsteuer; in anderer Richtung als das Ergebnis mit eigenem Wort', example: '100,00 €' },
  { id: 'ErgebnisUmsatzsteuer', label: 'Umsatzsteuer in der Nachzahlung oder im Guthaben, leer ohne Umsatzsteuer; in anderer Richtung als das Ergebnis mit eigenem Wort', example: '19,00 €' },
  // #903: Mit IBAN am Mietverhältnis nur deren letzte vier Stellen, nie die ganze (wie der Brief zur Kaution).
  { id: 'BankverbindungMieter', label: 'Bankverbindung des Mieters, setzt einen Satz nach „;“ fort und beginnt klein: Endung der beim Mietverhältnis hinterlegten IBAN mit der Bitte um Nachricht bei einem anderen Konto, sonst die Bitte um die Bankverbindung', example: ASK_ACCOUNT, only: ['creditMovedOut'] },
  // #897: nur nach dem Auszug und solange eine Kaution in Geld nicht abgerechnet ist, sonst leer.
  { id: 'Kaution', label: 'Satz zur Kaution nach dem Auszug, leer ohne Kaution in Geld, die noch nicht abgerechnet ist', example: DEPOSIT_SENTENCE, only: ['creditMovedOut', 'creditOffset', 'backPayment', 'backPaymentDebit', 'balanced'] },
  // #945: nur bei Lastschrift. Der Tag entsteht beim Druck aus dem Datum des Briefs (`debitDateOf`).
  { id: 'Einzugstag', label: 'Tag des Einzugs: Datum des Briefs plus Zahlungsfrist oder die Tage der Vorlage, mindestens 14 Tage', example: '14.04.2026', only: ['backPaymentDebit'] },
  // #1038: wahlweise ein festes Datum statt der Frist nach Zugang, gerechnet vom Datum des Briefs (shared/letterDates.ts).
  { id: 'Zahlungstag', label: 'Tag, bis zu dem die Nachzahlung zu zahlen ist: Datum des Briefs plus Zahlungsfrist', example: '14.04.2026', only: ['backPayment'] },
  { id: 'Erstattungstag', label: 'Tag, an dem das Guthaben erstattet wird: Datum des Briefs plus die Tage der Vorlage, sonst die Zahlungsfrist', example: '14.04.2026', only: ['credit', 'creditMovedOut'] },
  { id: 'Einzugskonto', label: '„von Ihrem Konto“, mit hinterlegter IBAN des Mieters samt deren letzten vier Stellen', example: 'von Ihrem Konto mit der IBAN-Endung 3000', only: ['backPaymentDebit'] },
  // #1013: nur bei gewählter Aufrechnung.
  { id: 'Aufrechnung', label: 'die aufgerechneten Monate mit Beträgen, älteste zuerst', example: 'für Februar 2026 in Höhe von 500,00 €', only: ['creditOffset'] },
  { id: 'AufrechnungRest', label: 'Satz zum Rest: was vom Guthaben erstattet wird (nach dem Auszug mit der Bankverbindung des Mieters) oder was an Grundmiete offen bleibt, mit Frist und Konto', example: 'Den verbleibenden Betrag von 40,00 € erstatte ich Ihnen.', only: ['creditOffset'] },
]
export const LETTER_FIELD_IDS: readonly LetterField[] = LETTER_FIELDS.map((f) => f.id)
const isField = (x: string): x is LetterField => (LETTER_FIELD_IDS as readonly string[]).includes(x)
// Diese beiden setzt erst der Druck ein: das Datum des Briefs (Versanddatum, sonst der Tag des Drucks)
// und die Zahl der mitgedruckten Belege. Im eingefrorenen Text bleiben sie Platzhalter.
// `Einzugstag` (#945) hängt am Datum des Briefs und entsteht deshalb ebenso erst dort.
// `Zahlungstag` und `Erstattungstag` (#1038) ebenso.
export const RENDER_FIELDS: readonly LetterField[] = ['Datum', 'AnzahlBelege', 'Einzugstag', 'Zahlungstag', 'Erstattungstag']
// Die vier Platzhalter der Umsatzsteuer (#316) zeigt der Vorlagen-Editor nur, wo es Umsatzsteuer gibt (Durchsicht von
// S1-6b, K4): sonst stünden bei jedem Vermieter vier Chips, die immer leer bleiben.
export const VAT_LETTER_FIELDS: readonly LetterField[] = ['Rechnungsnummer', 'SteuernummerVermieter', 'ErgebnisNetto', 'ErgebnisUmsatzsteuer']
export const fieldsFor = (b: LetterBlock, vat = true): LetterFieldInfo[] =>
  LETTER_FIELDS.filter((f) => (!f.only || f.only.includes(b)) && (vat || !VAT_LETTER_FIELDS.includes(f.id)))
// Objekt und Mieter: ein Mietverhältnis mit Steuerstaffel (eine Stufe, die nicht steuerfrei ist).
export const letterVatFieldsFor = (tenancies: readonly Pick<Tenancy, 'vat'>[]): boolean =>
  tenancies.some((t) => (t.vat ?? []).some((s) => s.treatment !== 'exempt'))
// Vorlage aller Objekte: Die Einstellungen kennen die Mietverhältnisse anderer Objekte nicht; maßgeblich ist, ob die
// Einstellungen oder ein Objekt einen Status mit Umsatzsteuer tragen (Regelbesteuerung). Ohne ihn rechnet kein Mieter Steuer.
export const installationVatFields = (settings: Pick<Settings, 'vatStatus'>, properties: readonly Pick<Property, 'vatStatus'>[]): boolean =>
  [settings.vatStatus, ...properties.map((p) => p.vatStatus)].some((steps) => (steps ?? []).some((s) => s.status === 'regular'))
// `Aufteilung` (#704) ist im Beispiel leer: Der Satz steht nur bei getrennter Vorauszahlung im Brief, und die Vorschau der
// Vorlage zeigte ihn sonst jedem (Durchsicht von Teil 2, K5).
// Die Angaben zur Umsatzsteuer (#316) sind im Beispiel ebenso leer: Die meisten Vermieter haben keine.
// `Kaution` (#897) ebenso: Wer keinen ausgezogenen Mieter hat, soll in der Vorlage nichts davon sehen.
export const SAMPLE_LETTER_VALUES = { ...Object.fromEntries(LETTER_FIELDS.map((f) => [f.id, f.example])), Aufteilung: '', Rechnungsnummer: '', SteuernummerVermieter: '', ErgebnisNetto: '', ErgebnisUmsatzsteuer: '', Kaution: '' } as Record<LetterField, string>
// Werte eines vorher eingefrorenen Anschreibens kennen die neueren Platzhalter nicht; in einer Vorschau stünden sie sonst
// nackt. Dann gilt, was ohne Angabe gedruckt würde.
export const withLaterFields = (values: Partial<Record<LetterField, string>>): Partial<Record<LetterField, string>> =>
  ({ ...values, Aufteilung: values.Aufteilung ?? '', BankverbindungMieter: values.BankverbindungMieter ?? ASK_ACCOUNT, Kaution: values.Kaution ?? '', Einzugskonto: values.Einzugskonto ?? debitAccountText(null), Aufrechnung: values.Aufrechnung ?? '', AufrechnungRest: values.AufrechnungRest ?? '', Mieternummer: values.Mieternummer ?? '' })

// Die Vorgaben von Mietfuchs, gesiezt. Wo es den Satz schon vor #415 unter der Aufstellung gab, ist
// er wortgleich übernommen (Zahlung, Frist und Konto, Erstattung, § 560 Abs. 4 BGB, Belegeinsicht);
// eine vorher abgeschlossene Abrechnung druckt sich so wie bisher (letter.test.ts). Seit #317 nennt die Anpassung
// statt „ab dem übernächsten Monat“ den Monat; eingefrorene Anschreiben behalten ihren Text.
export const DEFAULT_LETTER_TEXTS: Record<LetterBlock, string> = {
  subject: '{Abrechnung}, Wohnung {Wohnung}',
  // Seit Teil 2 über {Anrede}: ohne Anrede beim Mietverhältnis ergibt das wie vorher „Guten Tag {Name},“.
  salutation: '{Anrede}',
  intro: 'mit diesem Schreiben erhalten Sie die Abrechnung für den Zeitraum {Zeitraum}. Die Aufstellung auf den folgenden Seiten zeigt die Kosten, wie sie verteilt sind, und Ihren Anteil.',
  credit: 'Es ergibt sich ein Guthaben von {Betrag}. Der Betrag wird Ihnen erstattet bzw. mit der nächsten Mietzahlung verrechnet.',
  // #691: Wer ausgezogen ist, zahlt keine Miete mehr; das Guthaben wird überwiesen, und dafür fehlt meist das Konto.
  // #903: `{BankverbindungMieter}` nennt die Endung der IBAN des Mieters; ohne sie steht wortgleich die Bitte von vorher.
  // #897: `{Kaution}` ist leer, solange das Mietverhältnis läuft oder keine Kaution in Geld offen ist, und nimmt dann das
  // Leerzeichen davor mit: Der Satz bleibt wortgleich.
  creditMovedOut: 'Es ergibt sich ein Guthaben von {Betrag}. Da Ihr Mietverhältnis beendet ist, wird es Ihnen überwiesen; {BankverbindungMieter} {Kaution}',
  backPayment: 'Es ergibt sich eine Nachzahlung von {Betrag}. Bitte überweisen Sie den Betrag innerhalb von {Zahlungsfrist} Tagen nach Zugang dieser Abrechnung {Konto}. {Kaution}',
  // #945: Betrag und Tag machen die Abrechnung zur Vorabankündigung des Einzugs (SEPA-Regelwerk, PT-04.02).
  backPaymentDebit: 'Es ergibt sich eine Nachzahlung von {Betrag}. Sie wird am {Einzugstag} per Lastschrift {Einzugskonto} eingezogen. Bitte melden Sie vorher eine geänderte Bankverbindung. {Kaution}',
  // #1013: Erklärung der Aufrechnung (§ 388 BGB) mit Monat und Betrag je Monat; die Forderung des Vermieters ist nur die
  // Grundmiete, nie eine Vorauszahlung (nach Abrechnungsreife nicht mehr einzeln zu verlangen, BGH VIII ZR 258/09).
  // Durchsicht S5: `{Kaution}` wie bei `creditMovedOut`, denn nach dem Auszug ersetzt dieser Baustein jenen.
  creditOffset: 'Es ergibt sich ein Guthaben von {Betrag}. Gegen Ihren Anspruch darauf rechne ich hiermit mit der offenen Grundmiete {Aufrechnung} auf. {AufrechnungRest} {Kaution}',
  balanced: 'Ihre Vorauszahlungen decken Ihre Kosten genau; es ergibt sich weder eine Nachzahlung noch ein Guthaben. {Kaution}',
  // `{Aufteilung}` (#704) ist ohne getrennte Vorauszahlung leer und nimmt dann das Leerzeichen davor mit: Der Satz bleibt wortgleich.
  adjustSuggestion: 'Auf Basis dieser Abrechnung wird die {Vorauszahlungsart} gemäß § 560 Abs. 4 BGB ab {AnpassungAb} auf {VorauszahlungNeu} angepasst ({Grundlage}). {Aufteilung}',
  adjustCustom: 'Auf Basis dieser Abrechnung wird die {Vorauszahlungsart} gemäß § 560 Abs. 4 BGB ab {AnpassungAb} auf {VorauszahlungNeu} angepasst. {Aufteilung}',
  receipts: 'Die zugrunde liegenden Belege können nach Terminvereinbarung eingesehen werden.',
  attachments: 'Kopien der zugrunde liegenden Belege sind als Anlage beigefügt ({AnzahlBelege}).',
  closing: 'Für Rückfragen stehe ich Ihnen gern zur Verfügung.',
  greeting: 'Mit freundlichen Grüßen',
  signature: '{Vermieter}',
  // #624: Name vorn, denn gekürzt wird vom Ende her (höchstens 140 Zeichen im Code)
  paymentPurpose: '{Name}, {Wohnung}, {Abrechnung}',
}

export const LETTER_TEXT_MAX = 2000

// Was an einem Text nicht stimmt, als ganze Sätze: unbekannte Platzhalter, Platzhalter, die es in
// diesem Baustein nicht gibt, und einzelne geschweifte Klammern. Ein unbekannter Platzhalter wird nie
// still leer gedruckt; er ist eine Meldung am Feld und beim Speichern eine 400.
export function templateProblems(block: LetterBlock, text: string): string[] {
  const out: string[] = []
  if (text.length > LETTER_TEXT_MAX) out.push(`Der Text ist zu lang (höchstens ${LETTER_TEXT_MAX.toLocaleString('de-DE')} Zeichen).`)
  for (const m of text.matchAll(/\{([^{}]*)\}/g)) {
    const name = m[1] ?? ''
    if (!isField(name)) {
      out.push(`Den Platzhalter {${name}} gibt es nicht. Wählen Sie einen aus der Liste unter dem Feld.`)
      continue
    }
    const info = LETTER_FIELDS.find((f) => f.id === name)
    if (info?.only && !info.only.includes(block)) out.push(`Den Platzhalter {${name}} gibt es im Baustein „${blockLabel(block)}“ nicht.`)
  }
  const rest = text.replace(/\{[^{}]*\}/g, '')
  if (/[{}]/.test(rest)) out.push('Geschweifte Klammern stehen nur um einen Platzhalter, etwa {Betrag}.')
  return [...new Set(out)]
}

// Setzt die Werte ein. Platzhalter ohne Wert in `values` bleiben stehen (so bleiben `{Datum}` und
// `{AnzahlBelege}` für den Druck). Ein leerer Wert nimmt das Leerzeichen davor mit: „nach Zugang
// dieser Abrechnung {Konto}.“ ergibt ohne IBAN „nach Zugang dieser Abrechnung.“, wie bisher.
//
// Geschweifte Klammern in einem Wert (ein Name wie „Max {Datum}“) werden maskiert, damit sie im zweiten
// Durchgang beim Druck nie als Platzhalter gelesen werden (Durchsicht K2); `unmaskLetterText` stellt sie
// für die Anzeige wieder her.
const MASK_OPEN = '\uE000'
const MASK_CLOSE = '\uE001'
const mask = (v: string): string => v.replace(/\{/g, MASK_OPEN).replace(/\}/g, MASK_CLOSE)
export const unmaskLetterText = (t: string): string => t.replace(/\uE000/g, '{').replace(/\uE001/g, '}')
export function resolveTemplate(text: string, values: Partial<Record<LetterField, string>>): string {
  return text
    .replace(/( ?)\{([^{}]*)\}/g, (whole, space: string, name: string) => {
      if (!isField(name)) return whole
      const value = values[name]
      if (value === undefined) return whole
      return value === '' ? '' : `${space}${mask(value)}`
    })
    .trim()
}

// Die Ebenen übereinander: Vorgaben von Mietfuchs, Installation, Objekt, Mieter. Je Baustein gilt die
// oberste Ebene, die ihn führt; ein leerer Text gilt (bewusst weggelassen).
export function mergeLetterTexts(...layers: (LetterTexts | null | undefined)[]): Record<LetterBlock, string> {
  const out = { ...DEFAULT_LETTER_TEXTS }
  for (const layer of layers) {
    if (!layer) continue
    for (const b of LETTER_BLOCK_IDS) {
      const t = layer[b]
      if (typeof t === 'string') out[b] = t
    }
  }
  return out
}

const fmtDate = (iso: string): string => {
  const [y, m, d] = iso.split('-')
  return `${d}.${m}.${y}`
}

// „Betriebskosten 2026, darin Heiz- und Warmwasserkosten 01.05.2025–30.04.2026“ (Heizung PR 5, 3.1).
// Steht hier, weil Druckkopf und Betreff des Anschreibens dieselbe Bezeichnung tragen.
// #1081: „Betriebskostenabrechnung“ wie § 556 BGB und die BetrKV; bis dahin hieß sie „Nebenkostenabrechnung“. `legacy`
// nur für den Nachdruck einer vor BETRIEBSKOSTEN_SINCE abgeschlossenen Abrechnung (`printedSettlementTitle`): Sie behält
// ihren Wortlaut.
export const SETTLEMENT_WORD = 'Betriebskostenabrechnung'
export const LEGACY_SETTLEMENT_WORD = 'Nebenkostenabrechnung'
export function settlementTitle(s: Pick<Settlement, 'period' | 'heatingPeriods' | 'scope'>, legacy = false): string {
  if (s.scope?.kind === 'heating') return `Heizkostenabrechnung ${s.period.label}`
  const other = (s.heatingPeriods ?? []).filter((h) => !(h.period.from === s.period.from && h.period.to === s.period.to))
  if (other.length === 0) return `${legacy ? LEGACY_SETTLEMENT_WORD : SETTLEMENT_WORD} ${s.period.label}`
  return `Betriebskosten ${s.period.label}, darin Heiz- und Warmwasserkosten ${other.map((h) => `${fmtDate(h.period.from)}–${fmtDate(h.period.to)}`).join(' und ')}`
}

// #1081: Die Bezeichnung im Druck (Kopf der Aufstellung, Titel und damit Dateiname im Druckdialog, Anlagen). Offen die
// heutige. Abgeschlossen entscheidet zuerst der eingefrorene Titel ({Abrechnung} des Anschreibens), denn er stand so auf
// dem versandten Papier: beginnt er mit SETTLEMENT_WORD, ist der Wortlaut neu, mit LEGACY_SETTLEMENT_WORD alt. Nur wo er
// nichts sagt (Heizkostenabrechnung, „Betriebskosten …, darin“, kein Anschreiben vor #415) die Version, mit der
// abgeschlossen wurde (`mietfuchsVersion` des eingefrorenen Stands, frozenStand.ts): vor BETRIEBSKOSTEN_SINCE oder ohne
// Angabe (vor #759) druckt sie sich wie damals, mit „Nebenkostenabrechnung“ im Kopf und an den Anlagen.
export const BETRIEBSKOSTEN_SINCE = [0, 27, 0] as const
// Vom Anschreiben genügt der eingefrorene Titel.
type PrintedSource = Pick<Settlement, 'period' | 'heatingPeriods' | 'scope' | 'closed' | 'mietfuchsVersion'> & {
  letters?: Readonly<Record<string, { values: { Abrechnung?: string } }>>
}
// Nur die drei Zahlen zählen: Eine Vorabversion von 0.27.0 kennt die Änderung schon.
export function closedBeforeBetriebskosten(version: string | undefined): boolean {
  const m = /^v?(\d+)\.(\d+)\.(\d+)/.exec(version ?? '')
  if (!m) return true
  const core = [Number(m[1]), Number(m[2]), Number(m[3])]
  for (let i = 0; i < 3; i++) {
    const [have, need] = [core[i] ?? 0, BETRIEBSKOSTEN_SINCE[i] ?? 0]
    if (have !== need) return have < need
  }
  return false
}
const frozenTitleOf = (s: PrintedSource, tenancyId?: string): string | undefined => {
  if (!s.closed) return undefined
  const letters = s.letters ?? {}
  const letter = tenancyId !== undefined ? letters[tenancyId] : Object.values(letters)[0]
  const title = letter?.values.Abrechnung
  return title === undefined || title === '' ? undefined : title
}
// Integrationsdurchsicht 0.27.0, M1: auch für die Sätze, die LegacyStatement.tsx live erzeugt (`adjustedPrepaymentLabel`).
export const printedLegacyWording = (s: PrintedSource): boolean => {
  if (!s.closed) return false
  const title = frozenTitleOf(s)
  if (title?.startsWith(SETTLEMENT_WORD)) return false
  if (title?.startsWith(LEGACY_SETTLEMENT_WORD)) return true
  return closedBeforeBetriebskosten(s.mietfuchsVersion)
}
export function printedSettlementTitle(s: PrintedSource, tenancyId?: string): string {
  return frozenTitleOf(s, tenancyId) ?? settlementTitle(s, printedLegacyWording(s))
}
// Das Wort allein, für „Anlage 1 zur Betriebskostenabrechnung 2025“; vorher stand dort immer „Nebenkostenabrechnung“.
export const printedSettlementWord = (s: PrintedSource): string =>
  printedLegacyWording(s) ? LEGACY_SETTLEMENT_WORD : s.scope?.kind === 'heating' ? 'Heizkostenabrechnung' : SETTLEMENT_WORD

// Welche Vorauszahlung angepasst wird (Heizung PR 5): in der Heizkostenabrechnung die Heizvorauszahlung,
// bei getrennt abgerechneter Heizung die übrigen Betriebskosten (#1081: vorher „Nebenkosten“; eingefrorene Anschreiben behalten es).
// `legacy` (`printedLegacyWording`) für den Nachdruck ohne eingefrorenes Anschreiben (LegacyStatement.tsx): der Wortlaut von damals.
export const adjustedPrepaymentLabel = (st: { scope?: 'all' | 'heating' }, separate: boolean, legacy = false): string => {
  const word = legacy ? 'Nebenkosten' : 'Betriebskosten'
  return st.scope === 'heating' ? 'monatliche Heizkostenvorauszahlung' : separate ? `monatliche Vorauszahlung für die übrigen ${word} (ohne Heizung)` : `monatliche ${word}vorauszahlung`
}

// Wie der Vorschlag für die neue Vorauszahlung (§ 560 Abs. 4 BGB) entsteht (#134). Bei Einzug im
// Jahr ist der Anteil zuerst auf ein volles Jahr hochgerechnet; der Satz sagt das, sonst ergäbe ein
// Zwölftel der angezeigten Kosten nicht den angezeigten Betrag (zweite Browserabnahme).
// Der Satz folgt dem, wie der Vorschlag wirklich gerechnet ist (#691, `suggestionScaling` aus calc.ts), nicht dem
// Zeitraum: Im Rumpf rechnet calc.ts je Position nach ihrem Leistungszeitraum hoch, eine Position ohne gilt als
// Jahresbetrag (`annualFactors`). `none`: nichts hochgerechnet, der Vorschlag ist das gerundete Zwölftel der Kosten.
// `days`: alles im Maß „ein Jahr durch die Tage des Mieters“, der Satz mit den Tagen geht auf. `mixed`: Positionen in
// verschiedenem Maß; der Satz behauptet dann keine Rechnung, die nicht aufgeht. Ohne die Angabe (ein vorher
// eingefrorener Stand, LegacyStatement.tsx) gilt die frühere Regel nach den Tagen, wortgleich.
export const SUGGESTION_BASIS_PLAIN = 'ein Zwölftel Ihrer Jahreskosten, gerundet'
export const SUGGESTION_BASIS_MIXED = 'Kosten, die nur einen Teil des Jahres betreffen, auf ein volles Jahr hochgerechnet, von der Summe ein Zwölftel, gerundet'
export function suggestionBasis(st: { days: number; suggestionScaling?: SuggestionScaling }, daysInYear: number): string {
  const scaling: SuggestionScaling = st.suggestionScaling ?? (st.days < daysInYear ? 'days' : 'none')
  if (scaling === 'mixed') return SUGGESTION_BASIS_MIXED
  return scaling === 'days'
    ? `Ihr Anteil für ${st.days} Tage, auf ein volles Jahr hochgerechnet, davon ein Zwölftel, gerundet`
    : SUGGESTION_BASIS_PLAIN
}

// Was das Anschreiben eines Mieters an Werten braucht. Gerechnet wird hier nichts: Die Zahlen kommen
// aus der Abrechnung, Vermieter und IBAN aus Objekt bzw. Einstellungen.
export type LetterFacts = {
  tenantName: string
  unitName: string
  propertyName: string
  title: string
  periodStart: string
  periodEnd: string
  totalShareCents: number
  prepaymentCents: number
  balanceCents: number
  paymentDeadlineDays: number
  iban: string
  landlordName: string
  prepaymentKind: string
  prepaymentBeforeCents: number | null
  basis: string
  // #704: die bisherige Heizvorauszahlung im selben Monat wie `prepaymentBeforeCents`, wenn das Mietverhältnis zwei Staffeln
  // führt und der neue Betrag beiden gilt; sonst `null` (dann nennt der Brief keine Teile).
  heatingBeforeCents?: number | null
  // #712: Die zweite Vorauszahlung deckt laut Heizanlage auch Wasser/Abwasser (`Statement.secondPrepaymentCoversWater`);
  // der Satz zu den Teilen nennt sie dann so.
  secondPrepaymentCoversWater?: boolean
  // Die Anrede beim Mietverhältnis (Teil 2); leer heißt „Guten Tag {Name},“.
  salutation?: string
  // #316 (S1-6b): Was der Mieter trägt (`Statement.charge`), nur bei einem Mieter mit Umsatzsteuer. Dann nennt `{Kosten}`
  // die Kosten samt Umsatzsteuer, `{ErgebnisNetto}`/`{ErgebnisUmsatzsteuer}` das Ergebnis getrennt.
  charge?: StatementCharge
  // Die Staffel der Vorauszahlung ist netto geführt (`Statement.prepaymentBasis 'net'`): Neue und bisherige Beträge stehen
  // mit „zuzüglich Umsatzsteuer“.
  netBasis?: boolean
  invoiceNumber?: string
  taxNumber?: string
  // #903: die beim Mietverhältnis hinterlegte IBAN des Mieters; der Brief nennt nur ihre Endung.
  tenantIban?: string
  // #1011: die Mieternummer beim Mietverhältnis (`{Mieternummer}`)
  tenantNumber?: string
  // #897: Das Mietverhältnis ist beendet, und eine Kaution in Geld ist noch nicht abgerechnet (`depositOpen`).
  depositOpen?: boolean
  // #945: Der Mieter zahlt per Lastschrift; nur dann trägt das Anschreiben `{Einzugskonto}`.
  debit?: boolean
  // #1013: die Aufrechnung, wenn gewählt und möglich (`offsetOf`); nur dann tragen `{Aufrechnung}` und `{AufrechnungRest}` Text.
  offset?: LetterOffset
  // #1013, Durchsicht S5: Das Mietverhältnis ist beendet (`endedBy`); der Rest eines Guthabens wird dann überwiesen.
  ended?: boolean
}

// #1013: Die Aufrechnung eines Guthabens gegen offene Grundmiete fälliger Monate. Nur bei einem Guthaben und offener
// Grundmiete; die Monate älteste zuerst, je Monat höchstens die offene Grundmiete, bis das Guthaben aufgebraucht ist. Der
// Vermieter bestimmt als Aufrechnender, welche Forderung erlischt (§ 396 Abs. 1 Satz 1 BGB); die älteste zuerst folgt der
// Regel des § 366 Abs. 2 BGB, die sonst gälte. `null`: keine Aufrechnung.
// #1013, Durchsicht S4a: Die Aufrechnung gegen den Anspruch auf ein Guthaben ist ausgeschlossen, wenn er unpfändbar ist
// (§ 394 Satz 1 BGB); unpfändbar ist die Erstattung, wenn sie bei einem Bezieher von Bürgergeld die Leistungen für die
// Unterkunft mindert (BGH, IX ZR 310/12). Mietfuchs weiß nicht, woher die Miete kommt; der Vermieter bestätigt es vor der
// Wahl, gespeichert mit ihr.
export const OFFSET_BENEFITS_CONFIRMATION = 'Der Mieter bezieht kein Bürgergeld und keine Sozialhilfe für die Unterkunft, und die Miete kommt nicht vom Jobcenter oder Sozialamt.'
export const OFFSET_BENEFITS_EXCLUDED = 'Ohne diese Bestätigung lässt sich die Aufrechnung nicht wählen: Bezieht der Mieter Leistungen für die Unterkunft, ist sie ausgeschlossen (§ 394 Satz 1 BGB; BGH, IX ZR 310/12).'

export function offsetOf(creditCents: number, open: readonly { month: string; cents: number }[] | undefined): LetterOffset | null {
  if (creditCents <= 0 || open === undefined) return null
  const sorted = open.filter((o) => o.cents > 0 && isMonthKey(o.month)).slice().sort((a, b) => (a.month < b.month ? -1 : a.month > b.month ? 1 : 0))
  const months: LetterOffset['months'] = []
  let left = creditCents
  for (const o of sorted) {
    if (left <= 0) break
    const cents = Math.min(left, o.cents)
    months.push({ month: o.month, cents })
    left -= cents
  }
  if (months.length === 0) return null
  const cents = creditCents - left
  const openAfterCents = sorted.reduce((a, o) => a + o.cents, 0) - cents
  return { months, cents, creditCents, openAfterCents }
}
// #1013: „für Januar 2026 in Höhe von 500,00 € und für Februar 2026 in Höhe von 200,00 €“
export const offsetMonthsText = (o: LetterOffset): string =>
  joinWithAnd(o.months.map((m) => `für ${monthName(m.month)} in Höhe von ${euro(m.cents)}`))
const joinWithAnd = (parts: readonly string[]): string =>
  parts.length <= 1 ? parts[0] ?? '' : `${parts.slice(0, -1).join(', ')} und ${parts[parts.length - 1]}`
// #1013: der Satz zum Rest. Bleibt Guthaben, wird es erstattet; bleibt Grundmiete offen, nennt der Satz den Betrag (die
// Aufrechnung tilgt nur, soweit sich die Forderungen decken, § 389 BGB); sonst gleichen sich beide aus. Durchsicht S5: nach
// dem Auszug mit der Bankverbindung des Mieters wie `creditMovedOut`, ein offener Rest mit Frist und Konto wie `backPayment`.
export function offsetRestText(o: LetterOffset, to: { ended?: boolean, tenantIban?: string | undefined, deadlineDays?: number, account?: string } = {}): string {
  const credit = o.creditCents - o.cents
  if (credit > 0) return to.ended === true
    ? `Den verbleibenden Betrag von ${euro(credit)} überweise ich Ihnen; ${tenantAccountText(to.tenantIban)}`
    : `Den verbleibenden Betrag von ${euro(credit)} erstatte ich Ihnen.`
  if (o.openAfterCents > 0) return `Von der offenen Grundmiete bleiben danach ${euro(o.openAfterCents)} offen. Bitte überweisen Sie diesen Betrag innerhalb von ${to.deadlineDays || 30} Tagen nach Zugang dieses Schreibens${to.account ? ` ${to.account}` : ''}.`
  return 'Damit sind Ihr Guthaben und die genannte Miete ausgeglichen.'
}

// Die Anrede im Brief (Teil 2): die beim Mietverhältnis eingetragene, sonst wie bisher „Guten Tag {Name},“.
// Ohne Satzzeichen am Ende kommt ein Komma dazu; „Sehr geehrte Frau Becker“ wird so zu einer Briefanrede.
export function salutationOf(tenantName: string, own: string | null | undefined): string {
  const text = (own ?? '').trim()
  if (text === '') return `Guten Tag ${tenantName},`
  return /[,.!?:;]$/.test(text) ? text : `${text},`
}

// #704: der Satz zu den beiden Teilen. „bisher“ steht nur, wenn die bisherigen Beträge bekannt sind.
// `coversWater` (#712): Der zweite Teil gilt auch Wasser/Abwasser und heißt dann so (`secondPrepaymentLabel`).
export function splitSentence(newCents: number, heatingCents: number, beforeCents: number | null, heatingBeforeCents: number | null, coversWater = false): string {
  const was = (cents: number | null): string => (cents === null ? '' : ` (bisher ${euro(cents)})`)
  const restBefore = beforeCents === null || heatingBeforeCents === null ? null : beforeCents - heatingBeforeCents
  return `Davon entfallen ${euro(heatingCents)} auf ${secondPrepaymentLabel(coversWater)}${was(heatingBeforeCents)} und ${euro(newCents - heatingCents)} auf die übrigen Betriebskosten${was(restBefore)}.`
}

type PrintField = 'Datum' | 'AnzahlBelege' | 'Einzugstag' | 'Zahlungstag' | 'Erstattungstag'
export function letterValues(f: LetterFacts, newCents: number | null, from: string | null = null, heatingCents: number | null = null): Omit<Record<LetterField, string>, PrintField> {
  const iban = f.iban.trim() === '' ? '' : formatIban(f.iban)
  const landlord = f.landlordName.trim()
  // #316 (S1-6b): bei netto geführter Staffel ist jeder Betrag der Vorauszahlung netto; der Brief sagt es am Betrag.
  const monthly = (cents: number): string => f.netBasis === true ? `${euro(cents)} zuzüglich Umsatzsteuer` : euro(cents)
  const vat = f.charge !== undefined && f.charge.byRate.length > 0 ? f.charge : null
  return {
    Name: f.tenantName,
    Wohnung: f.unitName,
    Objekt: f.propertyName,
    Abrechnung: f.title,
    Zeitraum: `${fmtDate(f.periodStart)} – ${fmtDate(f.periodEnd)}`,
    Kosten: euro(f.charge?.costsCents ?? f.totalShareCents),
    Vorauszahlungen: euro(f.prepaymentCents),
    Betrag: euro(Math.abs(f.balanceCents)),
    // Wie vorher unter der Aufstellung: ohne Angabe 30 Tage.
    Zahlungsfrist: String(f.paymentDeadlineDays || 30),
    IBAN: iban,
    Konto: iban === '' ? '' : `auf das Konto ${iban}${landlord ? ` (${landlord})` : ''}`,
    Vermieter: landlord,
    Anrede: salutationOf(f.tenantName, f.salutation),
    Mieternummer: (f.tenantNumber ?? '').trim(),
    Vorauszahlungsart: f.prepaymentKind,
    VorauszahlungBisher: f.prepaymentBeforeCents === null ? '' : monthly(f.prepaymentBeforeCents),
    VorauszahlungNeu: newCents === null ? '' : monthly(newCents),
    Grundlage: f.basis,
    AnpassungAb: from === null ? '' : monthName(from),
    Aufteilung: newCents === null || heatingCents === null ? '' : splitSentence(newCents, heatingCents, f.prepaymentBeforeCents, f.heatingBeforeCents ?? null, f.secondPrepaymentCoversWater === true),
    Rechnungsnummer: vat === null ? '' : f.invoiceNumber ?? '',
    SteuernummerVermieter: vat === null ? '' : (f.taxNumber ?? '').trim(),
    ErgebnisNetto: vat === null ? '' : resultValues(vat.balance).net,
    ErgebnisUmsatzsteuer: vat === null ? '' : resultValues(vat.balance).vat,
    BankverbindungMieter: tenantAccountText(f.tenantIban),
    Kaution: f.depositOpen === true ? DEPOSIT_SENTENCE : '',
    Einzugskonto: f.debit === true ? debitAccountText(f.tenantIban) : '',
    Aufrechnung: f.offset ? offsetMonthsText(f.offset) : '',
    AufrechnungRest: f.offset ? offsetRestText(f.offset, { ended: f.ended === true, tenantIban: f.tenantIban, deadlineDays: f.paymentDeadlineDays, account: iban === '' ? '' : `auf das Konto ${iban}${landlord ? ` (${landlord})` : ''}` }) : '',
  }
}

// #317: Ab wann die neue Vorauszahlung gilt, wenn der Mieter nichts anderes festlegt: der übernächste Monat nach dem Tag
// des Briefs. § 560 Abs. 4 BGB nennt keine Frist; das ist eine vorsichtige Vorgabe von Mietfuchs (wie die Frist des
// Abs. 2), früher geht nach AG Mannheim, Urteil vom 06.02.2008, 8 C 552/06, Rn. 29 („zum nächsten Fälligkeitstermin“).
// #1038: `months` aus den Terminen der Vorlage (`LetterDates.adjustFromMonths`), ohne Angabe 2.
export const defaultAdjustFrom = (asOf: string, months: number = DEFAULT_ADJUST_FROM_MONTHS): string => addMonths(asOf.slice(0, 7), months)
// Durchsicht zu PR #435, M1: nie im abgerechneten Zeitraum. Entsteht der Brief vor dessen Ende, gilt der erste Monat danach.
export function adjustFromFor(asOf: string, periodTo: string, months: number = DEFAULT_ADJUST_FROM_MONTHS): string {
  const own = defaultAdjustFrom(asOf, months)
  const after = addMonths(periodTo.slice(0, 7), 1)
  return own > after ? own : after
}
export const isMonthKey = (x: unknown): x is string => typeof x === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(x)

// Der neue Betrag zur gewählten Anpassung: beim Vorschlag der von Mietfuchs (nur über 0 €, wie bisher),
// beim eigenen Betrag dieser. `null` heißt, angekündigt wird nichts.
export function adjustedCents(adjustment: LetterAdjustment, suggestedCents: number): number | null {
  if (adjustment.mode === 'suggestion') return suggestedCents > 0 ? suggestedCents : null
  if (adjustment.mode === 'custom') return adjustment.cents !== null && adjustment.cents >= 0 ? adjustment.cents : null
  return null
}

export function buildLetter(i: {
  texts: Record<LetterBlock, string>
  facts: LetterFacts
  adjustment: LetterAdjustment
  suggestedCents: number
  // #317: der Monat, ab dem die Anpassung gilt (eigene Angabe des Mieters, sonst die Vorgabe)
  from: string
  // Die Vorauszahlung, die schon am Ende des abgerechneten Zeitraums galt und im Monat der Anpassung weiter gilt
  // (`unchangedPrepayment`), sonst `null`. Ist der neue Betrag derselbe, wird nichts angekündigt: „auf 160,00 € angepasst“
  // stand sonst im Brief eines Mieters, der 160 € schon zahlt. Entschieden wird hier, beim Erzeugen; ein eingefrorenes
  // Anschreiben trägt seinen Betrag im Stand und druckt weiter wie zugestellt.
  currentCents?: number | null
  // #704: Führt das Mietverhältnis zwei Staffeln und gilt der neue Betrag beiden, der Teil des Vorschlags für Heizung und
  // Warmwasser (`suggestedHeatingMonthlyCents`) und die Heizvorauszahlung, die unverändert weiter gilt. Ohne `split` nennt
  // der Brief keine Teile. Beim eigenen Betrag gilt der eigene Teil (`adjustment.heatingCents`), nie ein gerechneter.
  split?: { suggestedHeatingCents: number | null; currentHeatingCents: number | null } | null
  // #762: Das Mietverhältnis endet vor dem ersten Tag von `from` (`endsBefore`). Dann gibt es keine Anpassung, auch keinen
  // eigenen Betrag: Es gibt keine Vorauszahlung mehr, die sich ändern ließe.
  endsBefore?: boolean
  // #762, Durchsicht M1: das „bisher“ zum gewählten Betrag (`prepaymentBeforeFrom`). Es ersetzt die bisherigen Beträge der
  // `facts`; `differs: false` (der Betrag gilt bis zum Ende des Zeitraums durchgehend) heißt: nichts anzukündigen.
  beforeOf?: (cents: number, heatingCents: number | null) => { cents: number; heatingCents: number; differs: boolean } | null
  // #947: die Vorgaben der Vorlage, nur wenn die Anpassung die Vorgabe ist (keine Wahl am Mieter). Hält sie den Vorschlag
  // zurück (`withheldBy` gegen das „bisher“), gilt „Keine Anpassung ankündigen“.
  rules?: AdjustRules | null
}): StatementLetter {
  const chosen = adjustedCents(i.adjustment, i.suggestedCents)
  // Teile gibt es nur, wenn der Text der gewählten Anpassung sie nennt ({Aufteilung}): Brief, Übersicht und Übernahme in
  // die Staffel sagen so dasselbe (Durchsicht von Teil 2, K4).
  const names = i.texts[i.adjustment.mode === 'custom' ? 'adjustCustom' : 'adjustSuggestion'].includes('{Aufteilung}')
  const part = !i.split || chosen === null || !names ? null
    : i.adjustment.mode === 'custom' ? i.adjustment.heatingCents ?? null : i.split.suggestedHeatingCents
  const heating = part !== null && part >= 0 && chosen !== null && part <= chosen ? part : null
  // Gleiche Summe und, wo Teile genannt würden, gleiche Teile: nichts anzukündigen. Gleiche Summe mit anderen Teilen ist
  // eine Anpassung.
  const before = chosen === null || !i.beforeOf ? null : i.beforeOf(chosen, heating)
  const same = chosen !== null && ((chosen === (i.currentCents ?? null) && (heating === null || heating === (i.split?.currentHeatingCents ?? null))) || before?.differs === false)
  const withheld = i.rules && i.adjustment.mode === 'suggestion' && chosen !== null && before !== null && before.differs
    ? withheldInfo(i.rules, chosen, before.cents) : null
  const newCents = same || i.endsBefore === true || withheld !== null ? null : chosen
  const from = newCents === null ? null : i.from
  const heatingCents = newCents === null ? null : heating
  const facts: LetterFacts = before === null || newCents === null ? i.facts
    : { ...i.facts, prepaymentBeforeCents: before.cents, ...(i.facts.heatingBeforeCents == null ? {} : { heatingBeforeCents: before.heatingCents }) }
  const values = letterValues(facts, newCents, from, heatingCents)
  const texts = Object.fromEntries(LETTER_BLOCK_IDS.map((b) => [b, resolveTemplate(i.texts[b], values)])) as Record<LetterBlock, string>
  return {
    texts,
    // `coversWater` (#712) steht neben dem Teil, damit Übersicht und Übernahme ihn wie das Schreiben nennen, auch nach dem Abschluss.
    adjustment: { mode: withheld === null ? i.adjustment.mode : 'none', newCents, from, ...(heatingCents === null ? {} : { heatingCents, ...(i.facts.secondPrepaymentCoversWater === true ? { coversWater: true } : {}) }), ...(withheld === null ? {} : { withheld }) },
    values: storedValues({ ...values, Datum: '', AnzahlBelege: '' }),
  }
}

// #903, #897: Die neueren Platzhalter stehen in den Werten nur, wo sie vom Druck ohne Angabe abweichen (`StatementLetter`).
// #945: `Einzugskonto` nur bei Lastschrift, `Einzugstag` nie (setzt der Druck ein).
function storedValues(v: Omit<Record<LetterField, string>, 'Einzugstag' | 'Zahlungstag' | 'Erstattungstag'>): StatementLetter['values'] {
  const { BankverbindungMieter, Kaution, Einzugskonto, Aufrechnung, AufrechnungRest, Mieternummer, ...rest } = v
  return { ...rest, ...(Mieternummer === '' ? {} : { Mieternummer }), ...(BankverbindungMieter === ASK_ACCOUNT ? {} : { BankverbindungMieter }), ...(Kaution === '' ? {} : { Kaution }), ...(Einzugskonto === '' ? {} : { Einzugskonto }), ...(Aufrechnung === '' ? {} : { Aufrechnung }), ...(AufrechnungRest === '' ? {} : { AufrechnungRest }) }
}

// Welche Bausteine erscheinen, in der Reihenfolge des Briefs. `attachments`: Zahl der mitgedruckten
// Belege (0, wenn keine mitgedruckt werden). Ein leerer Baustein erscheint nicht.
// Ein Guthaben nach dem Auszug (`ended`, #691) steht in `creditMovedOut`; ein Anschreiben ohne die Angabe (vorher
// eingefroren) druckt den bisherigen Satz.
// #945: Eine Nachzahlung bei Lastschrift (`debit`) steht in `backPaymentDebit`; ohne die Angabe (Überweisung, vorher
// eingefroren) in `backPayment`.
// #1013: Eine gewählte und mögliche Aufrechnung (`offset`) steht in `creditOffset`, auch nach dem Auszug.
export function chooseLetterBlocks(letter: Pick<StatementLetter, 'adjustment' | 'texts' | 'ended' | 'debit' | 'offset'>, balanceCents: number, attachments: number): LetterBlock[] {
  const result: LetterBlock = balanceCents > 0 ? (letter.offset ? 'creditOffset' : letter.ended ? 'creditMovedOut' : 'credit') : balanceCents < 0 ? (letter.debit ? 'backPaymentDebit' : 'backPayment') : 'balanced'
  const adjust: LetterBlock[] = letter.adjustment.newCents === null ? [] : [letter.adjustment.mode === 'custom' ? 'adjustCustom' : 'adjustSuggestion']
  const order: LetterBlock[] = ['subject', 'salutation', 'intro', result, ...adjust, attachments > 0 ? 'attachments' : 'receipts', 'closing', 'greeting', 'signature']
  return order.filter((b) => (letter.texts[b] ?? '').trim() !== '')
}

// Ohne Anschreiben (Teil 2) stehen diese Bausteine unter der Aufstellung, mit denselben Texten: Ergebnis mit
// Zahlung, Frist und Konto, die Anpassung der Vorauszahlung und die Belegeinsicht.
const STATEMENT_BLOCKS: readonly LetterBlock[] = ['credit', 'creditMovedOut', 'creditOffset', 'backPayment', 'backPaymentDebit', 'balanced', 'adjustSuggestion', 'adjustCustom', 'receipts', 'attachments']
export function statementBlocks(letter: Pick<StatementLetter, 'adjustment' | 'texts' | 'ended' | 'debit' | 'offset'>, balanceCents: number, attachments: number): LetterBlock[] {
  return chooseLetterBlocks(letter, balanceCents, attachments).filter((b) => STATEMENT_BLOCKS.includes(b))
}

// Wird das Anschreiben mitgedruckt? Am Objekt abweichend, sonst die Einstellungen, ohne Angabe ja (Teil 2).
export const printsLetter = (property: Pick<Property, 'printLetter'> | null | undefined, settings: Pick<Settings, 'printLetter'>): boolean =>
  property?.printLetter ?? settings.printLetter ?? true

// Die Werte, die erst der Druck kennt. `deadlineDays` (#945): die Zahlungsfrist des Anschreibens für `{Einzugstag}`.
// `creditDays`, `debitDays` (#1038): die Tage der Vorlage, sonst gilt die Zahlungsfrist (`letterPrintDays`).
export type LetterPrint = { date: string; attachments: number; deadlineDays?: number | null; creditDays?: number; debitDays?: number }
// #1038: die Tage eines Anschreibens für den Druck, eine Stelle für Brief, Ergebniskasten und Vorschau: die Zahlungsfrist
// aus den Werten (eingefroren), dazu die Tage der Vorlage, wenn das Anschreiben sie trägt.
export const letterPrintDays = (letter: Pick<StatementLetter, 'values' | 'dates'>): { deadlineDays: number | null; creditDays?: number; debitDays?: number } =>
  ({
    deadlineDays: Number(letter.values.Zahlungsfrist) || null,
    ...(letter.dates?.creditDays !== undefined ? { creditDays: letter.dates.creditDays } : {}), ...(letter.dates?.debitDays !== undefined ? { debitDays: letter.dates.debitDays } : {}),
  })
// Die Tage, die erst der Druck kennt, als Werte der Platzhalter (auch für die Vorschau im Seitenfenster).
export function printFieldValues(date: string, days: Omit<LetterPrint, 'date' | 'attachments'>): Record<'Datum' | 'Einzugstag' | 'Zahlungstag' | 'Erstattungstag', string> {
  return {
    Datum: fmtDate(date),
    Einzugstag: fmtDate(debitDateOf(date, days.debitDays ?? days.deadlineDays)),
    Zahlungstag: fmtDate(payDateOf(date, days.deadlineDays)),
    Erstattungstag: fmtDate(creditDateOf(date, days.creditDays, days.deadlineDays)),
  }
}
export function renderLetterText(text: string, print: LetterPrint): string {
  return unmaskLetterText(resolveTemplate(text, {
    ...printFieldValues(print.date, print),
    AnzahlBelege: `${print.attachments} ${print.attachments === 1 ? 'Beleg' : 'Belege'}`,
  }))
}

// Passt das Anschreiben auf eine Seite? Eine Schätzung nach Zeilen (Durchsicht S3): Der Brieftext steht ab
// 98,46 mm bis 15 mm vor dem unteren Rand, gut 33 Zeilen zu 11 pt; eine Zeile fasst rund 90 Zeichen, jeder
// Absatz kostet eine Dreiviertelzeile Abstand, die Unterschrift zwei. Ein längerer Brief druckt weiter, nur
// auf der zweiten Seite; die Oberfläche warnt dann.
export const LETTER_PAGE_LINES = 33
// #624: Der Kasten mit dem Zahlungs-QR-Code (sichtbar 26,4 mm, mit Abständen 31 bis 38 mm) kostet rund acht Zeilen.
export const PAYMENT_QR_LINES = 8
export function exceedsOnePage(paragraphs: readonly string[], extraLines = 0): boolean {
  let lines = 2 + extraLines
  for (const p of paragraphs) {
    if (p.trim() === '') continue
    for (const part of p.split('\n')) lines += Math.max(1, Math.ceil(part.length / 90))
    lines += 0.75
  }
  return lines > LETTER_PAGE_LINES
}

// #1050: Liegt der Monat der neuen Vorauszahlung so weit hinter dem Ende des folgenden Abrechnungszeitraums, dass die
// Abrechnung dafür vorher eine Anpassung ab einem früheren Monat ankündigen kann, überholen sich die Stufen. Frühestens
// geht dieser Brief am Tag nach dem Ende des Zeitraums hinaus und kündigt den nächsten Monat an (Vorgabe 1 bis 12), also
// den zweiten Monat nach dem Ende; erst ein Monat danach kann überholt werden (Durchsicht, Befund 1: sonst stünde der
// Hinweis schon bei der Vorgabe nach einem späten Brief). § 560 Abs. 4 BGB nennt keinen spätesten Monat, die Anpassung
// „nach einer Abrechnung“ bleibt wirksam; maßgeblich sind die zu erwartenden Kosten des laufenden Jahres, Ausgangspunkt
// die jeweils letzte Abrechnung (BGH, Urteil vom 28.09.2011, VIII ZR 294/10, Rn. 12, 15). Deshalb ein Hinweis und keine
// Sperre. Was danach gilt, wenn zwei Erklärungen sich überholen, sagt weder Gesetz noch BGH; der Satz nennt nur, was in
// der Staffel stünde. Für das Fenster und den Plan des Übernehmens.
export function afterNextPeriodHint(month: string | null, nextPeriodTo: string | null | undefined): string | null {
  if (month === null || !isMonthKey(month) || !nextPeriodTo || month <= addMonths(nextPeriodTo.slice(0, 7), 2)) return null
  return `${monthName(month)} liegt nach dem Ende des folgenden Abrechnungszeitraums am ${fmtDate(nextPeriodTo)}. Vor ${monthName(month)} kann die Abrechnung des folgenden Zeitraums schon vorliegen und eine eigene Anpassung ab einem früheren Monat ankündigen; übernehmen Sie beide, stünde ab ${monthName(month)} wieder dieser Betrag in der Staffel, obwohl er auf der älteren Abrechnung beruht. Maßgeblich für die Anpassung sind die zu erwartenden Kosten, Ausgangspunkt ist die jeweils letzte Abrechnung (§ 560 Abs. 4 BGB, BGH VIII ZR 294/10). Wählen Sie einen früheren Monat, wenn die Anpassung im folgenden Zeitraum gelten soll.`
}

// Ein eigener Betrag über dem Vorschlag (§ 560 Abs. 4 BGB: Anpassung „auf eine angemessene Höhe“).
// Nur ein Hinweis, keine Sperre: Ob ein höherer Betrag angemessen ist, hängt am Einzelfall.
export function adjustmentHint(mode: LetterAdjustmentMode, cents: number | null, suggestedCents: number): string | null {
  if (mode !== 'custom' || cents === null || suggestedCents <= 0 || cents <= suggestedCents) return null
  return `Der Betrag liegt über dem Vorschlag von ${euro(suggestedCents)}. Nach § 560 Abs. 4 BGB ist eine Anpassung nur auf eine angemessene Höhe zulässig; prüfen Sie, ob Sie den höheren Betrag begründen können.`
}

// Systemprüfung: Der gewählte Betrag galt schon im abgerechneten Zeitraum und gilt im Monat der Anpassung weiter
// (`currentPrepaymentAt`). Dann gibt es nichts anzupassen, und das Anschreiben lässt den Satz weg (`buildLetter`); das
// Seitenfenster sagt es, statt den Satz still zu verlieren.
export function sameAmountHint(newCents: number | null, currentCents: number | null, month: string | null): string | null {
  if (newCents === null || currentCents === null || newCents !== currentCents) return null
  return `Die Vorauszahlung beträgt ${euro(currentCents)}${month && isMonthKey(month) ? ` und gilt ab ${monthName(month)} ohnehin` : ''}. Das Anschreiben kündigt deshalb keine Anpassung an.`
}

// #762: Endet das Mietverhältnis vor dem Monat der Anpassung, kündigt das Anschreiben nichts an (`endsBefore`), auch keinen
// eigenen Betrag. Das Seitenfenster sagt es, statt die Wahl still zu übergehen. Den Weg, sie doch gelten zu lassen (einen
// früheren Monat), nennt es nur, wenn er geht: Endete das Mietverhältnis im abgerechneten Zeitraum (`periodTo`), liegt jeder
// frühere Monat darin, und den lehnt der Server ab.
export function endsBeforeHint(end: string | null | undefined, month: string | null, periodTo: string): string | null {
  if (end == null || month === null || !isMonthKey(month) || !endsBefore(end, month)) return null
  if (end <= periodTo) return `Das Mietverhältnis endete am ${fmtDate(end)}, im abgerechneten Zeitraum. Das Anschreiben kündigt deshalb keine Anpassung an.`
  return `Das Mietverhältnis endet am ${fmtDate(end)}, vor ${monthName(month)}. Das Anschreiben kündigt deshalb keine Anpassung an. Soll sie noch gelten, wählen Sie unter „Ab Monat“ einen Monat, in dem das Mietverhältnis noch besteht.`
}

export const ADJUSTMENT_MODES: readonly { id: LetterAdjustmentMode; label: string }[] = [
  { id: 'none', label: 'Keine Anpassung ankündigen' },
  { id: 'suggestion', label: 'Vorschlag von Mietfuchs ankündigen' },
  { id: 'custom', label: 'Eigenen Betrag ankündigen' },
]

// Eigene Texte aus einem Rumpf, geprüft. `null` an einem Baustein heißt „Ebene darüber gilt“. Ergibt
// eine Meldung, wenn etwas nicht stimmt; der Server antwortet damit 400.
export function parseLetterTexts(input: unknown): { texts: Partial<Record<LetterBlock, string | null>> } | { error: string } {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) return { error: 'Die Texte des Anschreibens fehlen.' }
  const texts: Partial<Record<LetterBlock, string | null>> = {}
  for (const [key, value] of Object.entries(input)) {
    if (!isLetterBlock(key)) return { error: `Einen Baustein „${key}“ gibt es im Anschreiben nicht.` }
    if (value === null) { texts[key] = null; continue }
    if (typeof value !== 'string') return { error: `Der Baustein „${blockLabel(key)}“ ist kein Text.` }
    const text = value.replace(/\r\n?/g, '\n').trimEnd()
    const problems = templateProblems(key, text)
    if (problems.length > 0) return { error: `Baustein „${blockLabel(key)}“: ${problems.join(' ')}` }
    texts[key] = text
  }
  return { texts }
}

export function parseLetterAdjustment(input: unknown, coversWater = false): LetterAdjustment | null | { error: string } {
  if (input === undefined || input === null) return null
  if (typeof input !== 'object') return { error: 'Die Anpassung der Vorauszahlung ist keine gültige Angabe.' }
  const mode: unknown = Reflect.get(input, 'mode')
  const cents: unknown = Reflect.get(input, 'cents')
  const rawFrom: unknown = Reflect.get(input, 'from')
  if (mode !== 'none' && mode !== 'suggestion' && mode !== 'custom') return { error: 'Die Anpassung der Vorauszahlung ist „keine“, „Vorschlag“ oder „eigener Betrag“.' }
  // #317: der Monat als JJJJ-MM; ohne Angabe die Vorgabe.
  if (rawFrom !== undefined && rawFrom !== null && !isMonthKey(rawFrom)) return { error: 'Der Monat, ab dem die neue Vorauszahlung gilt, ist ungültig (erwartet etwa „Januar 2027“).' }
  const from = isMonthKey(rawFrom) ? rawFrom : null
  if (mode !== 'custom') return { mode, cents: null, from }
  if (typeof cents !== 'number' || !Number.isInteger(cents) || cents < 0) return { error: 'Bitte nennen Sie die neue monatliche Vorauszahlung als Betrag in Euro, nicht negativ.' }
  // #704: der Teil für Heizung und Warmwasser, nur beim eigenen Betrag; ohne Angabe nennt das Schreiben keine Teile.
  const heating: unknown = Reflect.get(input, 'heatingCents')
  if (heating === undefined || heating === null) return { mode, cents, from }
  if (typeof heating !== 'number' || !Number.isInteger(heating) || heating < 0) return { error: `Bitte nennen Sie den Teil für ${secondPrepaymentLabel(coversWater)} als Betrag in Euro, nicht negativ.` }
  if (heating > cents) return { error: `Der Teil für ${secondPrepaymentLabel(coversWater)} liegt über der neuen Vorauszahlung.` }
  return { mode, cents, from, heatingCents: heating }
}

export type LetterSource = {
  settings: Pick<Settings, 'landlordName' | 'iban' | 'paymentDeadlineDays' | 'printAdjustSuggestion' | 'landlordAddress' | 'landlordContact' | 'taxNumber' | 'vatId'>
  property: Property | null
  // `tenantName`, `start`, `unitId` (#691): ob ein Ausgezogener im selben Objekt weiter wohnt (`endedBy`); fehlen sie, gilt
  // allein das Ende
  // `iban` (#903), Angaben zur Kaution (#897): fehlen sie, fragt der Brief nach der Bankverbindung und schweigt zur Kaution.
  // `paymentMethod` (#945): fehlt es, gilt Überweisung.
  tenancies: readonly (Pick<Tenancy, 'id' | 'end' | 'prepayments' | 'heatingPrepayments' | 'correspondenceAddress' | 'letterSalutation'> & Partial<Pick<Tenancy, 'tenantName' | 'start' | 'unitId' | 'iban' | 'depositCents' | 'depositStatus' | 'depositForm' | 'paymentMethod' | 'tenantNumber'>>)[]
  // #897: die Kautionsbuchungen. Ohne sie (die Oberfläche, wenn eine Antwort kein Anschreiben trägt) kein Satz zur Kaution,
  // denn der gespeicherte Stand allein kann veraltet sein.
  deposits?: readonly DepositEntry[]
  installation: LetterTexts
  propertyTexts: LetterTexts
  own: Record<string, TenancyLetter>
  // #317: der Tag des Briefs für die Vorgabe des Monats (der Server nimmt heute; der Abschluss friert ihn ein)
  asOf: string
  // #762: was „In die Staffel übernehmen“ je Mietverhältnis für diese Abrechnung übernommen hat (`TakenStep`)
  taken?: Record<string, TakenStep>
  // Druck (#415): Wohnfläche für den Kopf der Aufstellung und Rechnungsbetrag samt Lohnanteil für die Tabelle nach § 35a
  // EStG. Ohne sie (die Oberfläche, wenn eine Antwort kein Anschreiben trägt) fehlen nur diese Angaben.
  // #964: `address`, die Anschrift der Wohnung, geht in Briefanschrift und Mietsache (`unitAddress`); ein Zimmer nimmt die
  // seiner Wohnung (`entranceOf` über `parentUnitId`).
  units?: readonly (Pick<Unit, 'id' | 'areaM2'> & Partial<Pick<Unit, 'propertyId' | 'address' | 'parentUnitId'>> & { areaEstimated?: true })[]
  costItems?: readonly Pick<CostItem, 'id' | 'amountCents' | 'labor35aCents'>[]
  // #947: die geltenden Vorgaben der Vorlage für die Anpassung (`effectiveAdjustRules`); ohne sie die von Mietfuchs
  adjustRules?: AdjustRules
  // #1013: je Mietverhältnis mit gewählter Aufrechnung die offene Grundmiete fälliger Monate am Tag des Briefs, älteste
  // zuerst (der Server aus dem Mietkonto, `baseRentArrears` in calc.ts). Ohne sie keine Aufrechnung.
  openBaseRent?: Record<string, readonly { month: string; cents: number }[]>
  // #1038: die geltenden Termine der Vorlage (`effectiveLetterDates`); ohne sie die Vorgaben (Verhalten vorher)
  letterDates?: LetterDates
}

// Die Vorgabe der Einstellungen. Der frühere Schalter „Neue Vorauszahlung vorschlagen“ war ohne
// Angabe an; sein Wert ist die Vorgabe für alle Mieter.
export const adjustmentDefault = (s: Pick<Settings, 'printAdjustSuggestion'>): LetterAdjustment =>
  ({ mode: s.printAdjustSuggestion === false ? 'none' : 'suggestion', cents: null })

// #762: Endet das Mietverhältnis vor dem ersten Tag des Monats, ab dem die neue Vorauszahlung gilt? Dann gibt es nichts
// anzupassen (`buildLetter`), und „In die Staffel übernehmen“ sperrt (prepaymentSteps.ts), mit derselben Regel. Besteht es
// am ersten Tag noch, bleibt die Anpassung, auch bei bekanntem Ende kurz danach: Die Vorauszahlung dieses Monats ist mit
// der Miete zu Beginn des Monats fällig, spätestens bis zum dritten Werktag (§ 556b Abs. 1 BGB), im Auszugsmonat anteilig.
export const endsBefore = (end: string | null | undefined, from: string): boolean => end != null && end < `${from}-01`
// #762: der Monat, dessen Rate das „bisher“ ist: der Monat vor dem Beginn der neuen Vorauszahlung, denn was der Mieter bis
// dahin zahlt, kann schon eine Stufe nach dem Zeitraum sein; endet das Mietverhältnis vorher, sein letzter Monat.
export const beforeMonthOf = (t: Pick<Tenancy, 'end'>, from: string): string =>
  t.end != null && endsBefore(t.end, from) ? t.end.slice(0, 7) : addMonths(from, -1)

// Die monatliche Vorauszahlung am Ende des abgerechneten Zeitraums: die Rate im letzten Monat des Mieters im Zeitraum, in
// derselben Abgrenzung wie der Vorschlag (Heizkostenabrechnung nur die Heizstaffel, bei getrennt abgerechneter Heizung ohne
// sie). Nur noch für den Vergleich in `unchangedPrepayment`; das „bisher“ des Briefs ist `prepaymentBeforeFrom` (#762).
type LetterTenancy = Pick<Tenancy, 'end' | 'prepayments' | 'heatingPrepayments'>
function prepaymentAtPeriodEnd(st: Pick<Settlement['statements'][number], 'scope' | 'periodEnd'>, t: LetterTenancy | undefined, separate: boolean): number | null {
  if (!t) return null
  return prepaymentAt(st, t, separate, periodEndMonthOf(st, t))
}
// #762: Das „bisher“ für Brief, Seitenfenster und Übersicht „Ergebnis je Mieter“, eine Stelle, in derselben Abgrenzung wie
// der Vorschlag. Ohne neuen Betrag die Rate im Monat vor `from` (`beforeMonthOf`). Mit neuem Betrag (`target`) die letzte
// Rate vor `from`, die sich von ihm unterscheidet, rückwärts gesucht bis zum Ende des Zeitraums (Durchsicht M1): Steht der
// neue Betrag schon vorher in der Staffel (von Hand eingetragen, oder übernommen und an einem späteren Tag wieder
// geöffnet), ist „bisher“ die Rate davor, nie „bisher 150 €, neu 150 €“. Gesucht wird über die Gesamtrate und, wenn der
// Brief die Teile nennt (`target.heatingCents`), auch über den Teil für Heizung: Gleiche Summe mit anderen Teilen ist eine
// Anpassung (`buildLetter`). Die Teile stammen aus demselben Monat wie die Gesamtrate. `differs: false`: Bis zum Ende des
// Zeitraums gilt durchgehend der neue Betrag, es gibt nichts anzukündigen (`buildLetter`).
export function prepaymentBeforeFrom(
  st: Pick<Settlement['statements'][number], 'scope' | 'periodEnd'>, t: LetterTenancy | undefined, separate: boolean, from: string,
  target?: { cents: number; heatingCents: number | null } | null,
): { cents: number; heatingCents: number; differs: boolean } | null {
  if (!t) return null
  const at = (month: string) => ({ cents: prepaymentAt(st, t, separate, month) ?? 0, heatingCents: rateAtMonth(t.heatingPrepayments ?? [], month) })
  const last = beforeMonthOf(t, from)
  if (!target) return { ...at(last), differs: true }
  const floor = periodEndMonthOf(st, t)
  for (let month = last; month >= floor; month = addMonths(month, -1)) {
    const rate = at(month)
    if (rate.cents !== target.cents || (target.heatingCents !== null && rate.heatingCents !== target.heatingCents)) return { ...rate, differs: true }
  }
  return { ...at(last), differs: false }
}
// Der letzte Monat des Mieters im abgerechneten Zeitraum.
const periodEndMonthOf = (st: Pick<Settlement['statements'][number], 'periodEnd'>, t: Pick<Tenancy, 'end'>): string =>
  (t.end && t.end < st.periodEnd ? t.end : st.periodEnd).slice(0, 7)
// Die Vorauszahlung laut Staffel in einem Monat, in derselben Abgrenzung.
function prepaymentAt(st: Pick<Settlement['statements'][number], 'scope'>, t: LetterTenancy | undefined, separate: boolean, month: string): number | null {
  if (!t) return null
  const heating = rateAtMonth(t.heatingPrepayments ?? [], month)
  if (st.scope === 'heating') return heating
  return rateAtMonth(t.prepayments, month) + (separate ? 0 : heating)
}
// Wie der Vorschlag abgegrenzt ist. Wie die Seite bisher (Durchsicht #297 S-C): Eine vorher abgeschlossene Abrechnung
// kennt das Feld nicht, dann zählt, ob in ihrem Zeitraum eine getrennte Heizkostenabrechnung endet.
const separateOf = (s: Pick<Settlement, 'scope' | 'suggestionWithoutHeating' | 'separateHeating'>): boolean =>
  s.scope?.kind !== 'heating' && (s.suggestionWithoutHeating ?? (s.separateHeating ?? []).length > 0)
// Die Vorauszahlung, die es nicht anzupassen gibt: Sie galt schon am Ende des abgerechneten Zeitraums **und** gilt im Monat
// der Anpassung. Bewusst nicht das „bisher“ (Monat vor `from`, #762): Nach „In die Staffel übernehmen“ und Wiederöffnen an
// einem späteren Tag rückt die Vorgabe des Monats hinter die übernommene Stufe; verglichen mit dem Monat davor fiele der
// Satz dann weg. Beides, nicht nur der Monat (Durchsicht M1): Eine Stufe nach dem Zeitraum, ob
// mit „In die Staffel übernehmen“ oder vorab von Hand eingetragen, ist gerade die Anpassung, die der Brief nach § 560
// Abs. 4 BGB erklärt; fiele der Satz dann weg, forderte das Mietkonto den Betrag ohne Erklärung an den Mieter.
function unchangedPrepayment(st: Pick<Settlement['statements'][number], 'scope' | 'periodEnd'>, t: LetterTenancy | undefined, separate: boolean, month: string): number | null {
  const before = prepaymentAtPeriodEnd(st, t, separate)
  return before !== null && before === prepaymentAt(st, t, separate, month) ? before : null
}
// #704: Gilt der neue Betrag zwei Staffeln? Nur in einer Abrechnung, deren Vorschlag die Heizung enthält (keine
// Heizkostenabrechnung, nichts getrennt abgerechnet), und nur, wenn das Mietverhältnis am Ende des Zeitraums oder im Monat
// der Anpassung eine Heizvorauszahlung über 0 führt (dieselbe Frage wie `planPrepaymentSteps`: Ist die Staffel bis dahin
// zusammengeführt, gibt es die Teile nicht mehr; Durchsicht von Teil 2, K2). `beforeCents`: die Heizvorauszahlung im Monat
// vor `month` (das „bisher“, #762), `unchangedCents`: die am Ende des Zeitraums, wenn sie im Monat der Anpassung weiter gilt
// (der Vergleich wie `unchangedPrepayment`).
function splitOf(st: Pick<Settlement['statements'][number], 'scope' | 'periodEnd'>, t: LetterTenancy | undefined, separate: boolean, month: string): { beforeCents: number; unchangedCents: number | null } | null {
  if (!t || st.scope === 'heating' || separate) return null
  const heating = t.heatingPrepayments ?? []
  const endCents = rateAtMonth(heating, (t.end && t.end < st.periodEnd ? t.end : st.periodEnd).slice(0, 7))
  const at = rateAtMonth(heating, month)
  if (at <= 0) return null
  return { beforeCents: rateAtMonth(heating, beforeMonthOf(t, month)), unchangedCents: endCents === at ? endCents : null }
}
// Für das Seitenfenster (#704): ob der neue Betrag im Monat zwei Staffeln gilt, mit den bisherigen Beträgen für den Satz
// (dieselben wie im Brief, #762).
// Das „bisher“ zu einem bestimmten neuen Betrag nennt `prepaymentBeforeAt`.
export const currentSplitAt = (
  s: Pick<Settlement, 'scope' | 'suggestionWithoutHeating' | 'separateHeating'>, st: Pick<Settlement['statements'][number], 'scope' | 'periodEnd'>, t: LetterTenancy | undefined, month: string,
): { beforeCents: number; unchangedCents: number | null; totalBeforeCents: number | null } | null => {
  const split = splitOf(st, t, separateOf(s), month)
  return split === null ? null : { ...split, totalBeforeCents: prepaymentBeforeFrom(st, t, separateOf(s), month)?.cents ?? null }
}
// Für das Seitenfenster (#762): das „bisher“ des Briefs zu einem Monat der Anpassung und einem neuen Betrag, wie
// `lettersOf` es einsetzt; `differs: false` heißt, der Brief kündigt nichts an.
export const prepaymentBeforeAt = (
  s: Pick<Settlement, 'scope' | 'suggestionWithoutHeating' | 'separateHeating'>, st: Pick<Settlement['statements'][number], 'scope' | 'periodEnd'>, t: LetterTenancy | undefined, month: string,
  target?: { cents: number; heatingCents: number | null } | null,
): { cents: number; heatingCents: number; differs: boolean } | null => prepaymentBeforeFrom(st, t, separateOf(s), month, target)
// Für Seitenfenster und Übersicht: die Vorauszahlung, mit der `lettersOf` den neuen Betrag vergleicht.
export const currentPrepaymentAt = (
  s: Pick<Settlement, 'scope' | 'suggestionWithoutHeating' | 'separateHeating'>, st: Pick<Settlement['statements'][number], 'scope' | 'periodEnd'>, t: LetterTenancy | undefined, month: string,
): number | null => unchangedPrepayment(st, t, separateOf(s), month)

// #691: Ist das Mietverhältnis beendet, wenn der Brief entsteht? Es endet im abgerechneten Zeitraum oder vor dem Tag des
// Briefs; dann gibt es keine nächste Mietzahlung, mit der sich ein Guthaben verrechnen ließe. Außer der Mieter wohnt im
// selben Objekt weiter (Umzug im Haus, Durchsicht): ein Mietverhältnis mit demselben Mieter, das nach dem Beginn des
// beendeten beginnt (auch vor seinem Ende, Überschneidung beim Umzug) und am Tag des Briefs läuft. Das Modell kennt keine Person; gleich heißt gleicher Name ohne Groß und Klein und mehrfachen Leerraum. Ist das
// Objekt einer Wohnung unbekannt, zählt es als dasselbe (dann bleibt der bisherige Satz, nie ein falsches „beendet“).
type EndedTenancy = LetterSource['tenancies'][number]
const personKey = (name: string | undefined): string => (name ?? '').normalize('NFC').trim().replace(/\s+/g, ' ').toLocaleLowerCase('de-DE')
// #651: Nachschlagen je Aufruf von `lettersOf` einmal gebaut; bei 50 Objekten gingen sonst je Mieter alle Mietverhältnisse,
// Wohnungen und Kostenpositionen der Installation durch (fünf Sekunden für die Übersicht aller Objekte). Wie `find`: bei
// doppelter Kennung gilt der erste Eintrag.
type LetterIndex = { unitById: Map<string, NonNullable<LetterSource['units']>[number]>; tenancyById: Map<string, EndedTenancy>; byPerson: Map<string, EndedTenancy[]>; itemById: Map<string, NonNullable<LetterSource['costItems']>[number]> }
function firstById<T extends { id: string }>(list: readonly T[] | undefined): Map<string, T> {
  const out = new Map<string, T>()
  for (const x of list ?? []) if (!out.has(x.id)) out.set(x.id, x)
  return out
}
// Die Übersicht aller Objekte ruft `lettersOf` je Objekt mit denselben Listen des Bestands; dann gilt der Index des ersten
// Aufrufs, solange alle drei Listen dieselben und samt Einträgen eingefroren sind (der Bestand ist eingefroren, eine neue Liste ist ein
// neuer Stand). Eine Liste, die nicht eingefroren ist, könnte sich ändern; dann wird der Index jedes Mal gebaut.
const indexCache = new WeakMap<object, { tenancies: object, units: object | undefined, index: LetterIndex }>()
// Liste und Einträge eingefroren (wie der Bestand, deepFreeze); die Felder darunter liest der Index nicht als Objekte.
// Einmal geprüft gilt es für immer: Eine eingefrorene Liste eingefrorener Einträge kann sich nicht mehr ändern.
const verifiedFrozen = new WeakSet<object>()
const deeplyFrozen = (list: readonly object[]): boolean => {
  if (verifiedFrozen.has(list)) return true
  if (!Object.isFrozen(list) || !list.every((x) => Object.isFrozen(x))) return false
  verifiedFrozen.add(list)
  return true
}
function letterIndexOf(src: Pick<LetterSource, 'tenancies' | 'units' | 'costItems'>): LetterIndex {
  const items = src.costItems
  const frozen = items !== undefined && deeplyFrozen(items) && deeplyFrozen(src.tenancies) && (src.units === undefined || deeplyFrozen(src.units))
  const known = frozen ? indexCache.get(items) : undefined
  if (known && known.tenancies === src.tenancies && known.units === src.units) return known.index
  const index = buildLetterIndex(src)
  if (frozen) indexCache.set(items, { tenancies: src.tenancies, units: src.units, index })
  return index
}
function buildLetterIndex(src: Pick<LetterSource, 'tenancies' | 'units' | 'costItems'>): LetterIndex {
  const byPerson = new Map<string, EndedTenancy[]>()
  for (const o of src.tenancies) {
    const key = personKey(o.tenantName)
    const list = byPerson.get(key)
    if (list) list.push(o)
    else byPerson.set(key, [o])
  }
  return { unitById: firstById(src.units), tenancyById: firstById(src.tenancies), byPerson, itemById: firstById(src.costItems) }
}
function endedBy(t: EndedTenancy | undefined, periodTo: string, src: Pick<LetterSource, 'asOf' | 'tenancies' | 'units'>, index: Pick<LetterIndex, 'unitById' | 'byPerson'>): boolean {
  if (!t?.end || !(t.end <= periodTo || t.end < src.asOf)) return false
  const propertyOf = (unitId: string | undefined) => (unitId === undefined ? undefined : index.unitById.get(unitId))?.propertyId ?? null
  const here = propertyOf(t.unitId)
  const name = personKey(t.tenantName)
  const stays = name !== '' && (index.byPerson.get(name) ?? []).some((o) => o.id !== t.id
    && !!o.start && !!t.start && o.start > t.start && o.start <= src.asOf && (o.end == null || o.end >= src.asOf)
    && (here === null || propertyOf(o.unitId) === null || propertyOf(o.unitId) === here))
  return !stays
}

// #897 Punkt 2: Liegt nach dem Auszug noch eine Kaution in Geld beim Vermieter? Laut Buchungen ein Stand über 0, ohne Buchungen
// der gespeicherte Stand „erhalten“ oder „teilweise“ (`depositState`). Nur vereinbart, nie eingegangen, ist nichts da. Ein
// verpfändetes Sparbuch oder eine Bürgschaft ist kein Geld beim Vermieter; für sie gibt es eigene Schreiben (#899).
// Durchsicht S1: Endet das Mietverhältnis eines verkauften oder übertragenen Objekts am oder nach dem Übergang, kann die
// Kaution auf den Erwerber übergegangen sein (§ 566a BGB, `depositMayPassToAcquirer`); dann sagt der Brief nichts dazu.
// Durchsicht K3: Gezählt werden nur Buchungen bis zum Tag des Briefs; eine vorab gebuchte Rückzahlung nähme den Satz sonst zu
// früh weg.
function depositOpenOf(t: EndedTenancy | undefined, deposits: readonly DepositEntry[] | undefined, property: Property | null, asOf: string): boolean {
  if (!t || deposits === undefined || t.depositForm === 'pledged' || t.depositForm === 'guarantee') return false
  if (t.end != null && property !== null && depositMayPassToAcquirer(t.end, property)) return false
  const state = depositState(t, deposits.filter((e) => e.tenancyId === t.id && e.date <= asOf))
  return state.derived ? state.balanceCents > 0 : state.status === 'erhalten' || state.status === 'teilweise'
}

// #691, Durchsicht: Der eigene Text des Mieters zum Guthaben gilt nach dem Auszug, solange er keinen eigenen zum Guthaben
// nach dem Auszug hat. Eine Regel für Brief (`lettersOf`) und Fenster des Mieters (LetterDrawer), damit es zeigt, was
// gedruckt wird. Ein `null` heißt dort „Ebene darüber“, wie ein fehlender Schlüssel.
export function movedOutTexts<T extends Partial<Record<LetterBlock, string | null>>>(own: T, ended: boolean): T {
  return ended && typeof own.credit === 'string' && typeof own.creditMovedOut !== 'string' ? { ...own, creditMovedOut: own.credit } : own
}

// #691, Durchsicht: Ein eigener Text zum Guthaben in der Vorlage oder am Objekt gilt nicht für ausgezogene Mieter, wenn
// keine Ebene einen eigenen zum Guthaben nach dem Auszug hat; dann steht dort die Vorgabe von Mietfuchs, und das soll
// der Vermieter erfahren. Ein eigener Text des Mieters zum Guthaben gilt ohnehin auch nach dem Auszug (`lettersOf`).
export function creditTextUnused(layers: { installation?: LetterTexts | null; property?: LetterTexts | null; own?: LetterTexts | null }): boolean {
  const all = [layers.installation, layers.property, layers.own]
  if (all.some((l) => typeof l?.creditMovedOut === 'string')) return false
  if (typeof layers.own?.credit === 'string') return false
  return typeof layers.installation?.credit === 'string' || typeof layers.property?.credit === 'string'
}

// #945, Durchsicht: Ein eigener Text zur Nachzahlung (Vorlage, Objekt oder Mieter) gilt bei Lastschrift nicht, denn er bittet
// in aller Regel um Überweisung; übertragen wird er deshalb nicht (anders als `movedOutTexts`). Hat keine Ebene einen eigenen
// Text zu „Nachzahlung bei Lastschrift“, steht die Vorgabe, und „Zu prüfen“ soll das sagen. Ein leerer Text ist ein eigener.
export function backPaymentTextUnused(layers: { installation?: LetterTexts | null; property?: LetterTexts | null; own?: LetterTexts | null }): boolean {
  const all = [layers.installation, layers.property, layers.own]
  if (all.some((l) => typeof l?.backPaymentDebit === 'string')) return false
  return all.some((l) => typeof l?.backPayment === 'string')
}

// #762: Trägt die Staffel die übernommene Stufe in ihrem Monat noch? Eine Stufe beginnt dort (in der Staffel, in die die
// Übernahme schreibt, oder bei zwei Staffeln in einer davon), und die Raten des Monats ergeben genau den übernommenen Betrag.
function takenStageHolds(t: LetterTenancy | undefined, taken: TakenStep, heatingScope: boolean): boolean {
  if (!t) return false
  const main = heatingScope ? (t.heatingPrepayments ?? []) : t.prepayments
  const heating = t.heatingPrepayments ?? []
  const part = taken.heatingCents
  const startsThere = main.some((e) => e.from === taken.from) || (part !== null && heating.some((e) => e.from === taken.from))
  if (!startsThere) return false
  if (part === null) return rateAtMonth(main, taken.from) === taken.cents
  return rateAtMonth(t.prepayments, taken.from) === taken.cents - part && rateAtMonth(heating, taken.from) === part
}

// Das Anschreiben je Mietverhältnis einer Abrechnung. Der Server ruft es mit den Texten aller Ebenen auf; die
// Oberfläche nur, wenn eine Antwort keines trägt (dann mit den Vorgaben von Mietfuchs).
// E26 (#316): § 560 Abs. 4 BGB gilt nur für Wohnraum; bei Gewerbe, Stellplatz oder Lager (gewählte Art) stützt sich die
// Anpassung der Vorauszahlung auf den Vertrag. Ersetzt wird nur die Fundstelle in den beiden Bausteinen der Anpassung, auch
// in eigenen Texten, die sie wörtlich enthalten; ohne gewählte Art bleibt alles wie bisher.
const ADJUST_NORM = 'gemäß § 560 Abs. 4 BGB'
function commercialTexts(texts: Record<LetterBlock, string>, kind: UnitKind | null): Record<LetterBlock, string> {
  if (!isNonResidential(kind)) return texts
  // Praxistest 0.22: Der Betreff nennt die Art statt „Wohnung“, auch in eigenen Texten, die die Vorgabe wörtlich enthalten.
  const subject = texts.subject.replace('Wohnung {Wohnung}', `${unitNounOf(kind)} {Wohnung}`)
  return { ...texts, subject, adjustSuggestion: texts.adjustSuggestion.replace(ADJUST_NORM, 'nach Ihrem Vertrag'), adjustCustom: texts.adjustCustom.replace(ADJUST_NORM, 'nach Ihrem Vertrag') }
}
// Steuernummer oder USt-IdNr. des Vermieters für die Rechnung (#316): am Objekt abweichend, sonst die der Einstellungen;
// die Steuernummer vor der USt-IdNr. (§ 14 Abs. 4 Nr. 2 UStG nennt beide als gleichwertig).
function vatIdentOf(src: Pick<LetterSource, 'settings' | 'property'>): string {
  const pick = (x: string | null | undefined): string => (x ?? '').trim()
  return pick(src.property?.taxNumber) || pick(src.property?.vatId) || pick(src.settings.taxNumber) || pick(src.settings.vatId)
}
// Beschriftung dieser Angabe im Kopf der Rechnung (Durchsicht K1): Eine USt-IdNr. beginnt mit dem Länderkennzeichen (§ 27a
// UStG, „DE“ und neun Ziffern), eine Steuernummer nie mit Buchstaben. Am Wert erkannt, weil das Anschreiben nur ihn trägt.
export const vatIdentLabel = (value: string): 'USt-IdNr.' | 'Steuernummer' => (/^[A-Za-z]{2}/.test(value.trim()) ? 'USt-IdNr.' : 'Steuernummer')

export function lettersOf(s: Pick<Settlement, 'statements' | 'period' | 'heatingPeriods' | 'scope' | 'daysInYear' | 'suggestionWithoutHeating' | 'separateHeating'> & Partial<Pick<Settlement, 'prepaymentArrears'>>, src: LetterSource, conflicts?: TakenConflict[]): Record<string, StatementLetter> {
  const landlord = effectiveLandlord(src.property, src.settings)
  const title = settlementTitle(s)
  const separate = separateOf(s)
  const rules = src.adjustRules ?? DEFAULT_ADJUST_RULES
  // #1038: nur die gesetzten Tage frieren mit ein; ohne Angabe bleibt das Anschreiben Wert für Wert wie vorher.
  // Der Monat der neuen Vorauszahlung nur, wenn er von der Vorgabe abweicht (Durchsicht: der Versand prüft gegen ihn).
  const months = src.letterDates?.adjustFromMonths
  const dates = src.letterDates && (src.letterDates.creditDays !== null || src.letterDates.debitDays !== null || (months !== undefined && months !== DEFAULT_ADJUST_FROM_MONTHS))
    ? {
        ...(src.letterDates.creditDays !== null ? { creditDays: src.letterDates.creditDays } : {}), ...(src.letterDates.debitDays !== null ? { debitDays: src.letterDates.debitDays } : {}),
        ...(months !== undefined && months !== DEFAULT_ADJUST_FROM_MONTHS ? { adjustFromMonths: months } : {}),
      }
    : null
  const out: Record<string, StatementLetter> = {}
  const index = letterIndexOf(src)
  for (const st of s.statements) {
    const own = src.own[st.tenancyId]
    const tenancy = index.tenancyById.get(st.tenancyId)
    const ended = endedBy(tenancy, s.period.to, src, index)
    const debit = paysByDebit(tenancy)
    const ownTexts = own ? movedOutTexts(own.texts, ended) : undefined
    // #1013: nur in der Abrechnung des Objekts (nicht in der getrennten Heizkostenabrechnung) und nicht, wenn die Abrechnung
    // offene Vorauszahlungen als gezahlt ansetzt (`prepaymentArrears`): Dann steckt im Guthaben Geld, das der Mieter nie
    // gezahlt hat (Gegenprüfung der Recherche, Punkt 2).
    const offset = own?.offset === true && st.scope !== 'heating' && s.scope?.kind !== 'heating' && !(s.prepaymentArrears ?? []).some((a) => a.tenancyId === st.tenancyId)
      ? offsetOf(st.balanceCents, src.openBaseRent?.[st.tenancyId]) : null
    // #947, Durchsicht M1: `applyRules` aus für den Monat einer übernommenen Stufe, die die Staffel noch trägt; Schwelle und
    // Richtung gelten nur für Vorschläge, die noch nicht in der Staffel stehen.
    const make = (from: string, applyRules = true) => {
    const split = splitOf(st, tenancy, separate, from)
    // #762: eine Stelle für das „bisher“ in Brief und Übersicht
    const before = prepaymentBeforeFrom(st, tenancy, separate, from)
    const built = buildLetter({
      texts: commercialTexts(mergeLetterTexts(src.installation, src.propertyTexts, ownTexts), st.unitKind ?? null),
      adjustment: own?.adjustment ?? adjustmentDefault(src.settings),
      // #947: Der Vorschlag ist auf den Schritt der Vorlage gerundet, auch bei einer Wahl am Mieter; Schwelle und Richtung
      // gelten nur für die Vorgabe.
      suggestedCents: steppedSuggestion(st.suggestedMonthlyCents, rules.stepCents, before === null ? null : before.cents),
      rules: own?.adjustment || !applyRules ? null : rules,
      from,
      currentCents: unchangedPrepayment(st, tenancy, separate, from),
      endsBefore: endsBefore(tenancy?.end, from),
      beforeOf: (cents, heatingCents) => prepaymentBeforeFrom(st, tenancy, separate, from, { cents, heatingCents }),
      split: split === null ? null : { suggestedHeatingCents: st.suggestedHeatingMonthlyCents ?? null, currentHeatingCents: split.unchangedCents },
      facts: {
        tenantName: st.tenantName,
        unitName: st.unitName,
        propertyName: src.property?.name ?? '',
        title,
        periodStart: st.periodStart,
        periodEnd: st.periodEnd,
        totalShareCents: st.totalShareCents,
        prepaymentCents: st.prepaymentCents,
        balanceCents: st.balanceCents,
        paymentDeadlineDays: landlord.paymentDeadlineDays,
        iban: landlord.iban,
        landlordName: landlord.landlordName,
        prepaymentKind: adjustedPrepaymentLabel(st, separate),
        prepaymentBeforeCents: before === null ? null : before.cents,
        heatingBeforeCents: split === null ? null : split.beforeCents,
        ...(st.secondPrepaymentCoversWater === true ? { secondPrepaymentCoversWater: true } : {}),
        basis: suggestionBasis(st, s.daysInYear),
        salutation: tenancy?.letterSalutation ?? '',
        ...(st.charge === undefined ? {} : { charge: st.charge, taxNumber: vatIdentOf(src) }),
        ...(st.prepaymentBasis === 'net' ? { netBasis: true } : {}),
        ...(st.invoice ? { invoiceNumber: st.invoice.number } : {}),
        ...(tenancy?.iban ? { tenantIban: tenancy.iban } : {}),
        ...(tenancy?.tenantNumber ? { tenantNumber: tenancy.tenantNumber } : {}),
        ...(ended && depositOpenOf(tenancy, src.deposits, src.property, src.asOf) ? { depositOpen: true } : {}),
        ...(debit ? { debit: true } : {}),
        ...(offset ? { offset } : {}),
        ...(offset && ended ? { ended: true } : {}),
      },
    })
    return built
    }
    // #762: Ohne eigenen Monat nennt der Brief den Monat einer schon übernommenen Stufe, aber nur, wenn er genau ihren Betrag
    // ankündigt und die Staffel sie in diesem Monat noch trägt (Durchsicht M1: sonst wäre die Erhöhung rückwirkend). Sonst gilt
    // die Vorgabe aus dem Tag des Briefs, und `conflicts` nennt den Unterschied für „Zu prüfen“.
    const taken = own?.adjustment?.from ? undefined : src.taken?.[st.tenancyId]
    const fallback = own?.adjustment?.from ?? adjustFromFor(src.asOf, s.period.to, src.letterDates?.adjustFromMonths)
    let from = fallback
    let built = make(fallback)
    if (taken) {
      const holds = takenStageHolds(tenancy, taken, st.scope === 'heating')
      const atTaken = make(taken.from, !holds)
      if (holds && atTaken.adjustment.newCents === taken.cents && (atTaken.adjustment.heatingCents ?? null) === taken.heatingCents) {
        from = taken.from
        built = atTaken
      } else if (built.adjustment.newCents !== null && built.adjustment.from != null) {
        conflicts?.push({ tenancyId: st.tenancyId, tenantName: st.tenantName, unitName: st.unitName, takenFrom: taken.from, takenCents: taken.cents, newCents: built.adjustment.newCents, newFrom: built.adjustment.from, stageGone: !holds })
      }
    }
    // #773: Was der Mieter vor der neuen Vorauszahlung zuletzt zahlt, dieselben Zahlen wie das „bisher“ des Briefs (#762).
    // Nur bei einer angekündigten Anpassung; sie friert mit dem Abschluss ein.
    const newCents = built.adjustment.newCents
    const shown = newCents === null || built.adjustment.from == null ? null : prepaymentBeforeFrom(st, tenancy, separate, from, { cents: newCents, heatingCents: built.adjustment.heatingCents ?? null })
    const dated = shown === null ? built
      : { ...built, adjustment: { ...built.adjustment, beforeCents: shown.cents, ...(built.adjustment.heatingCents == null ? {} : { heatingBeforeCents: shown.heatingCents }) } }
    // #316 (Stelle 13): netto oder brutto wie die Staffel, nur bei einem Mieter mit Umsatzsteuer.
    const withBefore = st.prepaymentBasis === undefined ? dated : { ...dated, adjustment: { ...dated.adjustment, basis: st.prepaymentBasis } }
    const unit = index.unitById.get(st.unitId)
    const area = unit?.areaM2 ?? 0
    const labor35a: NonNullable<StatementLetter['labor35a']> = {}
    for (const r of st.rows) {
      if ((r.labor35aCents ?? 0) <= 0) continue
      const item = index.itemById.get(r.costItemId)
      const laborCents = item?.labor35aCents ?? 0
      if (item && laborCents > 0 && laborCents <= Math.abs(item.amountCents)) labor35a[item.id] = { amountCents: item.amountCents, laborCents }
    }
    out[st.tenancyId] = {
      ...withBefore,
      sender: { name: landlord.landlordName, returnLine: returnLine(landlord, src.property), address: landlord.landlordAddress, contact: landlord.landlordContact, footer: footerLine(landlord) },
      // #964: abweichende Anschrift am Mietverhältnis, sonst die der Wohnung, sonst die des Objekts
      recipient: recipientLines(st.tenantName, tenancy, premisesOf(entranceOf(unit, src.units ?? []), src.property)),
      premises: { address: unitAddress(entranceOf(unit, src.units ?? []), src.property), areaM2: area > 0 ? area : null, ...(area > 0 && unit?.areaEstimated ? { areaEstimated: true as const } : {}) },
      ...(Object.keys(labor35a).length > 0 ? { labor35a } : {}),
      ...(ended ? { ended: true as const } : {}),
      ...(debit ? { debit: true as const } : {}),
      ...(offset ? { offset } : {}),
      ...(dates ? { dates } : {}),
    }
  }
  return out
}

// ---------- Die Abrechnung als Rechnung (#316, S1-6b; Spezifikation Abschnitt 4 „Was wo steht“, 6.1) ----------

// Ist die Abrechnung dieses Mieters eine Rechnung mit Umsatzsteuer? Nur mit `charge` und mindestens einem steuerpflichtigen
// Monat (`byRate` nicht leer). Ein Mieter, dessen Monate alle steuerfrei sind (Rückfall, Ende der Option), und jeder
// Wohnungsmieter druckt wie bisher.
export const isVatInvoice = (st: Pick<Statement, 'charge'>): boolean => (st.charge?.byRate.length ?? 0) > 0

// Je Position Anteil brutto, die Vorsteuer aus den Rechnungen darin und der Anteil ohne sie (6.1 Nr. 2, 3): die Zeilen, wie
// die Abrechnung sie verteilt hat. Als Spalten der Rechnung nur, wo ihre Summe netto das Entgelt ist (`invoiceColumns`).
export function invoiceLines(st: Pick<Statement, 'rows'>): { label: string; grossCents: number; vatCents: number; netCents: number }[] {
  return st.rows.filter((r) => r.shareCents !== 0).map((r) => {
    const vatCents = r.inputVatCents ?? 0
    return { label: r.description && r.description !== r.category ? `${r.category}: ${r.description}` : r.category, grossCents: r.shareCents, vatCents, netCents: r.shareCents - vatCents }
  })
}

// Durchsicht von S1-6b, M1 und S1: Eine Rechnung hat genau ein Netto. Die Spalten „abzüglich Vorsteuer aus den Rechnungen“
// und „Ihr Anteil netto (Entgelt)“ stehen nur, wenn die Summe der Spalte das Entgelt der Zusammenfassung ist: alle Sätze
// „zuzüglich“, nichts steuerfrei, die ganze Vorsteuer zugeordnet. Bei „enthalten“ ist das Netto der Kostenbetrag ohne die
// herausgerechnete Steuer (E21), die Vorsteuer der Lieferanten spielt dort keine Rolle; mit steuerfreiem Teil (Wechsel im
// Jahr, Teiloption) teilt `charge` erst die Summe (E24). In beiden Fällen herleitet die Zusammenfassung das Netto selbst.
export const INVOICE_COLUMN_LABELS = { vat: 'abzüglich Vorsteuer aus den Rechnungen', net: 'Ihr Anteil netto (Entgelt)' } as const
export function invoiceColumns(st: Pick<Statement, 'charge' | 'rows'>): boolean {
  const c = st.charge
  if (c === undefined || c.byRate.length === 0 || c.exemptCents !== 0 || c.byRate.some((r) => r.included)) return false
  const lines = invoiceLines(st)
  return lines.reduce((a, l) => a + l.vatCents, 0) === c.assignedInputVatCents && lines.reduce((a, l) => a + l.netCents, 0) === c.netCents
}

const pct = (rate: number): string => `${String(rate).replace('.', ',')} %`

// Das Ergebnis mit Vorzeichen in Worten (Durchsicht M2, S2): positiv ist ein Guthaben des Mieters (wie `balanceCents`).
type ResultWord = 'Guthaben' | 'Nachzahlung' | 'Ergebnis'
const resultWord = (cents: number): ResultWord => (cents > 0 ? 'Guthaben' : cents < 0 ? 'Nachzahlung' : 'Ergebnis')
const inResult = (w: ResultWord): string => (w === 'Nachzahlung' ? 'in der Nachzahlung' : `im ${w}`)
// Netto und Steuer des Saldos in verschiedener Richtung (G1: Guthaben 7,50 = netto −2,00 + Steuer 9,50): Dann trägt jeder
// Teil sein eigenes Wort, sonst ginge die Summe nicht auf.
const mixedSigns = (b: StatementCharge['balance']): boolean => Math.sign(b.netCents) * Math.sign(b.vatCents) < 0
const vatWord = (cents: number): string => (cents > 0 ? 'Erstattung' : 'Nachzahlung')

// Die Zeilen des Ergebnisses netto, Steuer, brutto (Durchsicht M2, S2).
function resultLines(b: StatementCharge['balance']): { label: string; cents: number; strong?: boolean }[] {
  const word = resultWord(b.grossCents)
  if (mixedSigns(b)) {
    return [
      { label: `${resultWord(b.netCents)} netto`, cents: Math.abs(b.netCents) },
      { label: `${vatWord(b.vatCents)} Umsatzsteuer`, cents: Math.abs(b.vatCents) },
      { label: word, cents: Math.abs(b.grossCents), strong: true },
    ]
  }
  return [
    { label: `${word} netto`, cents: Math.abs(b.netCents) },
    { label: `Umsatzsteuer ${inResult(word)}`, cents: Math.abs(b.vatCents) },
    { label: `${word} brutto`, cents: Math.abs(b.grossCents), strong: true },
  ]
}

// Die Platzhalter {ErgebnisNetto} und {ErgebnisUmsatzsteuer} (Durchsicht M2): bei gleichem Vorzeichen nur der Betrag, bei
// verschiedenem mit dem eigenen Wort des Teils („Nachzahlung 2,00 €“, „Erstattung 9,50 €“).
function resultValues(b: StatementCharge['balance']): { net: string; vat: string } {
  if (!mixedSigns(b)) return { net: euro(Math.abs(b.netCents)), vat: euro(Math.abs(b.vatCents)) }
  return { net: `${resultWord(b.netCents)} ${euro(Math.abs(b.netCents))}`, vat: `${vatWord(b.vatCents)} ${euro(Math.abs(b.vatCents))}` }
}

// Die Zusammenfassung unter der Tabelle (Abschnitt 4, Durchsicht M1 bis M3, S1):
// - Kosten: bei „zuzüglich“ mit Spalten (`invoiceColumns`) „Entgelt (Summe netto)“, Steuer je Satz „auf“, „Rechnungsbetrag
//   brutto“; bei „enthalten“ (alle Sätze) „Summe Ihrer Kosten (brutto)“, „darin Umsatzsteuer“ je Satz, „Entgelt netto“;
//   sonst (steuerfreier Teil, Mischung der Arten) hergeleitet aus den Kosten brutto: steuerfrei, steuerpflichtig, Vorsteuer
//   anteilig (nur ohne „enthalten“), Entgelt, Steuer je Satz in ihrer Art, „zuzüglich steuerfreier Teil“, Rechnungsbetrag.
// - Vorauszahlungen netto, Steuer, brutto, wenn über sie Rechnungen bestehen (`prepayment.invoiced`, § 14 Abs. 5 Satz 2
//   UStG), sonst nur „bereits gezahlt“ brutto (C1b). Abgesetzt ist nur das Gezahlte (E22).
// - Ergebnis: die letzte Zeile ist immer der Saldo wie im Anschreiben (`charge.balance`). Ist eine Vorauszahlung offen, ein
//   Rechenweg mit Richtung: abzüglich gezahlte Vorauszahlungen (davon netto und Steuer), „noch zu zahlen“ bzw. „zu
//   erstatten laut Rechnung“ (`invoicePayableCents`), ab- bzw. zuzüglich das offene Soll, „Ergebnis der Abrechnung: …“
//   nur brutto. Sonst netto und Steuer des Ergebnisses je mit Wort (`resultLines`).
// Ohne Rechnung leer.
//
// Eine Zeile der Zusammenfassung. `sign` steht vor dem Betrag, wo eine Zeile abgezogen oder hinzugezählt wird (Rechenweg mit
// Richtung, Nachprüfung M3); `costs` markiert die erste Zeile der Kosten brutto, die die Seite weglässt, wenn die Tabelle
// denselben Betrag schon als Summe zeigt (Nachprüfung, Kann 5).
export type InvoiceSummaryLine = { label: string; cents: number; strong?: boolean; sign?: '−' | '+'; costs?: true }
export function invoiceSummary(st: Pick<Statement, 'charge' | 'rows'>): InvoiceSummaryLine[] {
  const c = st.charge
  if (c === undefined || c.byRate.length === 0) return []
  const out: InvoiceSummaryLine[] = []
  const onTop = c.byRate.filter((r) => !r.included)
  const allIncluded = onTop.length === 0
  const taxLine = (r: StatementCharge['byRate'][number], plainIncluded: boolean): { label: string; cents: number } => r.included
    ? { label: plainIncluded ? `darin Umsatzsteuer ${pct(r.rate)}` : `darin Umsatzsteuer ${pct(r.rate)} aus ${euro(r.netCents + r.vatCents)}`, cents: r.vatCents }
    : { label: `Umsatzsteuer ${pct(r.rate)} auf ${euro(r.netCents)}`, cents: r.vatCents }
  if (invoiceColumns(st)) {
    out.push({ label: 'Entgelt (Summe netto)', cents: c.netCents }, ...c.byRate.map((r) => taxLine(r, false)), { label: 'Rechnungsbetrag brutto', cents: c.costsCents, strong: true })
  } else if (allIncluded && c.exemptCents === 0) {
    const one = c.byRate.length === 1
    out.push({ label: 'Summe Ihrer Kosten (brutto)', cents: c.costsCents, strong: true, costs: true }, ...c.byRate.map((r) => taxLine(r, one)), { label: 'Entgelt netto', cents: c.netCents })
  } else {
    const taxable = c.byRate.reduce((a, r) => a + (r.included ? r.netCents + r.vatCents : r.netCents), 0) + (allIncluded ? 0 : c.assignedInputVatCents)
    out.push({ label: 'Ihre Kosten (brutto)', cents: c.exemptCents + taxable, costs: true })
    if (c.exemptCents !== 0) out.push({ label: 'davon steuerfrei nach § 4 Nr. 12 UStG', cents: c.exemptCents }, { label: 'davon steuerpflichtig', cents: taxable })
    if (onTop.length === c.byRate.length) out.push({ label: 'abzüglich Vorsteuer aus den Rechnungen, anteilig', cents: c.assignedInputVatCents })
    // Nachprüfung, G1: Der steuerfreie Teil kommt als eigene Zeile wieder hinzu, so geht der Rechnungsbetrag auf.
    out.push({ label: 'Entgelt (Summe netto)', cents: c.netCents }, ...c.byRate.map((r) => taxLine(r, false)))
    if (c.exemptCents !== 0) out.push({ label: 'zuzüglich steuerfreier Teil', cents: c.exemptCents })
    out.push({ label: 'Rechnungsbetrag brutto', cents: c.costsCents, strong: true })
  }
  const p = c.prepayment
  if (p.openGrossCents !== 0) {
    // Nachprüfung M3: Rechenweg mit Richtung. Vom Rechnungsbetrag gehen die gezahlten Vorauszahlungen ab (E22, nur das
    // Vereinnahmte), es bleibt der Zahlbetrag der Rechnung; die vereinbarten, noch offenen gehen davon ab (oder kommen zu
    // einer Erstattung hinzu), es bleibt das Ergebnis der Abrechnung wie im Brief (`balance`).
    const payable = c.costsCents - p.grossCents
    // Nachtrag: Der Abzug setzt beim Rechnungsbetrag an; bei „enthalten“ endet der Kostenteil sonst mit dem Entgelt netto.
    if (out.at(-1)?.label !== 'Rechnungsbetrag brutto') out.push({ label: 'Rechnungsbetrag brutto', cents: c.costsCents, strong: true })
    out.push({ label: p.invoiced ? 'abzüglich gezahlte Vorauszahlungen' : 'abzüglich bereits gezahlt', cents: p.grossCents, sign: '−' })
    if (p.invoiced) out.push({ label: 'davon netto', cents: p.netCents }, { label: 'davon Umsatzsteuer', cents: p.vatCents })
    out.push(
      { label: payable > 0 ? 'noch zu zahlen laut Rechnung' : payable < 0 ? 'zu erstatten laut Rechnung' : 'laut Rechnung ausgeglichen', cents: Math.abs(payable) },
      payable >= 0
        ? { label: 'abzüglich vereinbarte, noch nicht gezahlte Vorauszahlungen (im Mietkonto offen)', cents: p.openGrossCents, sign: '−' }
        : { label: 'zuzüglich vereinbarte, noch nicht gezahlte Vorauszahlungen (im Mietkonto offen)', cents: p.openGrossCents, sign: '+' },
      { label: `Ergebnis der Abrechnung: ${c.balance.grossCents === 0 ? 'ausgeglichen' : resultWord(c.balance.grossCents)}`, cents: Math.abs(c.balance.grossCents), strong: true },
    )
    return out
  }
  if (p.invoiced) {
    out.push(
      { label: 'Vorauszahlungen netto', cents: p.netCents },
      { label: allIncluded ? 'Umsatzsteuer in den Vorauszahlungen' : 'Umsatzsteuer auf die Vorauszahlungen', cents: p.vatCents },
      { label: 'Vorauszahlungen brutto', cents: p.grossCents },
      ...resultLines(c.balance),
    )
  } else {
    out.push({ label: 'bereits gezahlt', cents: p.grossCents }, { label: resultWord(c.balance.grossCents), cents: Math.abs(c.balance.grossCents), strong: true })
  }
  return out
}

// Sätze unter der Zusammenfassung, nur bei offener Vorauszahlung (Nachprüfung M3, N1; Spezifikation 6.1 Nr. 5, E22): mit
// Rechnung über die Vorauszahlungen die Fundstelle, dann was offen ist und was nach dem Verrechnen mit dem Ergebnis bleibt.
export function invoiceNotes(st: Pick<Statement, 'charge' | 'rows'>): string[] {
  const c = st.charge
  if (c === undefined || c.byRate.length === 0 || c.prepayment.openGrossCents === 0) return []
  const open = c.prepayment.openGrossCents
  // Was nach dem Verrechnen mit dem Ergebnis zu zahlen bleibt, ist der Zahlbetrag der Rechnung (offen − Saldo).
  const payable = open - c.balance.grossCents
  const b = c.balance.grossCents
  const rest = b < 0
    ? `; zusammen mit der Nachzahlung sind ${euro(payable)} zu zahlen.`
    : b === 0
      ? ' und zu zahlen.'
      : payable > 0
        ? `; mit dem Guthaben verrechnet bleiben ${euro(payable)} zu zahlen.`
        : payable < 0
          ? `; mit dem Guthaben verrechnet bleiben ${euro(-payable)} zu erstatten.`
          : '; mit dem Guthaben verrechnet ist nichts mehr zu zahlen.'
  return [
    // Nachprüfung N1: die Fundstelle nur, wo über die Vorauszahlungen Rechnungen bestehen (C1b nicht).
    ...(c.prepayment.invoiced ? ['Abgesetzt sind die gezahlten Vorauszahlungen mit ihrer Umsatzsteuer (§ 14 Abs. 5 Satz 2 UStG).'] : []),
    `Die Vorauszahlungen über ${euro(open)} sind noch offen${rest}`,
  ]
}

// ---------- Berichtigung im Anschreiben (#316, S1-7.2) ----------
//
// Ein fester Absatz wie der Satz zum vorläufigen Stand, kein Baustein: Die Bausteine stehen in der Datenbank fest
// (CHECK), und der Absatz hängt an der Rechnung, nicht an einer Vorlage. Er sagt dem Mieter, welche Rechnung berichtigt
// ist und warum, was aus dem früheren Ergebnis wird und, bei Rücknahme oder Wegfall der Option, dass die Steuer aus den
// Vorauszahlungen zurückgeht (Fall G4: vorher 119,00 € Guthaben, jetzt 104,00 € Nachzahlung und 456,00 € im Mietkonto).
const CORRECTION_REASONS: Record<InvoiceReason, string> = {
  withdrawn: 'die Option zur Umsatzsteuer zurückgenommen ist und das Finanzamt der Berichtigung zugestimmt hat',
  misentered: 'die Umsatzsteuer für Monate ausgewiesen war, in denen keine anfiel, und das Finanzamt der Berichtigung zugestimmt hat',
  usageLeft: 'die Voraussetzungen für die Umsatzsteuer auf die Miete entfallen sind',
  reopen: 'sich Angaben der Abrechnung geändert haben',
}
// „ein Guthaben von 119,00 €“ bzw. im Dativ „einem Guthaben von 119,00 €“ (positiv Guthaben wie `balanceCents`).
const resultPhrase = (cents: number, dative = false): string =>
  cents > 0 ? `${dative ? 'einem' : 'ein'} Guthaben von ${euro(cents)}`
    : cents < 0 ? `${dative ? 'einer' : 'eine'} Nachzahlung von ${euro(-cents)}`
      : dative ? 'einem ausgeglichenen Ergebnis' : 'weder eine Nachzahlung noch ein Guthaben'
// Durchsicht F1 und 3: Die Monate, deren Vorauszahlungen eine Berichtigung ohne Steuer absetzt, wenn andere Monate des Zeitraums
// Steuer tragen: „ab Juli 2025“ (bis zum Ende des Zeitraums), sonst „für Juli bis September 2025“, mehrere Spannen mit „und“,
// das Jahr nur einmal am Ende, wenn alle im selben Jahr liegen. Ohne Monate null. Eine Stelle für Brief und BT-22.
const MONTH_ONLY = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember']
export function refundSpanText(months: readonly string[], periodStart: string, periodEnd: string): string | null {
  const sorted = [...new Set(months)].sort()
  if (sorted.length === 0) return null
  const runs: string[][] = []
  for (const m of sorted) {
    const run = runs[runs.length - 1]
    const last = run?.[run.length - 1]
    if (run && last !== undefined && addMonths(last, 1) === m) run.push(m)
    else runs.push([m])
  }
  const only = runs.length === 1 ? runs[0] : undefined
  if (only && only[only.length - 1] === periodEnd.slice(0, 7) && only[0] !== periodStart.slice(0, 7)) return `ab ${monthName(only[0] ?? '')}`
  const year = sorted[0]?.slice(0, 4)
  const oneYear = sorted.every((m) => m.slice(0, 4) === year)
  const name = (m: string): string => MONTH_ONLY[Number(m.slice(5, 7)) - 1] ?? m
  const parts = oneYear
    ? runs.map((r) => (r.length === 1 ? name(r[0] ?? '') : `${name(r[0] ?? '')} bis ${name(r[r.length - 1] ?? '')}`))
    : runs.map((r) => (r.length === 1 ? monthName(r[0] ?? '') : `${monthName(r[0] ?? '')} bis ${monthName(r[r.length - 1] ?? '')}`))
  const joined = parts.length > 1 ? `${parts.slice(0, -1).join(', ')} und ${parts[parts.length - 1]}` : parts[0]
  return `für ${joined}${oneYear ? ` ${year}` : ''}`
}

export function correctionParagraph(c: LetterCorrection, balanceCents: number): string {
  const head = `Diese Abrechnung (Rechnung Nr. ${c.number}) berichtigt die Rechnung Nr. ${c.corrects} vom ${fmtDate(c.correctsOn)}, weil ${CORRECTION_REASONS[c.reason ?? 'reopen']}.`
  const result = c.previousBalanceCents === balanceCents
    ? `Am Ergebnis ändert sich nichts: Es bleibt bei ${resultPhrase(balanceCents, true)}.`
    : `Die bisherige Rechnung wies ${resultPhrase(c.previousBalanceCents)} aus, jetzt ergibt sich ${resultPhrase(balanceCents)}.`
  const refund = c.prepaymentVatRefundCents > 0
    ? ` Ihre Vorauszahlungen${c.prepaymentVatRefundSpan ? ` ${c.prepaymentVatRefundSpan}` : ''} sind deshalb ohne Umsatzsteuer abgesetzt; die darin gezahlte Umsatzsteuer von ${euro(c.prepaymentVatRefundCents)} wird Ihnen erstattet bzw. im Mietkonto gutgeschrieben.`
    : ''
  return `${head} ${result}${refund}`
}

// Vermerk über der Rechnung (Durchsicht M4): Er hängt an der ausgestellten Rechnung, nicht am Abschluss. Offen ist die
// Abrechnung ein Entwurf (die Nummer entsteht erst beim Abschluss, Abschnitt 4); abgeschlossen ohne Nummer ist sie keine
// Rechnung im Sinne des § 14 UStG (Abs. 4 Nr. 4 verlangt die Nummer). Mit Nummer kein Vermerk, dann gilt der Fußsatz.
export const INVOICE_DRAFT_MARK = 'Entwurf, keine Rechnung'
export const INVOICE_NO_NUMBER_MARK = 'Keine Rechnung im Sinne des § 14 UStG (Rechnungsnummer fehlt)'
// Weicht der Stand von der geltenden Rechnung ab (R2), sagt der Vermerk, dass das Papier keine Rechnung ist und welche
// maßgeblich bleibt; sonst wirkte es wie eine zweite Rechnung über dieselbe Leistung (§ 14c Abs. 1 UStG, UStAE 14c.1 Abs. 4).
export const invoiceStandingMark = (s: { number: string; issuedOn: string }): string =>
  `Keine Rechnung: Diese Abrechnung weicht von der Rechnung Nr. ${s.number} vom ${s.issuedOn.slice(8, 10)}.${s.issuedOn.slice(5, 7)}.${s.issuedOn.slice(0, 4)} ab. Maßgeblich bleibt diese Rechnung, bis sie berichtigt ist.`
export const invoiceMark = (st: Pick<Statement, 'charge' | 'invoice' | 'invoiceStanding'>, closed: boolean): string | null =>
  st.invoiceStanding && !st.invoice ? invoiceStandingMark(st.invoiceStanding)
    : !isVatInvoice(st) || st.invoice ? null : closed ? INVOICE_NO_NUMBER_MARK : INVOICE_DRAFT_MARK

// Der Fußsatz der Rechnung, wörtlich aus Abschnitt 4: mit E-Rechnung verweist er auf sie als maßgebliche Fassung, sonst
// § 14 UStG. Ohne ausgestellte Rechnung (vor S1-7 immer) leer.
export function invoiceFooter(st: Pick<Statement, 'charge' | 'invoice'>, eInvoice: boolean): string {
  if (!isVatInvoice(st) || !st.invoice) return ''
  return eInvoice
    ? `Diese Abrechnung ist eine Rechnung. Die maßgebliche Fassung ist die E-Rechnung Nr. ${st.invoice.number}.`
    : 'Diese Abrechnung ist eine Rechnung im Sinne des § 14 UStG.'
}
