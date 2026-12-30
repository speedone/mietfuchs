import { isDay } from '../../shared/time/day.ts'
import type { LockKey } from '../../shared/types.ts'
import { lockKeysText } from '../../shared/lockKeys.ts'
import { lockKeyRows, lockKeysBody, type LockKeyField, type LockKeyRow } from './lockKeysForm'
import { monthSpanText } from '../../shared/heatingPeriod.ts'
import type { CostItem, FederalState, Property, PropertyKind, Settings, Unit } from './types'
import { baseUsage, usageChangesOf } from '../../shared/unitUsage.ts'
import { inheritedForOther, inheritedFromSettings, inheritedText, type InheritedField } from '../../shared/landlord.ts'
import { andList } from '../../shared/wording.ts'
import { PROPERTY_KIND_LABELS } from './types'
import { ibanForSave, ibanToInput, storedIbanInvalid } from './ibanField'
import { fmtDate, fmtEuro, parseEuro } from './api'
import { ACQUISITION_WARN_PERCENT_DEFAULT } from '../../shared/acquisition.ts'
import { IBAN_LABELS } from '../../shared/iban.ts'
import type { Problem } from './formProblems'
import { propertyVatBody, propertyVatFormOf, type PropertyVatBody, type PropertyVatForm, type VatSettingsField } from './vatSettingsForm'
import { isFederalState, localHolidaysOf, STATES, stateName } from '../../shared/holidays.ts'
import { soldYear, spreadEndYears, type SpreadEnd } from '../../shared/archive.ts'
import { allowsSpread, spreadRestQuestions, spreadSpan } from '../../shared/spread.ts'
import { LAW_AS_OF, valueAt } from '../../shared/law/register.ts'
import { bgbRentCap } from '../../shared/law/bgb-betrkv.ts'

// Die Entscheidungslogik der Karte „Objekt“ (#92), ohne DOM prüfbar wie costForm.ts und
// unitForm.ts; die Komponente rendert nur.

export type PropertyForm = {
  name: string
  address: string
  kind: PropertyKind
  // Abweichende Angaben gelten nur mit Haken; sonst die Vorgabe aus den Einstellungen.
  own: boolean
  landlordName: string
  iban: string
  paymentDeadlineDays: string
  // Teil 2 von #415: Anschrift und Kontakt des Vermieters für Rücksendeangabe und Fußzeile des Briefs
  landlordAddress: string
  landlordContact: string
  // Kabelanlage vor oder ab dem 01.12.2021 errichtet (#121)
  cable: CableAnswer
  // Angespannter Wohnungsmarkt mit Geltung der Verordnung (§ 5d CO2KostAufG, Heizung PR 18)
  tightMarket: TightMarketAnswer
  tightMarketFrom: string
  tightMarketTo: string
  // Bundesland für Fristen und Feiertage; '' heißt unbekannt.
  state: FederalState | ''
  // Kappungsgrenzen-Verordnung nach § 558 Abs. 3 BGB (#191)
  rentCap: RentCapAnswer
  // Positionen gleicher Kostenart in der Abrechnung zusammenfassen (#946); aus heißt jede Position einzeln.
  combine: boolean
  // #1119: Mieteinzug in einem anderen Programm; gesendet nur bei einer Änderung, der Server fragt dann nach.
  rentElsewhere: boolean
  rentElsewhereSaved: boolean
  // Schlüssel des Hauses (#1198); gesendet nur eine Änderung
  lockKeys: LockKeyRow[]
  lockKeysSaved: LockKeyRow[]
} & TaxHeaderForm & {
  // Der gespeicherte Stand des Abschnitts „Für die Steuer (Anlage V)“ (#96 PR 2): Gesendet wird nur, was davon abweicht,
  // damit ein Speichern ohne Eingabe nichts Neues schickt (client/CLAUDE.md, „nur gesendet, was sich geändert hat“).
  taxSaved: TaxHeaderForm
  // Das Jahr des vorzeitigen Endes nach § 82b Abs. 2 EStDV (#262 PR 4) als Text der Auswahl, '' heißt keines; dazu der
  // gespeicherte Stand, denn gesendet wird nur eine Änderung (sie löst die Rückfrage aus).
  spreadRestYear: string
  spreadRestSaved: string
  // Anschaffungskosten des Gebäudes und „Warnen ab“ für die 15-%-Grenze (#801, PR 7, Entwurf 8.3) als Text, dazu der
  // gespeicherte Stand; gesendet wird nur eine Änderung.
  acquisitionCost: string
  acquisitionCostSaved: string
  acquisitionWarn: string
  acquisitionWarnSaved: string
  // Kauf (#1148) als Text, dazu der gespeicherte Stand; gesendet wird nur eine Änderung.
  purchasePrice: string
  purchaseCosts: string
  rentedPurchasePrice: string
  purchaseSaved: PurchaseForm
  // Umsatzsteuer am Objekt (#316, S1-4.2): eigene Angaben oder wie in den Einstellungen; gesendet wird nur eine Änderung
  // gegenüber `vatSaved` (vatSettingsForm.ts).
  vat: PropertyVatForm
  vatSaved: Pick<Property, 'ownVatEntity' | 'vatStatus' | 'taxNumber' | 'vatId'>
}

export type PurchaseForm = { purchasePrice: string; purchaseCosts: string; rentedPurchasePrice: string }

// Kopf der Anlage V (#96 PR 2, Entwurf B2): Z. 6 Aktenzeichen, Z. 7 vier Daten. Texte, wie eingegeben.
export type TaxHeaderForm = {
  groundTaxFileNumber: string
  purchaseContractOn: string
  ownershipTransferOn: string
  buildingApplicationOn: string
  completedOn: string
}
export type TaxHeaderField = keyof TaxHeaderForm
export const TAX_HEADER_FIELDS: readonly TaxHeaderField[] = ['groundTaxFileNumber', 'purchaseContractOn', 'ownershipTransferOn', 'buildingApplicationOn', 'completedOn']
const EMPTY_TAX_HEADER: TaxHeaderForm = { groundTaxFileNumber: '', purchaseContractOn: '', ownershipTransferOn: '', buildingApplicationOn: '', completedOn: '' }
// Die Beschriftungen am Feld und in der Karte zum Lesen (wie im Verlauf, journalView.ts).
export const TAX_HEADER_LABELS: Record<TaxHeaderField, string> = {
  groundTaxFileNumber: 'Aktenzeichen laut Grundsteuermessbescheid',
  purchaseContractOn: 'Notar- oder Kaufvertrag vom',
  ownershipTransferOn: 'Eigentumsübergang am',
  buildingApplicationOn: 'Bauantrag oder Bauanzeige vom',
  completedOn: 'Fertiggestellt am',
}
// Höchstlänge wie die Bedingung `properties_ground_tax_file_number_valid` (Schutz gegen versehentlich Eingefügtes).
export const GROUND_TAX_FILE_NUMBER_MAX = 40

