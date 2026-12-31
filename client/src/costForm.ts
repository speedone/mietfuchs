// Entscheidungslogik des Kostenposition-Formulars, bewusst getrennt von der Darstellung:
// Auswahllisten, Validierung und der Rumpf, der an die API geht. Diese Stelle bestimmt, was
// tatsächlich gespeichert wird - sie ist in client/src/costForm.test.ts geprüft.
import { EMPTY_SMALL_REPAIR_ASSIGN, smallRepairAssignBody, smallRepairAssignFormOf, type SmallRepairAssignForm } from './smallRepairForm'
import { smokeDetectorKind, smokeDetectorText } from '../../shared/smokeDetector.ts'
import type { BillingPeriod, CommercialShare, CostItem, CostKey, EquipmentKind, SelfSpanRange, SpreadYears, ExternalMeasure, HeatingEnergy, Labor35aKind, HeatingPart, HeatingTarget, HotWater, Meter, MeterRest, MeterRestKey, MeterRestTarget, MeterType, PeriodKey, PeriodRules, PropertyKind, SmallRepairAssignment, SplitPreviewPart, Tenancy, Unit } from './types'
import { CATEGORIES, KEY_LABELS, METER_TYPE_LABELS, defaultKeyFor, isNotAllocable } from './types'
import { GEWERBE_ONLY_CATEGORY, GEWERBE_ONLY_KEYS, isReserveCategory, looksLikeRepayment, unclearCostText } from '../../shared/categories.ts'
import { STANDARD_ONLY, standardMisplaced } from '../../shared/meterRest.ts'
import { BROAD_CATEGORIES, PARTICIPANT_KEYS as SHARED_PARTICIPANT_KEYS, allocationOf, comparablePrevious, previousAllocation, sameAllocation, type Allocation } from '../../shared/allocation.ts'
import { fmtDate, fmtEuro, parseEuro } from './api'
import { commercialFormOf, commercialShareProblems, readCommercialShare, showsCommercialShare, signed, type CommercialMode, type CommercialSource } from './commercialShareForm'
import { changeLabel } from './periodForm'
import { deductionReported, GENERAL_POWER_CATEGORY, OPERATING_PART_LABEL, OPERATING_POWER_INCLUDED_YES, OPERATING_POWER_KEPT, OPERATING_POWER_REPORTED, POWER_GENERATED } from '../../shared/operatingPower.ts'
import { heatingKindOf, type HeatingKind } from '../../shared/heatingKind.ts'
import { sameCostCandidates, type CostQuery, type DuplicateItem } from '../../shared/duplicates.ts'
import { parseNumberDe } from './numbers'
import { targetOptions } from './heatingSelfForm'
import { everTakesPart, usageOf } from './types'
import { selfActive } from '../../shared/heatingPeriod.ts'
import { tenancyRentedWithin } from '../../shared/unitUsage.ts'
import { rentedWithin } from './usageWithin'
import { COST_NOTE_MAX, CREDIT_WITH_AMOUNTS, NEGATIVE_AMOUNT, costItemBody, euro, type CostItemBody, inBasis, pct, showsTaxUnitField, taxUnitOf, type BuildResult, type CostItemDraft } from '../../shared/costItem.ts'
import { etwByStatement, lastExternalBasis, type KeyContext } from '../../shared/assessment.ts'
import { calendarContext, calendarPeriod, calendarYearPeriod, periodLabel, periodOfKey, periodOfService, servicePeriodQuestion, spansTwoYears } from '../../shared/period.ts'
import { compareText } from '../../shared/apportion.ts'
import { suggestLabor35aKind } from '../../shared/labor35a.ts'
import { allowsCommercialShare } from '../../shared/commercialShare.ts'
import { HEATING_CATEGORY } from '../../shared/heating.ts'
import { caretakerDays, isCaretakerTask } from '../../shared/caretaker.ts'
import { isCalendarDay } from '../../shared/calendarDay.ts'
import { readableOr } from '../../shared/time/day.ts'
import { allowsIncludesWater, COMBINED_LINE_RISK, INCLUDES_WATER_LABEL, waterTwiceText } from '../../shared/includesWater.ts'
import { WATER_CATEGORY } from '../../shared/heatingModel.ts'
import { enclosedWay } from '../../shared/co2Probe.ts'
import { isSplitPart, partShare } from '../../shared/splitPart.ts'
// Seit der Belegbuchung (#170) in shared/, weil der Server dieselben Prüfungen und Vorschläge braucht.
export { amountProblem, showsTaxUnitField, type BuildResult } from '../../shared/costItem.ts'
import { amountProblem } from '../../shared/costItem.ts'
import { allowsPaidOn, isPaidOnDate, paidOnQuestions, paidOnSpan, paidOnYear, statedOutflowYear, taxYearQuestions, tenDayWindow, type YearSpan } from '../../shared/paidOn.ts'
import { RESERVE_WITHDRAWAL_CATEGORY } from '../../shared/categories.ts'
import { allowsSpread, isSpreadYears, paidAfterGone, spreadEndFor, spreadOptions, spreadQuestions, spreadRates, type SpreadEnds } from '../../shared/spread.ts'
import { andList } from '../../shared/wording.ts'
import { inputVatFormOf, inputVatOf, type InputVatForm } from './inputVatForm'
import type { Problem } from './formProblems'
import type { StaleFields } from './staleRecord'
import { flatIdsWithRooms } from './unitForm'
import { guessRoomAreas, roomView } from '../../shared/rooms.ts'
import { allowsContractAnswer, contractTenancies, openWhy } from './contractAgreement'
export { aiPositionDefaults, aiPositionPreselect, lastExternalBasis, type AiPositionKey, type KeyContext } from '../../shared/assessment.ts'

export type ItemForm = {
  id?: string
  // Enthaltene Umsatzsteuer und Rechnungsdatum (#316, S1-4.3, inputVatForm.ts); `inputVatHad`: eine Angabe ist gespeichert,
  // dann geht auch „nicht angegeben“ mit (als `null`). Ohne beides geht kein Schlüssel mit.
  inputVat?: InputVatForm
  inputVatHad?: boolean
  category: string
  description: string
  vendor: string
  amount: string
  labor35a: string
  // Art der Arbeitskosten (#698): `null` heißt nicht angefasst, dann gilt der Vorschlag nach Kostenart und Bezeichnung; leer
  // heißt „nicht angegeben“. Gelesen wird sie nur über `laborKindOf`.
  labor35aKind: Labor35aKind | '' | null
  key: CostKey
  directUnitId: string
  // leer = noch nicht gewählt; ein Vorbelegen wäre gefährlich, weil das Feld sonst einen
  // Zählertyp speichern kann, der in der Auswahl gar nicht angeboten wird
  meterType: MeterType | ''
  customShares: Record<string, string> // Wohnungs-ID → Prozent-Eingabe
  // Teilnehmer (#94): null heißt alle Wohnungen, auch künftig angelegte.
  participants: string[] | null
  // Laut Gemeinschaftsabrechnung (#94)
  externalMeasure: ExternalMeasure
  externalTotal: string
  externalTotalAmount: string
  // Einzelbeträge je Mietverhältnis (#94): Mietverhältnis-ID → Betrags-Eingabe
  tenancyAmounts: Record<string, string>
  // Umsatzsteuer je Einzelbetrag laut Messdienst (#316, S1-6d)
  tenancyAmountsVat: Record<string, string>
  // Beträge selbstgenutzter Wohnungen (#104): Wohnungs-ID → Betrags-Eingabe
  selfAmounts: Record<string, string>
  // Leistungszeitraum als 'JJJJ-MM-TT' aus <input type="date">, leer heißt keine Angabe (#208)
  serviceFrom: string
  serviceTo: string
  // Jahr der Zahlung als Text der Auswahl, leer heißt keine Angabe (#208)
  taxYear: string
  // Bezahlt am (für die Steuer, #255 PR 3) als 'JJJJ-MM-TT' aus <input type="date">, leer heißt keine Angabe
  paidOn: string
  // Teil der Heizkosten, nur bei Heizkosten (#208, A1; Nachprüfung von #237: alle Werte des Modells),
  // leer heißt keine Angabe
  heatingPart: HeatingPart | ''
  // Ziel bei Heizkosten (Heizung PR 10): leer heißt „Heizung und Warmwasser“ bei freien Schlüsseln bzw.
  // noch nicht gewählt bei der eigenen Heizkostenabrechnung.
  heatingTarget: HeatingTarget | ''
  invoiceFile?: string
  // Betriebsstrom der Heizung (Heizung PR 15): Kennzeichnung, Verweis des Abzugs und Grundlage der
  // Schätzung, leer heißt keine Angabe. Das Formular liest sie ein und schickt sie zurück (Review Focus 3).
  operatingPower: '' | 'included' | 'deduction'
  operatingPowerItemId: string
  operatingPowerBasis: string
  // Die Stromrechnung eines Abzugs (Durchsicht von #252, G-K3), leer heißt noch nicht gewählt.
  operatingPowerGeneralId: string
  // #270: am Abzug ohne Verweis, ob er dem Messdienst gemeldet ist; `null` heißt keine Angabe.
  operatingPowerReported: boolean | null
  // Nicht im Mietvertrag vereinbart (#258): Mietverhältnisse, deren Vertrag die Position nicht umlegt, und
  // (bei „Sonstige Betriebskosten“) solche, deren Vertrag sie ausdrücklich nennt.
  notAgreed: string[]
  named: string[]
  // Wohnungen, die in diesem Fenster abgewählt und noch nicht beantwortet sind; wird nicht gesendet.
  pendingWhy: string[]
  // Verteilung nach § 82b EStDV (#262 PR 3) als Wert der Auswahl (`spreadOptions`), leer heißt „nicht verteilen“.
  spreadYears: '' | `${SpreadYears}`
  // Bezugszähler und verteilter Rest (#98); `null` heißt wie bisher (ohne Angabe).
  meterRest: MeterRest | null
  // Die Angabe je Sparte, wie sie zuletzt eingegeben war (`keepMeterRest`): Ein Wechsel der Sparte nimmt die Zähler der
  // bisherigen heraus, der Wechsel zurück stellt deren Angabe wieder her. Wird nicht gesendet.
  meterRestKept: Partial<Record<MeterType, MeterRest | null>>
  // Wie der Zähler einer Wohnung auf ihre Zimmer geht (#573); nur beim Schlüssel `meter` gesendet, `area` ist die Voreinstellung.
  roomSplit: RoomSplit
  // Sammelbetrag des Messdienstes (#704): Die Einzelbeträge enthalten auch Kaltwasser und Abwasser. Gesendet wird die
  // Angabe nur, wo `showsIncludesWater` gilt; sonst `false`, das eine gespeicherte entfernt.
  includesWater: boolean
  // Vom Mieter als Hauswart erledigt (#830, Durchsicht M2): nur an dieser Position trägt ein Mieter mit passender
  // Hauswarttätigkeit nicht mit. Gesendet bei den Kostenarten der Tätigkeiten, sonst `false`.
  doneByCaretaker: boolean
  // Kleinreparatur des Mieters (#982): nur bei „Nicht umlagefähig“ gesendet, sonst `null`.
  smallRepair: SmallRepairAssignForm
  // Der ganze Stand des Formulars einer neuen Position direkt nach dem Vorschlag (`proposal`), für die späte Vorbelegung
  // (`withLateContext`); `null` bei einer bestehenden Position, nach einer Wahl des Schlüssels und bei übernommenen
  // Angaben. Wird nicht gesendet und zählt nicht als Änderung im Seitenfenster (`withoutProposed`).
  proposed: ProposedForm | null
  // Schlüssel nach Anzahl der Geräte (#801): die Art der Geräte (leer heißt noch nicht gewählt), die Mietverhältnisse,
  // deren Vertrag diese Verteilung vorsieht, und die Antwort auf die Frage danach (leer heißt aus der Liste gelesen,
  // deviceKeyForm.ts; wird nicht gesendet).
  deviceKind: EquipmentKind | ''
  keyAgreed: string[]
  deviceAgreement: '' | 'all' | 'some' | 'none'
  // Notiz des Vermieters (#703), wie eingetippt; gesendet getrimmt, leer als `null`. Kommt mit der Übernahme ins Folgejahr.
  note: string
  // Vorwegabzug für Gewerbe (#1015, commercialShareForm.ts): Art (leer heißt keiner) und Eingabe, wie getippt.
  commercialMode: CommercialMode
  commercialValue: string
}

type ProposedForm = Omit<ItemForm, 'proposed'>
// Was nach dem Vorschlag eingegeben werden darf, ohne die späte Vorbelegung zu beenden: Betrag, Rechnungssteller, Beleg,
// Daten (Leistungszeitraum, bezahlt am, Jahr der Zahlung; das Jahr belegt die Seite bei einer Heizperiode über zwei
// Jahre selbst vor), die Beschreibung, die man üblich gleich nach der Kostenart tippt, und die Notiz (#703, verteilt nichts). Jede andere Eingabe beendet sie
// (Durchsicht M1): Sonst setzte ein später geladenes Vorjahr „nach Wohnfläche“, und schon getippte Einzelbeträge wären
// unsichtbar. Bei einer breiten Kostenart (`BROAD_CATEGORIES`) bestimmt die Beschreibung den Vorschlag; dort beendet
// auch sie die späte Vorbelegung, sonst änderte Tippen den Schlüssel.
const FREE_AFTER_PROPOSAL: ReadonlySet<string> = new Set<keyof ItemForm>(['amount', 'vendor', 'invoiceFile', 'serviceFrom', 'serviceTo', 'paidOn', 'taxYear', 'description', 'note', 'proposed'])
const isFreeAfterProposal = (field: string, category: string): boolean =>
  FREE_AFTER_PROPOSAL.has(field) && !(field === 'description' && BROAD_CATEGORIES.includes(category))
export const withoutProposed = (form: ItemForm): ProposedForm => {
  const { proposed: _proposed, ...rest } = form
  return rest
}
// Gleich bis auf die freien Felder; verglichen wird jedes Feld beider Stände, nicht eine Liste.
function sameApartFromFree(a: ProposedForm, b: ProposedForm): boolean {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)])
  return [...keys].every((k) => isFreeAfterProposal(k, a.category)
    || JSON.stringify((a as Record<string, unknown>)[k]) === JSON.stringify((b as Record<string, unknown>)[k]))
}
// Nach dem Vorschlag noch etwas Eigenes der Seite am Formular (etwa `keepMeterRest`, `keepSpread` beim Wechsel der
// Kostenart)? Dann gilt der Stand danach als Vorschlag.
export function markProposal(form: ItemForm): ItemForm {
  return form.proposed ? { ...form, proposed: withoutProposed(form) } : form
}

export const EMPTY_ITEM_FORM: ItemForm = {
  category: CATEGORIES[0],
  description: '',
  vendor: '',
  amount: '',
  labor35a: '',
  labor35aKind: null,
  key: 'area',
  directUnitId: '',
  meterType: '',
  customShares: {},
  participants: null,
  externalMeasure: 'mea',
  externalTotal: '',
  externalTotalAmount: '',
  tenancyAmounts: {},
  tenancyAmountsVat: {},
  selfAmounts: {},
  serviceFrom: '',
  serviceTo: '',
  taxYear: '',
  paidOn: '',
  heatingPart: '',
  heatingTarget: '',
  operatingPower: '',
  operatingPowerItemId: '',
  operatingPowerBasis: '',
  operatingPowerGeneralId: '',
  operatingPowerReported: null,
  notAgreed: [],
  named: [],
  pendingWhy: [],
  spreadYears: '',
  meterRest: null,
  meterRestKept: {},
  roomSplit: 'area',
  proposed: null,
  includesWater: false,
  doneByCaretaker: false,
  smallRepair: EMPTY_SMALL_REPAIR_ASSIGN,
  deviceKind: '',
  keyAgreed: [],
  deviceAgreement: '',
  note: '',
  commercialMode: '',
  commercialValue: '',
}

// Formular aus einer gespeicherten Position füllen
// Was die Meldung „inzwischen an anderer Stelle geändert“ beim Namen nennt (staleRecord.ts), in der Reihenfolge des
// Formulars; der Betrag mit dem Wert von jetzt, weil an ihm die Abrechnung hängt. Alles Übrige heißt „weitere Angaben“.
export const COST_STALE_FIELDS: StaleFields = {
  category: 'Kostenart',
  description: 'Beschreibung',
  vendor: 'Rechnungssteller',
  amountCents: { label: 'Betrag', now: (v) => (typeof v === 'number' ? fmtEuro(v) : null) },
  labor35aCents: '§35a-Lohn',
  labor35aKind: 'Art der Arbeitskosten',
  key: 'Umlageschlüssel',
  invoiceFile: 'Beleg',
  note: 'Notiz',
  commercialShare: 'Vorwegabzug für Gewerbe',
}

export function itemToForm(i: CostItem): ItemForm {
  return {
    id: i.id,
    inputVat: inputVatFormOf(i),
    inputVatHad: i.inputVatCents != null || i.invoiceDate != null,
    category: i.category,
    description: i.description,
    vendor: i.vendor ?? '',
    amount: (i.amountCents / 100).toLocaleString('de-DE', { minimumFractionDigits: 2 }),
    labor35a: i.labor35aCents ? (i.labor35aCents / 100).toLocaleString('de-DE', { minimumFractionDigits: 2 }) : '',
    // Ein gespeicherter Lohnanteil ohne Art bleibt ohne: Der Vorschlag steht daneben und gilt erst auf Klick.
    labor35aKind: i.labor35aKind ?? (i.labor35aCents ? '' : null),
    key: i.key,
    directUnitId: i.directUnitId ?? '',
    meterType: i.meterType ?? '',
    customShares: Object.fromEntries(
      Object.entries(i.customShares ?? {}).map(([unitId, pct]) => [unitId, fmtPct(pct)]),
    ),
    participants: i.participantUnitIds ?? null,
    externalMeasure: i.externalBasis?.measure ?? 'mea',
    externalTotal: i.externalBasis ? i.externalBasis.total.toLocaleString('de-DE', { maximumFractionDigits: 6 }) : '',
    externalTotalAmount: i.externalBasis ? fmtCentsInput(i.externalBasis.totalCents) : '',
    tenancyAmounts: Object.fromEntries(Object.entries(i.tenancyAmounts ?? {}).map(([id, c]) => [id, fmtCentsInput(c)])),
    tenancyAmountsVat: Object.fromEntries(Object.entries(i.tenancyAmountsVat ?? {}).map(([id, c]) => [id, fmtCentsInput(c)])),
    selfAmounts: Object.fromEntries(Object.entries(i.selfAmounts ?? {}).map(([id, c]) => [id, fmtCentsInput(c)])),
    serviceFrom: i.serviceFrom ?? '',
    serviceTo: i.serviceTo ?? '',
    taxYear: i.taxYear !== undefined ? String(i.taxYear) : '',
    paidOn: i.paidOn ?? '',
    heatingPart: i.heatingPart ?? '',
    heatingTarget: i.heatingTarget ?? '',
    invoiceFile: i.invoiceFile ?? undefined,
    operatingPower: i.operatingPower ?? '',
    operatingPowerItemId: i.operatingPowerItemId ?? '',
    operatingPowerBasis: i.operatingPowerBasis ?? '',
    operatingPowerGeneralId: i.operatingPowerGeneralId ?? '',
    operatingPowerReported: i.operatingPowerReported ?? null,
    notAgreed: i.notAgreedTenancyIds ?? [],
    named: i.namedTenancyIds ?? [],
    pendingWhy: [],
    spreadYears: isSpreadYears(i.spreadYears) ? `${i.spreadYears}` : '',
    meterRest: i.meterRest ?? null,
    meterRestKept: {},
    roomSplit: i.roomSplit === 'persons' ? 'persons' : 'area',
    proposed: null,
    includesWater: i.includesWater === true,
    doneByCaretaker: i.doneByCaretaker === true,
    smallRepair: smallRepairAssignFormOf(i.smallRepair),
    deviceKind: i.deviceKind ?? '',
    keyAgreed: i.keyAgreedTenancyIds ?? [],
    deviceAgreement: '',
    note: i.note ?? '',
    ...commercialFormOf(i.commercialShare),
  }
}