// Das Aktenzeichen, wie es in Zeile 6 gehört: „ohne Sonderzeichen“, also nur Ziffern und Buchstaben. Gespeichert bleibt
// es wie eingegeben, denn die Formate sind je Land verschieden und eine Prüfung der Form wäre geraten.
export const fileNumberDigits = (text: string): string => text.replace(/[^\p{L}\p{N}]/gu, '')

// Ein Tag des Kopfs: leer, 'JJJJ-MM-TT' (Kalenderfeld) oder deutsch 'T.M.JJJJ'; ein Tag, den es nicht gibt, ist ein Fehler.
export function headerDateText(text: string): { date: string | null } | { error: string } {
  const t = text.trim()
  if (t === '') return { date: null }
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(t)
  const de = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(t)
  const [y, m, d] = iso ? [iso[1], iso[2], iso[3]] : de ? [de[3], de[2], de[1]] : []
  if (y === undefined || m === undefined || d === undefined) return { error: 'kein Datum; bitte als TT.MM.JJJJ oder im Kalender wählen' }
  const date = `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`
  if (!isDay(date)) return { error: 'diesen Tag gibt es nicht' }
  return { date }
}

// Ist am Objekt etwas aus dem Kopf der Anlage V eingetragen? Dann steht der Abschnitt offen.
export const hasTaxHeader = (p: Property): boolean => TAX_HEADER_FIELDS.some((f) => (p[f] ?? null) !== null)
const taxHeaderOf = (p: Property): TaxHeaderForm => ({
  groundTaxFileNumber: p.groundTaxFileNumber ?? '',
  purchaseContractOn: p.purchaseContractOn ?? '',
  ownershipTransferOn: p.ownershipTransferOn ?? '',
  buildingApplicationOn: p.buildingApplicationOn ?? '',
  completedOn: p.completedOn ?? '',
})

// #946: Schalter am Objekt, mit dem Satz und der Fundstelle, die das Formular darunter zeigt.
// ---------- Mieteinzug in einem anderen Programm (#1119) ----------
export const RENT_ELSEWHERE_LABEL = 'Die Mieten ziehe ich in einem anderen Programm ein'
export const RENT_ELSEWHERE_HINT = 'Dann kein Rückstand und keine Zahlungserinnerung; in der Abrechnung gelten die Vorauszahlungen laut Vertrag als gezahlt.'
export const rentElsewhereSinceText = (month: string): string => `Gilt ab ${monthSpanText([month])}; was davor erfasst ist, bleibt im Mietkonto.`

export const COMBINE_LABEL = 'Positionen gleicher Kostenart in der Abrechnung zusammenfassen'
export const COMBINE_HINT = 'Mehrere Rechnungen derselben Kostenart mit demselben Umlageschlüssel und derselben Verteilung (dieselben Wohnungen, Mengen und Tage des Mieters im Zeitraum, derselbe Leistungszeitraum) stehen dann in der Aufstellung Ihrer Mieter als eine Zeile mit ihrer Summe, etwa drei Rechnungen des Schornsteinfegers. Das ist zulässig: Die Abrechnung muss je Kostenart nur den Gesamtbetrag nennen, nicht jede einzelne Rechnung (BGH, Urteil vom 20.01.2016, VIII ZR 93/15, Rn. 17 und 21). Nie zusammengefasst werden „Sonstige Betriebskosten“, „Sonstige, nur Gewerbe laut Vertrag“, Heizung und Warmwasser, Abzüge und Gutschriften sowie Rechnungen, deren Leistungszeitraum über den Abrechnungszeitraum hinausgeht. Rechenweg, Kontrollansicht, Belegmappe und die Tabelle nach § 35a EStG bleiben je Rechnung, die Beträge centgenau gleich. Abgeschlossene Abrechnungen drucken weiter so, wie sie beim Abschluss standen.'

export type CableAnswer = 'vor' | 'nach' | 'unbekannt'
export const CABLE_LABELS: Record<CableAnswer, string> = {
  unbekannt: 'unbekannt oder keine Anlage',
  vor: 'vor dem 01.12.2021 errichtet',
  nach: 'ab dem 01.12.2021 errichtet',
}

// § 5d Abs. 1 Nr. 1 und Abs. 3 Satz 2 CO2KostAufG (Heizung PR 18): ob das Gebäude in einem Gebiet liegt, das eine
// der drei Verordnungen nach dem BGB bestimmt (Prüfung S9).
export type TightMarketAnswer = 'unbekannt' | 'ja' | 'nein'
export const TIGHT_MARKET_LABELS: Record<TightMarketAnswer, string> = {
  unbekannt: 'weiß ich nicht',
  ja: 'ja, das Gebäude liegt in einem solchen Gebiet',
  nein: 'nein',
}