export const fmtPct = pct
const fmtCentsInput = (c: number) => (c / 100).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

// Bei diesen Schlüsseln wirken Teilnehmer (#94); bei Direktzuordnung und vereinbarten Anteilen
// ist die Auswahl ohnehin je Wohnung.
// Die Liste steht in shared/allocation.ts, weil auch der Vergleich mit dem Vorjahr (#141) sie braucht.
export const PARTICIPANT_KEYS: readonly CostKey[] = SHARED_PARTICIPANT_KEYS

const MEASURE_LABELS: Record<ExternalMeasure, string> = { mea: 'MEA', area: 'm²', units: 'Einheiten' }

// Die Beschriftung der Summe aus der Gemeinschaftsabrechnung (#142). „Summe in der Anlage“ las
// sich wie die Summe der Kosten; gemeint ist die Summe der Anteile im gewählten Maßstab.
const EXTERNAL_TOTAL_LABELS: Record<ExternalMeasure, string> = {
  mea: 'Summe der Miteigentumsanteile in der Anlage (z. B. 1.000 MEA)',
  area: 'Summe der Wohnflächen in der Anlage (z. B. 1.240 m²)',
  units: 'Zahl der Einheiten in der Anlage (z. B. 24)',
}
export const externalTotalLabel = (measure: ExternalMeasure): string => EXTERNAL_TOTAL_LABELS[measure]
export const EXTERNAL_MEASURE_OPTIONS: { value: ExternalMeasure, label: string }[] = [
  { value: 'mea', label: 'Miteigentumsanteile (MEA)' },
  { value: 'area', label: 'Wohnfläche (m²)' },
  { value: 'units', label: 'Einheiten' },
]

// Eine Menge wie „10.000“ MEA oder „1.240“ m². Anders als bei Euro-Beträgen ist ein Punkt vor
// genau drei Ziffern hier der Tausenderpunkt: Eine Summe von zehn Miteigentumsanteilen mit drei
// Nachkommastellen gibt es nicht, zehntausend sind die Regel.
// Ohne Rundung auf zwei Stellen (#105): Eine Summe der Anlage mit drei Nachkommastellen blieb
// sonst beim erneuten Speichern nicht, was sie war.
export function parseQuantity(raw: string): number | null {
  return parseNumberDe(raw)
}
const parseAmountNumber = parseQuantity

// Die Mietverhältnisse, die einen Einzelbetrag bekommen können: im Jahr und in einer Wohnung, die
// zur Abrechnung gehört.
// Mit Teilnehmern (#105) nur deren Mietverhältnisse, wie in der Abrechnung.
// `period`: eine Jahreszahl ist das Kalenderjahr (Tests, Kalenderobjekt), sonst der gewählte
// Abrechnungszeitraum (#208).
export function tenanciesForAmounts(tenancies: Tenancy[], units: Unit[], period: number | Pick<BillingPeriod, 'from' | 'to'>, participants: string[] | null = null): Tenancy[] {
  const span = typeof period === 'number' ? calendarYearPeriod(period) : period
  // Nach der Nutzung im Zeitraum (#259): ein Mietverhältnis, dessen Wohnung in seiner Zeit vermietet ist.
  const byId = new Map(units.filter((u) => participants === null || participants.includes(u.id)).map((u) => [u.id, u]))
  return tenancies.filter((t) => { const u = byId.get(t.unitId); return u !== undefined && tenancyRentedWithin(u, t, span.from, span.to) })
}

// Der rechnerische Anteil laut Gemeinschaftsabrechnung, zum Vergleich mit dem eingetragenen
// Betrag. Leer, solange die Angaben dafür fehlen.
// `part`: Der Tagesanteil, wenn das Formular einen gespeicherten Teil einer aufgeteilten Rechnung zeigt (#454,
// `partShare` aus shared/splitPart.ts); sein Betrag ist dann nur der Anteil seines Zeitraums.
export function externalHint(form: ItemForm, units: Unit[], part: PartShare = null): string {
  const share = externalShare(form, units, part)
  if (share === null) return ''
  if (typeof share === 'string') return share
  const { own, total, expected, amount } = share
  const others = part?.othersCents ? `mit den übrigen Teilen dieser Rechnung im Zeitraum (${fmtCentsInput(part.othersCents)} €)` : ''
  const days = part && 'days' in part ? ` · ${part.days} von ${part.of} Tagen des Leistungszeitraums${others ? `, ${others}` : ''}` : others ? ` · ${others}` : ''
  const text = `Rechnerischer Anteil: ${fmtPct(own)} von ${fmtPct(total)} ${MEASURE_LABELS[form.externalMeasure]}${days} = ${fmtCentsInput(expected)} €`
  if (amount === null || !isMismatch(expected, amount)) return text
  return `${text} - weicht um ${fmtCentsInput(Math.abs(expected - amount))} € vom Betrag ab. Bitte die Angaben aus der Gemeinschaftsabrechnung prüfen; verteilt wird der eingetragene Betrag.`
}

// Weicht der rechnerische Anteil vom eingetragenen Betrag ab (#144)? Dann markiert das Formular
// ihn. Dieselbe Toleranz wie die Warnung `external.amount-mismatch` in server/src/calc.ts: mehr
// als 1,00 €, denn die Gemeinschaft rundet je Position und Wohnung.
export function externalMismatch(form: ItemForm, units: Unit[], part: PartShare = null): boolean {
  const share = externalShare(form, units, part)
  return share !== null && typeof share !== 'string' && share.amount !== null && isMismatch(share.expected, share.amount)
}
const isMismatch = (expected: number, amount: number) => Math.abs(expected - amount) > 100

// Die übrigen Teile derselben Rechnung im Zeitraum eines gespeicherten Teils, in Cent (`othersCents`). Welche
// Positionen dazugehören, sagt die Quelle (#455), nicht die Ähnlichkeit der Felder; ohne Quelle gibt es keine. Wie
// beim Hinweis `external.amount-mismatch` in server/src/calc.ts zählen nur Teile, die nach der Gemeinschaftsabrechnung
// verteilt sind.
export function othersOfSourceCents(items: readonly CostItem[], stored: CostItem): number {
  const source = stored.sourceId
  if (!source) return 0
  return items.filter((o) => o.id !== stored.id && o.period === stored.period && o.key === 'external' && o.sourceId === source)
    .reduce((a, o) => a + o.amountCents, 0)
}

// Die übrigen Teile derselben Quelle (#455) für die Grenze des Vorwegabzugs und der gespeicherte Vorwegabzug des Teils
// (geprüft wird nur eine Änderung, wie am Server), oder `null` ohne Quelle.
// Mit `rules` dazu die übrigen Teile mit Zeitraum und ob sie einen Vorwegabzug tragen können, für die Vorschau
// (zweite Durchsicht, S2).
export function commercialSourceOf(items: readonly CostItem[], stored: CostItem | undefined, rules: PeriodRules | null = null): CommercialSource | null {
  if (stored?.sourceId === undefined) return null
  const others = items.filter((o) => o.sourceId === stored.sourceId && o.id !== stored.id)
  return {
    othersCents: others.reduce((sum, o) => sum + o.amountCents, 0),
    stored: stored.commercialShare ?? null,
    others: rules === null ? [] : [...others].sort((a, b) => compareText(a.period, b.period)).map((o) => {
      const p = periodOfKey(rules, o.period)
      return {
        item: o, period: p === null ? null : { from: p.from, to: p.to }, label: p === null ? o.period : periodLabel(p),
        carries: allowsCommercialShare({ category: o.category, key: o.key, operatingPower: o.operatingPower ?? null }),
      }
    }),
  }
}

// Was das Formular über einen gespeicherten Teil wissen muss (`part` von `externalHint`/`externalMismatch`): den
// Tagesanteil (`partShare`), wenn der Leistungszeitraum über den Zeitraum hinausreicht, und die übrigen Teile derselben
// Quelle im Zeitraum. Ein Teil mit Quelle trägt auch ohne Tagesanteil nur einen Teil der Rechnung (Datenschritt von
// #455, Durchsicht von Task 7, I1); die Berechnung misst ihn dann wie hier mit den übrigen Teilen zusammen. `null`:
// weder Tagesanteil noch Quelle, die Position trägt die ganze Rechnung.
export function formPartOf(items: readonly CostItem[], stored: CostItem, period: { from: string; to: string }): PartShare {
  const share = partShare(stored, period)
  if (share) return { ...share, othersCents: othersOfSourceCents(items, stored) }
  return stored.sourceId ? { othersCents: othersOfSourceCents(items, stored) } : null
}

// Der rechnerische Anteil, eine Erklärung, warum es keinen gibt, oder `null`, solange Angaben fehlen.
// `othersCents`: die übrigen Teile derselben Rechnung im Zeitraum (nach zwei Wechseln möglich, Durchsicht von #454); der
// Tagesanteil gilt für alle zusammen. Ohne `days` (Quelle ohne Tagesanteil) zählt die ganze Rechnung.
type PartShare = { days: number; of: number; othersCents?: number } | { othersCents: number } | null

function withGuessedRooms(units: Unit[]): Unit[] {
  const areas = new Map([...roomView(units).roomsOf.values()].flatMap((list) => {
    const rooms = list.flatMap((r) => units.find((u) => u.id === r.id) ?? [])
    return [...guessRoomAreas(rooms, everTakesPart).areas]
  }))
  return areas.size === 0 ? units : units.map((u) => ({ ...u, areaM2: areas.get(u.id) ?? u.areaM2 }))
}

function externalShare(form: ItemForm, units: Unit[], part: PartShare): { own: number, total: number, expected: number, amount: number | null } | string | null {
  const total = parseAmountNumber(form.externalTotal)
  const totalCents = parseEuro(form.externalTotalAmount)
  if (total === null || !(total > 0) || totalCents === null) return null
  // Zimmer einer Wohnung (#573, Gesamtdurchsicht C1) wie in der Rechnung: MEA und Fläche aus der Sicht `roomView` (die
  // Wohnung trägt nichts, die Zimmer ihren Teil), bei „Wohneinheiten“ zählt die Wohnung einmal, sobald eines ihrer
  // Zimmer dabei ist.
  // Ein beteiligtes Zimmer mit 0 m² zählt dort mit der durchschnittlichen Fläche der übrigen (#1627). Den Zeitraum kennt das Formular nicht: Beteiligt ist, was es
  // in irgendeiner Stufe der Nutzung ist.
  const view = roomView(withGuessedRooms(units))
  const valueOf = (u: Unit) => (form.externalMeasure === 'mea' ? u.mea ?? 0 : form.externalMeasure === 'area' ? u.areaM2 : view.flatOf.has(u.id) ? 0 : 1)
  // Mit Teilnehmern (#105) nur deren Wohnungen, wie in der Abrechnung.
  const basis = basisUnitsOf(view.units).filter((u) => form.participants === null || form.participants.includes(u.id))
  const flats = form.externalMeasure === 'units' ? new Set(basis.flatMap((u) => view.flatOf.get(u.id)?.id ?? [])).size : 0
  const own = basis.reduce((a, u) => a + valueOf(u), 0) + flats
  if (!(own > 0)) return form.externalMeasure === 'mea' ? 'Für die Wohnungen sind noch keine Miteigentumsanteile hinterlegt (Stammdaten).' : null
  const amount = parseEuro(form.amount)
  return { own, total, expected: Math.round((totalCents * own * (part && 'days' in part ? part.days / part.of : 1)) / total), amount: amount === null ? null : amount + (part?.othersCents ?? 0) }
}

// Die Wohnungen, für die ein Eigenbetrag (#104) gilt: selbstgenutzt und, wenn die Position auf
// Teilnehmer beschränkt ist, unter ihnen. Genau für sie zeigt das Formular ein Feld. Ein Betrag für
// eine andere Wohnung, etwa eine, die inzwischen vermietet ist, stünde sonst unsichtbar im Formular,
// zählte in die Summe und ließe sich nicht mehr löschen (Befund der Durchsicht).
export function selfAmountUnits(units: Unit[], participants: string[] | null): Unit[] {
  return basisUnitsOf(units).filter((u) => usageOf(u) === 'eigen' && (participants === null || participants.includes(u.id)))
}
const visibleSelfAmounts = (form: ItemForm, units: Unit[]): Record<string, string> => {
  const ids = new Set(selfAmountUnits(units, form.participants).map((u) => u.id))
  return Object.fromEntries(Object.entries(form.selfAmounts).filter(([id]) => ids.has(id)))
}

// Einzelbeträge nur der Mietverhältnisse, deren Feld das Formular zeigt (Durchsicht zu #105):
// Wer eine Wohnung als Teilnehmerin abwählt, sähe den Betrag ihres Mieters sonst nicht mehr, er
// zählte aber in die Summe und ließe sich nicht löschen. Ohne Mietverhältnisse keine Einschränkung.
const visibleTenancyAmounts = (form: ItemForm, units: Unit[], tenancies: Tenancy[] | undefined, period: number | BillingPeriod | undefined): Record<string, string> => {
  if (!tenancies || period === undefined) return form.tenancyAmounts
  const ids = new Set(tenanciesForAmounts(tenancies, units, period, form.participants).map((t) => t.id))
  return Object.fromEntries(Object.entries(form.tenancyAmounts).filter(([id]) => ids.has(id)))
}

// Der Satz über den Feldern der Einzelbeträge. Viele Messdienste nehmen die Vorauszahlungen in ihre Abrechnung auf und
// drucken je Nutzer Kosten, Vorauszahlung und Saldo; ins Feld gehören die Kosten.
// #713: eigener Absatz mit Lexikonbegriff, nur wo ein Messdienst abrechnet (Heizung, Wasser). Der Betrag der Position
// bleibt; eine zweite Position für die Gebühr stünde doppelt in Gesamtkosten und Steuer.
export const AMOUNTS_FEE_HELP = 'Hat der Messdienst einem Mieter eine Nutzerwechselgebühr oder die Kosten einer Zwischenablesung berechnet, ziehen Sie sie von seinem Betrag ab, wenn der Mietvertrag sie ihm nicht auferlegt (BGH VIII ZR 19/07). Der Betrag der Position bleibt, so trägt der Vermieter die Gebühr; eine eigene Position legen Sie dafür nicht an.'
export const showsAmountsFeeHelp = (category: string): boolean => category === HEATING_CATEGORY || category === 'Wasser/Abwasser'
export const AMOUNTS_HELP = 'Die Kosten je Mieter aus der Einzelabrechnung, etwa vom Messdienst; rechnet er mehrere Kostenarten in einer Abrechnung ab, nur den Teil dieser Kostenart (bei Heizung und Warmwasser die Zwischensumme der Heiz- und Warmwasserkosten, nicht die Gesamtkosten des Nutzers). Nennt sie auch Vorauszahlungen und eine Nachzahlung oder ein Guthaben, tragen Sie die Kosten ein, nicht diesen Saldo: Die Vorauszahlungen rechnet Mietfuchs aus dem Mietverhältnis selbst an. Bei einem Mieterwechsel teilt der Messdienst selbst auf; den Rest trägt der Vermieter.'
// #714: Der Satz am Feld „Beschreibung“, wenn eine umlagefähige Position Rauchwarnmelder nennt (Regel und Wortlaut in
// shared/smokeDetector.ts, dieselben wie im Hinweis der Abrechnung, hier ohne Betrag).
export function smokeDetectorHint(form: Pick<ItemForm, 'category' | 'description'>): string | null {
  if (isNotAllocable(form.category)) return null
  const kind = smokeDetectorKind(form.description)
  return kind === null ? null : smokeDetectorText(kind, null)
}

// Der Satz am Feld „Beschreibung“: Rauchwarnmelder (#714) oder Tilgung, Kreditrate und Ähnliches (#1207), auch an einer
// schon erfassten Position. Ein Hinweis, keine Sperre.
export const descriptionHint = (form: Pick<ItemForm, 'category' | 'description'>): string | null =>
  smokeDetectorHint(form) ?? (isReserveCategory(form.category) ? null : unclearCostText(form.description))

// Wer nur den Zinsanteil einer Rate erfasst, bestätigt es mit einem Klick: Die Beschreibung beginnt dann mit „Zinsanteil“,
// und der Hinweis fällt hier wie auf der Seite Steuer weg (#1207). Null, wo das nicht passt (reine Tilgung).
export const INTEREST_ONLY_LABEL = 'Der Betrag ist nur der Zinsanteil'
export function interestOnlyDescription(form: Pick<ItemForm, 'category' | 'description'>): string | null {
  if (isReserveCategory(form.category) || !looksLikeRepayment(form.description)) return null
  const renamed = `Zinsanteil ${form.description.trim()}`
  return looksLikeRepayment(renamed) ? null : renamed
}

// ---------- Sammelbetrag des Messdienstes (#704) ----------

// Der Haken bei den Einzelbeträgen: nur an einer Position „Heizung und Warmwasser“ mit Einzelbeträgen (dieselbe Regel
// wie der Server, `allowsIncludesWater`).
export const showsIncludesWater = (form: Pick<ItemForm, 'category' | 'key'>): boolean => allowsIncludesWater(form)
export { INCLUDES_WATER_LABEL }
// Die Sätze am Haken (Durchsicht S8, Nachprüfung 7). Ohne Haken steht nur, wann er passt (`INCLUDES_WATER_WHEN`), mit dem
// Lexikonlink; erst mit Haken folgen `INCLUDES_WATER_HELP`: was sich ändert, die Rechtslage (gelesen am 27.11.2026,
// shared/includesWater.ts) vor der Aufforderung zur Beilage, und was daneben nicht steht.
export const INCLUDES_WATER_WHEN = 'Nur, wenn die Abrechnung des Messdienstes je Mieter einen einzigen Betrag für Heizung, Warmwasser, Kaltwasser und Abwasser nennt.'
export const INCLUDES_WATER_HELP =
  'Der Haken ändert keinen Betrag, nur die Bezeichnung der Zeile in der Abrechnung des Mieters. ' +
  `${COMBINED_LINE_RISK} ` +
  'Legen Sie jedem Mieter die Einzelabrechnung des Messdienstes bei; sie schlüsselt die Kostenarten auf. ' +
  `Eine eigene Position „${WATER_CATEGORY}“ für dieselben Kosten legen Sie dann nicht an.`
// Die Folge für die Karte „CO₂-Kosten“, nur der Verweis dorthin (Durchsicht S8); Voraussetzung und Steuer stehen an der Karte.
export const INCLUDES_WATER_CO2_HELP =
  `CO₂-Kosten: Hat der Messdienst den CO₂-Anteil des Vermieters vor der Verteilung abgezogen, wählen Sie auf der Seite Heizkosten in der Karte „CO₂-Kosten“ ${enclosedWay()}. ` +
  'Weist er ihn nur aus, erfassen Sie Heizung und Warmwasser und das Wasser als getrennte Positionen, damit Mietfuchs den Anteil abziehen kann.'

// Doppelerfassung (#704): Steht im selben Zeitraum schon eine Position „Wasser/Abwasser“, sagt das Formular beim Haken
// denselben Satz wie der Hinweis `amounts.water-twice` der Abrechnung. Das Formular kennt die Verteilung nicht; es
// nennt deshalb jede umlagefähige Wasserposition des Zeitraums, die Abrechnung nur die, die dieselben Mieter trifft.
// `items`: die Positionen des gewählten Zeitraums.
export function waterTwiceHints(form: Pick<ItemForm, 'id' | 'category' | 'key' | 'includesWater' | 'description' | 'amount'>, items: readonly Pick<CostItem, 'id' | 'category' | 'description' | 'amountCents'>[]): string[] {
  if (!form.includesWater || !showsIncludesWater(form)) return []
  const cents = parseEuro(form.amount)
  const own = { description: form.description.trim() || 'Diese Position', amount: cents === null ? 'Betrag noch offen' : fmtEuro(cents) }
  return items
    .filter((c) => c.category === WATER_CATEGORY && c.id !== form.id)
    .map((c) => waterTwiceText(own, { description: c.description, amount: fmtEuro(c.amountCents) }))
}

export function amountsSumText(form: ItemForm, units: Unit[], tenancies?: Tenancy[], period?: number | BillingPeriod): string {
  const amount = parseEuro(form.amount) ?? 0
  // Eine Gutschrift (#105): Einzelbeträge sind nie negativ, die Summenprüfung ergäbe Unsinn.
  if (amount < 0) return CREDIT_WITH_AMOUNTS
  // Ein negativer Betrag ist ein Saldo des Messdienstes, kein Kostenbetrag; er zählte bisher still als 0.
  const visible = [visibleTenancyAmounts(form, units, tenancies, period), visibleSelfAmounts(form, units)]
  if (visible.some((m) => Object.values(m).some((raw) => (parseEuro(raw.trim() || '0') ?? 0) < 0))) return NEGATIVE_AMOUNT
  const sumOf = (m: Record<string, string>) => Object.values(m).reduce((a, raw) => a + Math.max(0, parseEuro(raw.trim() || '0') ?? 0), 0)
  const tenants = sumOf(visibleTenancyAmounts(form, units, tenancies, period))
  const own = sumOf(visibleSelfAmounts(form, units))
  const sum = tenants + own
  // Laienprobe B24: Ohne Betrag oder ohne eingetragene Beträge ist nichts „vollständig verteilt“.
  if (form.amount.trim() === '' || parseEuro(form.amount) === null) return sum > 0 ? `Summe ${fmtCentsInput(sum)} € - bitte oben den Rechnungsbetrag eintragen` : 'Noch keine Beträge eingetragen.'
  if (sum === 0) return 'Noch keine Beträge eingetragen.'
  if (sum > amount) return `${fmtCentsInput(sum)} € - mehr als der Rechnungsbetrag ist nicht möglich`
  const ownText = own > 0 ? `, davon ${fmtCentsInput(own)} € Ihre eigene Wohnung` : ''
  // Gerundet wird bei Einzelbeträgen nichts (#142); ein Rest entsteht, wenn für einen Zeitraum
  // kein Mieter einen Betrag hat, etwa bei Leerstand.
  if (sum === amount) return `Summe ${fmtCentsInput(sum)} €${ownText} - der Rechnungsbetrag ist vollständig verteilt`
  return `Summe ${fmtCentsInput(sum)} €${ownText} - den Rest von ${fmtCentsInput(amount - sum)} € trägt der Vermieter (etwa für Leerstand oder einen CO₂-Anteil, den der Messdienst vorab abgezogen hat)`
}

// Wohnungen der Abrechnungseinheit - nur sie können einen vereinbarten Anteil tragen
export const basisUnitsOf = (units: Unit[]) => units.filter(inBasis)

// Auswahllisten. Beide halten dieselbe Regel ein: der gespeicherte Wert steht immer in der
// Liste. Fehlt er, zeigt ein Select im Browser den ersten Eintrag an, während der State
// unverändert bleibt - gespeichert würde dann etwas anderes als das, was zu sehen ist.
// Die Auswahl „Teil der Heizkosten“ (Nachprüfung von #237): alle Werte des Modells und „ohne Angabe“.
// Wie bei den übrigen Auswahlfeldern steht der gespeicherte Wert immer in der Liste, damit der Browser
// zeigt, was gespeichert ist.
export const HEATING_PART_OPTIONS: readonly { value: HeatingPart | ''; label: string }[] = [
  { value: '', label: 'ohne Angabe' },
  { value: 'fuel', label: 'Brennstoff/Energie (Gas, Öl, Fernwärme, Strom der Wärmepumpe)' },
  { value: 'operating', label: OPERATING_PART_LABEL },
  { value: 'metering', label: 'Messdienst, Ablesung, Geräte' },
]

export function meterTypeOptions(unitMeterTypes: MeterType[], stored: MeterType | ''): MeterType[] {
  return [...new Set([...unitMeterTypes, ...(stored ? [stored] : [])])]
}

// Beim Kaltwasser zählen die Warmwasserzähler der Wohnungen mit (calc.ts, `measures`; Praxistest vor 0.22): Beschriftung
// in der Liste und Erklärung am Feld, nur wenn es Warmwasserzähler an Wohnungen gibt (`unitMeterTypes` aus
// `costMeterTypes`). Die Auswahl selbst bleibt „Kaltwasser“, denn ihr Wert ist der gespeicherte Typ.
const countsHotWater = (type: MeterType | '', unitMeterTypes: readonly MeterType[]): boolean => type === 'kaltwasser' && unitMeterTypes.includes('warmwasser')
export function costMeterTypeText(type: MeterType, unitMeterTypes: readonly MeterType[]): string {
  return countsHotWater(type, unitMeterTypes) ? `${METER_TYPE_LABELS[type]} (mit den Warmwasserzählern)` : METER_TYPE_LABELS[type]
}
export function costMeterTypeHint(type: MeterType | '', unitMeterTypes: readonly MeterType[]): string | null {
  return countsHotWater(type, unitMeterTypes)
    ? 'Beim Kaltwasser zählen die Warmwasserzähler der Wohnungen mit: Auch das erwärmte Wasser ist Frischwasser, und der Hauptzähler misst beides. Verteilt wird nach dem ganzen Wasserverbrauch jeder Wohnung. Erwärmt ein Boiler oder Durchlauferhitzer das Wasser erst in der Wohnung, entfernen Sie dort unter „Weitere Angaben - Anschlüsse“ das Häkchen „Warmwasser“; sonst zählt es doppelt.'
    : null
}

// Die Zählertypen, nach denen eine Position verteilt werden kann: die der Wohnungszähler, ohne
// Heizkostenverteiler (Heizung PR 4). Deren Einheiten verteilt Mietfuchs erst mit den
// Bewertungsfaktoren (PR 12); bis dahin lehnt auch der Server den Schlüssel ab.
export function costMeterTypes(meters: readonly Pick<Meter, 'type' | 'unitId'>[]): MeterType[] {
  return [...new Set(meters.filter((m) => m.unitId && m.type !== 'hkv').map((m) => m.type))]
}

// Schlüssel wechseln (#142). Beim Verbrauchsschlüssel stand der Zählertyp auf „Bitte wählen“, auch
// wenn es nur einen gab. Dann wird er jetzt vorgewählt, und zwar im Zustand und nicht nur in der
// Anzeige, sodass gespeichert wird, was zu sehen ist; er steht ja in der Auswahl. Bei mehreren
// Typen wählt weiter der Mensch, und eine schon getroffene Wahl bleibt.
// Mit `ctx` (#141) übernimmt der Wechsel auf „laut Gemeinschaftsabrechnung“ Maßstab und Summe der
// Anteile der zuletzt erfassten Position dieses Schlüssels, wenn das Feld noch leer ist: Die Summe
// der Miteigentumsanteile ist eine Angabe über die Anlage und steht nicht an jeder Position neu an.
export function withKey(form: ItemForm, key: CostKey, unitMeterTypes: MeterType[], ctx?: KeyContext): ItemForm {
  const [only, ...more] = unitMeterTypes
  const meterType = key === 'meter' && !form.meterType && only && more.length === 0 ? only : form.meterType
  const last = key === 'external' && ctx && !form.externalTotal.trim() ? lastExternalBasis(ctx.items) : null
  // Gewählt ist gewählt: Ein später geladener Vorschlag (`withLateContext`) ändert den Schlüssel danach nicht mehr.
  return keepMeterRest(form, { ...form, key, meterType, ...(last ? externalFields(last) : {}), proposed: null })
}

// ---------- Schlüssel merken (#141) ----------

const fmtQuantity = (n: number) => n.toLocaleString('de-DE', { maximumFractionDigits: 6 })
const externalFields = (b: { measure: ExternalMeasure, total: number }): Pick<ItemForm, 'externalMeasure' | 'externalTotal'> =>
  ({ externalMeasure: b.measure, externalTotal: fmtQuantity(b.total) })

// Einen gemerkten Schlüssel ins Formular legen. Teilnehmer, Anteile und Wohnung nur, soweit es die
// Wohnung noch gibt; der Betrag und die Kosten der Gemeinschaft bleiben, wie sie sind.
export function applyAllocation(form: ItemForm, a: Allocation, units: Unit[]): ItemForm {
  const known = new Set(units.map((u) => u.id))
  return {
    ...form,
    key: a.key,
    meterType: a.meterType ?? '',
    directUnitId: a.directUnitId && known.has(a.directUnitId) ? a.directUnitId : '',
    customShares: Object.fromEntries(Object.entries(a.customShares ?? {}).filter(([id]) => known.has(id)).map(([id, pct]) => [id, fmtPct(pct)])),
    participants: a.participantUnitIds ? a.participantUnitIds.filter((id) => known.has(id)) : null,
    ...(a.externalBasis ? externalFields(a.externalBasis) : {}),
    // Die Art der Geräte gehört zum Schlüssel (#801); ob der Vertrag ihn vorsieht, ist eine Frage je Mietverhältnis und
    // wird nicht gemerkt.
    deviceKind: a.deviceKind ?? '',
  }
}

// Eingaben, die der Wechsel der Kostenart stehen lässt (`proposal`).
const CARRIED_INPUTS = ['tenancyAmounts', 'tenancyAmountsVat', 'selfAmounts', 'roomSplit', 'heatingTarget', 'heatingPart', 'notAgreed', 'named'] as const satisfies readonly (keyof ItemForm)[]

// Der Vorschlag für eine neue Position: der Schlüssel derselben Kostenart im Vorjahr, sonst bei
// einer Eigentumswohnung „laut Gemeinschaftsabrechnung“, sonst `suggestedKey`.
// Die Angaben zum Schlüssel werden dabei zurückgesetzt: Sonst blieben die gemerkten Teilnehmer der
// einen Kostenart an der nächsten hängen, ohne dass jemand sie gewählt hätte.
function proposal(previous: ItemForm, category: string, units: Unit[], meters: Meter[], ctx?: KeyContext): ItemForm {
  const next = proposalOf(previous, category, units, meters, ctx)
  // Nachprüfung K1: Was der Wechsel der Kostenart stehen lässt (Einzelbeträge, Zimmer, Teil und Ziel, Angaben zum Vertrag),
  // ist eine Eingabe des Nutzers. Steht davon etwas da, gilt der Vorschlag nicht als unberührt; geleert wird nichts.
  const carried = CARRIED_INPUTS.some((f) => JSON.stringify(next[f]) !== JSON.stringify(EMPTY_ITEM_FORM[f]))
  return { ...next, proposed: carried ? null : withoutProposed(next) }
}
function proposalOf(previous: ItemForm, category: string, units: Unit[], meters: Meter[], ctx?: KeyContext): ItemForm {
  // Bezugszähler und Rest (#98) merkt sich der Vorschlag nicht: Sie gehören zu den Zählern, nicht zur Kostenart.
  const form: ItemForm = { ...previous, directUnitId: '', meterType: '', customShares: {}, participants: null, meterRest: null, meterRestKept: {}, deviceKind: '' }
  // Bei einer breiten Kostenart nur mit derselben Beschreibung (shared/allocation.ts).
  const remembered = ctx && !isNotAllocable(category) ? previousAllocation(ctx.items, category, ctx.at ?? calendarContext(ctx.year), form.description) : null
  if (remembered) return applyAllocation(form, remembered, units)
  if (etwByStatement(category, ctx)) {
    const last = ctx ? lastExternalBasis(ctx.items) : null
    return { ...form, key: 'external', meterType: '', ...(last ? externalFields(last) : {}) }
  }
  // Rechnet ein Messdienst die Heizung ab (Heizanlage so eingerichtet), kommen die Heizkosten als Beträge je Mieter: Der
  // Vorschlag ist „Einzelbeträge“, sonst verteilte eine unveränderte Position sie nach Wohnfläche (Bedienprüfung 27.11.2026).
  if (category === HEATING_CATEGORY && ctx?.serviceHeating === true) return { ...form, key: 'amounts', meterType: '' }
  return { ...form, ...suggestedKey(category, units, meters, ctx ? calendarYearPeriod(ctx.year) : undefined) }
}

// Der Vorschlag, wenn seine Grundlage erst nach der Wahl der Kostenart ankommt (Heizanlagen, Positionen, Zähler laden
// nach dem Öffnen des Formulars). Vorher hing er allein am Wechsel der Kostenart: Kam die Messdienst-Anlage danach, blieb
// „Heizung und Warmwasser“ für immer auf „nach Wohnfläche“, und die Heizkosten gingen nach Fläche (B19, #704). Neu
// vorgeschlagen wird nur bei einer neuen Position, deren Formular seit dem Vorschlag unverändert ist, ausgenommen Betrag,
// Rechnungssteller, Beleg und Daten (`FREE_AFTER_PROPOSAL`); jede andere Eingabe und eine bestehende Position bleiben, wie
// sie sind. Ohne Änderung kommt dasselbe Formular zurück.
export function withLateContext(form: ItemForm, units: Unit[], meters: Meter[], ctx: KeyContext): ItemForm {
  if (form.id || !form.proposed || !sameApartFromFree(withoutProposed(form), form.proposed)) return form
  const next = withCategory(form, form.category, units, meters, ctx)
  return sameApartFromFree(withoutProposed(next), withoutProposed(form)) ? form : next
}

// Das Formular einer neuen Position, mit dem Vorschlag schon für die erste Kostenart.
export function newItemForm(units: Unit[], meters: Meter[], ctx?: KeyContext): ItemForm {
  return withCategory({ ...EMPTY_ITEM_FORM }, EMPTY_ITEM_FORM.category, units, meters, ctx)
}

// Der Schlüssel, den das Formular gerade zeigt, in der Gestalt aus shared/allocation.ts. Alle
// Wohnungen angehakt heißt alle, wie beim Speichern (buildCostItemBody).
function formAllocation(form: ItemForm, units: Unit[]): Allocation {
  const all = basisUnitsOf(units).map((u) => u.id)
  const participants = form.participants && !all.every((id) => form.participants?.includes(id)) ? form.participants : null
  const shares = Object.fromEntries(Object.entries(form.customShares).flatMap(([id, raw]) => {
    const h = parseEuro(raw.trim() || '0')
    return h !== null && h > 0 ? [[id, h / 100]] : []
  }))
  const total = parseAmountNumber(form.externalTotal)
  return allocationOf({
    category: form.category,
    description: form.description,
    key: form.key,
    meterType: form.meterType || null,
    ...(form.deviceKind ? { deviceKind: form.deviceKind } : {}),
    directUnitId: form.directUnitId || null,
    customShares: shares,
    participantUnitIds: participants,
    externalBasis: total !== null ? { measure: form.externalMeasure, total, totalCents: 0 } : { measure: form.externalMeasure, total: 0, totalCents: 0 },
    // Gesendet wird die Angabe nur, wo das Formular sie zeigt (`buildCostItemBody`); so auch hier.
    meterRest: showsMeterRest(form) ? form.meterRest : null,
  }, all)
}

// Hinweis im Formular, wenn die Position anders verteilt als dieselbe Kostenart im Vorjahr; dieselbe
// Frage stellt die Abrechnung (`key.changed-from-previous-year` in server/src/calc.ts). Leer, wenn
// nichts zu sagen ist.
export function keyChangeNotice(form: ItemForm, units: Unit[], ctx: KeyContext): string {
  if (isNotAllocable(form.category)) return ''
  const basis = basisUnitsOf(units).map((u) => u.id)
  const at = ctx.at ?? calendarContext(ctx.year)
  const before = comparablePrevious(ctx.items, form.category, at, form.description).map((i) => allocationOf(i, basis))
  const first = before[0]
  const now = formAllocation(form, units)
  if (!first || before.some((a) => sameAllocation(a, now))) return ''
  const how = first.key === now.key ? `ebenfalls ${KEY_LABELS[first.key]}, aber mit anderen Angaben` : KEY_LABELS[first.key]
  // Ohne Rechtsauskunft im Einzelnen (die steht im Lexikon und in der Abrechnung): Eine Änderung
  // ist möglich, aber nicht beliebig (Durchsicht).
  return `${at.previousLabel} wurde „${form.category}“ ${how} verteilt. Ein vereinbarter Umlageschlüssel gilt weiter, bis er mit Zustimmung der Mieter oder durch eine zulässige Erklärung geändert ist; ist das geschehen, ist nichts zu tun.`
}

// Die Auswahl der Zeile: die drei einfachen Schlüssel und der gespeicherte, damit angezeigt wird,
// was gespeichert wird (Kosten.test.tsx).
// #795: „nach Verbrauch (Zähler)“ steht dabei, sobald die Wohnungen Zähler haben, nach denen sich verteilen lässt
// (`costMeterTypes`); die Zeile fragt dann den Zählertyp. Vorher musste man falsch buchen und in der Position ändern.
// #801: „nach Anzahl der Geräte“ ebenso, sobald im Objekt Geräte eingetragen sind (`costDeviceKinds`); vorgeschlagen wird
// er nie, nur gewählt.
export function aiKeyOptions(stored: CostKey, meterTypes: readonly MeterType[] = [], deviceKinds: readonly EquipmentKind[] = []): CostKey[] {
  const offered: CostKey[] = ['area', 'persons', 'units', ...(meterTypes.length > 0 ? ['meter' as const] : []), ...(deviceKinds.length > 0 ? ['devices' as const] : [])]
  return offered.includes(stored) ? offered : [...offered, stored]
}

// Bei nicht umlagefähigen Kostenarten gibt es nichts zu verteilen (#142): Die Berechnung trägt sie
// ganz dem Vermieter zu und liest ihren Schlüssel nicht (calc.ts, `isNotAllocable`). Das Formular
// zeigt deshalb keine Schlüsselauswahl, und die Liste keinen Schlüssel.
export const showsKeyFields = (category: string): boolean => !isNotAllocable(category)
export function keyListText(item: Pick<CostItem, 'category' | 'key' | 'directUnitId' | 'participantUnitIds'>, units: Pick<Unit, 'id' | 'name'>[] = []): string {
  if (!isNotAllocable(item.category)) return KEY_LABELS[item.key]
  const nameOf = (id: string) => units.find((u) => u.id === id)?.name ?? '?'
  const direct = taxUnitOf(item)
  const ids = direct ? [direct] : showsTaxUnitField(item.category) && item.key === 'area' && item.participantUnitIds ? item.participantUnitIds : []
  return ids.length > 0 ? `trägt der Vermieter · betrifft ${ids.map(nameOf).join(', ')}` : 'trägt der Vermieter'
}

// Nicht umlagefähig, aber für die Steuer einer Einheit zugeordnet (#163): Regel und Begründung
// in shared/costItem.ts (`showsTaxUnitField`, `taxUnitOf`, `taxPartsOf`).
// Die Auswahl „Betrifft (für die Steuer)“: leer für das ganze Gebäude, `TAX_SCOPE_SOME` für
// bestimmte Einheiten (Teilnehmer, etwa das Dach des Hinterhauses; Durchsicht) oder eine Einheit.
// Angezeigt wird, was gespeichert wird: `taxScopeOf` liest den Wert der Auswahl aus denselben
// Feldern, die `buildCostItemBody` schreibt.
export const TAX_SCOPE_SOME = '__einige'
export function taxScopeOf(form: Pick<ItemForm, 'key' | 'directUnitId' | 'participants'>): string {
  if (form.key === 'direct' && form.directUnitId) return form.directUnitId
  return form.key === 'area' && form.participants !== null ? TAX_SCOPE_SOME : ''
}
export function withTaxUnit(form: ItemForm, scope: string): ItemForm {
  if (scope === TAX_SCOPE_SOME) return { ...form, key: 'area', directUnitId: '', participants: form.participants ?? [] }
  return scope ? { ...form, key: 'direct', directUnitId: scope, participants: null } : { ...form, key: 'area', directUnitId: '', participants: null }
}
// Die Einträge der Auswahl „Betrifft (für die Steuer)“, für das Kostenformular (`some`: mit „bestimmte Einheiten“) und
// die Belegbuchung im Eingang (#932, ohne: dort gibt es keine Kästchen). Eine Quelle, damit beide dasselbe sagen.
// Zimmer stehen unter ihrer Wohnung (#573).
export function taxUnitOptions(units: readonly Unit[], { some }: { some: boolean }): { value: string; label: string }[] {
  const ids = new Set(units.map((u) => u.id))
  const isRoom = (u: Unit) => !!u.parentUnitId && ids.has(u.parentUnitId)
  const listed = units.flatMap((u) => (isRoom(u) ? [] : [u, ...units.filter((r) => r.parentUnitId === u.id)]))
  const nameOf = (id: string) => units.find((u) => u.id === id)?.name ?? ''
  return [
    { value: '', label: 'das ganze Gebäude (nach Fläche)' },
    ...(some ? [{ value: TAX_SCOPE_SOME, label: 'bestimmte Einheiten (nach Fläche)' }] : []),
    ...listed.map((u) => ({
      value: u.id,
      label: `${u.name}${isRoom(u) ? ` (Zimmer in ${nameOf(u.parentUnitId ?? '')})` : ''}${u.selfUsed && !u.participates ? ' (selbstgenutzt)' : ''}`,
    })),
  ]
}
export function toggleTaxUnit(form: ItemForm, unitId: string, checked: boolean): ItemForm {
  const current = form.participants ?? []
  const next = checked ? [...current.filter((id) => id !== unitId), unitId] : current.filter((id) => id !== unitId)
  return { ...form, key: 'area', directUnitId: '', participants: next }
}