// Gilt in der Gemeinde eine Verordnung nach § 558 Abs. 3 Satz 2, 3 BGB (#191)? „weiß nicht“ rechnet wie „ja“ mit dem
// niedrigeren Satz (Entwurf R12): Ein kleineres Verlangen ist nie unwirksam. Die Prozente kommen aus dem Register.
const RENT_CAP = valueAt(bgbRentCap, LAW_AS_OF)
export type RentCapAnswer = 'unbekannt' | 'ja' | 'nein'
export const RENT_CAP_QUESTION = `Gilt in der Gemeinde eine Kappungsgrenzen-Verordnung (${RENT_CAP.reducedPercent} %)?`
export const RENT_CAP_LABELS: Record<RentCapAnswer, string> = {
  unbekannt: 'weiß ich nicht',
  ja: 'ja',
  nein: 'nein',
}
export const RENT_CAP_HINT = `Mit Verordnung darf die Miete bei einer Erhöhung bis zur Vergleichsmiete in ${RENT_CAP.years} Jahren um höchstens ${RENT_CAP.reducedPercent} % steigen, sonst um ${RENT_CAP.percent} %. Manche Verordnungen nennen nur Teile einer Gemeinde. Bei „weiß ich nicht“ rechnet Mietfuchs mit ${RENT_CAP.reducedPercent} %. Abrechnung, Mietkonto und Steuer berührt die Angabe nicht.`
const rentCapSummary = (v: boolean | null | undefined): string =>
  v === true ? `ja (${RENT_CAP.reducedPercent} %)` : v === false ? `nein (${RENT_CAP.percent} %)` : `weiß nicht (Mietfuchs rechnet mit ${RENT_CAP.reducedPercent} %)`

// Das Bundesland (shared/holidays.ts). Leer steht vorn und sagt, was dann gilt; die Länder folgen in der
// Reihenfolge der Liste, die Kürzel sind die Werte, damit Auswahl und gespeicherter Wert dieselben sind.
// Kurz, damit der Eintrag am Handy ganz zu sehen ist (#346 Schritt 7b); was dann gilt, sagt der Hinweis am Feld.
export const STATE_UNKNOWN_LABEL = 'unbekannt'
export const STATE_UNKNOWN_HINT = 'Ohne Bundesland zählen bei Fristen nur die bundesweiten Feiertage, im Mietkonto der späteste Tag aller Länder.'
export const STATE_OPTIONS: readonly { value: FederalState | ''; label: string }[] = [
  { value: '', label: STATE_UNKNOWN_LABEL },
  ...STATES.map((s) => ({ value: s.code, label: s.name })),
]

// Ein Wert der Auswahl, wie sie ihn meldet: alles außer einem der 16 Kürzel heißt unbekannt.
export const stateFromSelect = (v: string): FederalState | '' => (isFederalState(v) ? v : '')

// Was zum gewählten Land unter der Auswahl steht: die Feiertage, die dort nur in einzelnen Gemeinden
// gelten und die Mietfuchs deshalb nicht mitzählt. `null`, wenn es keine gibt.
export function stateNote(state: FederalState | '', year: number): string | null {
  if (state === '') return null
  const local = localHolidaysOf(year, state)
  if (local.length === 0) return null
  const names = local.map((h) => `${h.name} (${h.where})`).join('; ')
  return `In ${stateName(state)} gelten einige Feiertage nur in einzelnen Gemeinden: ${names}. Mietfuchs zählt sie bei Fristen nicht mit, im Mietkonto schon.`
}

export type PropertyBody = Pick<Property, 'name' | 'address' | 'kind' | 'landlordName' | 'iban' | 'paymentDeadlineDays' | 'landlordAddress' | 'landlordContact' | 'cableBuiltBeforeDec2021' | 'tightMarket' | 'tightMarketFrom' | 'tightMarketTo' | 'state' | 'rentCapReduced' | 'combineSameCategory'>
  & { lockKeys?: LockKey[] | null } & Partial<Pick<Property, TaxHeaderField | 'spreadRestYear' | 'buildingAcquisitionCostCents' | 'acquisitionWarnPercent' | PurchaseKey>> & { rentElsewhere?: boolean } & PropertyVatBody

// ---------- Anschaffungskosten des Gebäudes (#801, PR 7, Entwurf 8.3) ----------
// Ohne Angabe gibt es keine Summe zur 15-%-Grenze, die Steuerübersicht bleibt, wie sie war. Ohne Umsatzsteuer und ohne
// Grund und Boden (§ 6 Abs. 1 Nr. 1a EStG: Anschaffungskosten des Gebäudes).
export const ACQUISITION_COST_LABEL = 'Anschaffungskosten des Gebäudes (€)'
export const ACQUISITION_WARN_LABEL = 'Warnen ab (% der Grenze)'
const costText = (cents: number | null | undefined): string => (cents == null ? '' : fmtEuro(cents).replace(/\s*€$/, ''))
const warnText = (percent: number | null | undefined): string => (percent == null ? '' : String(percent))
export type AcquisitionField = 'acquisitionCost' | 'acquisitionWarn'
export function acquisitionBody(form: Pick<PropertyForm, AcquisitionField | 'acquisitionCostSaved' | 'acquisitionWarnSaved'>, problems: Problem<PropertyField>[]): Partial<Pick<Property, 'buildingAcquisitionCostCents' | 'acquisitionWarnPercent'>> {
  const body: Partial<Pick<Property, 'buildingAcquisitionCostCents' | 'acquisitionWarnPercent'>> = {}
  if (form.acquisitionCost.trim() !== form.acquisitionCostSaved.trim()) {
    const t = form.acquisitionCost.trim()
    const cents = t === '' ? null : parseEuro(t)
    if (t !== '' && (cents === null || cents <= 0)) problems.push({ text: `${ACQUISITION_COST_LABEL}: ein Betrag über 0, etwa „320.000“.`, field: 'acquisitionCost', short: 'Kein Betrag' })
    else body.buildingAcquisitionCostCents = cents
  }
  if (form.acquisitionWarn.trim() !== form.acquisitionWarnSaved.trim()) {
    const t = form.acquisitionWarn.trim()
    const n = t === '' ? null : Number(t)
    if (n !== null && (!Number.isInteger(n) || n < 1 || n > 100)) problems.push({ text: `${ACQUISITION_WARN_LABEL}: eine ganze Zahl von 1 bis 100; leer heißt ${ACQUISITION_WARN_PERCENT_DEFAULT}.`, field: 'acquisitionWarn', short: '1 bis 100' })
    else body.acquisitionWarnPercent = n
  }
  return body
}

// ---------- Kauf (#1148) ----------
// Nur für den Bericht „Rendite und Geldfluss“. Den vermieteten Teil fragt das Formular nur bei Eigennutzung.
export type PurchaseField = keyof PurchaseForm
type PurchaseKey = 'purchasePriceCents' | 'purchaseCostsCents' | 'rentedPurchasePriceCents'
export const PURCHASE_LABELS: Record<PurchaseField, string> = {
  purchasePrice: 'Kaufpreis gesamt (€)', purchaseCosts: 'Kaufnebenkosten (€)', rentedPurchasePrice: 'Kaufpreis des vermieteten Teils (€)',
}
const PURCHASE_KEYS: Record<PurchaseField, PurchaseKey> = { purchasePrice: 'purchasePriceCents', purchaseCosts: 'purchaseCostsCents', rentedPurchasePrice: 'rentedPurchasePriceCents' }
const PURCHASE_FIELDS: readonly PurchaseField[] = ['purchasePrice', 'purchaseCosts', 'rentedPurchasePrice']
const purchaseOf = (p: Partial<Pick<Property, PurchaseKey>>): PurchaseForm => ({
  purchasePrice: costText(p.purchasePriceCents), purchaseCosts: costText(p.purchaseCostsCents), rentedPurchasePrice: costText(p.rentedPurchasePriceCents),
})
export function purchaseBody(form: PurchaseForm & { purchaseSaved: PurchaseForm }, problems: Problem<PropertyField>[]): Partial<Pick<Property, PurchaseKey>> {
  const body: Partial<Pick<Property, PurchaseKey>> = {}
  for (const field of PURCHASE_FIELDS) {
    const t = form[field].trim()
    if (t === form.purchaseSaved[field].trim()) continue
    const cents = t === '' ? null : parseEuro(t)
    const zero = field === 'purchaseCosts'
    if (t !== '' && (cents === null || cents < 0 || (cents === 0 && !zero))) problems.push({ text: `${PURCHASE_LABELS[field]}: ein Betrag ${zero ? 'ab' : 'über'} 0, etwa „${zero ? '42.000' : '400.000'}“.`, field, short: 'Kein Betrag' })
    else body[PURCHASE_KEYS[field]] = cents
  }
  const [total, rented] = [parseEuro(form.purchasePrice), parseEuro(form.rentedPurchasePrice)]
  if (total !== null && rented !== null && total > 0 && rented > total) {
    problems.push({ text: 'Der Kaufpreis des vermieteten Teils ist höher als der ganze Kaufpreis.', field: 'rentedPurchasePrice', short: 'Höher als der ganze Kaufpreis' })
  }
  return body
}
// Bei Eigennutzung, auch früherer oder geplanter, oder wenn schon etwas eingetragen ist (sonst ließe es sich nicht mehr leeren)
export const showsRentedPart = (selfUse: boolean, form: { purchaseSaved: PurchaseForm }): boolean => selfUse || form.purchaseSaved.rentedPurchasePrice !== ''
// Beträge, die nach einem Tippfehler aussehen („400“ statt 400.000): genannt, nie gesperrt, denn eine Garage kann wenig kosten
const PRICE_LOW_CENTS = 100_000
const PRICE_HIGH_CENTS = 10_000_000_000
// Ein Betrag, dem Nullen fehlen oder der zu viele hat; auch der Darlehensbetrag (loanForm.ts) fragt so nach.
export function zerosHint(name: string, cents: number | null): string | null {
  if (cents === null || cents <= 0) return null
  if (cents < PRICE_LOW_CENTS) return `${name}: Das sind nur ${fmtEuro(cents)}. Fehlen Nullen?`
  return cents > PRICE_HIGH_CENTS ? `${name}: Das sind ${fmtEuro(cents)}. Sind es zu viele Nullen?` : null
}
export function purchaseHints(form: PurchaseForm): string[] {
  const [price, costs] = [parseEuro(form.purchasePrice), parseEuro(form.purchaseCosts)]
  const hints = (['purchasePrice', 'rentedPurchasePrice'] as const).flatMap((f) => {
    const hint = zerosHint(PURCHASE_LABELS[f].replace(' (€)', ''), parseEuro(form[f]))
    return hint === null ? [] : [hint]
  })
  return price !== null && price > 0 && costs !== null && costs > price ? [...hints, 'Die Kaufnebenkosten sind höher als der Kaufpreis. Stimmt das?'] : hints
}
export const hasSelfUse = (units: readonly Pick<Unit, 'participates' | 'selfUsed' | 'usageChanges'>[]): boolean => units.some((u) => baseUsage(u) === 'eigen' || usageChangesOf(u).some((c) => c.usage === 'eigen'))

// ---------- Vorzeitiges Ende der Verteilung (§ 82b Abs. 2 EStDV, #262 PR 4, Entwurf E-7) ----------
//
// Ein Jahr am Objekt für alle verteilten Positionen: Im Jahr des Verkaufs, der Schenkung, des Erbfalls oder des Endes der
// Vermietung wird der noch nicht abgezogene Rest abgezogen; Mietfuchs rechnet es in der Steuerübersicht (outflow.ts).
// Dieselbe Beschriftung im Verlauf (`FIELD_LABELS` in journalView.ts).
export const SPREAD_REST_LABEL = 'Verkauft, verschenkt, vererbt oder Vermietung beendet im Jahr'
// Der Eintrag ohne Jahr, kurz, damit die Auswahl am Handy nichts abschneidet.
export const SPREAD_REST_NONE = 'nichts davon'
// Ist das Objekt als verkauft archiviert, gilt ohne Eintrag das Jahr des Übergangs (#1521), und die Auswahl sagt es.
export const spreadRestNone = (sold: number | null): string => (sold === null ? SPREAD_REST_NONE : `${sold}, aus dem Verkauf`)
// Eine Position, wie die Liste der Kosten sie liefert, so weit die Verteilung sie braucht.
export type SpreadRestItem = Pick<CostItem, 'description' | 'period' | 'category' | 'amountCents'> & Partial<Pick<CostItem, 'paidOn' | 'taxYear' | 'spreadYears' | 'operatingPower'>>
const spreadOnly = (items: readonly SpreadRestItem[]) =>
  items.filter((c): c is SpreadRestItem & { spreadYears: NonNullable<CostItem['spreadYears']> } =>
    c.spreadYears != null && allowsSpread({ category: c.category, amountCents: c.amountCents, operatingPower: c.operatingPower ?? null }))