// `selfPlant` (Heizung PR 10): eine Heizposition einer Anlage mit eigener Heizkostenabrechnung; dort gibt es nur
// den Schlüssel nach Heizkostenverordnung (Abweichung 18).
// `deviceKinds` (#801): „nach Anzahl der Geräte“ nur, wenn im Objekt Geräte eingetragen sind, oder bei einer Position, die
// den Schlüssel schon hat.
// #316 (Durchsicht M1): Bei „nur Gewerbe laut Vertrag“ nur die Schlüssel, die sich auf Gewerbe beschränken lassen
// (`GEWERBE_ONLY_KEYS`), dazu ein schon gespeicherter.
export function costKeyOptions(unitMeterTypes: MeterType[], stored: CostKey, selfPlant = false, deviceKinds: readonly EquipmentKind[] = [], category = ''): CostKey[] {
  if (selfPlant) return ['heatingSystem']
  return (Object.keys(KEY_LABELS) as CostKey[]).filter(
    (k) => (category !== GEWERBE_ONLY_CATEGORY || GEWERBE_ONLY_KEYS.includes(k) || k === stored) &&
      (k !== 'meter' || unitMeterTypes.length > 0 || stored === 'meter') &&
      (k !== 'devices' || deviceKinds.length > 0 || stored === 'devices') &&
      // Nach Heizkostenverordnung verteilt nur eine Anlage mit eigener Abrechnung; angeboten wird der
      // Schlüssel dort. Sonst nur bei einer Position, die ihn schon hat.
      (k !== 'heatingSystem' || stored === 'heatingSystem'),
  )
}

// Ziel einer Heizposition (Heizung PR 10). Bei eigener Abrechnung nach der Warmwasserbereitung
// (`targetOptions`, dieselbe Regel wie `targetProblem` im Server); bei freien Schlüsseln „Heizung und
// Warmwasser“ (leer, wie bisher) oder „nur Heizung“, dann gelten beim Mieterwechsel die Gradtage
// (Abweichung 16).
// #690 (Durchsicht): Schlüssel und Ziel einer Heizposition, wenn ihre Heizperiode (oder Anlage) wechselt. In einer
// Heizperiode der eigenen Heizkostenabrechnung steht der Schlüssel fest, und eine einzige passende Wahl füllt ein leeres
// Ziel (gespeichert wird, was zu sehen ist). **Was das Formular dabei selbst gesetzt hat, nimmt es zurück, sobald die
// Heizperiode wieder eine mit freien Schlüsseln ist**; sonst blieben „nach Heizkostenverordnung“ und etwa „nur Heizung“
// still stehen (Gradtage statt Tage beim Mieterwechsel). Was der Nutzer von Hand gewählt hat, bleibt: Ein Ziel geht nur
// zurück, wenn es noch das selbst gesetzte ist. `memo` hält der Aufrufer je geöffnetem Formular; `form` bleibt dasselbe
// Objekt, wenn sich nichts ändert.
export type SelfKeyMemo = {
  key?: { key: CostKey; participants: string[] | null }
  target?: { before: HeatingTarget | ''; set: HeatingTarget | '' }
}
export function settleSelfKey(form: ItemForm, selfPlant: boolean, targets: readonly (HeatingTarget | '')[], memo: SelfKeyMemo | null): { form: ItemForm; memo: SelfKeyMemo | null } {
  if (!selfPlant) {
    if (memo === null) return { form, memo: null }
    const key = memo.key && form.key === 'heatingSystem' ? memo.key : null
    const target = memo.target && form.heatingTarget === memo.target.set ? memo.target.before : form.heatingTarget
    const changed = key !== null || target !== form.heatingTarget
    return { form: changed ? { ...form, ...(key ? { key: key.key, participants: key.participants } : {}), heatingTarget: target } : form, memo: null }
  }
  const only = targets.length === 1 ? (targets[0] ?? '') : null
  const fill = form.heatingTarget === '' && only !== null && only !== ''
  const force = form.key !== 'heatingSystem'
  if (!force && !fill) return { form, memo }
  return {
    form: { ...form, ...(force ? { key: 'heatingSystem' as const, participants: null } : {}), heatingTarget: fill ? only : form.heatingTarget },
    memo: {
      ...memo,
      ...(force && !memo?.key ? { key: { key: form.key, participants: form.participants } } : {}),
      ...(fill ? { target: { before: form.heatingTarget, set: only } } : {}),
    },
  }
}

// #792: Was „Auf Heizung und Warmwasser umstellen“ am Schlüssel setzt, gilt dem umgestellten Formular. Der Knopf
// merkt es hier, nicht gleich im Speicher: Ein Effekt des vorigen Stands, der danach noch läuft (altes Formular, freie
// Schlüssel), leerte sonst den Speicher. Übernommen wird es erst im Lauf mit genau diesem Formular.
export type PendingSelfKey = { form: ItemForm; key: NonNullable<SelfKeyMemo['key']> }
export function takePendingSelfKey(form: ItemForm, memo: SelfKeyMemo | null, pending: PendingSelfKey | null): { memo: SelfKeyMemo | null; pending: PendingSelfKey | null } {
  if (pending === null || pending.form !== form) return { memo, pending }
  return { memo: { ...memo, key: pending.key }, pending: null }
}

export function heatingTargetOptions(selfPlant: boolean, hotWater: HotWater, part: HeatingPart | ''): { value: HeatingTarget | ''; label: string }[] {
  if (selfPlant) return targetOptions(hotWater, part)
  return [{ value: '', label: 'Heizung und Warmwasser' }, { value: 'heating', label: 'nur Heizung' }]
}

// Der Schlüssel, den das Formular einer Kostenposition für eine Kostenart vorschlägt (#142).
// Wasser/Abwasser nach Verbrauch (§ 556a Abs. 1 Satz 2 BGB), aber nur, wenn **jede beteiligte
// Wohnung** einen Kaltwasserzähler hat oder ausdrücklich keinen Wasseranschluss: Fehlt einer
// vermieteten Wohnung der Zähler, zahlte beim Verbrauchsschlüssel ein anderer Mieter oder der
// Vermieter ihren Anteil (siehe calc.ts, #116). Ein Hauptzähler deckt das nicht sicher ab; die
// einfachste sichere Regel ist deshalb, ihn nicht mitzuzählen. Der Vorschlag steht in beiden
// Auswahllisten: Gibt es einen Kaltwasserzähler an einer Wohnung, bietet sie `meter` und
// `kaltwasser` an.
// `period`: Mit Nutzungswechsel (#259) zählt jede Wohnung, die im Zeitraum an einem Tag vermietet ist; ohne die Angabe
// die Nutzung von Anfang an.
export function suggestedKey(category: string, units: Unit[], meters: Meter[], period?: Pick<BillingPeriod, 'from' | 'to'>): { key: CostKey, meterType: MeterType | '' } {
  if (category === 'Wasser/Abwasser') {
    const metered = new Set(meters.filter((m) => m.type === 'kaltwasser' && m.unitId).map((m) => m.unitId))
    const participating = units.filter((u) => (period ? rentedWithin(u, period.from, period.to) : u.participates))
    const covered = participating.every((u) => metered.has(u.id) || (u.noConnection ?? []).includes('kaltwasser'))
    if (participating.length > 0 && metered.size > 0 && covered) return { key: 'meter', meterType: 'kaltwasser' }
  }
  return { key: defaultKeyFor(category), meterType: '' }
}

// Wasser ohne Wohnungszähler (#447): Ohne Kaltwasserzähler an einer Wohnung lässt sich Wasser nicht nach Verbrauch
// verteilen, und vorbelegt ist die Personenzahl. Ein Prüfer ohne Vorwissen erfuhr nicht, warum, und legte die Zähler
// erst nach den Kosten an. Ein ruhiger Satz am Feld nennt die Reihenfolge; die Auswahl bleibt, wie sie ist.
// Kein Satz, sobald eine Wohnung einen Kaltwasserzähler hat oder die Position schon nach Verbrauch verteilt, und
// (Durchsicht) mit denselben Ausnahmen wie der Hinweis `key.water-not-by-meter` der Berechnung: nicht bei einer
// Eigentumswohnung (dort gilt ohne Vereinbarung der Maßstab der Gemeinschaft) und nicht bei weniger als zwei genutzten
// Einheiten (vermietet oder selbst genutzt), denn dann änderte der Schlüssel nichts.
// Der Satz passt zur Auswahl: „nach Verbrauch (Zähler)“ steht schon darin, sobald eine Wohnung einen Zähler anderer
// Sparte hat (`costKeyOptions`); dann nennt er den Zählertyp statt des Schlüssels.
const WATER_METER_QUESTION = 'Haben die Wohnungen Wasserzähler? Legen Sie sie zuerst unter „Zähler“ an;'
export function waterMeterHint(
  form: Pick<ItemForm, 'category' | 'key'>,
  meters: readonly Pick<Meter, 'type' | 'unitId'>[],
  units: readonly Unit[],
  propertyKind: PropertyKind | null | undefined,
): string | null {
  if (form.category !== 'Wasser/Abwasser' || form.key === 'meter' || propertyKind === 'etw') return null
  if (units.filter((u) => usageOf(u) !== 'ausgenommen').length < 2) return null
  if (meters.some((m) => m.type === 'kaltwasser' && m.unitId)) return null
  return costMeterTypes(meters).length > 0
    ? `${WATER_METER_QUESTION} dann lässt sich das Wasser nach Verbrauch mit dem Zählertyp „${METER_TYPE_LABELS.kaltwasser}“ verteilen.`
    : `${WATER_METER_QUESTION} dann steht hier „${KEY_LABELS.meter}“ zur Wahl.`
}

// Schornsteinfeger bei zentraler Heizung (#724): Wer die Rechnung des Schornsteinfegers erfasst, wählt die Kostenart,
// die auf der Rechnung steht, und verteilt sie damit nach Wohnfläche. Betrifft sie die zentrale Heizung, zählt § 7 Abs. 2
// HeizkostenV „die Kosten der Messungen nach dem Bundes-Immissionsschutzgesetz“ und die „der Reinigung der Anlage“ zu
// den Kosten des Betriebs der zentralen Heizungsanlage einschließlich der Abgasanlage (am amtlichen Text gelesen am
// 27.11.2026); § 2 Nr. 12 BetrKV nennt Kehrgebühren nur, soweit sie nicht schon dort berücksichtigt sind. Ob die
// Rechnung die Heizung betrifft, weiß nur der Vermieter: Das Formular fragt und stellt auf Wunsch um, von selbst nie.
// Gefragt wird neben einer laufenden zentralen Anlage des Hauses mit eigener Heizkostenabrechnung; beim Messdienst und
// bei freien Schlüsseln ergäbe das Umstellen keine Position nach Heizkostenverordnung (dort fragt nur die Berechnung,
// `heating.chimney-sweep-central`). Was die Rechnung des Schornsteinfegers auf der Rechnung „Abgasmessung“ oder
// „Emissionsmessung“ nennt, sagt der Text nicht: Das Gesetz nennt nur die Messungen nach dem
// Bundes-Immissionsschutzgesetz.
// Durchsicht M2: Die eigene Heizkostenabrechnung muss im Zeitraum der Position gelten (`selfActive`, dieselbe Stelle wie
// beim Server in `guardHeatingSystem` und im Schnappschuss), sonst lehnte der Server den Schlüssel ab. `keyOf` nennt den
// Schlüssel, den die umgestellte Position bei der Anlage bekäme: bei eigener Heizperiode deren Vorgabe, sonst der Zeitraum.
const CHIMNEY_SWEEP_CATEGORY = 'Schornsteinfeger'
type ChimneyPlant = { id: string; supply?: 'central' | 'perUnit'; method: 'service' | 'self' | 'manual'; source?: 'building' | 'homeowners'; endsOn?: string | null; selfSpans?: readonly SelfSpanRange[] }
export function chimneySweepPlants<P extends ChimneyPlant>(plants: readonly P[], period: Pick<BillingPeriod, 'from' | 'key'>, keyOf: (p: P) => string = () => period.key): P[] {
  return plants.filter((p) => (p.supply ?? 'central') === 'central' && (p.source ?? 'building') === 'building' && selfActive(p, keyOf(p)) && !(p.endsOn && p.endsOn < period.from))
}
export const CHIMNEY_SWEEP_QUESTION = {
  title: 'Gehört die Rechnung zur zentralen Heizung?',
  text: 'Die Kosten der Messungen nach dem Bundes-Immissionsschutzgesetz und der Reinigung der zentralen Heizungsanlage einschließlich der Abgasanlage zählen zu den Kosten ihres Betriebs (§ 7 Abs. 2 HeizkostenV). ' +
    `Mietfuchs verteilt sie dann mit den Heizkosten nach der Heizkostenverordnung statt nach dem Schlüssel dieser Kostenart. Für Kaminöfen, Gasthermen einzelner Wohnungen und andere Feuerstätten bleibt es bei „${CHIMNEY_SWEEP_CATEGORY}“.`,
  button: `Auf „${HEATING_CATEGORY}“ umstellen`,
} as const
// Beim Schlüssel „direkt“ fragt das Formular nicht (Durchsicht S5): Eine Rechnung für eine Wohnung betrifft deren
// Feuerstätte; die Berechnung schweigt dort ebenso.
export function chimneySweepQuestion<P extends ChimneyPlant>(form: Pick<ItemForm, 'category' | 'key'>, plants: readonly P[], period: Pick<BillingPeriod, 'from' | 'key'>, keyOf?: (p: P) => string): typeof CHIMNEY_SWEEP_QUESTION | null {
  return form.category === CHIMNEY_SWEEP_CATEGORY && form.key !== 'direct' && chimneySweepPlants(plants, period, keyOf).length > 0 ? CHIMNEY_SWEEP_QUESTION : null
}
// Der Knopf der Frage: die Position als Heizkosten nach Heizkostenverordnung mit dem Teil „Betrieb“. Beschreibung,
// Betrag, Beleg und Leistungszeitraum bleiben; die Zuordnung der alten Kostenart (Teilnehmer, direkte Wohnung, „nicht
// vereinbart“, Zählertyp) geht nicht mit, denn der Server lehnt sie bei Heizkosten ab. Das Ziel bleibt leer: Gibt es
// nur eines, füllt das Formular es wie bei jeder Heizposition, sonst wählt der Vermieter (Pflichtfeld).
// Durchsicht S2: Der Knopf leert „nicht vereinbart“ (der Server lehnt die Liste bei Heizkosten ab). Die Zeile im Formular
// sagt es, mit den Namen der Mietverhältnisse; ohne solche nichts.
export function notAgreedDroppedText(ids: readonly string[], tenancies: readonly Pick<Tenancy, 'id' | 'tenantName'>[]): string | null {
  if (ids.length === 0) return null
  const one = ids.length === 1
  const names = andList(ids.map((id) => tenancies.find((t) => t.id === id)?.tenantName ?? '?'))
  return `Für ${names} war „${CHIMNEY_SWEEP_CATEGORY}“ als nicht im Mietvertrag vereinbart erfasst. ` +
    `Nach dem Umstellen wird der Anteil ${one ? 'dieses Mietverhältnisses' : 'dieser Mietverhältnisse'} mit den Heizkosten nach der Heizkostenverordnung verteilt; bei „${HEATING_CATEGORY}“ gibt es die Angabe „nicht vereinbart“ nicht.`
}
export function toCentralHeating(form: ItemForm): ItemForm {
  return { ...form, category: HEATING_CATEGORY, key: 'heatingSystem', heatingPart: 'operating', heatingTarget: '', directUnitId: '', meterType: '', participants: null, notAgreed: [], named: [], pendingWhy: [], proposed: null }
}

// Kostenart wechseln. Eine neue Position bekommt den Vorschlag der Kostenart; eine bestehende
// behält ihren Schlüssel, denn er ist eine Wahl des Nutzers. Ausnahme (Durchsicht zu #142): Wird
// eine nicht umlagefähige Position umlagefähig, ist ihr gespeicherter Schlüssel nur die neutrale
// Vorgabe und keine Wahl; dann gilt der Vorschlag wie bei einer neuen.
// Mit `ctx` (#141) gilt für eine neue Position der Schlüssel derselben Kostenart im Vorjahr.
export function withCategory(form: ItemForm, category: string, units: Unit[], meters: Meter[], ctx?: KeyContext): ItemForm {
  // #830: „vom Mieter als Hauswart erledigt“ gilt der Arbeit dieser Kostenart; bei jedem Wechsel neu zu entscheiden,
  // auch zwischen zwei Tätigkeiten (Gartenpflege zu Gebäudereinigung).
  if (category !== form.category && form.doneByCaretaker) form = { ...form, doneByCaretaker: false }
  const suggest = !form.id || (isNotAllocable(form.category) && !isNotAllocable(category))
  // Wer zu „Nicht umlagefähig“ wechselt, nimmt keine Zuordnung der vorigen Kostenart mit: Dort
  // hieße sie „betrifft (für die Steuer)“, und ein alter Teilnehmer oder eine alte Direktzuordnung
  // würde still zu einer Steuerangabe (#163, Durchsicht).
  if (showsTaxUnitField(category) && !showsTaxUnitField(form.category)) {
    return { ...form, category, key: 'area', directUnitId: '', participants: null, proposed: null }
  }
  return suggest ? proposal({ ...form, category }, category, units, meters, ctx) : { ...form, category }
}

// Summe der vereinbarten Anteile in Prozent (unlesbare Eingaben zählen als 0)
export function customSharesSum(form: ItemForm, units: Unit[]): number {
  return basisUnitsOf(units).reduce((a, u) => {
    const hundredths = parseEuro(form.customShares[u.id]?.trim() || '0') ?? 0
    return a + Math.max(0, hundredths) / 100
  }, 0)
}

// Hinweistext unter den Prozentfeldern: macht den Vermieter-Rest schon bei der Eingabe sichtbar
export function customSharesSumText(form: ItemForm, units: Unit[]): string {
  const sum = customSharesSum(form, units)
  if (sum > 100.0001) return `${fmtPct(sum)} % - mehr als 100 % sind nicht möglich`
  const rest = 100 - sum
  return rest > 0.0001
    ? `${fmtPct(sum)} % - die restlichen ${fmtPct(rest)} % trägt der Vermieter`
    : `${fmtPct(sum)} %`
}

// Die Art der Arbeitskosten (#698) gehört nur an eine Position mit Lohnanteil; ohne zeigt das Formular kein Feld.
export const showsLaborKind = (form: Pick<ItemForm, 'labor35a'>): boolean => (parseEuro(form.labor35a) ?? 0) > 0
// Die Art, die das Auswahlfeld zeigt und das Speichern schreibt: die eigene Wahl, sonst der Vorschlag.
export function laborKindOf(form: Pick<ItemForm, 'labor35a' | 'labor35aKind' | 'category' | 'description'>): Labor35aKind | '' {
  if (!showsLaborKind(form)) return ''
  return form.labor35aKind ?? suggestLabor35aKind(form.category, form.description) ?? ''
}