// Das Feld steht nur da, wenn das Objekt eine Position mit gerechneter Verteilung hat, oder wenn ein Jahr gespeichert ist
// (sonst ließe es sich nicht mehr leeren).
export const showsSpreadRest = (items: readonly SpreadRestItem[], saved: string): boolean => saved !== '' || spreadOnly(items).length > 0
// Die Jahre der Auswahl: vom ersten Beginn bis zum letzten Ende einer Verteilung. **Der angezeigte Wert entspricht dem
// gespeicherten**: Ein Jahr außerhalb steht mit da, sonst zeigte der Browser den ersten Eintrag (CLAUDE.md, Tests Ebene 3).
// `current`: die Wahl im Formular; ein gespeichertes Jahr außerhalb bleibt auch nach einer anderen Wahl wählbar (K1).
export function spreadRestOptions(items: readonly SpreadRestItem[], saved: string, current: string = saved): number[] {
  const spans = spreadOnly(items).map(spreadSpan)
  const first = Math.min(...spans.map((x) => x.from))
  const last = Math.max(...spans.map((x) => x.to))
  const years = spans.length === 0 ? [] : Array.from({ length: last - first + 1 }, (_, i) => first + i)
  const extra = [saved, current].filter((v) => v !== '').map(Number).filter((y) => Number.isInteger(y) && !years.includes(y))
  return [...years, ...new Set(extra)].sort((a, b) => a - b)
}
// Die Rückfrage beim Speichern, dieselbe wie am Server (409 `question: 'spread'`, bestätigt mit `confirmSpread`); leer,
// wenn das Jahr nicht mitgeht oder keine Position betroffen ist.
// `archived`: Übergang und Grund; das Jahr des Verkaufs gilt, wo kein früheres eingetragen ist (#1521, `spreadEndFor`).
export function spreadRestChange(saved: string, body: Pick<PropertyBody, 'spreadRestYear'>, items: readonly SpreadRestItem[], archived: Omit<SpreadEnd, 'spreadRestYear'> = {}): string[] {
  if (!('spreadRestYear' in body)) return []
  const ends = (spreadRestYear: number | null) => spreadEndYears({ ...archived, spreadRestYear })
  return spreadRestQuestions(ends(saved === '' ? null : Number(saved)), ends(body.spreadRestYear ?? null), items)
}

// Die Vorbelegung der Bezeichnung, wenn das Objekt noch keine hat (Durchsicht zu #346, Schritt 3). Eine frische
// Installation legt ihr erstes Objekt ohne Namen an (Migration 0001 übernimmt `house_name`, und der ist dort leer).
// Seit die Bezeichnung Pflicht ist (M12), verlangte schon das erste Speichern der Karte, etwa nur der Adresse,
// einen Namen. Vorbelegt wird in der Karte und nicht in der Datenbank: Ein Migrationsschritt änderte vorhandene
// Bestände, und ein Name, den der Vermieter nie gesehen hat, stünde dann still auf jeder Abrechnung. So steht er
// im Feld, lässt sich überschreiben und wird mit dem ersten Speichern übernommen.
export const PROPERTY_NAME_DEFAULT = 'Mein Objekt'

// Weicht das Objekt bei Vermieter, Bank, Frist, Anschrift oder Kontakt von den Einstellungen ab?
const ownLandlord = (p: Property): boolean =>
  p.landlordName !== null || p.iban !== null || p.paymentDeadlineDays !== null || (p.landlordAddress ?? null) !== null || (p.landlordContact ?? null) !== null

export const propertyToForm = (p: Property): PropertyForm => ({
  name: p.name.trim() === '' ? PROPERTY_NAME_DEFAULT : p.name,
  address: p.address,
  kind: p.kind,
  own: ownLandlord(p),
  landlordName: p.landlordName ?? '',
  iban: ibanToInput(p.iban),
  paymentDeadlineDays: p.paymentDeadlineDays === null ? '' : String(p.paymentDeadlineDays),
  landlordAddress: p.landlordAddress ?? '',
  landlordContact: p.landlordContact ?? '',
  cable: p.cableBuiltBeforeDec2021 === true ? 'vor' : p.cableBuiltBeforeDec2021 === false ? 'nach' : 'unbekannt',
  tightMarket: p.tightMarket === true ? 'ja' : p.tightMarket === false ? 'nein' : 'unbekannt',
  tightMarketFrom: p.tightMarketFrom ?? '',
  tightMarketTo: p.tightMarketTo ?? '',
  state: p.state ?? '',
  rentCap: p.rentCapReduced === true ? 'ja' : p.rentCapReduced === false ? 'nein' : 'unbekannt',
  combine: p.combineSameCategory === true,
  rentElsewhere: p.rentElsewhereFrom !== undefined,
  rentElsewhereSaved: p.rentElsewhereFrom !== undefined,
  lockKeys: lockKeyRows(p.lockKeys),
  lockKeysSaved: lockKeyRows(p.lockKeys),
  ...taxHeaderOf(p),
  taxSaved: taxHeaderOf(p),
  spreadRestYear: p.spreadRestYear == null ? '' : String(p.spreadRestYear),
  spreadRestSaved: p.spreadRestYear == null ? '' : String(p.spreadRestYear),
  acquisitionCost: costText(p.buildingAcquisitionCostCents),
  acquisitionCostSaved: costText(p.buildingAcquisitionCostCents),
  acquisitionWarn: warnText(p.acquisitionWarnPercent),
  acquisitionWarnSaved: warnText(p.acquisitionWarnPercent),
  ...purchaseOf(p),
  purchaseSaved: purchaseOf(p),
  vat: propertyVatFormOf(p),
  vatSaved: { ownVatEntity: p.ownVatEntity, vatStatus: p.vatStatus, taxNumber: p.taxNumber, vatId: p.vatId },
})