// Liest die Eingaben des Formulars in Cent und Prozent; was sich nicht lesen lässt, wird `null`,
// und die Prüfung in shared/costItem.ts sagt es in Worten.
function draftOf(form: ItemForm, units: Unit[], tenancies: Tenancy[] | undefined, period: BillingPeriod): CostItemDraft {
  const parsed = (m: Record<string, string>): Record<string, number | null> =>
    Object.fromEntries(Object.entries(m).filter(([, raw]) => raw.trim()).map(([id, raw]) => [id, parseEuro(raw)]))
  const shares: Record<string, number | null> = {}
  for (const u of basisUnitsOf(units)) {
    const raw = form.customShares[u.id]?.trim()
    if (!raw) continue
    // Prozent in deutscher oder technischer Schreibweise; parseEuro liefert Hundertstel
    const hundredths = parseEuro(raw)
    shares[u.id] = hundredths === null ? null : hundredths / 100
  }
  return {
    category: form.category,
    description: form.description,
    vendor: form.vendor,
    invoiceFile: form.invoiceFile ?? null, // null löscht eine bestehende Zuordnung
    amountCents: parseEuro(form.amount),
    labor35aCents: form.labor35a.trim() ? parseEuro(form.labor35a) : 0,
    // Ohne Lohnanteil fällt eine gespeicherte Art mit weg, sonst bliebe sie unsichtbar stehen; unberührt bleibt sie ungenannt.
    labor35aKind: showsLaborKind(form) ? laborKindOf(form) || null : form.labor35aKind === null ? undefined : null,
    key: form.key,
    directUnitId: form.directUnitId || null,
    meterType: form.meterType || null,
    customShares: shares,
    participants: form.participants,
    external: { measure: form.externalMeasure, total: parseAmountNumber(form.externalTotal), totalCents: parseEuro(form.externalTotalAmount) },
    tenancyAmounts: parsed(visibleTenancyAmounts(form, units, tenancies, period)),
    // Durchsicht Geld K-a: Steuer je Mieter nur zu einem Einzelbetrag, der im Rumpf steht; eine stehengebliebene Angabe
    // eines nicht mehr gezeigten Mieters geht nicht mit.
    tenancyAmountsVat: (() => {
      const shown = visibleTenancyAmounts(form, units, tenancies, period)
      return parsed(Object.fromEntries(Object.entries(form.tenancyAmountsVat).filter(([id]) => (shown[id] ?? '').trim() !== '')))
    })(),
    selfAmounts: parsed(visibleSelfAmounts(form, units)),
    serviceFrom: form.serviceFrom || null,
    serviceTo: form.serviceTo || null,
    // Ein Abzug beim Betriebsstrom hat kein eigenes Jahr der Zahlung (#267), er steht im Jahr seiner Stromrechnung.
    taxYear: form.taxYear === '' || form.operatingPower === 'deduction' ? null : Number(form.taxYear),
    // Das Zahlungsdatum nur, wo das Formular das Feld zeigt (`showsPaidOn`); sonst leert `null` ein altes.
    paidOn: form.paidOn !== '' && showsPaidOn(form) ? form.paidOn : null,
    heatingPart: form.heatingPart === '' ? null : form.heatingPart,
    heatingTarget: form.heatingTarget === '' ? null : form.heatingTarget,
    deviceKind: form.deviceKind || null,
  }
}

// Validiert das Formular und baut den API-Rumpf, mit derselben Prüfung wie der Server
// (shared/costItem.ts).
// `plantEnergy`: die Energie der Anlage der Heizposition, für die Kennzeichnung des Stroms zur Wärmeerzeugung (R-W2).
// Der Rumpf des Formulars: der gemeinsame aus shared/costItem.ts und dazu die Verteilung nach § 82b EStDV (#262 PR 3), die
// Belegbuchung und KI-Auswertung nie vorbelegen.
// Dazu Bezugszähler und Rest (#98): die Angabe, wo das Formular sie zeigt (`showsMeterRest`), sonst `null`, das eine
// gespeicherte entfernt.
// Dazu der Vorwegabzug für Gewerbe (#1015): die Angabe, wo das Formular sie zeigt, sonst `null`, das eine gespeicherte
// entfernt.
export type FormBody = CostItemBody & Partial<Pick<CostItem, 'inputVatCents' | 'inputVatByRate' | 'invoiceDate'>> & { spreadYears: SpreadYears | null; meterRest: MeterRest | null; roomSplit: RoomSplit | null; includesWater: boolean; doneByCaretaker: boolean; smallRepair: SmallRepairAssignment | null; note: string | null; commercialShare: CommercialShare | null }
// `commercialSource`: am Teil einer geteilten Rechnung die übrigen Teile, für die Grenze des Vorwegabzugs (`commercialShareProblems`).
export function buildCostItemBody(form: ItemForm, units: Unit[], period: number | BillingPeriod, tenancies?: Tenancy[], plantEnergy?: HeatingEnergy, commercialSource: CommercialSource | null = null): { error: string } | { body: FormBody } | { error: string, problems: Problem<'participants' | 'meterRest' | 'inputVat' | 'smallRepair' | 'commercialShare'>[] } {
  // Eine Jahreszahl ist das Kalenderjahr (Tests, Kalenderobjekt); sonst der gewählte Zeitraum (#208).
  const p = typeof period === 'number' ? calendarYearPeriod(period) : period
  // Eine abgewählte Wohnung ohne Antwort (#258): „Speichern“ meldet es am Feld, wie jede Pflichtangabe.
  const open = !allowsContractAnswer(form.category) ? [] : openWhy(form).flatMap((id) => units.filter((u) => u.id === id))
  if (open.length > 0) {
    const problems = open.map((u): Problem<'participants'> => ({ field: 'participants', short: 'Bitte wählen Sie, warum', text: `Teilnehmer: Bitte wählen Sie bei ${u.name}, warum sie diese Kosten nicht trägt.` }))
    return { error: problems.map((x) => x.text).join(' '), problems }
  }
  const rest = meterRestProblems(form, units)
  if (rest.length > 0) return { error: rest.map((x) => x.text).join(' '), problems: rest }
  const commercialShown = showsCommercialShare(form, units)
  const commercial = commercialShown ? commercialShareProblems(form, commercialSource) : []
  if (commercial.length > 0) return { error: commercial.map((x) => x.text).join(' '), problems: commercial }
  const result = costItemBody(draftOf(form, units, tenancies, p), units, p.key)
  const vat = 'body' in result ? inputVatBody(form, result.body.amountCents) : {}
  if ('problem' in vat) return { error: vat.problem, problems: [{ field: 'inputVat', short: 'Bitte prüfen', text: vat.problem }] }
  const small = smallRepairAssignBody(form.category, form.smallRepair)
  if ('problem' in small) return { error: small.problem, problems: [{ field: 'smallRepair', short: 'Bitte prüfen', text: small.problem }] }
  return 'body' in result
    ? { body: { ...vat, ...withSpread(withKeyAgreement(withContractAgreement(withOperatingPower(result.body, form, plantEnergy), form, units, tenancies, p), form, units, tenancies, p), form), meterRest: showsMeterRest(form) ? form.meterRest : null, roomSplit: form.key === 'meter' && form.roomSplit === 'persons' ? 'persons' : null, includesWater: showsIncludesWater(form) && form.includesWater, doneByCaretaker: isCaretakerTask(form.category) && form.doneByCaretaker, smallRepair: small.assignment, note: noteBody(form), commercialShare: commercialShown ? commercialBody(form, result.body.amountCents) : null } }
    : result
}

// Der Vorwegabzug (#1015) im Rumpf, mit dem Vorzeichen der Rechnung; ohne Angabe `null`. Geprüft ist er schon.
function commercialBody(form: ItemForm, amountCents: number): CommercialShare | null {
  const read = readCommercialShare(form)
  return read === null || 'unreadable' in read ? null : signed(read, amountCents)
}

// Die Notiz (#703): getrimmt, leer als `null`, das eine gespeicherte entfernt (der Server prüft die Länge, `readCostNote`).
const noteBody = (form: Pick<ItemForm, 'note'>): string | null => form.note.trim() || null
export { COST_NOTE_MAX }
// Durchsicht #703, S2: Das Feld kürzt nichts still (kein `maxLength`). Ab 200 Zeichen vor der Grenze zählt es mit, darüber
// steht ein Satz am Feld, und Speichern meldet es dort. Gezählt wird, was gesendet wird (getrimmt, wie `readCostNote`).
const COST_NOTE_NEAR = COST_NOTE_MAX - 200
const count = (n: number): string => n.toLocaleString('de-DE')
export function costNoteCount(note: string): string | null {
  const n = note.trim().length
  return n < COST_NOTE_NEAR ? null : `${count(n)} von ${count(COST_NOTE_MAX)} Zeichen`
}
// `stored`: die gespeicherte Notiz. Eine zusammengefasste darf über der Grenze liegen (der Server kürzt nie); unverändert
// mitgeschickt sperrt sie das Speichern nicht, wie `mergeCostItem` auf dem Server (Durchsicht #703, S1).
export function costNoteProblems(note: string, stored: string | undefined): Problem<'note'>[] {
  const text = note.trim()
  if (text.length <= COST_NOTE_MAX || text === stored) return []
  return [{ field: 'note', short: `Zu lang: ${count(text.length)} von ${count(COST_NOTE_MAX)} Zeichen`, text: `Notiz: Sie ist mit ${count(text.length)} Zeichen zu lang (höchstens ${count(COST_NOTE_MAX)}). Bitte kürzen Sie sie.` }]
}
export const COST_NOTE_HINT = 'Nur für Sie, etwa wie die Rechnung aufgeteilt ist oder wie sie nächstes Jahr zu buchen ist. Sie erscheint nicht in der Abrechnung und kommt mit, wenn Sie die Positionen aus dem Vorjahr übernehmen.'

// ---------- Enthaltene Umsatzsteuer (#316, S1-4.3) ----------
// Ohne Angabe und ohne Gespeichertes kein Schlüssel: Eine Position ohne Umsatzsteuer wird gespeichert wie bisher.
function inputVatBody(form: ItemForm, amountCents: number): Partial<Pick<CostItem, 'inputVatCents' | 'inputVatByRate' | 'invoiceDate'>> | { problem: string } {
  const f = form.inputVat
  const empty = f === undefined || (f.choice === '' && f.invoiceDate === '')
  if (empty && form.inputVatHad !== true) return {}
  const vat = f === undefined ? { inputVatCents: null, inputVatByRate: null } : inputVatOf(f, amountCents)
  if ('problem' in vat) return vat
  return { ...vat, invoiceDate: f !== undefined && f.invoiceDate !== '' ? f.invoiceDate : null }
}

// ---------- Vom Mieter als Hauswart erledigt (#830, Durchsicht M2) ----------

// Die Mietverhältnisse des Objekts, die die Arbeit dieser Kostenart im Zeitraum selbst erledigen (mindestens einen Tag).
// Nur dann steht der Haken an der Position; ist er schon gesetzt, bleibt er sichtbar, damit er sich abwählen lässt.
export function caretakerTenancies(form: Pick<ItemForm, 'category'>, units: readonly Pick<Unit, 'id' | 'name'>[], tenancies: readonly Tenancy[] | undefined, period: Pick<BillingPeriod, 'from' | 'to'>): { tenancyId: string, label: string }[] {
  if (!tenancies || !isCaretakerTask(form.category)) return []
  return tenancies.flatMap((t) => {
    const unit = units.find((u) => u.id === t.unitId)
    if (!unit) return []
    // Die Liste kommt wie gespeichert (#1374): Ein krummer Tag oder Monat aus einem alten Bestand ergibt keinen Haken; die
    // Zeitlogik würfe sonst (`readableOr`), und das Formular bliebe leer. Die Form reicht hier nicht: „2025-1-5“ sortiert
    // als Text hinter den Zeitraum, deshalb vorweg die Prüfung der Tage.
    if (!isCalendarDay(t.start) || (t.end !== null && !isCalendarDay(t.end))) return []
    const from = t.start > period.from ? t.start : period.from
    const to = t.end === null || t.end > period.to ? period.to : t.end
    return from <= to && readableOr(() => caretakerDays(t.caretakerTasks, form.category, from, to), 0) > 0 ? [{ tenancyId: t.id, label: `${t.tenantName} (${unit.name})` }] : []
  })
}
export const DONE_BY_CARETAKER_LABEL = 'Vom Mieter als Hauswart erledigt'
export const showsDoneByCaretaker = (form: Pick<ItemForm, 'category' | 'doneByCaretaker'>, found: readonly unknown[]): boolean =>
  isCaretakerTask(form.category) && (found.length > 0 || form.doneByCaretaker)
// Der Satz unter dem Haken: wer die Position nicht trägt, und dass nur die eigene Arbeit des Mieters gemeint ist.
export function doneByCaretakerHint(form: Pick<ItemForm, 'doneByCaretaker'>, found: readonly { label: string }[]): string {
  if (found.length === 0) return 'Kein Mieter des Objekts erledigt diese Arbeit im Zeitraum selbst; der Haken wirkt nicht.'
  const names = found.map((f) => f.label).join(', ')
  return form.doneByCaretaker
    ? `${names} ${found.length === 1 ? 'trägt' : 'tragen'} diese Position für die Zeit der Hauswarttätigkeit nicht; diesen Anteil tragen Sie, nicht die übrigen Mieter.`
    : `Setzen Sie den Haken nur, wenn die Rechnung die Arbeit betrifft, die ${names} selbst erledigt. Gebühren der Gemeinde, Material oder eine Firma für andere Arbeiten trägt der Mieter wie jeder andere.`
}

// ---------- Verteilung nach § 82b EStDV (#262 PR 3, Entwurf E-9) ----------

export { spreadOptions }

// Das Feld nur, wo der Server die Wahl annimmt (`allowsSpread`, shared/spread.ts). Ohne lesbaren Betrag bleibt es stehen,
// damit es beim Tippen nicht verschwindet; ein Betrag bis 0 € (Gutschrift) blendet es aus.
export const showsSpread = (form: Pick<ItemForm, 'category' | 'amount' | 'operatingPower'>): boolean => {
  const cents = parseEuro(form.amount)
  return allowsSpread({ category: form.category, amountCents: cents ?? 1, operatingPower: form.operatingPower === '' ? null : form.operatingPower })
}

// Die Wahl im Rumpf: als Zahl, wo das Feld steht; sonst `null`, das eine gespeicherte Wahl leert. So läuft ein Wechsel der
// Kostenart nicht in die Ablehnung des Servers (400), sondern in seine Rückfrage, die sagt, welche Anteile entfallen.
function withSpread<B extends object>(body: B, form: ItemForm): B & { spreadYears: SpreadYears | null } {
  const n = Number(form.spreadYears)
  return { ...body, spreadYears: showsSpread(form) && isSpreadYears(n) ? n : null }
}

// Beim Wechsel der Kostenart: Lässt die neue sich nicht verteilen, wird die Wahl geleert (`droppedSpreadText` sagt es).
export const keepSpread = (after: ItemForm): ItemForm => (showsSpread(after) || after.spreadYears === '' ? after : { ...after, spreadYears: '' })

// Der Satz am Feld, wenn eine gespeicherte Verteilung mit dem Formular entfällt.
export function droppedSpreadText(stored: Pick<CostItem, 'spreadYears'> | undefined, form: ItemForm): string | null {
  if (!stored?.spreadYears || showsSpread(form)) return null
  const why = (parseEuro(form.amount) ?? 1) <= 0
    ? 'Eine Gutschrift wird nicht verteilt, sie mindert die Werbungskosten im Jahr, in dem sie eingeht.'
    : `Die Kostenart „${form.category}“ lässt sich für die Steuer nicht verteilen.`
  return `Die Verteilung auf ${stored.spreadYears} Jahre entfällt: ${why} Vor dem Speichern fragt Mietfuchs nach.`
}

// Unter dem Feld: in welchen Jahren und mit welchen Raten abgezogen wird. Das Jahr wie in `spreadQuestions`
// (Zahlungsdatum, dann Jahr der Zahlung, sonst Beginn des Zeitraums); die Raten vom ganzen Betrag, denn den privaten Teil
// kennt erst die Steuerübersicht.
// `ends`: das Ende am Objekt (§ 82b Abs. 2, Durchsicht S3), mit den Raten bis dahin und dem Rest im Jahr des Endes;
// im Jahr der Zahlung heißt es nicht verteilt, davor wirkt es nicht (S2), wie `deductionPlan`.
export function spreadPreview(form: ItemForm, period: Pick<BillingPeriod, 'from'>, ends: SpreadEnds = null): string | null {
  const n = Number(form.spreadYears)
  const cents = parseEuro(form.amount)
  if (!showsSpread(form) || !isSpreadYears(n) || cents === null || cents <= 0) return null
  const from = isPaidOnDate(form.paidOn) && showsPaidOn(form) ? paidOnYear(form.paidOn) : form.taxYear !== '' ? Number(form.taxYear) : Number(period.from.slice(0, 4))
  const last = from + n - 1
  const restYear = spreadEndFor(ends, from)
  if (paidAfterGone(ends, from)) return `Nicht verteilt: Erst nach dem Verkauf oder der Übertragung des Objekts bezahlt; Abzug ganz ${from}.`
  if (restYear === from) return `Nicht verteilt: Die Verteilung endet am Objekt ${from}, im Jahr der Zahlung; Abzug ganz ${from}.`
  const all = spreadRates(cents, n)
  const early = restYear !== null && restYear < last
  const kept = early ? all.slice(0, restYear - from) : all
  const rates = early ? [...kept, cents - kept.reduce((a, r) => a + r, 0)] : all
  const amounts = rates.every((r) => r === rates[0]) ? `je ${fmtEuro(rates[0] ?? 0)}` : andList(rates.map(fmtEuro))
  return `Abzug ${from} bis ${early ? `${restYear} (Rest ${restYear})` : last}: ${amounts}, vom ganzen Betrag gerechnet; ein privater Teil geht vorher ab, die Steuerübersicht nennt die Raten.`
}

// Die Rückfrage beim Speichern, dieselbe wie am Server (409 `question: 'spread'`); `otherParts` sind die Zeiträume der
// übrigen Teile derselben Rechnung, an die der Server die Wahl mitschreibt.
type SpreadSaved = NonNullable<Parameters<typeof spreadQuestions>[0]>
export const spreadChange = (before: SpreadSaved | null, body: SpreadSaved, otherParts: readonly string[] = [], ends: SpreadEnds = null): string[] =>
  spreadQuestions(before, body, otherParts, ends)

// Beim Löschen einer verteilten Position: welche Anteile entfallen (leer ohne Verteilung).
export const spreadDeleteText = (item: SpreadSaved, ends: SpreadEnds = null): string => spreadQuestions(item, null, [], ends).join(' ')

// Die Kennungen der Mietverträge (#258): nur die Mietverhältnisse, die im Zeitraum bestehen und an der Position
// teilnehmen, und nur bei Kostenarten, die es zulassen; sonst `null`, das eine alte Angabe leert (die Route lässt
// ein fehlendes Feld stehen). Leer wird ebenfalls `null`. Ohne Mietverhältnisse (nicht übergeben oder noch nicht
// geladen) fehlen beide Felder: Gefiltert gegen nichts, würde jede Kennung verworfen und die gespeicherten Listen
// gelöscht.
function withContractAgreement<B extends object>(body: B, form: ItemForm, units: Unit[], tenancies: Tenancy[] | undefined, period: BillingPeriod): B & { notAgreedTenancyIds?: string[] | null, namedTenancyIds?: string[] | null } {
  if (!tenancies) return body
  const valid = new Set(allowsContractAnswer(form.category) ? contractTenancies(form, units, tenancies, period).map((t) => t.tenancyId) : [])
  const only = (ids: string[]) => { const kept = ids.filter((id) => valid.has(id)); return kept.length > 0 ? kept : null }
  return { ...body, notAgreedTenancyIds: only(form.notAgreed), namedTenancyIds: only(form.named) }
}

// Schlüssel nach Geräten (#801): die Mietverhältnisse, deren Vertrag die Verteilung vorsieht, nur bei diesem Schlüssel
// und nur solche der Position (wie `withContractAgreement`). Ohne geladene Mietverhältnisse fehlt das Feld, der Server
// lässt die gespeicherte Liste dann stehen.
function withKeyAgreement<B extends object>(body: B, form: ItemForm, units: Unit[], tenancies: Tenancy[] | undefined, period: BillingPeriod): B & { keyAgreedTenancyIds?: string[] } {
  if (!tenancies || form.key !== 'devices') return body
  const valid = new Set(contractTenancies(form, units, tenancies, period).map((t) => t.tenancyId))
  return { ...body, keyAgreedTenancyIds: form.keyAgreed.filter((id) => valid.has(id)) }
}

// ---------- Betriebsstrom der Heizung (Heizung PR 15, #212) ----------

// Die Frage, ob dieser Strom auch im Allgemeinstrom steckt. Nur bei Heizkosten mit Teil „Betrieb“ oder
// ohne Teil, wie die Bedingung der Datenbank; ohne Teil nur, wo die Position Betriebsstrom sein kann (#721).
export const OPERATING_POWER_OPTIONS: { value: '' | 'included'; label: string }[] = [
  { value: '', label: 'Nein (eigener Stromvertrag oder kein Betriebsstrom)' },
  // Wortgleich im Hinweis „Abzug des Betriebsstroms fehlt“ (#266).
  { value: 'included', label: OPERATING_POWER_INCLUDED_YES },
]
// R-W2 (Durchsicht von #252): bei einer Wärmepumpe oder Stromheizung auch an der Strom-Position (Teil
// „Brennstoff/Energie“), denn auch dieser Strom läuft oft über den Zähler des Hauses.
// #721: Ohne Teil stand die Frage an jeder Heizposition, auch bei Heizöl, Gasrechnung und Wartung. Ohne Teil erscheint sie
// jetzt nur, wo die Position Betriebsstrom sein kann: Die Beschreibung nennt Strom oder die Umwälzpumpe
// (`namesOperatingPower`), oder die Antwort ist schon gespeichert; sonst ginge sie beim nächsten Speichern verloren
// (`withOperatingPower` schickt die Kennzeichnung nur, wo die Frage steht). Mit dem Teil „Betrieb“ bleibt sie immer:
// Dorthin führen die Hinweise der Abrechnung („mit dem Teil „Betrieb“ … wählen Sie dort bei …“, server/src/operatingPower.ts).
// Durchsicht von #721 (M3): auch „Pumpe“ und „Brenner“ („Brenner und Pumpe“), und an einer Anlage, deren Wärme aus Strom
// entsteht (`POWER_GENERATED`), jede Position ohne Teil; dort ist der Strom die Energie selbst (R-W2), auch bei „Wärmepumpe
// 2025“ oder ohne Beschreibung. Heizöl, Gasrechnung und Wartung ohne Teil fragen weiter nicht; eine Beschreibung, die
// Wartung, Schornsteinfeger oder Messdienst nennt (`heatingKindOf`), ist kein Betriebsstrom, auch „Wartung Wärmepumpe“ nicht.
// Nachprüfung von #721 (M-C): Das gilt auch an der Wärmepumpe (dort fragte jede Position, und ein „Ja“ an der Wartung
// unterdrückt den Hinweis „Abzug des Betriebsstroms fehlt“), und eine Tätigkeit an Pumpe, Brenner oder Elektrik
// („Reparatur Brenner“, „Heizungspumpe getauscht“, „Elektriker Heizung“) ist Wartung (`heatingKindOf`), keine Frage.
const NOT_POWER: readonly (HeatingKind | null)[] = ['maintenance', 'chimney', 'metering']
const mayBePower = (description: string | undefined): boolean => !NOT_POWER.includes(heatingKindOf(description))
const namesOperatingPower = (description: string | undefined): boolean =>
  /strom|elektr|pumpe|brenner/i.test((description ?? '').normalize('NFC')) && mayBePower(description)
export const showsOperatingPower = (form: Pick<ItemForm, 'category' | 'heatingPart'> & Partial<Pick<ItemForm, 'description' | 'operatingPower'>>, plantEnergy?: HeatingEnergy): boolean =>
  form.category === HEATING_CATEGORY && (form.heatingPart === 'operating' ||
    (form.heatingPart === '' && (form.operatingPower === 'included' || namesOperatingPower(form.description) ||
      (plantEnergy !== undefined && POWER_GENERATED.includes(plantEnergy) && mayBePower(form.description)))) ||
    (form.heatingPart === 'fuel' && plantEnergy !== undefined && POWER_GENERATED.includes(plantEnergy)))

// Ein Abzug am Allgemeinstrom (P-W2): negativer Betrag bei „Beleuchtung/Allgemeinstrom“. Dann fragt das
// Formular, zu welchem Betriebsstrom er gehört, damit auch ein von Hand erfasster Abzug zählt.
export const showsDeductionLink = (form: Pick<ItemForm, 'category' | 'amount'>): boolean =>
  form.category === GENERAL_POWER_CATEGORY && (parseEuro(form.amount) ?? 0) < 0

// Der Zeitraum einer Betriebsstrom-Position in der Auswahl. Ohne die Regeln des Objekts und der Anlage
// gibt es keine Beschriftung wie auf der Seite; ein Kalenderjahr heißt deshalb nach seinem Jahr, jeder
// andere Zeitraum nach seinem Beginn („ab Mai 2025“).
const periodText = (key: string): string => (key.slice(5, 7) === '01' ? key.slice(0, 4) : `ab ${changeLabel(key)}`)
// #268, #270: Der Abzug ohne Verweis heißt nach dem, was er ist. Heizt im Zeitraum eine Anlage mit Messdienst
// (`serviceReceivesOperatingPower`), wählt der Vermieter zwischen „dem Messdienst gemeldet“ (`service`) und „trage ihn
// selbst“ (`kept`), gespeichert als `operatingPowerReported`; ohne Messdienst gibt es nur „trage ihn selbst“. Welche
// Antwort gilt, entscheidet `deductionReported` (shared/operatingPower.ts), für Formular und Steuerübersicht dieselbe.
// Durchsicht S1: Ein Abzug ohne Angabe (`unanswered`) zeigt bei Messdienst einen eigenen Eintrag, sonst stünde „gemeldet“
// schon da, und es zu wählen sendete kein `change`; der Hinweis der Steuerseite ließe sich so nicht beantworten.
export const DEDUCTION_UNANSWERED = 'Ohne Angabe (gilt als dem Messdienst gemeldet)'
export function deductionChoices(items: readonly CostItem[], { service, unanswered = false }: { service: boolean; unanswered?: boolean }): { value: string; label: string }[] {
  return [
    { value: '', label: 'Nein, kein Abzug des Betriebsstroms' },
    ...(service && unanswered ? [{ value: 'unanswered', label: DEDUCTION_UNANSWERED }] : []),
    ...(service ? [{ value: 'service', label: OPERATING_POWER_REPORTED }] : []),
    { value: 'kept', label: OPERATING_POWER_KEPT },
    ...items.filter((c) => c.operatingPower === 'included')
      .map((c) => ({ value: c.id, label: `Ja, zu „${c.description}“ (${periodText(c.period)}, ${fmtEuro(c.amountCents)})` })),
  ]
}
export const deductionChoiceOf = (form: Pick<ItemForm, 'operatingPower' | 'operatingPowerItemId' | 'operatingPowerReported'>, { service }: { service: boolean }): string => {
  if (form.operatingPower !== 'deduction') return ''
  if (form.operatingPowerItemId) return form.operatingPowerItemId
  if (service && form.operatingPowerReported == null) return 'unanswered'
  return deductionReported(form, service) ? 'service' : 'kept'
}
export function withDeductionChoice(form: ItemForm, value: string): ItemForm {
  if (value === '') return { ...form, operatingPower: '', operatingPowerItemId: '', operatingPowerGeneralId: '', operatingPowerBasis: '', operatingPowerReported: null }
  if (value === 'unanswered') return { ...form, operatingPower: 'deduction', operatingPowerItemId: '', operatingPowerReported: null }
  if (value === 'service' || value === 'kept') return { ...form, operatingPower: 'deduction', operatingPowerItemId: '', operatingPowerReported: value === 'service' }
  return { ...form, operatingPower: 'deduction', operatingPowerItemId: value, operatingPowerReported: null }
}

// Die Stromrechnungen, aus denen ein Abzug gerechnet sein kann (G-K3): Allgemeinstrom mit positivem
// Betrag und ohne Kennzeichnung im Zeitraum des Abzugs, wie der Server es verlangt.
export function generalChoices(items: readonly CostItem[], period: string): { value: string; label: string }[] {
  return [
    { value: '', label: 'Bitte wählen …' },
    ...items.filter((c) => c.category === GENERAL_POWER_CATEGORY && c.amountCents > 0 && c.operatingPower === undefined && c.period === period)
      .map((c) => ({ value: c.id, label: `${c.description} · ${fmtEuro(c.amountCents)}` })),
  ]
}
// Das Steuerjahr eines Abzugs beim Betriebsstrom (#267): das seiner Stromrechnung, wie es der Server ableitet
// (server/src/outflow.ts), also ihr angegebenes Jahr der Zahlung, sonst das Jahr, in dem ihr Zeitraum beginnt. `null`,
// wenn das Formular kein Abzug ist oder die Rechnung noch nicht gewählt.
export function deductionTaxYear(form: Pick<ItemForm, 'operatingPower' | 'operatingPowerGeneralId'>, items: readonly CostItem[]): number | null {
  if (form.operatingPower !== 'deduction') return null
  const bill = items.find((c) => c.id === form.operatingPowerGeneralId)
  return bill === undefined ? null : statedOutflowYear(bill) ?? Number(bill.period.slice(0, 4))
}

// Mit der Stromrechnung übernimmt der Abzug ihre Verteilung (G-K3): Schlüssel, Zähler, Wohnung, Anteile,
// Teilnehmer und, wer sie laut Mietvertrag nicht trägt (#258). So mindert er jeden Anteil im Verhältnis; die
// Abrechnung meldet eine Abweichung.
export function withGeneralChoice(form: ItemForm, id: string, items: readonly CostItem[]): ItemForm {
  const g = items.find((c) => c.id === id)
  if (!g) return { ...form, operatingPowerGeneralId: '' }
  const f = itemToForm(g)
  // Bezugszähler und Rest (#98) gehören dazu (Abschlussdurchsicht, I1); die gemerkte Angabe einer anderen Sparte nicht.
  return { ...form, operatingPowerGeneralId: g.id, key: f.key, meterType: f.meterType, directUnitId: f.directUnitId, customShares: f.customShares, participants: f.participants, notAgreed: f.notAgreed, meterRest: f.meterRest, meterRestKept: {} }
}

// Der Rumpf trägt die drei Felder bei Heizkosten und beim Allgemeinstrom (Review Focus 3): Das Formular
// hat sie eingelesen und schickt sie zurück, wie sie sind. Ohne Kennzeichnung keine Grundlage (Bedingung
// `…_basis_valid`). Bei jeder anderen Kostenart kein Feld; der Server lässt dann stehen, was da ist.
export type OperatingPowerBody = { operatingPower: 'included' | 'deduction' | null; operatingPowerItemId: string | null; operatingPowerGeneralId: string | null; operatingPowerBasis: string | null; operatingPowerReported: boolean | null }
export function withOperatingPower<B extends object>(
  body: B,
  form: Pick<ItemForm, 'category' | 'heatingPart' | 'amount' | 'operatingPower' | 'operatingPowerItemId' | 'operatingPowerGeneralId' | 'operatingPowerBasis'> & Partial<Pick<ItemForm, 'operatingPowerReported' | 'description'>>,
  plantEnergy?: HeatingEnergy,
): B & Partial<OperatingPowerBody> {
  const basis = (marked: boolean) => (marked && form.operatingPowerBasis.trim() !== '' ? form.operatingPowerBasis.trim() : null)
  if (form.category === HEATING_CATEGORY) {
    const included = showsOperatingPower(form, plantEnergy) && form.operatingPower === 'included'
    return { ...body, operatingPower: included ? 'included' : null, operatingPowerItemId: null, operatingPowerGeneralId: null, operatingPowerBasis: basis(included), operatingPowerReported: null }
  }
  if (form.category === GENERAL_POWER_CATEGORY) {
    const deduction = showsDeductionLink(form) && form.operatingPower === 'deduction'
    return {
      ...body, operatingPower: deduction ? 'deduction' : null, operatingPowerItemId: deduction && form.operatingPowerItemId ? form.operatingPowerItemId : null,
      operatingPowerGeneralId: deduction && form.operatingPowerGeneralId ? form.operatingPowerGeneralId : null, operatingPowerBasis: basis(deduction),
      // #270: nur am Abzug ohne Verweis.
      operatingPowerReported: deduction && !form.operatingPowerItemId ? form.operatingPowerReported ?? null : null,
    }
  }
  return body
}

// Hinweise, die an der Kostenart und am Abrechnungsjahr hängen (#107). Dieselbe Regel meldet die
// Berechnung in der Abrechnung; hier steht sie schon beim Erfassen. Mit #108 kommen beide aus
// dem Regelverzeichnis.
// `cableBuiltBeforeDec2021` vom Objekt (#121): Bei einer Anlage ab dem 01.12.2021 schon ab 2021.
export function categoryNotice(category: string, year: number, cableBuiltBeforeDec2021: boolean | null = null): string {
  if (category !== 'Kabel/Antenne') return ''
  if (cableBuiltBeforeDec2021 === false && year >= 2021) {
    return 'Die Kabel- oder Antennenanlage dieses Objekts wurde ab dem 01.12.2021 errichtet: Die Gebühren für das TV-Signal waren nie umlagefähig, auch Betriebsstrom und Wartung nicht; bitte als „Nicht umlagefähig“ erfassen.'
  }
  if (year < 2024) return ''
  return year === 2024
    ? 'Kabelfernsehen (TV-Signal) ist nur bis zum 30.06.2024 umlagefähig, und nur bei einer Anlage, die vor dem 01.12.2021 errichtet wurde. Legen Sie für 2024 höchstens das erste Halbjahr um; den Rest bitte als „Nicht umlagefähig“ erfassen. Danach bleibt bei solchen Anlagen nur der Betriebsstrom umlagefähig, bei einer Gemeinschaftsantenne auch Prüfung und Einstellung durch eine Fachkraft.'
    : 'Kabelfernsehen (TV-Signal) ist seit dem 01.07.2024 nicht mehr umlagefähig; bitte als „Nicht umlagefähig“ erfassen. Umlagefähig bleibt nur der Betriebsstrom einer Anlage, die vor dem 01.12.2021 errichtet wurde, bei einer Gemeinschaftsantenne auch Prüfung und Einstellung durch eine Fachkraft.'
}

// Die Rückfrage „Dieselbe Rechnung?“ beim Anlegen einer Position (shared/duplicates.ts). Gefragt
// wird mit dem Betrag, denn eine Gutschrift ist nie dieselbe Rechnung wie eine Rechnung derselben
// Kostenart (Befund gegen 0.10.0-rc.1); sonst riet die Rückfrage, statt der Gutschrift die
// vorhandene Rechnung zu bearbeiten.
export function sameCostOf<T extends DuplicateItem>(
  items: readonly T[], body: { category: string, description: string, vendor?: string, amountCents: number | null } & Pick<CostQuery, 'key' | 'directUnitId' | 'heatingPart' | 'invoiceDate'>,
  propertyId: string | null | undefined, period: number | PeriodKey,
): T[] {
  // #721: Schlüssel, Wohnung der Direktzuordnung und Teil der Heizkosten gehen mit; die Regel nimmt damit Wartungen an
  // verschiedenen Wohnungen und Heizpositionen aus, die nichts verbindet.
  return sameCostCandidates(items, {
    propertyId, period: typeof period === 'number' ? calendarPeriod(period) : period, category: body.category, description: body.description, vendor: body.vendor, amountCents: body.amountCents,
    key: body.key, directUnitId: body.directUnitId, heatingPart: body.heatingPart, invoiceDate: body.invoiceDate,
  })
}

// ---------- Leistungszeitraum und Aufteilen (#208, Entwurf 3.4, 3.10) ----------

// Nur eine kalte Rechnung mit Leistungszeitraum kann zwei Zeiträume berühren; Heizkosten werden nie
// nach Tagen geteilt (G-C1).
// Ein schon aufgeteilter Teil trägt den ganzen Leistungszeitraum der Rechnung: Bleiben
// Leistungszeitraum und Zeitraum gegenüber der gespeicherten Position (`before`) gleich, wird nur
// berichtigt und nicht erneut aufgeteilt; der Server nimmt das ebenso an (repository.ts).
// Eine Heizposition, die zur kalten wird, zählt nicht als unverändert (Nachprüfung von #226).
export function needsSplitCheck(body: CostItemBody, before?: Pick<CostItem, 'serviceFrom' | 'serviceTo' | 'period' | 'category'> | null): boolean {
  if (body.serviceFrom === null || body.serviceTo === null || body.category === HEATING_CATEGORY) return false
  return !(before && before.category !== HEATING_CATEGORY && before.serviceFrom === body.serviceFrom && before.serviceTo === body.serviceTo && before.period === body.period)
}

// Die Rückfrage vor dem Aufteilen, oder warum nicht aufgeteilt werden kann.
// `deduction`: das Formular ist ein Abzug beim Betriebsstrom. Er hat kein Jahr der Zahlung (#267) und steht immer im
// Zeitraum seiner Stromrechnung (der Server lehnt das Aufteilen ab); gefragt wird deshalb nicht nach einem Feld, das es
// beim Abzug nicht gibt, sondern gesagt, warum es nicht geht (Durchsicht von #255 PR 2, K2).
export function splitDecision(parts: readonly SplitPreviewPart[], taxYear: string, deduction = false): { message: string } | { error: string; needsTaxYear: boolean } {
  const closed = parts.find((p) => p.closed)
  if (closed) return { error: `Die Abrechnung ${closed.label} ist abgeschlossen. Öffnen Sie sie wieder, wenn die Rechnung anteilig hinein soll.`, needsTaxYear: false }
  if (deduction) {
    return { error: 'Ein Abzug beim Betriebsstrom lässt sich nicht auf mehrere Abrechnungszeiträume aufteilen: Er steht immer im Zeitraum seiner Stromrechnung. Wählen Sie den Leistungszeitraum innerhalb dieses Zeitraums oder lassen Sie ihn leer.', needsTaxYear: false }
  }
  const twoYears = parts.find((p) => p.needsTaxYear)
  if (twoYears && taxYear === '') {
    return { error: `Bitte wählen Sie das Jahr der Zahlung (für die Steuer): Ein Teil der Rechnung gehört in den Zeitraum ${twoYears.label}, der über zwei Kalenderjahre reicht.`, needsTaxYear: true }
  }
  return { message: `Die Rechnung betrifft ${parts.length} Abrechnungszeiträume. Mietfuchs legt je Zeitraum eine Position an: ${parts.map((p) => `${p.label}: ${euro(p.amountCents)}`).join(', ')}.` }
}

// Das Jahr der Zahlung zeigt das Formular, wenn der Zeitraum über zwei Kalenderjahre reicht oder
// ein Teil einer aufgeteilten Rechnung dorthin gehört (Entwurf 3.10, 11.4), und seit #478 (E4), wenn die gespeicherte
// Position ein anderes Jahr als das Kalenderjahr ihres Zeitraums trägt (etwa nach einem Wechsel des Zeitraums): Sonst
// stünde ein Jahr, das für die Steuer gilt, unsichtbar in der Position. Bei der Entnahme aus der Erhaltungsrücklage (#96,
// A1) immer: Ein Datum gibt es dort nicht, das Jahr der Ausgabe durch die Gemeinschaft ist die einzige Angabe. Und wenn
// im Formular ein anderes Jahr als das Kalenderjahr steht (`current`, Durchsicht #96 M1), etwa nach dem Zurückstellen von
// der Entnahme: Gespeichert wird, was im Formular steht, also muss es zu sehen sein.
export const showsTaxYear = (period: Pick<BillingPeriod, 'from' | 'to'>, needsTaxYear: boolean, stored: number | null = null, category?: string, current = ''): boolean => {
  const startYear = Number(period.from.slice(0, 4))
  return needsTaxYear || spansTwoYears(period) || (stored !== null && stored !== startYear) || category === RESERVE_WITHDRAWAL_CATEGORY ||
    (current !== '' && Number(current) !== startYear)
}