// Das leere Formular für ein neues Objekt: dieselben Felder wie beim Bearbeiten, jede Angabe auf ihrer
// Voreinstellung (unbekannt, keine Abweichung), damit das neue Objekt rechnet wie eines, das man nie bearbeitet hat.
export const EMPTY_PROPERTY_FORM: PropertyForm = {
  name: '', address: '', kind: 'mfh', own: false, landlordName: '', iban: '', paymentDeadlineDays: '', landlordAddress: '', landlordContact: '',
  cable: 'unbekannt', tightMarket: 'unbekannt', tightMarketFrom: '', tightMarketTo: '', state: '', rentCap: 'unbekannt', combine: false, rentElsewhere: false, rentElsewhereSaved: false, lockKeys: [], lockKeysSaved: [],
  ...EMPTY_TAX_HEADER, taxSaved: EMPTY_TAX_HEADER, spreadRestYear: '', spreadRestSaved: '',
  acquisitionCost: '', acquisitionCostSaved: '', acquisitionWarn: '', acquisitionWarnSaved: '',
  ...purchaseOf({}), purchaseSaved: purchaseOf({}),
  vat: propertyVatFormOf({}), vatSaved: {},
}

// **Ein leeres Feld heißt „Vorgabe“, auch mit Haken.** Wer den Haken setzt, um nur eine andere
// IBAN einzutragen, meint mit dem leeren Vermieternamen nicht „kein Vermieter“; sonst fehlte
// der Name auf der gedruckten Abrechnung, still und auf einem Dokument für den Mieter. Die
// Unterscheidung von `null` und `''` bleibt im Datenmodell erhalten, nur diese Karte bietet
// „bewusst keine“ nicht an.
//
// Die IBAN wird geprüft (#279), aber nur eine neue oder geänderte: Eine gespeicherte ungültige
// (`storedIban`) geht unverändert mit, damit die übrigen Angaben trotzdem gespeichert werden.
// Die Felder der Karte mit Meldung (#346, Schritt 3).
export type PropertyField = 'name' | 'iban' | 'paymentDeadlineDays' | TaxHeaderField | AcquisitionField | PurchaseField | VatSettingsField | LockKeyField
// `problems` nennt alle Angaben auf einmal (#346, Schritt 3); `error`, `field` und `short` sind die erste davon.
export type PropertyBodyError = { error: string; field?: PropertyField; short?: string; problems: Problem<PropertyField>[] }
export function propertyBody(form: PropertyForm, storedIban: string | null = null): PropertyBody | PropertyBodyError {
  const problems: Problem<PropertyField>[] = []
  // Die Bezeichnung ist Pflicht (UI-Durchsicht M12): Leer gespeichert hieß das Objekt in der Seitenleiste „Ohne Namen“.
  if (!form.name.trim()) problems.push({ text: 'Bezeichnung: Geben Sie dem Objekt einen Namen, etwa „Mehrfamilienhaus Musterstraße“.', field: 'name', short: 'Bezeichnung fehlt' })
  const override = (value: string): string | null => (form.own && value.trim() !== '' ? value.trim() : null)
  const iban = ibanForSave(override(form.iban) ?? '', storedIban, IBAN_LABELS.property)
  if ('error' in iban) problems.push({ text: iban.error, field: 'iban', short: 'IBAN ungültig' })
  const deadlineText = override(form.paymentDeadlineDays)
  const deadline = deadlineText === null ? null : Number(deadlineText)
  if (deadline !== null && (!Number.isInteger(deadline) || deadline < 0)) {
    problems.push({ text: 'Die Zahlungsfrist ist eine ganze Zahl von Tagen, 0 oder mehr.', field: 'paymentDeadlineDays', short: 'Ganze Zahl von Tagen' })
  }
  // Die Geltung der Verordnung nur bei „ja“ (Abweichung 4 des Plans zu Heizung PR 18).
  const yes = form.tightMarket === 'ja'
  const tightFrom = yes && form.tightMarketFrom !== '' ? form.tightMarketFrom : null
  const tightTo = yes && form.tightMarketTo !== '' ? form.tightMarketTo : null
  if (tightFrom !== null && tightTo !== null && tightFrom > tightTo) problems.push({ text: 'Der Beginn der Verordnung liegt nach dem Ende. Bitte prüfen Sie beide Tage.' })
  // Kopf der Anlage V (#96 PR 2): nur, was vom Gespeicherten abweicht; leer heißt `null`.
  const header: Partial<Pick<Property, TaxHeaderField>> = {}
  const fileNumber = form.groundTaxFileNumber.trim()
  if (fileNumber.length > GROUND_TAX_FILE_NUMBER_MAX) {
    problems.push({ text: `${TAX_HEADER_LABELS.groundTaxFileNumber}: höchstens ${GROUND_TAX_FILE_NUMBER_MAX} Zeichen.`, field: 'groundTaxFileNumber', short: `Höchstens ${GROUND_TAX_FILE_NUMBER_MAX} Zeichen` })
  } else if (fileNumber !== form.taxSaved.groundTaxFileNumber.trim()) {
    header.groundTaxFileNumber = fileNumber === '' ? null : fileNumber
  }
  for (const field of TAX_HEADER_FIELDS) {
    if (field === 'groundTaxFileNumber') continue
    const parsed = headerDateText(form[field])
    if ('error' in parsed) {
      problems.push({ text: `${TAX_HEADER_LABELS[field]}: ${parsed.error}.`, field, short: 'Kein Datum' })
      continue
    }
    const saved = headerDateText(form.taxSaved[field])
    if (parsed.date !== ('date' in saved ? saved.date : null)) header[field] = parsed.date
  }
  const acquisition = acquisitionBody(form, problems)
  const purchase = purchaseBody(form, problems)
  const lockKeys = lockKeysBody(form.lockKeys, problems)
  const vat = propertyVatBody(form.vat, form.vatSaved)
  if ('problems' in vat) problems.push(...vat.problems)
  const first = problems[0]
  if (first || 'error' in iban) {
    const head = first ?? { text: '' }
    return { error: head.text, ...(head.field ? { field: head.field } : {}), ...(head.short ? { short: head.short } : {}), problems }
  }
  return {
    name: form.name.trim(),
    address: form.address.trim(),
    kind: form.kind,
    landlordName: override(form.landlordName),
    iban: iban.value === '' ? null : iban.value,
    paymentDeadlineDays: deadline,
    landlordAddress: override(form.landlordAddress),
    landlordContact: override(form.landlordContact),
    cableBuiltBeforeDec2021: form.cable === 'vor' ? true : form.cable === 'nach' ? false : null,
    tightMarket: yes ? true : form.tightMarket === 'nein' ? false : null,
    tightMarketFrom: tightFrom,
    tightMarketTo: tightTo,
    state: form.state === '' ? null : form.state,
    rentCapReduced: form.rentCap === 'ja' ? true : form.rentCap === 'nein' ? false : null,
    combineSameCategory: form.combine,
    ...(form.rentElsewhere !== form.rentElsewhereSaved ? { rentElsewhere: form.rentElsewhere } : {}),
    ...header,
    ...(form.spreadRestYear !== form.spreadRestSaved ? { spreadRestYear: form.spreadRestYear === '' ? null : Number(form.spreadRestYear) } : {}),
    ...acquisition,
    ...purchase,
    ...(JSON.stringify(form.lockKeys) !== JSON.stringify(form.lockKeysSaved) ? { lockKeys } : {}),
    ...('body' in vat ? vat.body : {}),
  }
}

// Die Angaben der Karte „Objekt“ zum Lesen: Die Karte zeigt nur an, bearbeitet wird im Seitenfenster wie bei
// Wohnungen und Mietverhältnissen (Spezifikation Abschnitt 4, „Anlegen oder Bearbeiten heißt Seitenfenster“).
// Was fehlt, sagt es; Vermieter, IBAN und Zahlungsfrist stehen nur, wenn das Objekt abweicht, sonst ein Satz,
// dass die Einstellungen gelten.
// #765: Was nur die Mieterhöhung (Kappungsgrenze, § 558 Abs. 3 BGB) und die Heizung nach § 43 GModG im kleinen Haus
// brauchen, steht in Karte und Formular unter einem zugeklappten „Weitere Angaben“.
export const RENT_EXTRA_SUMMARY = 'Weitere Angaben - für Mieterhöhung und Heizung'
export const RENT_EXTRA_PURPOSE = 'Brauchen Sie nur für eine Mieterhöhung und für eine neu eingebaute Heizung nach § 43 GModG in einem Haus mit höchstens zwei Wohnungen, von denen Sie eine selbst bewohnen.'

export function propertyRentRows(p: Property): { label: string; value: string }[] {
  const tight = p.tightMarket === true ? 'ja' : p.tightMarket === false ? 'nein' : 'unbekannt'
  const span = [p.tightMarketFrom && `seit ${fmtDate(p.tightMarketFrom)}`, p.tightMarketTo && `bis ${fmtDate(p.tightMarketTo)}`].filter(Boolean).join(' ')
  return [
    { label: 'Angespannter Wohnungsmarkt', value: tight === 'ja' && span ? `ja, Verordnung ${span}` : tight },
    { label: 'Kappungsgrenzen-Verordnung', value: rentCapSummary(p.rentCapReduced) },
  ]
}

// Im Formular offen mit einer gespeicherten Antwort, sonst zu (wie der Kopf der Anlage V). Kein Sprungteil: Kein Hinweis
// führt dorthin (der zu § 5d CO2KostAufG nennt die Heizanlage).
export const rentExtraOpen = (form: Pick<PropertyForm, 'tightMarket' | 'rentCap'>): boolean =>
  form.tightMarket !== 'unbekannt' || form.rentCap !== 'unbekannt'

// `settings` (#761): Mit geladenen Einstellungen steht bei geerbten Angaben ihr Wortlaut („aus den Einstellungen: …“).
export function propertySummary(p: Property, settings?: LandlordSettings | null): { label: string; value: string }[] {
  const none = 'nicht angegeben'
  const rows = [
    { label: 'Bezeichnung', value: p.name.trim() || none },
    { label: 'Adresse', value: p.address.trim() || none },
    { label: 'Art', value: PROPERTY_KIND_LABELS[p.kind] },
    { label: 'Bundesland', value: p.state ? stateName(p.state) : STATE_UNKNOWN_LABEL },
    { label: 'Kabel- oder Antennenanlage', value: CABLE_LABELS[p.cableBuiltBeforeDec2021 === true ? 'vor' : p.cableBuiltBeforeDec2021 === false ? 'nach' : 'unbekannt'] },
  ]
  // Kauf (#1148), nur wenn etwas eingetragen ist
  const purchase = PURCHASE_FIELDS.flatMap((f) => { const cents = p[PURCHASE_KEYS[f]]; return cents == null ? [] : [`${PURCHASE_LABELS[f].replace(' (€)', '')} ${fmtEuro(cents)}`] })
  if (purchase.length > 0) rows.push({ label: 'Kauf', value: purchase.join(', ') })
  // Kopf der Anlage V (#96 PR 2), nur wenn etwas eingetragen ist.
  if (hasTaxHeader(p)) {
    const parts = [
      p.groundTaxFileNumber ? `Aktenzeichen ${p.groundTaxFileNumber}` : null,
      ...TAX_HEADER_FIELDS.filter((f) => f !== 'groundTaxFileNumber').map((f) => { const v = p[f]; return v ? `${TAX_HEADER_LABELS[f]} ${fmtDate(v)}` : null }),
    ].filter((x): x is string => x !== null)
    rows.push({ label: 'Für die Steuer (Anlage V)', value: parts.join(', ') })
  }
  if (p.lockKeys !== undefined) rows.push({ label: 'Schlüssel', value: lockKeysText(p.lockKeys) })
  if (p.combineSameCategory === true) rows.push({ label: 'Abrechnung', value: 'Positionen gleicher Kostenart zusammengefasst' })
  if (p.rentElsewhereFrom !== undefined) rows.push({ label: 'Mieteinzug', value: `in einem anderen Programm, ab ${monthSpanText([p.rentElsewhereFrom])}` })
  // Eingetragen, oder aus dem Verkauf (#1521); ein älteres eingetragenes steht neben dem des Verkaufs, ein späteres wirkt nicht.
  const sold = soldYear(p)
  const entered = p.spreadRestYear ?? null
  const ends = [sold !== null && entered !== null && entered > sold ? null : entered, sold !== null && entered !== sold ? spreadRestNone(sold) : null].filter((x) => x !== null)
  if (ends.length > 0) rows.push({ label: SPREAD_REST_LABEL, value: ends.join('; ') })
  if (!ownLandlord(p)) {
    return [...rows, { label: 'Vermieter und Bankverbindung', value: 'wie in den Einstellungen' }]
  }
  // `null` heißt Vorgabe aus den Einstellungen, `''` bewusst keine (nur aus Altbestand oder Import, siehe propertyBody).
  const inherited = settings ? inheritedFromSettings({ landlordAddress: null, landlordContact: null, iban: null }, settings) : []
  const fromSettings = (field?: InheritedField): string => {
    const hit = inherited.find((x) => x.field === field)
    return hit ? `aus den Einstellungen: ${hit.value}` : 'wie in den Einstellungen'
  }
  const shown = (v: string | null, show: (v: string) => string, field?: InheritedField): string => (v === null ? fromSettings(field) : v === '' ? 'keine' : show(v))
  return [
    ...rows,
    { label: 'Vermieter', value: shown(p.landlordName, (v) => v) },
    { label: 'IBAN', value: shown(p.iban, (v) => `${ibanToInput(v)}${storedIbanInvalid(v) ? ' (vermutlich falsch eingetragen, bitte prüfen)' : ''}`, 'iban') },
    { label: 'Zahlungsfrist', value: p.paymentDeadlineDays === null ? 'wie in den Einstellungen' : `${p.paymentDeadlineDays} Tage` },
    { label: 'Anschrift des Vermieters', value: shown(p.landlordAddress ?? null, (v) => v, 'landlordAddress') },
    { label: 'Kontakt', value: shown(p.landlordContact ?? null, (v) => v, 'landlordContact') },
  ]
}