// Die Jahre der üblichen Spanne (`paidOnSpan`, Beginn − 1 bis Ende + 3, dieselbe wie beim Datum und am Server, #478 E2),
// dazu ein gespeichertes Jahr außerhalb: **Der angezeigte Wert entspricht immer dem gespeicherten**; stünde er nicht in
// den Optionen, zeigte der Browser den ersten Eintrag und speicherte ihn (CLAUDE.md, Tests Ebene 3). Ebenso das Jahr im
// Formular (`current`, Durchsicht #96 S1), etwa ein von einem Datum übertragenes.
export function taxYearOptions(span: YearSpan, stored: number | null = null, current: number | null = null): number[] {
  const s = paidOnSpan(span)
  const years = Array.from({ length: s.to - s.from + 1 }, (_, i) => s.from + i)
  const extra = [stored, current].filter((y): y is number => y !== null && Number.isInteger(y) && !years.includes(y))
  return [...years, ...new Set(extra)].sort((a, b) => a - b)
}

// ---------- Bezahlt am (für die Steuer, #255 PR 3) ----------

// Das Feld zeigt das Formular überall außer beim Abzug für Betriebsstrom (er fließt mit seiner Stromrechnung ab, #267),
// bei „laut Gemeinschaftsabrechnung“ (R-6, dort steht ein Hinweis) und bei Zuführung und Entnahme der
// Erhaltungsrücklage, die erst bei Verwendung durch die Gemeinschaft zählen (BFH IX R 19/24; #143, #96). Dieselbe Regel
// wie der Server (`allowsPaidOn`, seit #96 mit beiden Kostenarten der Rücklage).
export const showsPaidOn = (form: Pick<ItemForm, 'key' | 'operatingPower' | 'category'>): boolean =>
  allowsPaidOn({ key: form.key, category: form.category, operatingPower: form.operatingPower === '' ? undefined : form.operatingPower })

// Umstellen auf „Entnahme Erhaltungsrücklage“ (#96, A3, Durchsicht R-B): Dort gibt es kein Datum, und `costItemBody`
// leert es (`allowsPaidOn`). Damit die Position nicht still ins Jahr der Abrechnung wandert, geht das Jahr des Datums
// **hier im Formularzustand** in das Jahr der Zahlung, also bevor `costItemBody` das Datum leert: wenn es vom Jahr des
// Zeitraums abweicht, und über zwei Kalenderjahre immer (dort ist das Jahr Pflicht). Sonst entfällt das Datum ohne Folge.
// Das Datum bleibt im Formular stehen, damit es beim Zurückstellen wieder da ist; gespeichert wird es nicht.
// `before` ist der Stand vor dem Wechsel, `after` der von `withCategory`.
export function keepPaidOnYear(before: ItemForm, after: ItemForm, period: Pick<BillingPeriod, 'from' | 'to'>): ItemForm {
  if (after.category !== RESERVE_WITHDRAWAL_CATEGORY || before.category === after.category || !showsPaidOn(before) || !isPaidOnDate(after.paidOn)) return after
  const y = paidOnYear(after.paidOn)
  return { ...after, taxYear: y !== Number(period.from.slice(0, 4)) || spansTwoYears(period) ? String(y) : '' }
}

// Die sichtbare Zeile dazu: Das Datum entfällt, die Position bleibt im Jahr, das jetzt gilt.
export function droppedPaidOnText(form: Pick<ItemForm, 'category' | 'paidOn' | 'taxYear'>, period: Pick<BillingPeriod, 'from'>): string | null {
  if (form.category !== RESERVE_WITHDRAWAL_CATEGORY || !isPaidOnDate(form.paidOn)) return null
  const year = form.taxYear !== '' ? form.taxYear : period.from.slice(0, 4)
  return `Das Zahlungsdatum ${fmtDate(form.paidOn)} entfällt, die Position bleibt für die Steuer im Jahr ${year}.`
}

// Was ein Datum für die Steuer ändert, als Sätze für die Rückfrage vor dem Speichern (R-2, R-4); leer heißt nichts
// zu bestätigen. Dieselben Sätze, mit denen der Server ohne Bestätigung ablehnt (shared/paidOn.ts).
export function paidOnChange(before: Pick<CostItem, 'paidOn' | 'taxYear' | 'period'> | null, body: { paidOn: string | null; taxYear: number | null; period: string }, span: YearSpan): string[] {
  return paidOnQuestions(before, body, span)
}

// Was ein gewähltes Jahr der Zahlung außerhalb der üblichen Spanne bedeutet (#478, E2), als Sätze für die Rückfrage vor
// dem Speichern; dieselben, mit denen der Server ohne `confirmTaxYear` nachfragt (shared/paidOn.ts).
export function taxYearChange(before: Pick<CostItem, 'taxYear'> | null, body: { taxYear: number | null; period: string }, span: YearSpan): string[] {
  return taxYearQuestions(before, body, span)
}

// Der Hinweis zur Zehn-Tage-Regel (R-8), wenn das Datum in der kurzen Zeit um den Jahreswechsel liegt (die Zahl der Tage
// aus dem Rechtsregister, `tenDayWindow` in shared/paidOn.ts); nie bei Grundsteuer.
export const paidOnTenDayHint = (form: Pick<ItemForm, 'paidOn' | 'category'>): boolean => form.paidOn !== '' && tenDayWindow(form.paidOn, form.category)

// Die Angaben der Kostenposition, die ein eigenes Feld haben, alle auf einmal (#346, Schritt 3, Durchsicht S1):
// Beschreibung, Betrag (leer oder keine Zahl), Lohnanteil (dieselbe Regel wie in shared/costItem.ts) und Ziel.
// `participants`: die Warum-Frage unter einer abgewählten Wohnung (#258).
export type CostField = 'category' | 'description' | 'amount' | 'labor35a' | 'target' | 'participants' | 'meterRest' | 'inputVat' | 'smallRepair' | 'note' | 'commercialShare'
export function costFieldProblems(form: { description: string; amount: string; labor35a: string; category: string }, target: { text: string; short: string } | null): Problem<CostField>[] {
  const problems: Problem<CostField>[] = []
  // Leer nur, wenn ein Beleg keine Kostenart nannte (#490 PR 3): Die Auswahl zeigt dann die leere Wahl.
  if (form.category === '') problems.push({ field: 'category', short: 'Kostenart fehlt', text: 'Kostenart: Wählen Sie, wofür die Rechnung ist, etwa „Müllabfuhr“.' })
  if (!form.description.trim()) problems.push({ field: 'description', short: 'Beschreibung fehlt', text: 'Beschreibung: Geben Sie an, wofür die Rechnung ist, etwa „Grundsteuer 2025“.' })
  const amount = form.amount.trim() ? parseEuro(form.amount) : null
  if (!form.amount.trim()) problems.push({ field: 'amount', short: 'Betrag fehlt', text: 'Betrag: Geben Sie den Rechnungsbetrag ein, etwa 480,00 (eine Gutschrift mit Minus).' })
  else if (amount === null) problems.push({ field: 'amount', short: 'Kein Betrag', text: 'Betrag: Geben Sie den Betrag als Euro-Betrag ein, etwa 54,00 (eine Gutschrift mit Minus: -54,00).' })
  else {
    const labor = form.labor35a.trim() ? parseEuro(form.labor35a) : 0
    const problem = amountProblem(amount, labor, form.category)
    if (problem !== null) problems.push(amount === 0 ? { field: 'amount', short: 'Betrag ist 0', text: `Betrag: ${problem}` } : { field: 'labor35a', short: 'Lohnanteil prüfen', text: `§35a-Lohn: ${problem}` })
  }
  if (target !== null) problems.push({ field: 'target', ...target })
  return problems
}

// ---------- Bezugszähler und verteilter Rest (#98, Entwurf 2026-11-04-virtuelle-zaehler-design.md, „Oberfläche“) ----------

// Dieselben Sparten wie der Server (server/src/db/meterRest.ts): Wasser, Strom und „Sonstiges“ (Gas).
export const REST_METER_TYPES: readonly MeterType[] = ['kaltwasser', 'strom', 'sonstig']

export type RestOption = { value: string; label: string }

// Die Frage „Verbrauch ohne eigenen Zähler“ steht nur bei einer Position nach Verbrauch einer dieser Sparten; die Heizung
// verteilt die Heizkostenabrechnung, ihr Rest gehört nicht hierher.
export const showsMeterRest = (form: Pick<ItemForm, 'key' | 'meterType' | 'category'>): boolean =>
  form.key === 'meter' && form.meterType !== '' && REST_METER_TYPES.includes(form.meterType) && form.category !== HEATING_CATEGORY

// Die Antworten, bewusst kurz. „tragen Sie (wie bisher)“ ist ohne Angabe (`null`) oder, sobald ein Zwischenzähler
// dazukommt, der Schlüssel `standard` (Abschlussdurchsicht I2): Der Rest rechnet dann wie ohne Angabe (#116), ganz gemessen nach den
// Zählern, sonst beim Vermieter oder als Eigenanteil. Gespeicherte Schlüssel `landlord` und `selfUse` (aus einem Backup
// oder einer früheren Fassung des Zweigs) stehen als eigene Antwort da, damit sichtbar ist, was gespeichert ist.
export type MeterRestChoice = 'off' | MeterRest['key']
const REST_KEY_LABELS: Record<Exclude<MeterRestChoice, 'standard'>, string> = {
  // #761: vorher „tragen Sie (wie bisher)“; das las sich, als bliebe die Differenz beim Vermieter. Sie geht aber, haben
  // alle bewohnten Wohnungen einen Zähler, im Verhältnis der Zähler an die Wohnungen; bei Ihnen bleibt nur der Rest einer
  // Wohnung ohne Zähler. Die Erklärung darunter (MeterRestFields.tsx) sagt beides.
  off: 'wie bisher: nach den Wohnungszählern',
  meter: 'im Verhältnis der Zähler',
  area: 'nach Fläche',
  persons: 'nach Personen',
  units: 'nach Einheiten',
  landlord: 'trägt der Vermieter',
  selfUse: 'als Ihr Eigenanteil',
}
export function meterRestKeyOptions(stored: MeterRest | null = null): { value: MeterRestChoice; label: string }[] {
  const extra = stored && (stored.key === 'landlord' || stored.key === 'selfUse') ? [stored.key] : []
  return (['off', 'meter', 'area', 'persons', 'units', ...extra] as const).map((value) => ({ value, label: REST_KEY_LABELS[value] }))
}
const byLandlord = (key: MeterRest['key']) => key === 'landlord' || key === 'selfUse' || key === 'standard'
export const meterRestChoiceOf = (form: Pick<ItemForm, 'meterRest'>): MeterRestChoice =>
  form.meterRest === null || form.meterRest.key === 'standard' ? 'off' : form.meterRest.key

// #761 (Durchsicht): „wie bisher“ ausdrücklich gewählt. Ohne Angabe nennt die Abrechnung die Differenz zum Hauptzähler
// (`meter.main-rest-shared`); wer es so will, setzt den Haken „So gewollt“, gespeichert als Schlüssel `standard` ohne
// Zwischenzähler. Der rechnet Zahl für Zahl wie ohne Angabe (Invariante in calc.test.ts), nur der Hinweis entfällt.
export const explicitStandard = (form: Pick<ItemForm, 'meterRest'>): boolean =>
  form.meterRest !== null && form.meterRest.key === 'standard' && form.meterRest.subMeters.length === 0 && form.meterRest.referenceMeterId === null && form.meterRest.unitIds === null
export function withExplicitStandard(form: ItemForm, on: boolean): ItemForm {
  if (form.meterRest !== null && !explicitStandard(form)) return form
  return { ...form, meterRest: on ? { referenceMeterId: null, behindMeterIds: null, key: 'standard', unitIds: null, subMeters: [] } : null }
}
export const EXPLICIT_STANDARD_LABEL = 'So gewollt: Die Differenz geht im Verhältnis der Wohnungszähler an die Wohnungen; die Abrechnung erinnert nicht mehr daran.'

// „tragen Sie (wie bisher)“ ohne Zwischenzähler und mit dem Hauptzähler ist ohne Angabe.
const normalized = (rest: MeterRest | null): MeterRest | null =>
  rest && rest.key === 'standard' && rest.subMeters.length === 0 && rest.referenceMeterId === null && rest.unitIds === null ? null : rest

// Einschalten: der Hauptzähler der Sparte, ohne Liste, ohne Zwischenzähler (Entwurf, „Datenmodell“). Ein Wechsel der
// Antwort behält Bezug, Empfänger und Zwischenzähler; „tragen Sie“ behält nur die Zwischenzähler, am Hauptzähler.
export function withMeterRestKey(form: ItemForm, choice: MeterRestChoice, units: readonly Unit[] = []): ItemForm {
  const now = form.meterRest
  if (choice === 'off' || choice === 'standard') {
    if (!now || now.subMeters.length === 0) return { ...form, meterRest: null }
    return { ...form, meterRest: { referenceMeterId: null, behindMeterIds: null, key: 'standard', unitIds: null, subMeters: now.subMeters } }
  }
  // Nur eine gespeicherte Antwort steht zur Wahl; sie wieder zu wählen, stellt sie wieder her.
  if ((choice === 'landlord' || choice === 'selfUse') && now) return { ...form, meterRest: { ...now, key: choice } }
  const base: MeterRest = now ?? { referenceMeterId: null, behindMeterIds: null, key: choice, unitIds: null, subMeters: [] }
  return { ...form, meterRest: { ...base, key: choice } }
}

// Die Wohnungen, die den Rest bekommen können: die Verteilbasis der Position (Teilnehmer, sonst alle).
export function restBasisUnits(form: Pick<ItemForm, 'participants'>, units: readonly Unit[]): Unit[] {
  const basis = basisUnitsOf([...units])
  return form.participants === null ? basis : basis.filter((u) => form.participants?.includes(u.id))
}

// Die Wohnungen zum Anhaken einer Liste: die Verteilbasis und dazu jede gespeicherte, die nicht mehr dazugehört (sie steht
// da, damit die Auswahl zeigt, was gesendet würde; `meterRestProblems` nennt sie).
export function restUnitChoices(form: Pick<ItemForm, 'participants'>, units: readonly Unit[], stored: readonly string[] | null): { id: string; label: string; outside: boolean }[] {
  const basis = restBasisUnits(form, units)
  const outside = (stored ?? []).filter((id) => !basis.some((u) => u.id === id))
  const name = (id: string) => units.find((u) => u.id === id)?.name ?? 'gelöschte Wohnung'
  return [...basis.map((u) => ({ id: u.id, label: u.name, outside: false })), ...outside.map((id) => ({ id, label: `${name(id)} (nicht beteiligt)`, outside: true }))]
}

const usable = (m: Meter, type: MeterType | '') => m.type === type && !m.heatingPlantId
const isCommon = (m: Meter) => !m.unitId && m.scope === 'common'

// Die Auswahl zu Bezugszähler, Zählern dahinter und Zwischenzählern: nur Zähler der Sparte der Position, keine der
// Heizanlage. Bezug: der Hauptzähler (Wert leer) oder ein Zähler für einen Teil des Hauses; dahinter: Zähler von
// Wohnungen; Zwischenzähler: Zähler für einen Teil des Hauses außer dem Bezug. Was gespeichert ist, steht immer darin.
export function meterRestChoices(form: Pick<ItemForm, 'meterType' | 'meterRest'>, meters: readonly Meter[], units: readonly Unit[]): { references: RestOption[]; behind: RestOption[]; subs: RestOption[] } {
  const type = form.meterType
  const ref = form.meterRest?.referenceMeterId ?? null
  const byId = (id: string) => meters.find((m) => m.id === id)
  const main = meters.filter((m) => usable(m, type) && !m.unitId && !isCommon(m))
  const references: RestOption[] = [
    { value: '', label: main.length === 1 ? `Hauptzähler „${main[0]?.name}“` : 'Hauptzähler' },
    ...meters.filter((m) => usable(m, type) && isCommon(m)).map((m) => ({ value: m.id, label: `„${m.name}“` })),
  ]
  if (ref !== null && !references.some((o) => o.value === ref)) {
    const known = byId(ref)
    references.push({ value: ref, label: known ? `„${known.name}“` : 'bisheriger Zähler (nicht mehr vorhanden)' })
  }
  const unitName = (id: string | null) => units.find((u) => u.id === id)?.name ?? '?'
  const behind: RestOption[] = meters.filter((m) => usable(m, type) && m.unitId).map((m) => ({ value: m.id, label: `${m.name} (${unitName(m.unitId)})` }))
  for (const id of form.meterRest?.behindMeterIds ?? []) {
    if (behind.some((o) => o.value === id)) continue
    const known = byId(id)
    behind.push({ value: id, label: known ? `${known.name} (${unitName(known.unitId)})` : 'bisheriger Zähler (nicht mehr vorhanden)' })
  }
  const subs: RestOption[] = meters.filter((m) => usable(m, type) && isCommon(m) && m.id !== ref).map((m) => ({ value: m.id, label: m.name }))
  for (const s of form.meterRest?.subMeters ?? []) {
    if (!subs.some((o) => o.value === s.meterId)) subs.push({ value: s.meterId, label: byId(s.meterId)?.name ?? 'bisheriger Zähler' })
  }
  return { references, behind, subs }
}

// Bezugszähler wählen (Wert leer: der Hauptzähler). Bei einem anderen ist die Liste dahinter Pflicht; sie wird mit den
// Zählern der Verteilbasis vorbelegt (Entwurf: Ein Allgemeinstromzähler misst die Wohnungszähler der Mieter nicht, dann
// haken Sie sie ab). Der neue Bezug fällt aus den Zwischenzählern. Der Zähler einer Wohnung mit Zimmern (#573) gehört dazu,
// sobald eines ihrer Zimmer in der Verteilbasis liegt, denn er steht für die Zimmer (sonst `meter.rest-mixed`).
export function withReference(form: ItemForm, id: string, meters: readonly Meter[], units: readonly Unit[]): ItemForm {
  if (!form.meterRest) return form
  const inBasis = restBasisUnits(form, units)
  const basis = new Set([...inBasis.map((u) => u.id), ...inBasis.flatMap((u) => u.parentUnitId ?? [])])
  const behind = id === '' ? null : meters.filter((m) => usable(m, form.meterType) && m.unitId && basis.has(m.unitId)).map((m) => m.id)
  return { ...form, meterRest: normalized({ ...form.meterRest, referenceMeterId: id === '' ? null : id, behindMeterIds: behind, subMeters: form.meterRest.subMeters.filter((s) => s.meterId !== id) }) }
}

export function toggleBehind(form: ItemForm, meterId: string, checked: boolean): ItemForm {
  if (!form.meterRest) return form
  const list = (form.meterRest.behindMeterIds ?? []).filter((id) => id !== meterId)
  return { ...form, meterRest: { ...form.meterRest, behindMeterIds: checked ? [...list, meterId] : list } }
}

// „nur auf bestimmte Wohnungen“: alle angehakt heißt alle (`null`), wie bei den Teilnehmern. Keine angehakt meldet
// `meterRestProblems`.
export function toggleRestUnit(form: ItemForm, unitId: string, checked: boolean, basisIds: readonly string[]): ItemForm {
  if (!form.meterRest) return form
  const now = form.meterRest.unitIds ?? [...basisIds]
  const next = checked ? [...new Set([...now, unitId])] : now.filter((id) => id !== unitId)
  const all = basisIds.every((id) => next.includes(id)) && next.every((id) => basisIds.includes(id))
  return { ...form, meterRest: { ...form.meterRest, unitIds: all ? null : next } }
}