// #761: Was das Objekt aus den Einstellungen erbt, im Wortlaut am Feld („Leer: aus den Einstellungen „Hauptstr. 1, 12345
// Ort““). Ohne geladene Einstellungen nichts.
type LandlordSettings = Pick<Settings, 'landlordName' | 'iban' | 'landlordAddress' | 'landlordContact'>
// #791: Der Name des Vermieters erbt genauso (leer = der aus den Einstellungen), steht aber nicht unter `InheritedField`,
// weil er die Rückfrage `inheritQuestion` auslöst und nicht selbst übernommen wird.
export function inheritedFieldHint(field: InheritedField | 'landlordName', formValue: string, settings: LandlordSettings | null | undefined): string | undefined {
  if (!settings || formValue.trim() !== '') return undefined
  if (field === 'landlordName') {
    const name = (settings.landlordName ?? '').trim()
    return name ? `Leer: aus den Einstellungen „${name}“.` : undefined
  }
  const hit = inheritedFromSettings({ landlordAddress: null, landlordContact: null, iban: null }, settings).find((x) => x.field === field)
  return hit ? `Leer: aus den Einstellungen „${hit.value}“.` : undefined
}

// #761: Ein anderer Vermieter am Objekt mit leerer Anschrift, leerem Kontakt oder leerer IBAN erbt diese aus den
// Einstellungen, also womöglich die eines anderen Vermieters. Vor dem Speichern eine Rückfrage, die die geerbten Angaben
// nennt. „Übernehmen“ (Vorwahl) trägt sie am Objekt ein: Der Druck bleibt, wie er war, und die Übernahme ist bestätigt
// (der Hinweis im Cockpit entfällt); „Eigene eintragen“ führt zurück zu den Feldern.
export type InheritQuestion = { title: string; message: string; confirmLabel: string; cancelLabel: string; defaultChoice: 'confirm'; fill: Partial<Pick<PropertyBody, InheritedField>> }
// `stored` (Durchsicht): der gespeicherte Stand des Objekts, `null` bei einem neuen. Gefragt wird nur, wenn sich in diesem
// Speichern der Name oder eines der betroffenen Felder ändert oder das Objekt neu ist; einen Bestand, der schon so steht,
// nennt der Hinweis im Cockpit, statt dass jedes Speichern fragt.
type LandlordFields = Pick<PropertyBody, 'landlordName' | 'iban' | 'landlordAddress' | 'landlordContact'>
export function inheritQuestion(body: LandlordFields, settings: LandlordSettings | null | undefined, stored: LandlordFields | null = null): InheritQuestion | null {
  if (!settings) return null
  if (stored !== null && (stored.landlordName ?? null) === (body.landlordName ?? null) && (stored.iban ?? null) === (body.iban ?? null)
    && (stored.landlordAddress ?? null) === (body.landlordAddress ?? null) && (stored.landlordContact ?? null) === (body.landlordContact ?? null)) return null
  const list = inheritedForOther({ landlordName: body.landlordName, iban: body.iban, landlordAddress: body.landlordAddress ?? null, landlordContact: body.landlordContact ?? null }, settings)
  if (list.length === 0) return null
  const raw: Record<InheritedField, string> = { landlordAddress: (settings.landlordAddress ?? '').trim(), landlordContact: (settings.landlordContact ?? '').trim(), iban: settings.iban.replace(/\s+/g, '').toUpperCase() }
  return {
    title: 'Angaben aus den Einstellungen übernehmen?',
    message: `Für „${(body.landlordName ?? '').trim()}“ ${list.length === 1 ? 'ist' : 'sind'} am Objekt ${andList(list.map((x) => x.label))} leer; Briefe und Abrechnung nennen dann die Angaben aus den Einstellungen (Vermieter „${settings.landlordName.trim()}“): ${inheritedText(list)}. ` +
      'Gelten sie auch für diesen Vermieter? „Übernehmen“ trägt sie am Objekt ein; ändern Sie sie später in den Einstellungen, gilt das für dieses Objekt nicht mehr.',
    confirmLabel: 'Übernehmen',
    cancelLabel: 'Eigene eintragen',
    defaultChoice: 'confirm',
    fill: Object.fromEntries(list.map((x) => [x.field, raw[x.field]])),
  }
}