// Das Ziel eines Zwischenzählers als Wert der Auswahl: `none` (kein Zwischenzähler dieser Position), die drei festen Ziele,
// der Schlüssel einer Gruppe (`area`, `persons`, `units`; die Wohnungen wählen Häkchen darunter) und `direct:<Wohnung>`.
const GROUP_KEYS = ['area', 'persons', 'units'] as const
const isGroupKey = (v: string): v is MeterRestKey => (GROUP_KEYS as readonly string[]).includes(v)
const subOf = (form: Pick<ItemForm, 'meterRest'>, meterId: string) => form.meterRest?.subMeters.find((x) => x.meterId === meterId) ?? null
export function subTargetValue(form: Pick<ItemForm, 'meterRest'>, meterId: string): string {
  const s = subOf(form, meterId)
  if (!s) return 'none'
  if (typeof s.target === 'string') return s.target
  return s.target.key === 'direct' ? `direct:${s.target.unitIds.join(',')}` : s.target.key
}
const GROUP_LABELS: Record<MeterRestKey, string> = { area: 'nach Fläche', persons: 'nach Personen', units: 'nach Einheiten' }
export function subTargetOptions(form: Pick<ItemForm, 'meterRest' | 'participants'>, meterId: string, units: readonly Unit[]): RestOption[] {
  const basis = restBasisUnits(form, units)
  const options: RestOption[] = [
    { value: 'none', label: 'nicht abziehen' },
    { value: 'excluded', label: 'zählt hier nicht mit' },
    { value: 'landlord', label: 'tragen Sie als Vermieter' },
    { value: 'selfUse', label: 'Ihr Eigenanteil' },
    ...GROUP_KEYS.map((k) => ({ value: k, label: `${GROUP_LABELS[k]} auf gewählte Wohnungen` })),
    ...basis.map((u) => ({ value: `direct:${u.id}`, label: `an ${u.name}` })),
  ]
  const current = subTargetValue(form, meterId)
  if (!options.some((o) => o.value === current)) {
    const ids = current.replace(/^direct:/, '').split(',').filter(Boolean)
    options.push({ value: current, label: `an ${andList(ids.map((id) => units.find((u) => u.id === id)?.name ?? 'gelöschte Wohnung'))}` })
  }
  return options
}
// Die Wohnungen einer Gruppe (Häkchen unter der Auswahl), `null` ohne Gruppe.
export function subGroupUnits(form: Pick<ItemForm, 'meterRest'>, meterId: string): string[] | null {
  const t = subOf(form, meterId)?.target
  return t && typeof t !== 'string' && t.key !== 'direct' ? t.unitIds : null
}

// Ein Zwischenzähler bei „tragen Sie (wie bisher)“ ohne Angabe schaltet die Angabe mit dem Schlüssel `standard` ein (der
// Rest rechnet wie ohne Angabe); ist der letzte entfernt, gilt wieder „ohne Angabe“. Eine neue Gruppe beginnt mit allen Wohnungen der
// Verteilbasis, ein Wechsel zwischen den Gruppenschlüsseln behält die Wohnungen.
export function withSubTarget(form: ItemForm, meterId: string, value: string, units: readonly Unit[] = []): ItemForm {
  const rest: MeterRest = form.meterRest ?? { referenceMeterId: null, behindMeterIds: null, key: 'standard', unitIds: null, subMeters: [] }
  const before = subOf(form, meterId)?.target
  const keptIds = before && typeof before !== 'string' && before.key !== 'direct' ? before.unitIds : null
  let target: MeterRestTarget | null
  if (value === 'none') target = null
  else if (value === 'excluded' || value === 'landlord' || value === 'selfUse') target = value
  else if (isGroupKey(value)) target = { key: value, unitIds: keptIds ?? restBasisUnits(form, units).map((u) => u.id) }
  else if (value.startsWith('direct:')) target = { key: 'direct', unitIds: value.slice('direct:'.length).split(',').filter(Boolean) }
  else return form
  const at = rest.subMeters.findIndex((s) => s.meterId === meterId)
  const subMeters = target === null
    ? rest.subMeters.filter((s) => s.meterId !== meterId)
    : at < 0 ? [...rest.subMeters, { meterId, target }] : rest.subMeters.map((s) => (s.meterId === meterId ? { meterId, target } : s))
  return { ...form, meterRest: normalized({ ...rest, subMeters }) }
}
export function toggleSubUnit(form: ItemForm, meterId: string, unitId: string, checked: boolean): ItemForm {
  const s = subOf(form, meterId)
  if (!form.meterRest || !s || typeof s.target === 'string' || s.target.key === 'direct') return form
  const ids = s.target.unitIds.filter((id) => id !== unitId)
  const target: MeterRestTarget = { key: s.target.key, unitIds: checked ? [...ids, unitId] : ids }
  return { ...form, meterRest: { ...form.meterRest, subMeters: form.meterRest.subMeters.map((x) => (x.meterId === meterId ? { meterId, target } : x)) } }
}

// Nach einem Wechsel von Sparte, Schlüssel oder Kostenart. Die Angabe bleibt im Formular stehen; gesendet wird sie nur,
// wo `showsMeterRest` gilt (sonst `null`), ein Wechsel zurück stellt sie also wieder her. Bei einer anderen passenden Sparte
// passen Bezugszähler, Zähler dahinter und Zwischenzähler nicht mehr: Sie fallen heraus, die Angabe jeder Sparte bleibt
// gemerkt (`meterRestKept`), und der Wechsel zurück stellt sie wieder her.
const withoutMeters = (rest: MeterRest): MeterRest | null => normalized({ ...rest, referenceMeterId: null, behindMeterIds: null, subMeters: [] })
const sameRest = (a: MeterRest, b: MeterRest | null) => b !== null && JSON.stringify(a) === JSON.stringify(b)
const hasMeters = (rest: MeterRest) => rest.referenceMeterId !== null || (rest.behindMeterIds?.length ?? 0) > 0 || rest.subMeters.length > 0
export function keepMeterRest(before: ItemForm, after: ItemForm): ItemForm {
  if (after.meterType === before.meterType) return after
  // M4 der Abschlussdurchsicht: Mit der Kostenart kommt der Vorschlag (`proposal`), keine Angabe der bisherigen Sparte.
  if (after.category !== before.category) return after
  // Gemerkt wird je Sparte, bei jedem Wechsel der Stand von eben (I4). Eine Sparte ohne Bezugszähler merkt nichts: Ihre
  // Angabe ist die zuletzt gezeigte, die nur nicht gesendet wird.
  const kept: Partial<Record<MeterType, MeterRest | null>> = { ...before.meterRestKept }
  if (REST_METER_TYPES.includes(before.meterType as MeterType)) kept[before.meterType as MeterType] = before.meterRest
  const type = after.meterType as MeterType
  if (!REST_METER_TYPES.includes(type)) return { ...after, meterRest: before.meterRest, meterRestKept: kept }
  const own = kept[type]
  if (own !== undefined) return { ...after, meterRest: own, meterRestKept: kept }
  return { ...after, meterRest: before.meterRest ? withoutMeters(before.meterRest) : null, meterRestKept: kept }
}
export const withMeterRestType = (form: ItemForm, meterType: MeterType | ''): ItemForm => keepMeterRest(form, { ...form, meterType })

export function meterRestDroppedText(form: Pick<ItemForm, 'meterRest' | 'meterRestKept' | 'key' | 'meterType' | 'category'>): string | null {
  if (form.meterRest !== null && !showsMeterRest(form)) {
    return 'Den Allgemeinverbrauch mit Bezugszähler gibt es nur nach Verbrauch bei Kaltwasser, Strom und „Sonstiges“. Ihre Angaben dazu werden beim Speichern entfernt; wählen Sie die bisherige Angabe wieder, gelten sie weiter.'
  }
  // Eine andere Sparte mit Zählern in ihrer Angabe: Sie gelten hier nicht, kommen aber mit der Sparte wieder.
  const other = showsMeterRest(form)
    ? (Object.entries(form.meterRestKept) as [MeterType, MeterRest | null][]).find(([t, r]) => t !== form.meterType && r !== null && hasMeters(r) && !sameRest(r, form.meterRest))
    : undefined
  if (other) {
    return `Bezugszähler, Zähler dahinter und Zwischenzähler der Sparte „${METER_TYPE_LABELS[other[0]]}“ passen nicht zu „${METER_TYPE_LABELS[form.meterType as MeterType]}“ und werden beim Speichern entfernt. Wählen Sie wieder „${METER_TYPE_LABELS[other[0]]}“, gelten sie weiter.`
  }
  return null
}

// Was so nicht gespeichert werden kann, alles am Feld `meterRest`: die Liste hinter einem anderen Bezugszähler als dem
// Hauptzähler (der Server verlangt sie), keine Wohnung als Empfänger, eine Wohnung außerhalb der Verteilbasis (nach
// dem Abwählen eines Teilnehmers; der Server lehnte sonst ab) und eine Gruppe ohne Wohnung.
export function meterRestProblems(form: ItemForm, units: readonly Unit[]): Problem<'meterRest'>[] {
  const r = form.meterRest
  if (!showsMeterRest(form) || !r) return []
  const problems: Problem<'meterRest'>[] = []
  if (r.referenceMeterId !== null && r.behindMeterIds === null) {
    problems.push({ field: 'meterRest', short: 'Bitte wählen', text: 'Zähler hinter dem Bezugszähler: Bitte haken Sie die Zähler der Wohnungen an, deren Verbrauch der Bezugszähler mitmisst.' })
  }
  // Nachprüfung der Abschlussdurchsicht: „wie bisher“ nur mit allen Wohnungen und am Hauptzähler (shared/meterRest.ts); alle angehakt heißt alle,
  // wie beim Speichern. Gemeldet statt gesendet, auch wenn die Teilnehmer erst danach eingeschränkt werden.
  const all = basisUnitsOf([...units]).map((u) => u.id)
  const participants = form.participants && !all.every((id) => form.participants?.includes(id)) ? form.participants : null
  if (standardMisplaced(r, participants)) problems.push({ field: 'meterRest', short: 'Schlüssel wählen', text: STANDARD_ONLY })
  if (r.unitIds !== null && r.unitIds.length === 0 && !byLandlord(r.key)) {
    problems.push({ field: 'meterRest', short: 'Bitte wählen', text: 'Verbrauch ohne eigenen Zähler: Bitte haken Sie wenigstens eine Wohnung an, die ihn bekommt.' })
  }
  const basis = new Set(restBasisUnits(form, units).map((u) => u.id))
  const named = [...(r.unitIds ?? []), ...r.subMeters.flatMap((s) => (typeof s.target === 'string' ? [] : s.target.unitIds))]
  const outside = [...new Set(named.filter((id) => !basis.has(id)))]
  if (outside.length > 0) {
    const names = andList(outside.map((id) => units.find((u) => u.id === id)?.name ?? 'eine gelöschte Wohnung'))
    problems.push({ field: 'meterRest', short: 'Nicht beteiligt', text: `Verbrauch ohne eigenen Zähler: ${names} ${outside.length === 1 ? 'ist' : 'sind'} nicht an dieser Position beteiligt. Bitte nehmen Sie ${outside.length === 1 ? 'das Häkchen' : 'die Häkchen'} dort heraus oder beteiligen Sie die Wohnung wieder.` })
  }
  if (r.subMeters.some((s) => typeof s.target !== 'string' && s.target.unitIds.length === 0)) {
    problems.push({ field: 'meterRest', short: 'Bitte wählen', text: 'Zwischenzähler: Bitte haken Sie wenigstens eine Wohnung an, die seinen Verbrauch bekommt.' })
  }
  return problems
}

// ---------- Zähler der Wohnung auf die Zimmer (#573, Entwurf 2026-11-05-wohnung-zimmer-design.md, „Oberfläche“) ----------

export type RoomSplit = NonNullable<CostItem['roomSplit']>

// Die Antworten der Auswahl „Zähler der Wohnung auf die Zimmer verteilen nach:“. `area` ist die Voreinstellung der
// Berechnung (fehlend heißt Fläche); Personentage zählen die Tage der Mieter je Zimmer.
export const ROOM_SPLIT_OPTIONS: { value: RoomSplit; label: string }[] = [
  { value: 'area', label: 'Fläche' },
  { value: 'persons', label: 'Personentagen' },
]

// Die Auswahl steht nur bei einer Position nach Verbrauch, wenn in der Verteilbasis eine Wohnung mit Zimmern liegt, die
// einen Zähler der gewählten Sparte hat. Sonst gäbe es nichts zu verteilen, und die Frage verwirrte nur. In der Basis liegt die
// Wohnung, wenn eines ihrer Zimmer teilnimmt (die Wohnung selbst nimmt nie teil).
export function showsRoomSplit(
  form: Pick<ItemForm, 'key' | 'meterType' | 'participants' | 'category'>,
  units: readonly Unit[],
  meters: readonly Pick<Meter, 'type' | 'unitId'>[],
): boolean {
  if (form.key !== 'meter' || form.meterType === '' || form.category === HEATING_CATEGORY) return false
  const inBasisIds = new Set(restBasisUnits(form, units).map((u) => u.id))
  return units.some((flat) =>
    units.some((r) => r.parentUnitId === flat.id && inBasisIds.has(r.id)) &&
    meters.some((m) => m.unitId === flat.id && m.type === form.meterType))
}

// ---------- Empfänger: keine Wohnung mit Zimmern (#573) ----------

// Die Wohnung mit Zimmern bekommt selbst keinen Anteil (server/src/db/rooms.ts, `guardRoomRecipients`: 400). Die Empfängerlisten
// des Formulars (Direktzuordnung, Teilnehmer, Anteile, Eigenbeträge, Steuer, Rest) bieten sie deshalb nicht an. Was schon
// genannt ist, bleibt sichtbar, damit die Auswahl zeigt, was gespeichert ist; der Server sagt dann, was nicht geht.
export function recipientUnits(units: Unit[], named: readonly string[]): Unit[] {
  const flats = flatIdsWithRooms(units)
  return units.filter((u) => !flats.has(u.id) || named.includes(u.id))
}

// Die Einheiten, die das Formular als Empfänger nennt.
export function namedRecipients(form: Pick<ItemForm, 'directUnitId' | 'participants' | 'customShares' | 'selfAmounts' | 'meterRest'>): string[] {
  const filled = (m: Record<string, string>) => Object.entries(m).filter(([, v]) => v.trim() !== '').map(([id]) => id)
  const groups = (form.meterRest?.subMeters ?? []).flatMap((s) => (typeof s.target === 'string' ? [] : s.target.unitIds))
  return [...new Set([
    ...(form.directUnitId ? [form.directUnitId] : []),
    ...(form.participants ?? []),
    ...filled(form.customShares),
    ...filled(form.selfAmounts),
    ...(form.meterRest?.unitIds ?? []),
    ...groups,
  ])]
}

// Die Kostenarten der Auswahl (#316): „Sonstige, nur Gewerbe laut Vertrag“ nur, wenn eine Einheit irgendwann als Gewerbe
// gewählt ist, oder wenn die Position sie schon trägt (angezeigt = gespeichert). Wer nur Wohnungen vermietet, sieht sie nicht.
export function categoryChoices(units: readonly (Pick<Unit, 'id'> & Partial<Pick<Unit, 'kind' | 'kindChanges'>>)[], stored: string): string[] {
  const gewerbe = units.some((u) => u.kind === 'gewerbe' || (u.kindChanges ?? []).some((c) => c.kind === 'gewerbe'))
  return CATEGORIES.filter((c) => c !== GEWERBE_ONLY_CATEGORY || gewerbe || stored === c)
}

// Das Feld „darin Umsatzsteuer“ je Mieter bei Einzelbeträgen (#316, S1-6d): bei einem Mietverhältnis mit einer Stufe
// außer steuerfrei, und solange ein Wert drinsteht (Durchsicht D3). Sonst bliebe ein gespeicherter Wert nach dem Ende der
// Option unsichtbar, ginge beim Speichern mit und minderte den Rest, den die übrigen Mieter teilen. Ein sichtbarer Wert
// lässt sich löschen; ohne Wert verschwindet das Feld.
export function showsAmountsVat(t: Pick<Tenancy, 'id' | 'vat'>, form: Pick<ItemForm, 'tenancyAmountsVat'>): boolean {
  return (t.vat ?? []).some((v) => v.treatment !== 'exempt') || (form.tenancyAmountsVat[t.id] ?? '').trim() !== ''
}

// Durchsicht Geld K-b (#316): Ein anderer Schlüssel als „Einzelbeträge“ nimmt die Steuer je Mieter nicht mit (sie gilt
// nur zum Einzelbetrag). Solange eine eingetragen ist, sagt es ein Satz am Feld „Umlageschlüssel“.
export function amountsVatKeyHint(form: Pick<ItemForm, 'key' | 'tenancyAmountsVat'>): string | null {
  if (form.key !== 'amounts' || !Object.values(form.tenancyAmountsVat).some((v) => v.trim() !== '')) return null
  return 'Wählen Sie einen anderen Schlüssel, entfällt die eingetragene Umsatzsteuer je Mieter.'
}

// Der Leistungszeitraum liegt ganz in einem anderen Abrechnungszeitraum als dem gewählten (#983): Das Formular fragt vor dem
// Speichern und bietet den anderen an (`home`), mit derselben Regel und demselben Satz wie der Server (`periodOfService`,
// `servicePeriodQuestion`; dort 409 `question: 'servicePeriod'`). `moved` ist das Formular für den anderen Zeitraum: Das Jahr
// der Zahlung fällt weg, wenn der andere in einem Kalenderjahr liegt und es dessen Jahr ist; reicht er über zwei, braucht er
// eines, und ohne gibt es kein Verschieben (`null`), nur den Rat, ihn in der Seitenleiste zu wählen. Nicht gefragt wird bei
// Heizkosten, nicht umlagefähigen Kosten und Rücklagen (die Abrechnung verteilt sie nicht), über mehrere Zeiträume (dafür gibt es „Aufteilen“), an einem Teil einer aufgeteilten Rechnung und wenn
// Leistungszeitraum und Zeitraum einer gespeicherten Position bleiben.
// `advice`: ohne Verschieben der Satz, wie die Position in den anderen Zeitraum kommt.
export type ServiceHome = { home: BillingPeriod; message: string; moved: ItemForm | null; advice?: string }
export function serviceHomeOf(form: ItemForm, chosen: BillingPeriod, rules: PeriodRules, stored: Pick<CostItem, 'category' | 'serviceFrom' | 'serviceTo' | 'period' | 'sourceId'> | null): ServiceHome | null {
  if (form.category === HEATING_CATEGORY || isNotAllocable(form.category) || isReserveCategory(form.category) || form.serviceFrom === '' || form.serviceTo === '') return null
  if (stored && (stored.sourceId !== undefined || isSplitPart(rules, stored))) return null
  if (stored && stored.category !== HEATING_CATEGORY && stored.serviceFrom === form.serviceFrom && stored.serviceTo === form.serviceTo && stored.period === chosen.key) return null
  const home = periodOfService(rules, form.serviceFrom, form.serviceTo)
  if (home === null || home.key === chosen.key) return null
  const message = servicePeriodQuestion(form.description.trim(), form.serviceFrom, form.serviceTo, home, chosen)
  const homeYear = home.from.slice(0, 4)
  const there = `Um sie dort zu speichern, wählen Sie ${periodLabel(home)} in der Seitenleiste`
  // Einzelbeträge gelten Mietern des gewählten Zeitraums; verschoben fiele der eines Mieters, der dort nicht wohnt, still weg.
  if (form.key === 'amounts' && Object.values(form.tenancyAmounts).some((v) => v.trim() !== '')) {
    return { home, message, moved: null, advice: `${there} und tragen die Beträge je Mieter dort ein.` }
  }
  if (!spansTwoYears(home)) return { home, message, moved: { ...form, taxYear: form.taxYear === homeYear ? '' : form.taxYear } }
  return form.taxYear === '' ? { home, message, moved: null, advice: `${there} und geben das Jahr der Zahlung an.` } : { home, message, moved: form }
}
