import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { CaretakerTask, CostItem, CostModel, HeatingModel, PaymentMethod, SelfSupplyKind, DepositEntry, DepositForm, DepositStatementInfo, DepositStatus, HeatingPlant, InterimGapStatus, Meter, MeterType, PaymentListItem, Reading, RentIncreaseOverviewRow, RentIncreaseView, Settings, Tenancy, Unit, UnitDependents, UnitKind, UnitUsage } from '../types'
import { tenantNumberBody, tenantNumberClash, tenantNumberLine } from '../tenantNumber'
import { asPaymentMethod, debitWithoutIban, PAYMENT_METHOD_HINT, PAYMENT_METHOD_NO_IBAN, PAYMENT_METHOD_OPTIONS, paymentMethodOf } from '../paymentMethod'
import { useTenantNumbers } from '../useTenantNumbers'
import { useUnitFeatures } from '../useUnitFeatures'
import { createdFeaturesText } from '../unitFeaturesForm'
import { servesUnit } from '../../../shared/heatingPeriod.ts'
import { DEPOSIT_FORM_LABELS, DEPOSIT_STATUS_LABELS, METER_TYPE_LABELS, UNIT_USAGE_LABELS, usageOf } from '../types'
import { everRented } from '../../../shared/unitUsage.ts'
import { CARETAKER_TASKS } from '../../../shared/caretaker.ts'
import { capital, nominative, unitWordAt, type UnitWord } from '../unitWord'
import { EMPTY_UNIT_FORM, buildUnitBody, usageChangeField, kindChangeField, unitKindOptions, areaLabelOf, personsAsked, usesSelf, roomAreaQuestion, connectionSummary, connectionTypes, setConnected, DELETE_UNDO, unitDeleteBlocked, unitDeleteMessage, unitToForm, flatIdsWithRooms, parentUnitOptions, roomCountOf, unitMoveLock, unitMoveQuestion, unitPropertyOptions, waterConnectionAsked, UNIT_ADDRESS_HINT, unitAddressPlaceholder, type UnitField, type UnitForm } from '../unitForm'
import { api, ApiError, errorText, fmtDate, fmtEuro, parseEuro } from '../api'
import { coversWaterNote } from '../heatingPeriodForm'
import { PARKING_UNIT_NONE, parkingBody, parkingFormOf, parkingHints, parkingNoneHint, parkingOptions, parkingUnitChoices, parkingUnitHint, parkingUnitSuggestion, withParkingUnit, type ParkingForm } from '../parkingForm'
import { issuedAfterOf, lostTaxOf, PARKING_STATUS_REGULAR, PARKING_STATUS_SMALL_BUSINESS, PARKING_STATUS_TITLE, vatBody, vatFormOf, type TenancyInvoiceInfo, type VatField, type VatForm } from '../vatForm'
import { VAT_CONVERT_BUTTON } from '../vatConvert'
import type { Problem } from '../formProblems'
import VatTenancyFields from '../components/VatTenancyFields'
import { amountGroups, COST_MODEL_QUESTION, costModelSaveQuestions, partialFlatRateNote, FLAT_RATE_TAKEOVER_LABEL, FLAT_RATE_TAKEOVER_TEXT, offersFlatRateTakeover, offersPrepaymentTakeback, PREPAYMENT_TAKEBACK_LABEL, prepaymentTakebackText, takeBackAsPrepayment, takeOverAsFlatRate } from '../costModelForm'
import { prepaymentSplitHint, separateHeatingFor, separateHeatingPlant } from '../heatingSettlementView'
import { settlesHeating } from '../../../shared/heatingModel.ts'
import Drawer from '../components/Drawer'
import { SheetPrinter } from '../components/ReadingSheet'
import PrintButtons from '../components/PrintButtons'
import type { PrintOutput } from '../printJob'
import { localToday } from '../periodForm'
import { buildReadingSheet, DEFAULT_SHEET_OPTIONS, todayIso, type ReadingSheet } from '../readingSheet'
import { useSaving } from '../useSaving'
import { hasSelfUse } from '../propertyForm'
import LoansCard from '../components/LoansCard'
import PropertyCard from '../components/PropertyCard'
import OtherPropertiesCard from '../components/OtherPropertiesCard'
import IbanInput from '../components/IbanInput'
import Field from '../components/Field'
import { useFormError } from '../components/ErrorSummary'
import { ibanForSave, ibanToInput, storedIbanInvalid } from '../ibanField'
import { IBAN_LABELS, normalizeIban } from '../../../shared/iban.ts'
import { asksHeatingModel, noHeatingNote, COST_MODEL_LABELS, HEATING_MODEL_LABELS, selfSupplyKindOptions, selfSupplyTenancyHint, tenancyUnitWord, depositLimitHint, unitKindAtStart, parkingKindLeft, buildPersonHistory, costModelBadge, costModelBody, buildSchedule, defaultTenancyUnitId, EMPTY_RENT_DUE, overlapQuestion, partialMonthNote, rentDueBody, rentDueFormOf, rentDueHint, rentDueOptions, rentDueProblems, documentsOnDelete, tenancyCostLinks, tenancyDeleteMessage, tenancyRequired, personsRequired, PERSONS_OPTIONAL_HINT, type RentDueChoice, type RentDueForm, type ScheduleKind, type TenancyField, scheduleField, scheduleLabel, scheduleMonthText, showsFlatRates, startsSchedule, buildCaretakerTasks, type CaretakerTaskRow } from '../tenancyModel'
import { useOpenForm, useProperty, withProperty } from '../property'
import { bothTariffsOn, lowKey, singleHintsOn, TARIFF_CODES, TARIFF_PAIR } from '../tariffInput'
import { buildTenantChange, contactForm, defaultStart, EMPTY_NEW_TENANT, INTERIM_FEE_HINT, INTERIM_GAP_OPTIONS, parseMeterValue, standOf, successorHeatingNote, tenantChangeProblems, tenantChangeTexts, tenantChangeReadingQuestion, type ContactForm, type NewTenantForm, type TenantChangeField } from '../tenantChange'
import { DEADLINE_SENTENCE, ownAddressWarning } from '../landlord'
import { gapConsequence } from '../heatingSelfView'
import PeriodCard from '../components/PeriodCard'
import Card from '../components/Card'
import DepositDrawer from '../components/DepositDrawer'
import InstallmentDrawer from '../components/InstallmentDrawer'
import NoteReader from '../components/NoteReader'
import { TenantName, useOpenTenancyFile } from '../tenancyFileContext'
import RentIncreaseDrawer, { type RentIncreaseKept } from '../components/RentIncreaseDrawer'
import RentIncreaseOverviewDrawer from '../components/RentIncreaseOverviewDrawer'
import RentIncreaseGroupDrawer from '../components/RentIncreaseGroupDrawer'
import RentIncreaseRoundsDrawer from '../components/RentIncreaseRoundsDrawer'
import { useSwitchTo } from '../period'
import VatConvertDrawer from '../components/VatConvertDrawer'
import { conversionContext, pendingConversion } from '../../../shared/vatConvert.ts'
import type { RentTenancyField } from '../rentIncreaseForm'
import { depositState } from '../../../shared/deposit.ts'
import { depositStateText, depositStatusLabel } from '../depositForm'
import { CURRENT_INDEX_BASE, defaultRentReason, EMPTY_RENT_EXTRA, EXCLUSION_HINT, exclusionOf, exclusionOptions, RENT_KIND_HINT, rentKindBody, rentKindOptions, rentReasonOptions, rentRowExtraOf, staggeredGapNote, withRentDetails, type ExclusionChoice, type RentKindChoice, type RentRow } from '../rentKindForm'
import EmptyState from '../components/EmptyState'
import PageHeader from '../components/PageHeader'
import UnitImportDrawer from '../components/UnitImportDrawer'
import NotReadNotice, { notReadOf, type NotRead } from '../components/NotReadNotice'
import TenancyImportDrawer from '../components/TenancyImportDrawer'
import { ActionMenu } from '../components/ActionMenu'
import { rentIncreaseOpen, tenancyActions } from '../tenancyActions'
import { emptyUnitsText } from '../propertyView'
import Term from '../components/Term'
import { EMPTY_SMALL_REPAIR_CLAUSE, SMALL_REPAIR_INCLUSIVE_HINT, smallRepairBasisOptions, smallRepairClauseBody, smallRepairClauseFormOf, smallRepairFormContext, smallRepairFormNotes, type SmallRepairClauseForm } from '../smallRepairForm'
import TenantLetterDrawer from '../components/TenantLetterDrawer'
import TenantsLetterDrawer from '../components/TenantsLetterDrawer'
import SmallRepairYearView from '../components/SmallRepairYearView'
import { useToast, useConfirm } from '../components/feedback'
import MonthField from '../components/MonthField'
import Table from '../components/Table'
import LockKeyFields from '../components/LockKeyFields'
import { UNIT_LOCK_KEY_KINDS } from '../../../shared/lockKeys.ts'
import VacancyRentFields from '../components/VacancyRentFields'
import UnitsTable from '../components/UnitsTable'
import FeatureField from '../components/FeatureField'
import TableTools, { groupedRows, SortHeader } from '../components/TableTools'
import { useTableView } from '../useTableView'
import { tenancyTableSpec } from '../tenancyTable'
import type { NavTarget } from '../nav'
import HeatingCard from '../components/HeatingCard'
import { LETTER_TEMPLATES_TARGET } from '../jumpTargets'
import { focusOpener, useDrawerTarget, useFocusTarget, useNewTarget, useScrollToFocus, useSectionJump, type FocusProps, type JumpTarget } from '../focus'
import { splitTenancies } from '../tenancyList'
import { personStages } from '../../../shared/personStages.ts'
import { tenancyStamp } from '../../../shared/tenancyStamp.ts'
import { ifUnchanged, isStale, staleText, useSeenRecord, type StaleFields } from '../staleRecord'
import { salutationOf } from '../../../shared/letter.ts'
import { NoticeBox, TextNotice } from '../components/Notice'
import { sameDraft } from '../draft'
import Tabs, { TabPanel, useStoredTab, type TabDef } from '../components/Tabs'
import { TabActionsSlot } from '../components/TabActions'
import { PAGE_VIEWS } from '../nav'
import { STAMMDATEN_TABS, stammdatenTabOf, type StammdatenTab } from '../stammdatenTabs'
import { NAME_CHANGE_WARNING, nameChanged, prepaymentNow, RETURNED_ON_HINT, scheduleDay, scheduleText } from '../tenancyModel'

type Props = {
  units: Unit[]
  tenancies: Tenancy[]
  settings: Settings | null
  reload: () => Promise<void>
  // Sprung in die Wohnung eines anderen Objekts aus „Wohnungen aller Objekte“ (#1051)
  onNavigate?: (tab: NavTarget, focus?: JumpTarget) => void
} & FocusProps

type TenancyForm = ParkingForm & {
  id?: string
  // Umsatzsteuer (#316)
  vat: VatForm
  unitId: string
  tenantName: string
  personHistory: { from: string; persons: string }[]
  start: string
  end: string
  // Kaltmiete-Staffel mit Art und Indexwert je Stufe (#191)
  baseRents: RentRow[]
  prepayments: { from: string; amount: string }[]
  // Pauschale je Monat (#93), eigene Staffel
  flatRates: { from: string; amount: string }[]
  // Heizvorauszahlung je Monat (Heizung PR 5): nach dem Aufteilen bei getrennter Heizkostenabrechnung
  heatingPrepayments: { from: string; amount: string }[]
  // Mieternummer (#902), frei nach dem Muster des Vermieters; '' keine.
  tenantNumber: string
  // Zahlungsweg (#945); ohne Angabe Überweisung.
  paymentMethod: PaymentMethod
  // erweiterte Stammdaten (optional)
  email: string
  phone: string
  correspondenceAddress: string
  letterSalutation: string // Anrede im Brief (#415, Teil 2)
  iban: string
  contractDate: string
  // Tag der Rückgabe der Wohnung (#1071, § 548 BGB); '' keine Angabe
  returnedOn: string
  // An Angehörige vermietet, für die Steuer (#96 PR 2, Anlage V Zeile 10)
  relative: boolean
  // Fälligkeit der Miete laut Vertrag (#334)
  rentDue: RentDueForm
  // Art der Miete und Ausschluss von Erhöhungen (#191); '' nicht angegeben.
  rentKind: RentKindChoice
  rentIncreaseExcluded: ExclusionChoice
  deposit: string
  depositStatus: DepositStatus
  // Form der Sicherheit (#228); '' keine Angabe.
  depositForm: DepositForm | ''
  notes: string
  // Nebenkostenmodell (#93)
  costModel: CostModel
  heatingModel: HeatingModel
  // Durchsicht S-2: welche Heizung der Mieter selbst betreibt; '' keine Angabe.
  selfSupplyKind: SelfSupplyKind | ''
  // #830: Hauswarttätigkeiten des Mieters und die mit der Miete verrechnete Vergütung je Monat
  caretakerTasks: CaretakerTaskRow[]
  caretakerFees: { from: string; amount: string }[]
  // #982: Kleinreparaturklausel
  smallRepair: SmallRepairClauseForm
  // Die Marke des Stands, aus dem das Formular gefüllt wurde (Laienprobe B1, shared/tenancyStamp.ts).
  stamp?: string
}

const EMPTY_UNIT: UnitForm = EMPTY_UNIT_FORM
// #881: Das Wort einer Einheit im Formular nach ihrer Art von heute (Umbau eingerechnet); ein Zimmer nach seiner Wohnung.
const formUnitWord = (units: readonly Unit[], f: Pick<UnitForm, 'kind' | 'kindChanges' | 'parentUnitId'>): UnitWord =>
  unitWordAt(units, { kind: f.kind || null, kindChanges: f.kindChanges, parentUnitId: f.parentUnitId || null }, localToday())
// „Wohnung anlegen“, „Stellplatz anlegen“: wie der Knopf, der das Fenster öffnet (#991, S46)
const newUnitTitle = (w: UnitWord): string => `${w.noun} anlegen`

// Was die Meldung „inzwischen an anderer Stelle geändert“ an der Wohnung beim Namen nennt (staleRecord.ts).
const UNIT_STALE_FIELDS: StaleFields = { name: 'Name', areaM2: 'Wohnfläche', rooms: 'Zimmer', floor: 'Etage', address: 'Anschrift des Eingangs', propertyId: 'Objekt', kind: 'Art der Einheit', features: 'Merkmale', vacancyRents: 'Leerstandsmiete', lockKeys: 'Schlüssel' }

// Form der Sicherheit (#228) als Auswahl: jeder Wert, den das Formular halten kann, steht in der Liste.
const DEPOSIT_FORM_OPTIONS: readonly { value: DepositForm | ''; label: string }[] = [
  { value: '', label: 'keine Angabe' },
  ...(['account', 'pledged', 'guarantee', 'other'] as const).map((value) => ({ value, label: DEPOSIT_FORM_LABELS[value] })),
]

// Leere erweiterte Mieter-Felder - bei „neu“ und (mit Werten) beim Bearbeiten verwendet
const EMPTY_TENANCY_EXTRA = {
  tenantNumber: '',
  paymentMethod: 'ueberweisung' as PaymentMethod,
  email: '', phone: '', correspondenceAddress: '', letterSalutation: '', iban: '', contractDate: '', returnedOn: '', relative: false, deposit: '', depositStatus: 'offen' as DepositStatus, depositForm: '' as DepositForm | '', notes: '',
  costModel: 'settlement' as CostModel, heatingModel: 'settlement' as HeatingModel, selfSupplyKind: '' as SelfSupplyKind | '',
  flatRates: [] as { from: string; amount: string }[],
  heatingPrepayments: [] as { from: string; amount: string }[],
  // Stellplatz am Mietverhältnis (#829)
  ...parkingFormOf({}),
  // Umsatzsteuer (#316): Bestätigung je Jahr für das laufende Jahr
  vat: vatFormOf({}, new Date().getFullYear()),
  caretakerTasks: [] as CaretakerTaskRow[],
  caretakerFees: [] as { from: string; amount: string }[],
  smallRepair: EMPTY_SMALL_REPAIR_CLAUSE,
  rentDue: EMPTY_RENT_DUE,
  rentKind: '' as RentKindChoice,
  rentIncreaseExcluded: '' as ExclusionChoice,
}


// Formular aus einem gespeicherten Mietverhältnis füllen; auch „Hier beheben →“ öffnet es so (#142).
function tenancyToForm(t: Tenancy): TenancyForm {
  return {
    id: t.id,
    unitId: t.unitId,
    tenantName: t.tenantName,
    personHistory: personStages(t).map((p) => ({
      from: p.from,
      persons: String(p.persons),
    })),
    start: t.start,
    end: t.end ?? '',
    baseRents: (t.baseRents ?? []).map((p) => ({
      from: scheduleMonthText(p.from),
      amount: (p.monthlyCents / 100).toLocaleString('de-DE', { minimumFractionDigits: 2 }),
      ...rentRowExtraOf(p),
    })),
    prepayments: t.prepayments.map((p) => ({
      from: scheduleMonthText(p.from),
      amount: (p.monthlyCents / 100).toLocaleString('de-DE', { minimumFractionDigits: 2 }),
    })),
    tenantNumber: t.tenantNumber ?? '',
    paymentMethod: paymentMethodOf(t),
    email: t.email ?? '',
    phone: t.phone ?? '',
    correspondenceAddress: t.correspondenceAddress ?? '',
    letterSalutation: t.letterSalutation ?? '',
    iban: ibanToInput(t.iban),
    contractDate: t.contractDate ?? '',
    returnedOn: t.returnedOn ?? '',
    relative: t.relative === true,
    rentDue: rentDueFormOf(t),
    rentKind: t.rentKind ?? '',
    rentIncreaseExcluded: exclusionOf(t.rentIncreaseExcluded),
    deposit: t.depositCents != null ? (t.depositCents / 100).toLocaleString('de-DE', { minimumFractionDigits: 2 }) : '',
    depositStatus: t.depositStatus ?? 'offen',
    depositForm: t.depositForm ?? '',
    notes: t.notes ?? '',
    costModel: t.costModel ?? 'settlement',
    heatingModel: t.heatingModel ?? 'settlement',
    selfSupplyKind: t.selfSupplyKind ?? '',
    flatRates: (t.flatRates ?? []).map((p) => ({
      from: scheduleMonthText(p.from),
      amount: (p.monthlyCents / 100).toLocaleString('de-DE', { minimumFractionDigits: 2 }),
    })),
    heatingPrepayments: (t.heatingPrepayments ?? []).map((p) => ({
      from: scheduleMonthText(p.from),
      amount: (p.monthlyCents / 100).toLocaleString('de-DE', { minimumFractionDigits: 2 }),
    })),
    ...parkingFormOf(t),
    vat: vatFormOf(t, new Date().getFullYear()),
    caretakerTasks: (t.caretakerTasks ?? []).map((x) => ({ task: x.task, from: scheduleMonthText(x.from), until: x.until === undefined ? '' : scheduleMonthText(x.until) })),
    caretakerFees: (t.caretakerFees ?? []).map((p) => ({
      from: scheduleMonthText(p.from),
      amount: (p.monthlyCents / 100).toLocaleString('de-DE', { minimumFractionDigits: 2 }),
    })),
    smallRepair: smallRepairClauseFormOf(t.smallRepair),
    stamp: tenancyStamp(t),
  }
}

// Die Karten der Seite, zu denen ein Sprung führen kann (#554)
const STAMMDATEN_SECTIONS = ['units', 'tenancies'] as const

// #1128, Schritt 3: „Belegung“ und „Müllmeldung“ sind Berichte der Seite „Berichte“ (vorher Fenster dieses Reiters); die
// Knöpfe führen hinein.
function UnitReportButtons({ onNavigate }: { onNavigate: (tab: NavTarget) => void }) {
  return (
    <>
      <button type="button" className="btn secondary" onClick={() => onNavigate('berichte:occupancy')}>Belegung ansehen</button>
      <button type="button" className="btn secondary" onClick={() => onNavigate('berichte:wasteReport')}>Müllmeldung ansehen</button>
    </>
  )
}

export default function Stammdaten({ units, tenancies, settings, reload, onNavigate, focus: jumpFocus, onFocusDone }: Props) {
  // Reiter (#991, Schritt 3). Ohne Wohnung beginnt die Seite beim Objekt, sonst bei den Mietverhältnissen. Ein Sprung
  // öffnet erst den Reiter seines Ziels; die Empfänger bekommen ihn erst, wenn er offen ist (sonst rollten sie in ein
  // verborgenes Panel oder verbrauchten ihn, bevor es eingehängt ist).
  // Platz im Seitenkopf für den Knopf der Karte „Heizung“ (TabActions.tsx)
  const [headSlot, setHeadSlot] = useState<HTMLElement | null>(null)
  const [tab, setTab] = useStoredTab<StammdatenTab>('mietfuchs.stammdaten.reiter', STAMMDATEN_TABS, units.length === 0 ? 'objekt' : 'mietverhaeltnisse', { page: 'stammdaten' })
  const wantedTab = stammdatenTabOf(jumpFocus)
  useEffect(() => { if (wantedTab !== null) setTab(wantedTab) }, [jumpFocus, wantedTab, setTab])
  const focus = wantedTab === null || wantedTab === tab ? jumpFocus : null
  const toast = useToast()
  // Kein doppeltes Speichern (Durchsicht S1): `busy` an Fenster und Knopf, ein zweiter Aufruf fällt weg.
  const saving = useSaving()
  const confirm = useConfirm()
  const { property, properties } = useProperty()
  const propertyId = property?.id
  const [unitForm, setUnitForm] = useState<UnitForm | null>(null)
  // Der Stand der Wohnung beim Öffnen des Formulars, als `ifUnchanged` beim Speichern (staleRecord.ts).
  // Die Liste hält die App und lädt sie nur auf Zuruf; beim Öffnen holt das Formular deshalb den Stand von jetzt.
  const seenUnit = useSeenRecord(unitForm?.id, units, {
    load: () => api<Unit[]>(withProperty('/api/units', propertyId)),
    adopt: (now) => {
      setUnitForm(unitToForm(now))
      reload().catch(() => { /* das Formular zeigt den Stand schon */ })
    },
  })
  const [tenForm, setTenForm] = useState<TenancyForm | null>(null)
  // Die vergebenen Mieternummern aller Objekte (#902), geladen, sobald das Formular aufgeht.
  const tenantNumbers = useTenantNumbers(tenForm !== null)
  const { features: usedFeatures, reload: reloadFeatures } = useUnitFeatures(units)
  // Die geltenden Rechnungen des bearbeiteten Mietverhältnisses (#316, Durchsicht Recht S1-7, R1): Mit einer Rechnung mit
  // Steuer für Monate ab dem Ende fragt das Formular nach dem Grund (Frage 11, `issuedAfterOf`).
  const [tenInvoices, setTenInvoices] = useState<{ id: string; invoices: TenancyInvoiceInfo[] } | null>(null)
  const tenFormId = tenForm?.id
  useEffect(() => {
    if (tenFormId === undefined) return
    let live = true
    api<TenancyInvoiceInfo[]>(`/api/tenancies/${encodeURIComponent(tenFormId)}/invoices`)
      .then((invoices) => { if (live) setTenInvoices({ id: tenFormId, invoices: Array.isArray(invoices) ? invoices : [] }) })
      .catch(() => { /* ohne Archiv fragt das Formular wie ohne Rechnung */ })
    return () => { live = false }
  }, [tenFormId])
  const [wizardFor, setWizardFor] = useState<Tenancy | null>(null)
  // Der Name des neuen Mieters, wenn der Mieterwechsel aus dem Formular kam („Mieterwechsel stattdessen“)
  const [wizardName, setWizardName] = useState('')
  // Der Mieterwechsel ist gespeichert, aber die Ansicht ließ sich nicht neu laden (#150).
  const [staleAfterChange, setStaleAfterChange] = useState(false)
  // Die Fehler der beiden Seitenfenster, im Fuß des Fensters (#346, Schritt 3)
  const unitErrors = useFormError<UnitField>()
  const tenErrors = useFormError<TenancyField | VatField>()
  // Die Zählerarten des Objekts, für die Frage nach den Anschlüssen einer Einheit (#142).
  const [objectMeters, setObjectMeters] = useState<Meter[]>([])
  useEffect(() => {
    if (!propertyId) return
    let alive = true
    void api<Meter[]>(withProperty('/api/meters', propertyId))
      .then((all) => { if (alive) setObjectMeters(all) })
      .catch(() => { if (alive) setObjectMeters([]) })
    return () => { alive = false }
  }, [propertyId])
  // Die Kautionsbuchungen des Objekts (#228), einmal geladen und je Mietverhältnis gefiltert; nach jeder Buchung neu.
  const [depositEntries, setDepositEntries] = useState<DepositEntry[]>([])
  const [depositVersion, setDepositVersion] = useState(0)
  // Ob die Kautionsbuchungen und die Heizanlagen geladen sind (#758 K6): Scheitert das Laden, darf nichts gespeichert werden,
  // das von ihnen abhängt (die Löschfrage nennt sonst 0 Buchungen, der Mieterwechsel fragt die Heizvorauszahlung nicht ab).
  const [depositStock, setDepositStock] = useState<'loading' | 'ok' | 'failed'>('loading')
  const [plantsStock, setPlantsStock] = useState<'loading' | 'ok' | 'failed'>('loading')
  const depositStockRef = useRef(depositStock)
  depositStockRef.current = depositStock
  const plantsStockRef = useRef(plantsStock)
  plantsStockRef.current = plantsStock
  const [depositFor, setDepositFor] = useState<string | null>(null)
  // Die Akte (#192, #802, #1168) hält die App, sie öffnet sich von jeder Seite.
  const openFile = useOpenTenancyFile()
  // Die Notiz eines Mietverhältnisses zum Lesen (#886)
  const [noteFor, setNoteFor] = useState<string | null>(null)
  // Mieterhöhung (#191): das Seitenfenster mit der Rechnung je Mietverhältnis.
  const [rentIncreaseFor, setRentIncreaseFor] = useState<string | null>(null)
  // #1154: das Schreiben, zu dem das Fenster springt; nur für dieses eine Öffnen
  const [rentIncreaseJump, setRentIncreaseJump] = useState<string | null>(null)
  // Ratenvereinbarung (#988): das Seitenfenster mit den Vereinbarungen je Mietverhältnis.
  const [letterFor, setLetterFor] = useState<string | null>(null)
  const [lettersOpen, setLettersOpen] = useState(false)
  const [installmentsFor, setInstallmentsFor] = useState<string | null>(null)
  // Umsatzsteuer (#316, S1-4.4): Beträge brutto erfasster Staffeln auf netto umstellen.
  const [vatConvertFor, setVatConvertFor] = useState<string | null>(null)
  // „Hier beheben“ im Fenster „Mieterhöhung“, wenn die Art der Miete oder die Antwort zum Ausschluss fehlt: Das Formular
  // des Mietverhältnisses beginnt dann an der ersten fehlenden (`data-autofocus`, Drawer.tsx). Gilt nur für dieses eine Öffnen.
  const [rentJumpField, setRentJumpField] = useState<RentTenancyField | null>(null)
  // #886, Durchsicht S1: „Bearbeiten“ aus dem Lesen der Notiz und „Notiz bearbeiten“ der Akte klappen „Weitere Angaben …“
  // auf und beginnen im Notizfeld. Gilt nur für dieses eine Öffnen.
  const [noteJump, setNoteJump] = useState(false)
  // Die Eingaben des Fensters „Mieterhöhung“ über den Sprung hinweg (#793), nur im Speicher: Nach Speichern oder Abbrechen
  // des Mietverhältnisses öffnet das Fenster wieder mit ihnen; schließt es, sind sie weg.
  const [rentIncreaseKept, setRentIncreaseKept] = useState<{ tenancyId: string; kept: RentIncreaseKept } | null>(null)
  // Übersicht der Mieterhöhungen (#1067): offen oder nicht; ob das Fenster „Mieterhöhung“ aus ihr kam (dann kommt sie
  // beim Schließen zurück, auch über den Umweg „Hier beheben“); die Vergleichsmiete der Übersicht für diese Rückkehr.
  const [overviewOpen, setOverviewOpen] = useState(false)
  const [overviewReturn, setOverviewReturn] = useState(false)
  const [overviewComparison, setOverviewComparison] = useState('')
  // #1044: die Gruppe aus der Übersicht (gewählte Zeilen, Mindestbetrag); beim Schließen zurück in die Übersicht. Nach dem
  // Anlegen die Schreiben (`created`); `away`: das Fenster „Mieterhöhung“ eines davon ist offen, sein Schließen führt zur
  // Liste zurück (Durchsicht S10).
  const [group, setGroup] = useState<{ rows: RentIncreaseOverviewRow[]; minimum: number | null; created: RentIncreaseView[] | null; roundName: string | null; away: boolean } | null>(null)
  // #1154: die Ansicht der Runden aus der Übersicht; `away` wie bei der Gruppe: das Schreiben einer Zeile ist offen, sein Schließen führt zurück
  const [rounds, setRounds] = useState<{ roundId: string | null; away: boolean } | null>(null)
  const switchTo = useSwitchTo()
  const backToRentIncrease = (savedId: string | null) => {
    if (!rentIncreaseKept) return
    // Gespeichert wurde ein anderes Mietverhältnis: nicht zurück, die Eingaben gehören zu diesem.
    if (savedId !== null && savedId !== rentIncreaseKept.tenancyId) {
      setRentIncreaseKept(null)
      setOverviewReturn(false)
      setRounds(null)
      return
    }
    setRentIncreaseFor(rentIncreaseKept.tenancyId)
  }
  // „Mieterhöhung“ einer Zeile der Übersicht oder „Öffnen“ nach dem Anlegen einer Gruppe (#1044): das Fenster des
  // Mietverhältnisses, beim Schließen zurück in die Übersicht
  // `close` schließt das Fenster, aus dem es kommt, erst wenn es weitergeht (ein abgelehnter Wechsel lässt es offen).
  const openFromOverview = async (row: Pick<RentIncreaseOverviewRow, 'tenancyId' | 'propertyId' | 'propertyName'>, close: () => void, letter?: { increaseId: string; roundId?: string }) => {
    if (row.propertyId !== propertyId) {
      // Ein anderes Objekt: wechseln (fragt bei offenem Formular) und wie aus dem Cockpit springen
      if (!(await switchTo(row.propertyId, undefined))) return
      toast(`Objekt gewechselt: „${row.propertyName}“`, 'info')
      close()
      // Die Seite hängt mit dem Objekt neu ein: Der Rückweg reist mit dem Sprung (Durchsicht S4)
      onNavigate?.('stammdaten', { kind: 'rentIncrease', tenancyId: row.tenancyId, ...(letter ? { increaseId: letter.increaseId } : {}), back: { comparison: overviewComparison, ...(letter?.roundId !== undefined ? { roundId: letter.roundId } : {}) } })
      return
    }
    close()
    setOverviewReturn(true)
    setRentIncreaseFor(row.tenancyId)
  }
  const tenFormOpen = tenForm !== null
  // „Mieterwechsel stattdessen“ (#991 Schritt 3, Durchsicht): erst die Heizanlagen (scheitert das, bleibt das Formular
  // stehen), dann fragen, wenn außer dem Namen etwas geändert ist; der eingetippte Name wird der neue Mieter. Kam das
  // Formular aus dem Fenster „Mieterhöhung“, gehen dessen Eingaben nicht zurück: Ein Mieterwechsel ist keine Erhöhung.
  const switchToTenantChange = async (t: Tenancy, form: TenancyForm) => {
    if (!(await plantsReady())) return
    const shown = (f: TenancyForm) => ({ ...f, tenantName: '', iban: normalizeIban(f.iban) })
    if (!sameDraft(shown(form), shown(tenancyToForm(t))) && !(await confirm({
      title: 'Änderungen verwerfen?',
      message: 'Außer dem Namen haben Sie in diesem Formular etwas geändert. Für den Mieterwechsel wird das Formular geschlossen, ohne zu speichern.',
      confirmLabel: 'Verwerfen',
      danger: true,
    }))) return
    tenErrors.clear()
    setTenForm(null)
    setRentIncreaseKept(null)
    setWizardName(form.tenantName.trim())
    setWizardFor(t)
  }
  // #765: Welche Staffeln unter der Frage nach den Nebenkosten stehen; die Vorauszahlung mit einer leeren Zeile, wenn keine
  // gespeichert ist (vorher stand dann nur „+ Erhöhung ab Monat …“).
  const groups = tenForm ? amountGroups(tenForm) : null
  const preRows = tenForm && tenForm.prepayments.length > 0 ? tenForm.prepayments : [{ from: '', amount: '' }]
  useEffect(() => { if (!tenFormOpen) { setRentJumpField(null); setNoteJump(false) } }, [tenFormOpen])
  // Für die Aufstellung zum Auszug: letzte Abrechnung und Ausstehendes je Mietverhältnis.
  const [depositInfo, setDepositInfo] = useState<DepositStatementInfo[]>([])
  useEffect(() => {
    if (!propertyId || depositFor === null) return
    let alive = true
    void api<DepositStatementInfo[]>(withProperty('/api/deposit-entries/statements', propertyId))
      .then((all) => { if (alive) setDepositInfo(Array.isArray(all) ? all : []) })
      .catch(() => { if (alive) setDepositInfo([]) })
    return () => { alive = false }
  }, [propertyId, depositFor, depositVersion])
  useEffect(() => {
    if (!propertyId) { setDepositStock('ok'); return }
    let alive = true
    void api<DepositEntry[]>(withProperty('/api/deposit-entries', propertyId))
      .then((all) => { if (alive) { setDepositEntries(Array.isArray(all) ? all : []); setDepositStock('ok') } })
      .catch(() => { if (alive) setDepositStock('failed') })
    return () => { alive = false }
  }, [propertyId, depositVersion, tenancies])
  // Die Kostenpositionen des Objekts: Eine Wohnung, die eine als Empfänger nennt, kann kein Zimmer bekommen (#573).
  const [objectCosts, setObjectCosts] = useState<CostItem[]>([])
  useEffect(() => {
    if (!propertyId) return
    let alive = true
    void api<CostItem[]>(withProperty('/api/costItems', propertyId))
      .then((all) => { if (alive) setObjectCosts(Array.isArray(all) ? all : []) })
      .catch(() => { if (alive) setObjectCosts([]) })
    return () => { alive = false }
  }, [propertyId])
  // Die Heizanlagen (Heizung PR 5): Rechnet die Anlage einer Wohnung die Heizkosten getrennt ab, fragen
  // Mietverhältnis und Mieterwechsel die Heizvorauszahlung mit ab (Durchsicht von #231).
  const [plants, setPlants] = useState<HeatingPlant[]>([])
  const [plantsVersion, setPlantsVersion] = useState(0)
  useEffect(() => {
    if (!propertyId) { setPlantsStock('ok'); return }
    let alive = true
    void api<HeatingPlant[]>(withProperty('/api/heating-plants', propertyId))
      .then((all) => { if (alive) { setPlants(Array.isArray(all) ? all : []); setPlantsStock('ok') } })
      .catch(() => { if (alive) setPlantsStock('failed') })
    return () => { alive = false }
  }, [propertyId, plantsVersion])
  // Laienprobe B1: Das Einschalten der getrennten Heizkostenabrechnung teilt die Staffeln der
  // Mietverhältnisse auf, ein Wechsel des Zeitraums schreibt ihre Jahreskorrekturen neu. Danach lädt
  // die Seite beides neu; sonst zeigte das Formular den alten Stand und schriebe ihn beim Speichern zurück.
  async function afterHeatingOrPeriodChange() {
    setPlantsVersion((v) => v + 1)
    await reload()
  }
  // „Hier beheben →“ aus der Abrechnung (#142): die betroffene Wohnung oder das Mietverhältnis öffnen.
  // Vorher der Fokus auf das ✎ der Wohnung, damit er beim Schließen dorthin zurückkehrt (Durchsicht zu #554).
  // #1051: Die Zeile bleibt sichtbar, auch wenn Suche oder Filter sie gerade ausblenden (Sprung, eben gespeichert)
  const [pinnedUnit, setPinnedUnit] = useState<{ id: string; reveal?: boolean; focus?: boolean } | null>(null)
  // Das Fenster öffnet erst, wenn die Karte das ✎ der wieder gezeigten Zeile fokussiert hat (Integrationsdurchsicht S1)
  const jumpUnit = useRef<Unit | null>(null)
  useFocusTarget(focus, 'unit', units, (u) => u.id, (u) => {
    // Ein Sprung nimmt Suche und Filter zurück (Entwurf; Durchsicht M1), Speichern hält die Zeile nur fest
    jumpUnit.current = u
    setPinnedUnit({ id: u.id, reveal: true, focus: true })
  }, onFocusDone)
  const openJumpedUnit = (id: string) => {
    const u = jumpUnit.current
    jumpUnit.current = null
    if (u === null || u.id !== id) return
    unitErrors.clear()
    setUnitForm(unitToForm(u))
  }
  // Laufende und künftige oben, beendete eingeklappt darunter (tenancyList.ts). Ein Sprung zu einem früheren
  // Mietverhältnis klappt den Abschnitt auf; die Zeile wird markiert und ihr ✎ bekommt den Fokus, bevor das Fenster
  // aufgeht, damit er beim Schließen dorthin zurückkehrt (`FocusTenancyRow`).
  const { current: currentTenancies, former: formerTenancies } = useMemo(() => splitTenancies(tenancies, localToday()), [tenancies])
  const [formerOpen, setFormerOpen] = useState(false)
  // #1051: Sortierung und Suche für beide Tabellen; ohne Sortierung die Reihenfolge aus tenancyList.ts
  const tenancySpec = useMemo(() => tenancyTableSpec(units, localToday()), [units])
  const tenancyView = useTableView({ id: 'mietverhaeltnisse', rows: tenancies, spec: tenancySpec })
  const inViewOrder = (list: Tenancy[]): Tenancy[] => {
    if (tenancyView.state.sort === null) return list
    const ids = new Set(list.map((t) => t.id))
    return tenancyView.rows.filter((t) => ids.has(t.id))
  }
  const currentShown = currentTenancies.filter((t) => tenancyView.isShown(t.id)).length
  const formerShown = formerTenancies.filter((t) => tenancyView.isShown(t.id)).length
  // Ein Treffer unter den früheren klappt sie auf, einmal je Suche und Filter: Wer von Hand zuklappt, behält das bis zum nächsten.
  const openedFor = useRef('')
  const tenancyWanted = [tenancyView.state.query.trim(), ...tenancyView.state.filters.filter((f) => f === 'former')].filter((x) => x !== '').join('|')
  useEffect(() => {
    if (tenancyWanted === '' || tenancyWanted === openedFor.current || formerShown === 0) return
    openedFor.current = tenancyWanted
    setFormerOpen(true)
  }, [tenancyWanted, formerShown])
  const [jump, setJump] = useState<{ id: string } | null>(null)
  const scrollToFocus = useScrollToFocus()
  // Nach dem Speichern oder einem Mieterwechsel (Durchsicht K3): Wandert die Zeile unter „Frühere“, wird sie neu
  // eingehängt, und der Fokus, den das Fenster an ihr ✎ zurückgab, fiele auf body. Der Abschnitt klappt dann auf, und
  // das ✎ der Zeile bekommt den Fokus; bleibt sie oben und hat nichts den Fokus, ebenso, nur ohne Markierung.
  const savedRef = useRef<string | null>(null)
  useEffect(() => {
    const id = savedRef.current
    if (id === null) return
    savedRef.current = null
    if (formerTenancies.some((t) => t.id === id)) {
      setFormerOpen(true)
      setJump({ id })
      return
    }
    const active = document.activeElement
    if (active === null || active === document.body) focusTenancyEdit(id)
  }, [formerTenancies])
  const openTenancy = (t: Tenancy) => {
    tenancyView.pin(t.id)
    if (formerTenancies.some((f) => f.id === t.id)) setFormerOpen(true)
    setJump({ id: t.id })
    scrollToFocus()
    tenErrors.clear()
    setTenForm(tenancyToForm(t))
  }
  useFocusTarget(focus, 'tenancy', tenancies, (t) => t.id, (t) => { tenancyView.reveal(); openTenancy(t) }, onFocusDone)
  // „Wohnung anlegen“ und „Mietverhältnis anlegen“ aus Cockpit, Abrechnung und Leerzustand (#554): dasselbe Formular wie
  // der Knopf der Karte. Ohne Wohnung bleibt das Mietverhältnis gesperrt wie dort; die Karte nennt dann den Grund.
  const newUnit = () => { unitErrors.clear(); setUnitForm({ ...EMPTY_UNIT }) }
  const newTenancy = () => { tenErrors.clear(); setTenForm({ unitId: defaultTenancyUnitId(units.filter((u) => !flats.has(u.id)), tenancies, localToday()), tenantName: '', personHistory: [{ from: '', persons: '' }], start: '', end: '', baseRents: [{ from: '', amount: '', ...EMPTY_RENT_EXTRA, reason: 'agreement' }], prepayments: [{ from: '', amount: '' }], ...EMPTY_TENANCY_EXTRA }) }
  // Der Fokus vorher auf den Knopf der Karte, wie oben auf das ✎ der Wohnung
  const newUnitButton = useRef<HTMLButtonElement>(null)
  const newTenancyButton = useRef<HTMLButtonElement>(null)
  // „Wohnungen einlesen“ (#1019) und was sich dabei nicht lesen ließ
  const [importingUnits, setImportingUnits] = useState(false)
  const [unitsNotRead, setUnitsNotRead] = useState<NotRead | null>(null)
  // „Mietverhältnisse einlesen“ (#695): das Seitenfenster mit der Vorschau des Servers.
  const [importingTenancies, setImportingTenancies] = useState(false)
  // Sprung aus dem Cockpit (#228): das Seitenfenster der Kaution öffnen, sobald das Mietverhältnis geladen ist.
  useEffect(() => {
    if (focus?.kind !== 'deposit' || !tenancies.some((t) => t.id === focus.tenancyId)) return
    setDepositFor(focus.tenancyId)
    onFocusDone?.()
  }, [focus, tenancies, onFocusDone])
  // „Notiz bearbeiten“ in der Akte (#1168): das Formular, aufgeklappt mit dem Fokus auf der Notiz.
  useEffect(() => {
    if (focus?.kind !== 'tenancyNote') return
    const t = tenancies.find((x) => x.id === focus.tenancyId)
    if (!t) return
    tenancyView.reveal()
    setNoteJump(true)
    openTenancy(t)
    onFocusDone?.()
  })
  // Ebenso das Fenster „Ratenvereinbarung“ (#1036).
  useEffect(() => {
    if (focus?.kind !== 'installments' || !tenancies.some((t) => t.id === focus.tenancyId)) return
    setInstallmentsFor(focus.tenancyId)
    onFocusDone?.()
  }, [focus, tenancies, onFocusDone])
  // Ebenso das Fenster „Brief schreiben“ (#1226).
  useEffect(() => {
    if (focus?.kind !== 'letter' || !tenancies.some((t) => t.id === focus.tenancyId)) return
    setLetterFor(focus.tenancyId)
    onFocusDone?.()
  }, [focus, tenancies, onFocusDone])
  // Ebenso das Fenster „Mieterhöhung“ (#191, PR 4).
  useEffect(() => {
    if (focus?.kind !== 'rentIncrease' || !tenancies.some((t) => t.id === focus.tenancyId)) return
    setRentIncreaseFor(focus.tenancyId)
    setRentIncreaseJump(focus.increaseId ?? null)
    // #1067, Durchsicht S4: aus der Übersicht eines anderen Objekts, dorthin zurück
    // #1154: aus einer Runde erst in sie; ihr „Schließen“ führt in die Übersicht
    if (focus.back) {
      if (focus.back.roundId !== undefined) setRounds({ roundId: focus.back.roundId, away: true })
      else setOverviewReturn(true)
      setOverviewComparison(focus.back.comparison)
    }
    onFocusDone?.()
  }, [focus, tenancies, onFocusDone])
  // #1099: „Mieterhöhungen im Überblick“ aus der Seite „Berichte“, nur mit einem Mietverhältnis wie der Knopf
  const overviewButton = useRef<HTMLButtonElement>(null)
  // #1099 C1: Ohne Mietverhältnis fehlt der Knopf; der Sprung wird dann ohne Fenster verbraucht und hängt nicht.
  useDrawerTarget(focus, 'rentIncreaseOverview', true, () => { if (tenancies.length > 0) { focusOpener(overviewButton.current); setOverviewOpen(true) } }, onFocusDone)
  useNewTarget(focus, 'unit', true, () => { focusOpener(newUnitButton.current); newUnit() }, onFocusDone)
  useNewTarget(focus, 'tenancy', true, () => { if (units.length > 0) { focusOpener(newTenancyButton.current); newTenancy() } }, onFocusDone)
  // „Nutzung prüfen“, „Anteile eintragen“ (mehrere Wohnungen) und „Stammdaten prüfen“, „Anschrift eintragen“ (mehrere
  // Mietverhältnisse) aus dem Cockpit: zur Karte (#554).
  const jumpAt = useSectionJump(focus, STAMMDATEN_SECTIONS, true, onFocusDone)
  const manageTemplates = onNavigate && (() => onNavigate('einstellungen', LETTER_TEMPLATES_TARGET))

  async function saveUnit() {
    if (!unitForm) return
    const built = buildUnitBody(unitForm, units.find((u) => u.id === unitForm.id)?.propertyId)
    if ('problems' in built) {
      unitErrors.report(built.problems)
      return
    }
    unitErrors.clear()
    // #1615: ein bewohntes Zimmer mit 0 m²
    const areaQuestion = roomAreaQuestion(unitForm, units)
    if (areaQuestion && !(await confirm(areaQuestion))) {
      // „Fläche eintragen“ und Esc führen ins Feld; die Rückfrage gab den Fokus dem Knopf „Speichern“ zurück.
      const field = document.getElementById(unitErrors.idFor('areaM2'))
      field?.scrollIntoView?.({ block: 'center' })
      field?.focus({ preventScroll: true })
      return
    }
    const editing = !!unitForm.id
    const body = JSON.stringify({ ...built.body, ...(editing ? ifUnchanged(seenUnit.current) : {}) })
    // Wechselt die Wohnung das Objekt (#180), fragt die Seite vorher, was mitwandert.
    const saved = units.find((u) => u.id === unitForm.id)
    // #881: die Einheit nach ihrer Art, wie sie gespeichert wird
    const unitWord = formUnitWord(units, unitForm)
    const move = saved ? unitMoveQuestion({
      name: unitForm.name.trim(), from: saved.propertyId, to: unitForm.propertyId, tenancies: tenancies.filter((t) => t.unitId === saved.id).length,
      address: unitForm.address,
    }, properties, unitWord) : null
    if (move && !(await confirm(move))) return
    // Lehnt der Server ab (#146), bleibt der Dialog offen und zeigt seinen Satz.
    try {
      if (editing) {
        const put = (sent: string) => api(withProperty(`/api/units/${unitForm.id}`, propertyId), { method: 'PUT', body: sent })
        try {
          await put(body)
        } catch (e) {
          // #1119: Am neuen Objekt steht ein anderer Mieteinzug; der Server nennt, was danach offen steht.
          if (!(e instanceof ApiError && e.status === 409 && e.data.question === 'rentElsewhere')) throw e
          if (!(await confirm({ title: 'Mieten am neuen Objekt', message: e.message, confirmLabel: 'Trotzdem verschieben', cancelLabel: 'Abbrechen' }))) return
          await put(JSON.stringify({ ...built.body, ...ifUnchanged(seenUnit.current), confirmRentElsewhere: true }))
        }
      }
      else {
        // #1051, Integrationsdurchsicht S3: Die neue Wohnung bleibt zu sehen, auch unter Suche oder Filter.
        const created = await api<{ id?: unknown } | null>(withProperty('/api/units', propertyId), { method: 'POST', body })
        if (typeof created?.id === 'string') setPinnedUnit({ id: created.id })
        else { setPinnedUnit({ id: '', reveal: true }); toast('Suche und Filter sind zurückgesetzt, damit Sie die neue Einheit sehen.') }
      }
    } catch (e) {
      unitErrors.show(staleText(e, seenUnit.current, UNIT_STALE_FIELDS) ?? errorText(e))
      // Abgelehnt, weil der Stand älter ist: Die Liste lädt neu, damit das erneut geöffnete Formular den von jetzt zeigt.
      if (isStale(e)) reload().catch(() => { /* die Meldung im Fenster steht schon */ })
      return
    }
    // Vor dem Neuladen verglichen, danach gäbe es den Begriff schon
    const created = createdFeaturesText(unitForm, [...usedFeatures.map((f) => f.name), ...units.flatMap((u) => u.features ?? [])])
    const also = created === null ? '' : ` ${created}`
    setUnitForm(null)
    await reload()
    if (move) {
      const target = unitPropertyOptions(properties, unitForm.propertyId).find((o) => o.id === unitForm.propertyId)?.name ?? ''
      toast(`${unitWord.noun} „${unitForm.name.trim()}“ steht jetzt im Objekt „${target}“. Dort finden Sie ${unitWord.gender === 'f' ? 'sie' : unitWord.gender === 'm' ? 'ihn' : 'es'}, wenn Sie das Objekt in der Seitenleiste wählen.${also}`)
      return
    }
    toast(`${unitWord.noun} „${unitForm.name.trim()}“ ${editing ? 'gespeichert' : 'angelegt'}.${also}`)
  }

  // Die zuletzt abgeschlossenen Abrechnungen (Betriebskosten, getrennte Heizkosten), die eines der Mietverhältnisse
  // nennen, für die Löschfragen; `null`, wenn die Antwort ausbleibt.
  async function closedLabelsOf(tenancyIds: ReadonlySet<string>): Promise<string[] | null> {
    const info = await api<DepositStatementInfo[]>(withProperty('/api/deposit-entries/statements', propertyId)).catch(() => null)
    if (!Array.isArray(info)) return null
    const labels = info.filter((i) => tenancyIds.has(i.tenancyId)).flatMap((i) => [...(i.last ? [i.last.label] : []), ...(i.lastHeating ? [`Heizkosten ${i.lastHeating.label}`] : [])])
    return [...new Set(labels)]
  }

  // Was von einem Bestand abhängt, den die Seite nicht laden konnte, wird nicht gespeichert: ein Satz mit „Erneut versuchen“ (#758 K6)
  async function stockReady(what: string, current: () => 'loading' | 'ok' | 'failed', retry: () => void): Promise<boolean> {
    // Noch am Laden: kurz abwarten (ein Klick im selben Augenblick), dann gilt es als nicht geladen
    for (let waited = 0; current() === 'loading' && waited < 3000; waited += 50) await new Promise((r) => setTimeout(r, 50))
    if (current() === 'ok') return true
    const again = await confirm({
      title: `${what} nicht geladen`,
      message: `${what} ließen sich nicht laden. Solange sie fehlen, speichert Mietfuchs hier nichts, was von ihnen abhängt, damit nichts Falsches gespeichert wird.`,
      confirmLabel: 'Erneut versuchen',
      cancelLabel: 'Abbrechen',
    })
    if (again) retry()
    return false
  }
  const depositsReady = () => stockReady('Die Kautionsbuchungen', () => depositStockRef.current, () => { setDepositStock('loading'); setDepositVersion((v) => v + 1) })
  // Das Fenster „Kaution führen“ öffnet nur mit geladenen Buchungen: Ohne sie stünden alle Raten als überfällig da, und
  // „Eingang erfassen“ lüde zur zweiten Buchung ein (Gegenprüfung #1142).
  useEffect(() => {
    if (depositFor === null || depositStock !== 'failed') return
    let again = false
    void stockReady('Die Kautionsbuchungen', () => depositStockRef.current, () => { again = true; setDepositStock('loading'); setDepositVersion((v) => v + 1) })
      .then(() => { if (!again) setDepositFor(null) })
  }, [depositFor, depositStock])
  const plantsReady = () => stockReady('Die Heizanlagen', () => plantsStockRef.current, () => { setPlantsStock('loading'); setPlantsVersion((v) => v + 1) })

  // Gelöscht wird im Fenster „Wohnung bearbeiten“ (#991): Sperre und Fehler stehen in dessen Sammelmeldung
  async function deleteUnit(u: Unit) {
    if (!(await depositsReady())) return
    // Was mitgelöscht wird, mit Anzahl (#142); ohne Antwort die vollständige Liste ohne Zahlen.
    const deps = await api<UnitDependents>(`/api/units/${u.id}/dependents`).catch(() => null)
    // #881: die Einheit nach ihrer Art von heute
    const unitWord = unitWordAt(units, u, localToday())
    const blocked = unitDeleteBlocked(deps, unitWord)
    if (blocked) {
      unitErrors.show(blocked)
      return
    }
    // Kautionsbuchungen und abgeschlossene Abrechnungen ihrer Mietverhältnisse, aus dem, was die Seite kennt.
    const mine = new Set(tenancies.filter((t) => t.unitId === u.id).map((t) => t.id))
    const closed = mine.size === 0 ? [] : await closedLabelsOf(mine)
    // Dokumente (#802, Entwurf 5.1a): Voreinstellung behalten; „mitlöschen“ fragt eigens.
    const docChoice = deps ? documentsOnDelete('unit', deps, unitWord) : null
    let withDocuments = false
    const ok = await confirm({
      title: `${unitWord.noun} „${u.name}“ löschen?`,
      message: unitDeleteMessage(deps, { depositEntries: depositEntries.filter((e) => mine.has(e.tenancyId)).length, closed: closed ?? [] }, unitWord),
      confirmLabel: docChoice ? 'Löschen, Dokumente behalten' : 'Löschen',
      danger: true,
      ...(docChoice?.deleteLabel ? { alternativeLabel: docChoice.deleteLabel, onAlternative: () => { withDocuments = true } } : {}),
    })
    if (!ok && !withDocuments) return
    if (withDocuments && docChoice && !(await confirm({ title: 'Dokumente mitlöschen?', message: `${docChoice.deleteMessage} ${DELETE_UNDO}`, confirmLabel: 'Mit Dokumenten löschen', danger: true }))) return
    try {
      await api(withProperty(`/api/units/${u.id}${withDocuments ? '?documents=delete' : ''}`, propertyId), { method: 'DELETE' })
    } catch (e) {
      unitErrors.show(errorText(e))
      return
    }
    unitErrors.clear()
    setUnitForm(null)
    await reload()
    toast(`${unitWord.noun} „${u.name}“ gelöscht.`)
  }

  async function saveTenancy() {
    if (!tenForm) return
    // Ein bestehendes Mietverhältnis hängt am Stand der Kautionsbuchungen (depositStatus, #228), aber nur mit Kaution: Ohne
    // Höhe sendet das Formular keinen Stand, der von ihnen abhängt (wie `depositStatus` im Rumpf unten; Nachprüfung #763).
    if (tenForm.id !== undefined && tenForm.deposit.trim() !== '' && !(await depositsReady())) return
    // Jede fehlende Pflichtangabe mit ihrem Feld (#346, Schritt 3); vorher „Bitte Mieter, Wohnung und
    // Einzugsdatum prüfen.“ für alle drei zusammen (UI-Durchsicht M5).
    // #880: die Art der Einheit am Einzug, wie für die Grenze der Kaution; ohne Wohnzweck ist die Personenzahl keine Pflicht.
    const startKind = unitKindAtStart(units, tenForm.unitId, tenForm.start, localToday())
    // #881: Meldungen und Rückfragen nennen die Einheit nach ihrer Art, wie die Beschriftung des Felds.
    const unitWord = tenancyUnitWord(units, tenForm.unitId, tenForm.start, localToday())
    const missing = [...tenancyRequired(tenForm, tenancies.find((t) => t.id === tenForm.id), startKind, unitWord), ...rentDueProblems(tenForm.rentDue)]
    if (missing.length > 0) {
      tenErrors.report(missing)
      return
    }
    const setError = tenErrors.set
    const persons = buildPersonHistory(tenForm.personHistory, tenForm.start, startKind)
    if ('error' in persons) {
      setError(persons.error)
      return
    }
    const { personHistory } = persons
    // Nur die erste Zeile einer Staffel gilt ohne Monat ab Einzug (Durchsicht von #287, tenancyModel.ts).
    // Die Angaben aller Staffeln auf einmal, je an ihrem Feld (#346, Schritt 5).
    const rents = buildSchedule(tenForm.baseRents, tenForm.start, 'baseRent')
    const pre = buildSchedule(tenForm.prepayments, tenForm.start, 'prepayment')
    const flat = buildSchedule(showsFlatRates(tenForm.costModel, tenForm.heatingModel) ? tenForm.flatRates : [], tenForm.start, 'flatRate')
    // Heizung PR 5: die Heizstaffel neben der übrigen Vorauszahlung (nach dem Aufteilen, Entwurf 3.1).
    const heat = buildSchedule(tenForm.heatingPrepayments, tenForm.start, 'heatingPrepayment')
    // #829: der Stellplatz, als eigener Posten mit seiner Staffel.
    const parking = parkingBody(tenForm, tenForm.start, unitWord)
    // #830: die mit der Miete verrechnete Vergütung für Hauswarttätigkeiten
    const fee = buildSchedule(tenForm.caretakerFees, tenForm.start, 'caretakerFee')
    const caretaker = buildCaretakerTasks(tenForm.caretakerTasks, tenForm.start)
    if ('problem' in caretaker) {
      toast(caretaker.problem, 'error')
      return
    }
    // #982: Kleinreparaturklausel
    const smallRepair = smallRepairClauseBody(tenForm.smallRepair)
    if ('problem' in smallRepair) {
      toast(smallRepair.problem, 'error')
      return
    }
    // #316: Umsatzsteuer, ohne Option kein Schlüssel im Rumpf
    const lostVat = tenInvoices !== null && tenInvoices.id === tenForm.id ? lostTaxOf(tenInvoices.invoices, tenForm.vat, tenForm.start, tenForm.end) : null
    const vat = vatBody(tenForm.vat, tenForm.start, localToday(), lostVat?.from ?? null, startKind)
    const scheduleProblems: Problem<TenancyField | VatField>[] = [
      ...[rents, pre, heat, flat, parking, fee].flatMap((r) => ('problems' in r ? r.problems : [])),
      ...('problems' in vat ? vat.problems : []),
    ]
    if ('problems' in rents || 'problems' in pre || 'problems' in flat || 'problems' in heat || 'problems' in parking || 'problems' in fee || 'problems' in vat) {
      tenErrors.report(scheduleProblems)
      return
    }
    // Art und Indexwert je Stufe (#191), gemeldet je an ihrem Feld.
    const rentDetails = withRentDetails(tenForm.baseRents, tenForm.start, rents.schedule, tenForm.rentKind)
    if ('problems' in rentDetails) {
      tenErrors.report(rentDetails.problems)
      return
    }
    const baseRents = [...rentDetails.entries].sort((a, b) => a.from.localeCompare(b.from))
    const prepayments = pre.schedule
    const flatRates = flat.schedule
    const heating = heat.schedule
    let depositCents: number | null = null
    if (tenForm.deposit.trim()) {
      depositCents = parseEuro(tenForm.deposit)
      if (depositCents === null) {
        tenErrors.report([{ field: 'deposit', short: 'Kein Betrag', text: 'Kaution bitte als Betrag angeben (oder leer lassen).' }])
        return
      }
    }
    if (tenForm.contractDate && !/^\d{4}-\d{2}-\d{2}$/.test(tenForm.contractDate)) {
      tenErrors.report([{ field: 'contractDate', short: 'Kein Datum', text: 'Vertragsdatum bitte als gültiges Datum angeben.' }])
      return
    }
    // #1071: Die Rückgabe vor dem Einzug lehnt auch der Server ab; hier steht der Satz am Feld.
    if (tenForm.returnedOn && tenForm.start && tenForm.returnedOn < tenForm.start) {
      tenErrors.report([{ field: 'returnedOn', short: 'Vor dem Einzug', text: 'Wohnung zurückerhalten am: Der Tag liegt vor dem Einzug.' }])
      return
    }
    // Eine neue ungültige IBAN wird nicht gespeichert (#279); eine gespeicherte ungültige geht
    // unverändert mit, damit die übrigen Angaben trotzdem gespeichert werden.
    const storedIban = tenancies.find((t) => t.id === tenForm.id)?.iban
    const iban = ibanForSave(tenForm.iban, storedIban, IBAN_LABELS.tenancy)
    if ('error' in iban) {
      tenErrors.report([{ field: 'iban', short: 'IBAN ungültig', text: iban.error }])
      return
    }
    tenErrors.clear()
    // null statt undefined, damit geleerte Felder über die generische PUT-Route zurückgesetzt werden
    const fields = {
      unitId: tenForm.unitId,
      tenantName: tenForm.tenantName.trim(),
      // #902: geleert als null, sonst bliebe die alte Nummer stehen.
      ...tenantNumberBody(tenForm.tenantNumber),
      // #945: immer genannt, damit der Wechsel zurück auf Überweisung ankommt.
      paymentMethod: tenForm.paymentMethod,
      persons: personHistory[personHistory.length - 1].persons,
      personHistory,
      start: tenForm.start,
      end: tenForm.end || null,
      baseRents,
      prepayments,
      email: tenForm.email.trim() || null,
      phone: tenForm.phone.trim() || null,
      correspondenceAddress: tenForm.correspondenceAddress.trim() || null,
      letterSalutation: tenForm.letterSalutation.trim() || null,
      iban: iban.value || null,
      contractDate: tenForm.contractDate || null,
      // #1071: geleert als null, sonst bliebe der alte Tag stehen.
      returnedOn: tenForm.returnedOn || null,
      // #96 PR 2: gespeichert nur „ja“; „nein“ ist das bisherige Verhalten.
      relative: tenForm.relative,
      // #334: nur, was sich an der Fälligkeit geändert hat.
      ...rentDueBody(tenForm.rentDue, tenancies.find((t) => t.id === tenForm.id)),
      // #191: Art der Miete und Ausschluss; nicht angegeben ist null.
      ...rentKindBody(tenForm),
      depositCents,
      // Mit Kautionsbuchungen ergibt sich der Stand aus ihnen (#228): Der gespeicherte bleibt dann, wie er ist, und
      // gilt wieder, falls alle Buchungen gelöscht werden. Ohne Höhe gibt es keinen Stand, wie vor #228 (Durchsicht G10).
      ...(depositCents !== null && tenForm.id !== undefined && depositEntries.some((e) => e.tenancyId === tenForm.id) ? {} : { depositStatus: depositCents !== null ? tenForm.depositStatus : null }),
      depositForm: tenForm.depositForm || null,
      notes: tenForm.notes.trim() || null,
      ...costModelBody(tenForm.costModel, tenForm.heatingModel),
      selfSupplyKind: tenForm.heatingModel === 'selfSupply' && tenForm.selfSupplyKind !== '' ? tenForm.selfSupplyKind : null,
      flatRates,
      heatingPrepayments: heating,
      ...parking.body,
      ...vat.body,
      // #830: ohne Tätigkeit null (entfernt), die Staffel ganz ersetzt
      caretakerTasks: caretaker.tasks,
      caretakerFees: fee.schedule,
      // #982: ohne Klausel null (entfernt)
      smallRepair: smallRepair.clause,
      // Laienprobe B1: Hat sich der Stand inzwischen geändert, lehnt der Server ab, statt ihn zu ersetzen.
      ...(tenForm.stamp ? { ifUnchanged: tenForm.stamp } : {}),
    }
    const editing = !!tenForm.id
    // Überschneidung mit einem anderen Mietverhältnis derselben Wohnung (#204): nachfragen, nicht
    // verweigern; der Server nimmt es an, die Abrechnung meldet es.
    // #765 A1: Ein Wechsel des Modells löscht nie still einen eingetragenen Betrag (costModelForm.ts).
    const storedModel = tenancies.find((t) => t.id === tenForm.id)
    for (const question of costModelSaveQuestions(tenForm, storedModel ? { costModel: storedModel.costModel ?? 'settlement', heatingModel: storedModel.heatingModel ?? 'settlement' } : null)) {
      if (!(await confirm(question))) return
    }
    const overlap = overlapQuestion({ id: tenForm.id, unitId: tenForm.unitId, start: tenForm.start, end: tenForm.end || null }, tenancies, unitWord)
    if (overlap && !(await confirm(overlap))) return
    const send = (extra: Record<string, unknown>) => {
      const body = JSON.stringify({ ...fields, ...extra })
      return editing
        ? api(withProperty(`/api/tenancies/${tenForm.id}`, propertyId), { method: 'PUT', body })
        : api(withProperty('/api/tenancies', propertyId), { method: 'POST', body })
    }
    // #1051, Integrationsdurchsicht S3: Ein neues Mietverhältnis bleibt zu sehen, auch wenn Suche oder Filter es
    // ausblendeten; sonst sähe es aus, als fehle es, und lüde zur zweiten Eingabe ein.
    let created: { id?: unknown } | null = null
    try {
      try {
        created = await send({}) as { id?: unknown } | null
      } catch (e) {
        // #890: Stellplatz mit Umsatzsteuer ohne Status. Der Server fragt „Kleinunternehmer oder regelbesteuert?“; die
        // Antwort geht als `vatStatusAnswer` mit und gilt ab dem Monat der Stufe.
        if (e instanceof ApiError && e.status === 409 && e.data.parkingStatus === true) {
          const answer = { value: null as 'smallBusiness' | 'regular' | null }
          const regular = await confirm({
            title: PARKING_STATUS_TITLE, message: e.message, confirmLabel: PARKING_STATUS_REGULAR, defaultChoice: 'cancel',
            alternativeLabel: PARKING_STATUS_SMALL_BUSINESS, onAlternative: () => { answer.value = 'smallBusiness' },
          })
          if (regular) answer.value = 'regular'
          if (answer.value === null) return
          created = await send({ vatStatusAnswer: answer.value }) as { id?: unknown } | null
        } else {
          // #316, E6: Am Monat der Option gilt in den Einstellungen Kleinunternehmer. Der Server fragt nach (§ 19 Abs. 1
          // Satz 2 UStG); wer verzichtet hat, speichert mit `waiveSmallBusiness`.
          if (!(e instanceof ApiError && e.status === 409 && e.data.smallBusiness === true)) throw e
          const ok = await confirm({ title: 'Auf die Kleinunternehmerregelung verzichtet?', message: e.message, confirmLabel: 'Ja, verzichtet' })
          if (!ok) return
          created = await send({ waiveSmallBusiness: true }) as { id?: unknown } | null
        }
      }
    } catch (e) {
      tenErrors.show(errorText(e))
      return
    }
    const name = tenForm.tenantName.trim()
    const createdId = !editing && typeof created?.id === 'string' ? created.id : null
    if (createdId !== null) tenancyView.pin(createdId)
    else if (!editing && tenancyView.result.narrowed) { tenancyView.reveal(); toast('Suche und Filter sind zurückgesetzt, damit Sie das neue Mietverhältnis sehen.') }
    savedRef.current = tenForm.id ?? createdId
    const savedId = tenForm.id ?? ''
    setTenForm(null)
    await reload()
    toast(editing ? `Mietverhältnis „${name}“ gespeichert.` : `Mietverhältnis „${name}“ angelegt.`)
    // Kam das Formular aus „Hier beheben“ der Mieterhöhung, geht es mit dem neuen Stand dorthin zurück (#793).
    backToRentIncrease(savedId)
  }

  // Gelöscht wird im Fenster „Mietverhältnis bearbeiten“ (#991): ein Fehler steht in dessen Sammelmeldung
  async function deleteTenancy(t: Tenancy) {
    // Was mitgelöscht wird und wo es danach fehlt, aus vorhandenen Routen; ohne Antwort der Satz ohne Zahlen.
    const payments = await api<PaymentListItem[]>(withProperty('/api/payments', propertyId)).catch(() => null)
    const mine = Array.isArray(payments) ? payments.filter((p) => p.tenancyId === t.id) : null
    const increases = await api<unknown[]>(withProperty(`/api/tenancies/${t.id}/rent-increases`, propertyId)).catch(() => null)
    // Dokumente (#802, Entwurf 5.1a): Voreinstellung behalten; „mitlöschen“ fragt eigens.
    const counts = await api<{ documents: number; documentsKeptAnyway: number; smallRepairs?: number; smallRepairsPaid?: number }>(withProperty(`/api/tenancies/${t.id}/dependents`, propertyId)).catch(() => null)
    const docChoice = counts ? documentsOnDelete('tenancy', counts, tenancyUnitWord(units, t.unitId, t.start, localToday())) : null
    let withDocuments = false
    const ok = await confirm({
      title: `Mietverhältnis „${t.tenantName}“ löschen?`,
      message: tenancyDeleteMessage({
        paymentDates: mine === null ? null : mine.map((p) => p.date),
        bankLinks: mine === null ? 0 : mine.filter((p) => p.fromBank === true).length,
        costItemLinks: tenancyCostLinks(t.id, objectCosts),
        rentIncreases: Array.isArray(increases) ? increases.length : null,
        depositEntries: depositEntries.filter((e) => e.tenancyId === t.id).length,
        closed: await closedLabelsOf(new Set([t.id])),
        documents: docChoice?.keep,
        ...(counts?.smallRepairs ? { smallRepairs: { count: counts.smallRepairs, paid: counts.smallRepairsPaid ?? 0 } } : {}),
      }),
      confirmLabel: docChoice ? 'Löschen, Dokumente behalten' : 'Löschen',
      danger: true,
      ...(docChoice?.deleteLabel ? { alternativeLabel: docChoice.deleteLabel, onAlternative: () => { withDocuments = true } } : {}),
    })
    if (!ok && !withDocuments) return
    if (withDocuments && docChoice && !(await confirm({ title: 'Dokumente mitlöschen?', message: `${docChoice.deleteMessage} ${DELETE_UNDO}`, confirmLabel: 'Mit Dokumenten löschen', danger: true }))) return
    try {
      await api(withProperty(`/api/tenancies/${t.id}${withDocuments ? '?documents=delete' : ''}`, propertyId), { method: 'DELETE' })
    } catch (e) {
      tenErrors.show(errorText(e))
      return
    }
    tenErrors.clear()
    setTenForm(null)
    await reload()
    toast(`Mietverhältnis „${t.tenantName}“ gelöscht.`)
  }

  // In irgendeiner Stufe der Staffel vermietet (#259); sonst wäre die Abrechnung leer.
  const participating = units.filter(everRented)
  // Zimmer einer Wohnung (#573): Wohnungen mit Zimmern (die Liste mit den Zimmern unter ihrer Wohnung baut UnitsTable), und was die Wohnung
  // mit Zimmern nicht hat (Mietverhältnis, Nutzung, Wärmezähler: sie hängen an den Zimmern).
  const flats = useMemo(() => flatIdsWithRooms(units), [units])
  const unitHasRooms = unitForm?.id !== undefined && flats.has(unitForm.id)
  const parentChoices = unitForm ? parentUnitOptions(units, tenancies, objectMeters, unitForm.id ?? '', unitForm.parentUnitId, objectCosts) : []
  // Objekt einer Wohnung (#180): nur beim Bearbeiten und ab zwei Objekten. Zimmer und Wohnungen mit Zimmern wechseln nicht.
  const savedUnit = unitForm?.id !== undefined ? units.find((u) => u.id === unitForm.id) : undefined
  const propertyChoices = unitForm && savedUnit ? unitPropertyOptions(properties, unitForm.propertyId) : []
  const moveLock = savedUnit ? unitMoveLock({ parentUnitId: savedUnit.parentUnitId ?? '' }, unitHasRooms) : null
  const moving = savedUnit !== undefined && unitForm !== null && unitForm.propertyId !== savedUnit.propertyId
  const tenancyUnits = units.filter((u) => u.id === tenForm?.unitId || !flats.has(u.id))
  // #881: Das Feld „Wohnung“ heißt nach der Art der gewählten Einheit am Einzug, ohne Wahl „Einheit“, wenn das Objekt
  // Einheiten anderer Art hat (`tenancyUnitWord`); die Heizung des Mieters (#882) ebenso.
  const tenUnitWord = tenancyUnitWord(units, tenForm?.unitId ?? '', tenForm?.start ?? '', localToday())
  // #890: Ein Stellplatz oder Lager ohne Fläche trägt keine Heizkosten; die Frage entfällt, solange „Abrechnung“ steht
  // (`asksHeatingModel`). Gespeichert wird dasselbe wie vorher. Maßgeblich ist auch der gespeicherte Wert: Stellt jemand eine
  // gespeicherte Warmmiete im Formular zurück, verschwindet die Frage nicht unter der Hand.
  const tenUnit = units.find((u) => u.id === tenForm?.unitId)
  const tenStoredHeating = tenancies.find((t) => t.id === tenForm?.id)?.heatingModel ?? 'settlement'
  const tenAsksHeating = tenForm === null || [tenForm.heatingModel, tenStoredHeating].some((m) =>
    asksHeatingModel(unitKindAtStart(units, tenForm.unitId, tenForm.start, localToday()), tenUnit?.areaM2 ?? 0, m))
  // Miteigentumsanteile (#142): bei einer Eigentumswohnung immer, sonst sobald eine Wohnung welche hat.
  const showsMea = property?.kind === 'etw' || units.some((u) => u.mea != null)

  // Kaution (#228): die Buchungen je Mietverhältnis, und ob das Formular eines mit Buchungen zeigt.
  // Je Mietverhältnis einmal gesammelt, nicht je Zeile gefiltert (#1051: 500 Zeilen)
  const entriesBy = useMemo(() => {
    const map = new Map<string, DepositEntry[]>()
    for (const e of depositEntries) map.set(e.tenancyId, [...(map.get(e.tenancyId) ?? []), e])
    return map
  }, [depositEntries])
  const entriesOf = (tenancyId: string): DepositEntry[] => entriesBy.get(tenancyId) ?? []
  const unitById = useMemo(() => new Map(units.map((u) => [u.id, u])), [units])
  const hasDepositEntries = tenForm?.id !== undefined && entriesOf(tenForm.id).length > 0
  // Das gesperrte Auswahlfeld zeigt den Stand aus den Buchungen, wie die Zeile der Liste (Durchsicht W1); gespeichert
  // wird er nicht.
  const formTenancy = tenForm?.id === undefined ? undefined : tenancies.find((t) => t.id === tenForm.id)
  const letterTenancy = letterFor === null ? undefined : tenancies.find((t) => t.id === letterFor)
  const installmentTenancy = installmentsFor === null ? undefined : tenancies.find((t) => t.id === installmentsFor)
  const depositTenancy = depositFor === null ? undefined : tenancies.find((t) => t.id === depositFor)
  const noteTenancy = noteFor === null ? undefined : tenancies.find((t) => t.id === noteFor)
  const rentIncreaseTenancy = rentIncreaseFor === null ? undefined : tenancies.find((t) => t.id === rentIncreaseFor)
  const vatConvertTenancy = vatConvertFor === null ? undefined : tenancies.find((t) => t.id === vatConvertFor)
  // Wo die Option gilt, wie in der Route: Art der Einheit, Status des Objekts mit eigenen Angaben, sonst der Einstellungen.
  const vatConvertContext = (t: Tenancy) => {
    const unit = units.find((u) => u.id === t.unitId)
    const parent = unit?.parentUnitId ? units.find((u) => u.id === unit.parentUnitId) : undefined
    const home = properties.find((p) => p.id === unit?.propertyId)
    return conversionContext(t, unit, parent, home?.ownVatEntity === true ? home.vatStatus : settings?.vatStatus)
  }

  // Eine Zeile der Tabelle der Mietverhältnisse, für laufende und frühere gleich.
  const tenancyRow = (t: Tenancy) => (
    <tr key={t.id} data-tenancy-id={t.id} {...tenancyView.rowProps(t.id, jump?.id === t.id ? 'focus-target' : undefined)}>
      <td data-label="Mieter">
        <TenantName tenancyId={t.id} name={t.tenantName} propertyId={propertyId ?? null} />
        {tenantNumberLine(t) !== null && <div className="muted cell-sub">{tenantNumberLine(t)}</div>}
        {/* Pauschale oder Inklusivmiete auf einen Blick (#142); die Abrechnung ist der Normalfall. */}
        {costModelBadge(t.costModel, t.heatingModel) && (
          <div className="cell-sub">
            <span className="badge gray" title="Wie der Mieter die Betriebskosten zahlt; ändern mit ✎ am Mietverhältnis">
              {costModelBadge(t.costModel, t.heatingModel)}
            </span>
          </div>
        )}
        {(t.email || t.phone) && (
          <div className="muted cell-sub cell-contact" title={[t.email, t.phone].filter(Boolean).join(' · ')}>
            {t.email}{t.email && t.phone && ' · '}{t.phone && <span className="nowrap">{t.phone}</span>}
          </div>
        )}
        {/* #886: Die Notiz lässt sich lesen, ohne das Formular zu öffnen */}
        {(t.notes ?? '').trim() !== '' && (
          <div className="cell-sub no-print">
            <button type="button" className="btn small secondary" onClick={() => setNoteFor(t.id)}>
              Notiz lesen{' '}<span className="sr-only">von {t.tenantName}</span>
            </button>
          </div>
        )}
        {(t.depositCents != null || entriesOf(t.id).length > 0) && (
          <div className="cell-sub">
            <span className="muted">{t.depositCents != null ? `Kaution ${fmtEuro(t.depositCents)}` : 'Kaution'}</span>{' '}
            <span className={`badge ${depositState(t, entriesOf(t.id)).status === 'erhalten' ? 'green' : 'gray'}`}>
              {depositStatusLabel(depositState(t, entriesOf(t.id)))}
            </span>
          </div>
        )}
      </td>
      <td data-label="Wohnung">{unitById.get(t.unitId)?.name ?? '-'}</td>
      {/* #991 Schritt 3: heutiger Wert (beendet: am Auszug) und die nächste Änderung; die Staffel steht im Fenster */}
      <td className="num" data-label="Personen">
        <span className="nowrap">{scheduleText(personStages(t), scheduleDay(t, localToday()), (p) => String(p.persons), 'day', t.end) ?? '-'}</span>
      </td>
      <td data-label="Zeitraum">
        {fmtDate(t.start)} – {t.end ? fmtDate(t.end) : 'laufend'}
      </td>
      <td className="num" data-label="Kaltmiete je Monat">
        <span className="nowrap">{scheduleText(t.baseRents ?? [], scheduleDay(t, localToday()), (p) => fmtEuro(p.monthlyCents), 'month', t.end) ?? '-'}</span>
        {/* #793: Die Mieterhöhung steht bei der Miete, nicht nur im Menü „Mehr“; dieselbe Regel wie dort (tenancyActions.ts). */}
        {(t.baseRents?.length ?? 0) > 0 && rentIncreaseOpen(t, todayIso()) && (
          <div className="cell-sub no-print">
            <button type="button" className="btn ghost small" onClick={() => setRentIncreaseFor(t.id)}>
              Mieterhöhung{' '}<span className="sr-only">für {t.tenantName}</span>
            </button>
          </div>
        )}
        {/* #316: Solange „Umsatzsteuer kommt hinzu“ gilt, die Beträge aber brutto erfasst sind (Hinweis vat.staffel-convert). */}
        {pendingConversion(t) !== null && (
          <div className="cell-sub no-print">
            <button type="button" className="btn ghost small" onClick={() => setVatConvertFor(t.id)}>
              {VAT_CONVERT_BUTTON}{' '}<span className="sr-only">für {t.tenantName}</span>
            </button>
          </div>
        )}
      </td>
      <td className="num" data-label="Vorauszahlung je Monat">
        {prepaymentNow(t, scheduleDay(t, localToday()), t.end).length === 0 && '-'}
        {prepaymentNow(t, scheduleDay(t, localToday()), t.end).map((line, i) => (
          <div key={i}>
            {line.label !== null && <><span className="muted nowrap">{line.label}</span>{' '}</>}
            <span className="nowrap">{line.amount}</span>
          </div>
        ))}
      </td>
      <td className="actions no-print">
        {/* #765, Punkt 6: Bearbeiten bleibt als Knopf, die seltenen Aktionen stehen im Menü „Mehr“ (tenancyActions.ts) */}
        <div className="cell-actions">
        <span className="flex gap-2 nowrap">
        <button className="btn small secondary" data-tenancy-edit
          aria-label={`Mietverhältnis bearbeiten: ${t.tenantName}`}
          onClick={() => {
            tenancyView.pin(t.id)
            tenErrors.clear()
            setTenForm(tenancyToForm(t))
          }}
        >
          ✎ Bearbeiten
        </button>
        <ActionMenu context={`${t.tenantName} (${unitById.get(t.unitId)?.name ?? '-'})`} items={tenancyActions(t, todayIso())} onSelect={(id) => {
          // Der Mieterwechsel wartet auf die Heizanlagen (#758, `plantsReady`), wie vorher sein Knopf
          if (id === 'change') void plantsReady().then((ok) => { if (ok) { setWizardName(''); setWizardFor(t) } })
          else if (id === 'deposit') setDepositFor(t.id)
          else if (id === 'documents') openFile?.({ tenancyId: t.id, propertyId: propertyId ?? null, name: t.tenantName })
          else if (id === 'installments') setInstallmentsFor(t.id)
          else if (id === 'letter') setLetterFor(t.id)
          else setRentIncreaseFor(t.id)
        }} />
        </span>
        </div>
      </td>
    </tr>
  )
  const tenancyTable = (rows: Tenancy[]) => (
    <Table className="tenancy-table stacked">
      <thead>
        <tr>
          <SortHeader view={tenancyView} column="tenant">Mieter</SortHeader>
          <SortHeader view={tenancyView} column="unit">Wohnung</SortHeader>
          <SortHeader view={tenancyView} column="persons" className="num">Personen</SortHeader>
          <SortHeader view={tenancyView} column="start">Zeitraum</SortHeader>
          <SortHeader view={tenancyView} column="rent" className="num">Kaltmiete je Monat</SortHeader>
          <SortHeader view={tenancyView} column="prepayment" className="num">Voraus{'\u00ad'}zahlung je Monat</SortHeader>
          <th className="no-print"></th>
        </tr>
      </thead>
      <tbody>{groupedRows(tenancyView, 7, tenancyRow, inViewOrder(rows))}</tbody>
    </Table>
  )
  const tabDefs: TabDef<StammdatenTab>[] = STAMMDATEN_TABS.map((id) => ({
    id,
    label: PAGE_VIEWS.stammdaten[id],
    count: id === 'wohnungen' ? units.length : id === 'mietverhaeltnisse' ? tenancies.length : undefined,
  }))
  // #880: Ist die Personenzahl im offenen Formular Pflicht? Art der Einheit am Einzug, wie beim Speichern.
  const tenPersonsRequired = tenForm === null || personsRequired(unitKindAtStart(units, tenForm.unitId, tenForm.start, localToday()))

  return (
    <>
      {/* Was ein Reiter anlegt oder einliest, steht oben rechts im Seitenkopf, der Primärknopf zuerst (#991, Regel „ein
          Ort je Aktion“); die Karte „Heizung“ stellt ihren Knopf über TabActions hinein. */}
      <PageHeader
        context="property"
        title="Stammdaten"
        subtitle="Objekt, Wohnungen und Mietverhältnisse - die Grundlage jeder Abrechnung."
        actions={(
          <>
            {tab === 'wohnungen' && <button ref={newUnitButton} className="btn" onClick={newUnit}>+ Wohnung anlegen</button>}
            {/* Ohne Wohnung fehlt die Voraussetzung ganz: kein gesperrter Knopf, der Leerzustand führt hin (#991, wie Mietkonto) */}
            {tab === 'mietverhaeltnisse' && units.length > 0 && (
              <>
                <button ref={newTenancyButton} className="btn" onClick={newTenancy}>+ Mietverhältnis anlegen</button>
                <button className="btn secondary" onClick={() => setImportingTenancies(true)}>Mietverhältnisse einlesen</button>
                {/* #1067: gilt dem ganzen Reiter, sekundär wie „Belegung ansehen“; nur mit einem Mietverhältnis */}
                {tenancies.length > 0 && <button ref={overviewButton} className="btn secondary" onClick={() => setOverviewOpen(true)}>Mieterhöhungen im Überblick</button>}
                {tenancies.length > 0 && <button className="btn secondary" onClick={() => setLettersOpen(true)}>Brief an mehrere Mieter …</button>}
              </>
            )}
            {tab === 'wohnungen' && <button className="btn secondary" onClick={() => setImportingUnits(true)}>Wohnungen einlesen</button>}
            {/* Belegung (#886) und Müllmeldung (#964) gelten dem ganzen Reiter: oben rechts, sekundär (siebte Durchsicht) */}
            {tab === 'wohnungen' && units.length > 0 && onNavigate && <UnitReportButtons onNavigate={onNavigate} />}
            <div ref={setHeadSlot} className="contents" />
          </>
        )}
      />

      <Tabs label="Bereich der Stammdaten" idPrefix="stammdaten" tabs={tabDefs} value={tab} onChange={setTab} />

      <TabPanel idPrefix="stammdaten" id="objekt" value={tab}>
        <PropertyCard selfUse={hasSelfUse(units)} focus={focus} onFocusDone={onFocusDone} onEditTenancy={(id) => { const t = tenancies.find((x) => x.id === id); if (t) { tenancyView.reveal(); openTenancy(t) } }} />
        <LoansCard focus={focus} onFocusDone={onFocusDone} />
        <OtherPropertiesCard />
        <PeriodCard onChanged={afterHeatingOrPeriodChange} />
      </TabPanel>

      <TabPanel idPrefix="stammdaten" id="wohnungen" value={tab}>
      {unitsNotRead && <NotReadNotice notRead={unitsNotRead} onHide={() => setUnitsNotRead(null)} />}
      {/* #1051: Tabelle mit Mieter, Kaltmiete und je m², Sortierung, Suche und Filter, ab zwei Objekten über alle */}
      <UnitsTable units={units} tenancies={tenancies} showsMeaHere={showsMea} pinned={pinnedUnit} onFocused={openJumpedUnit} onNavigate={onNavigate}
        features={usedFeatures} onFeaturesChanged={() => { reloadFeatures(); return reload() }}
        onEdit={(u) => { setPinnedUnit({ id: u.id }); unitErrors.clear(); setUnitForm(unitToForm(u)) }}
        cardProps={jumpAt('units')}
        empty={<div className="empty">{emptyUnitsText(property?.kind ?? 'mfh')} Oben rechts mit „+ Wohnung anlegen“ oder, aus einer Tabelle, mit „Wohnungen einlesen“.</div>}
        after={units.length > 0 && participating.length === 0 && (
          <NoticeBox level="warning" action={<>Keine Wohnung ist an der Kostenverteilung beteiligt - die Abrechnung wäre leer.</>} />
        )} />
      </TabPanel>

      {/* Heizung PR 4: optional, nach den Wohnungen, weil Schritt 4 nach ihnen fragt. */}
      {importingUnits && (
        <UnitImportDrawer propertyId={propertyId} onClose={() => setImportingUnits(false)}
          onDone={(message, rejected) => {
            setImportingUnits(false)
            setUnitsNotRead(notReadOf(message, rejected))
            toast(message)
            reload().catch(() => { /* die Mitteilung steht, die Seite zeigt den Ladefehler */ })
          }} />
      )}
      {importingTenancies && (
        <TenancyImportDrawer propertyId={propertyId} onClose={() => setImportingTenancies(false)}
          onDone={(message) => {
            setImportingTenancies(false)
            toast(message)
            reload().catch(() => { /* die Mitteilung steht, die Seite zeigt den Ladefehler */ })
          }} />
      )}

      <TabPanel idPrefix="stammdaten" id="heizung" value={tab}>
        <TabActionsSlot element={headSlot} active={tab === 'heizung'}>
        <HeatingCard units={units} tenancies={tenancies} focus={focus} onFocusDone={onFocusDone} onChanged={afterHeatingOrPeriodChange} />
        </TabActionsSlot>
      </TabPanel>

      <TabPanel idPrefix="stammdaten" id="mietverhaeltnisse" value={tab}>
      <Card
        title="Mietverhältnisse"
        {...jumpAt('tenancies')}
      >
        {staleAfterChange && (
          <div role="status"><NoticeBox level="warning" action="Der Mieterwechsel ist gespeichert; die Ansicht ließ sich nicht neu laden, bitte Seite neu laden." /></div>
        )}
        {tenancies.length === 0 && units.length === 0 && (
          <EmptyState action={{ label: 'Zu den Wohnungen', onClick: () => setTab('wohnungen') }}>
            Noch keine Mietverhältnisse angelegt. Ein Mietverhältnis gehört zu einer Wohnung; legen Sie zuerst eine an.
          </EmptyState>
        )}
        {tenancies.length === 0 && units.length > 0 && <div className="empty">Noch keine Mietverhältnisse angelegt. Oben rechts mit „+ Mietverhältnis anlegen“ oder „Mietverhältnisse einlesen“.</div>}
        {tenancies.length > 0 && (
          // Die Tabelle muss in ihre Karte passen (#180): Bei 1.280 px war sie 1.234 px breit in einer
          // Karte von 953 px, und Mieterwechsel, ✎ und 🗑 lagen nur durch Scrollen im Bild. Deshalb
          // dürfen Kopfzeilen, Staffeln und die Aktionen umbrechen, jeweils nur an einer sinnvollen
          // Stelle (zwischen „ab …:“ und dem Wert, zwischen Knopf und Symbolen).
          <>
            {/* #1051: eine Werkzeugzeile für beide Tabellen (ab zehn Mietverhältnissen), sortiert über die Köpfe */}
            <TableTools view={tenancyView} noun={{ one: 'Mietverhältnis', many: 'Mietverhältnisse', of: 'Mietverhältnissen', none: 'Kein Mietverhältnis' }} searchIn="Mieter, Wohnung, E-Mail"
              // Zugeklappte frühere sieht man nicht, also stehen sie auch nicht auf dem Blatt; das Blatt sagt es
              list={{
                title: 'Mietverhältnisse',
                sections: [
                  { title: formerTenancies.length > 0 ? 'Laufende und künftige' : null, rows: inViewOrder(currentTenancies) },
                  ...(formerOpen || currentShown === 0 ? [{ title: 'Frühere', rows: inViewOrder(formerTenancies) }] : []),
                ],
                leftOut: !formerOpen && currentShown > 0 && formerShown > 0 ? `${formerShown} ${formerShown === 1 ? 'früheres Mietverhältnis' : 'frühere Mietverhältnisse'} (zugeklappt)` : null,
              }} />
            <div hidden={tenancyView.noMatch}>
            {currentTenancies.length === 0 && <div className="empty">Kein laufendes Mietverhältnis.</div>}
            {currentTenancies.length > 0 && currentShown === 0 && <div className="empty">Kein laufendes oder künftiges Mietverhältnis passt zu Suche und Filter.</div>}
            {currentTenancies.length > 0 && <div hidden={currentShown === 0}>{tenancyTable(currentTenancies)}</div>}
            {/* Beendete Mietverhältnisse eingeklappt, neueste zuerst (tenancyList.ts); ein Sprung dorthin klappt auf, ein Treffer
                der Suche einmal je Suche. */}
            {formerTenancies.length > 0 && (
              <details className="mt-4" open={formerOpen} onToggle={(e) => setFormerOpen(e.currentTarget.open)}>
                <summary>{`Frühere Mietverhältnisse (${tenancyView.result.narrowed ? `${formerShown} von ${formerTenancies.length}` : formerTenancies.length})`}</summary>
                {tenancyTable(formerTenancies)}
              </details>
            )}
            </div>
          </>
        )}
        {/* Übersicht der Kautionen (#886): je Mietverhältnis Ein- und Auszahlungen und Stand, Summe je Objekt */}
      </Card>
      </TabPanel>

      <FocusTenancyRow jump={jump} />

      {tenForm && (
        <Drawer
          // Ein anderer Datensatz im offenen Fenster ist ein neues Formular (Durchsicht S3)
          key={tenForm.id ?? 'neu'}
          open
          title={tenForm.id ? 'Mietverhältnis bearbeiten' : 'Mietverhältnis anlegen'}
          subtitle={tenForm.id ? tenForm.tenantName : undefined}
          onClose={() => { tenErrors.clear(); setTenForm(null); backToRentIncrease(null) }}
          onSubmit={() => void saving.run(saveTenancy)}
          busy={saving.busy}
          width={480}
          // Die IBAN schreibt das Feld beim Verlassen in Vierergruppen um; das ist keine Änderung (Durchsicht K5)
          value={{ ...tenForm, iban: normalizeIban(tenForm.iban) }}
          errors={tenErrors}
          remove={(() => { const saved = tenForm.id ? tenancies.find((x) => x.id === tenForm.id) : undefined; return saved ? { onRemove: () => void deleteTenancy(saved) } : undefined })()}
          actions={<button className="btn" disabled={saving.busy} onClick={() => void saving.run(saveTenancy)}>{tenForm.id ? 'Speichern' : 'Anlegen'}</button>}
        >
          <div className="row">
            <Field label="Mieter" required {...tenErrors.field('tenantName')}>
              <input value={tenForm.tenantName} onChange={(e) => setTenForm({ ...tenForm, tenantName: e.target.value })} placeholder="z. B. Familie Müller" />
            </Field>
            {formTenancy && nameChanged(formTenancy.tenantName, tenForm.tenantName) && (
              <NoticeBox level="warning" action={(
                <>
                  {NAME_CHANGE_WARNING}{' '}
                  <button type="button" className="btn secondary small" onClick={() => void switchToTenantChange(formTenancy, tenForm)}>Mieterwechsel stattdessen</button>
                </>
              )} />
            )}
            {/* #902: wahlfrei, nach dem eigenen Muster des Vermieters; dieselbe Nummer woanders ist nur ein Hinweis. */}
            <Field label="Mieternummer" width="m" hint="Wahlfrei, nach Ihrem eigenen Muster, etwa für den Abgleich mit Ihrer Buchhaltung. Fragt das Einlesen eines Kontoauszugs nach einem Eingang von einem unbekannten Konto, ist die Antwort vorbelegt, wenn der Verwendungszweck die Nummer nennt."
              notice={tenantNumberClash(tenForm.tenantNumber, tenForm.id, tenantNumbers) ?? undefined}>
              <input value={tenForm.tenantNumber} onChange={(e) => setTenForm({ ...tenForm, tenantNumber: e.target.value })} />
            </Field>
            <Field label={tenUnitWord.noun} required {...tenErrors.field('unitId')}>
              <select value={tenForm.unitId} onChange={(e) => setTenForm({ ...tenForm, unitId: e.target.value })}>
                <option value="">Bitte wählen</option>
                {tenancyUnits.map((u) => (
                  <option key={u.id} value={u.id}>{u.name}</option>
                ))}
              </select>
            </Field>
            <Field label="Einzug" required {...tenErrors.field('start')}>
              <input type="date" value={tenForm.start} onChange={(e) => setTenForm({ ...tenForm, start: e.target.value })} />
            </Field>
            <Field label="Auszug" hint="Leer lassen, solange das Mietverhältnis läuft." {...tenErrors.field('end')}>
              <input type="date" value={tenForm.end} onChange={(e) => setTenForm({ ...tenForm, end: e.target.value })} />
            </Field>
            {/* #1071: erst mit Auszug (oder gespeichertem Tag), sonst fragt das Formular nach etwas, das noch nicht ansteht. */}
            {(tenForm.end !== '' || tenForm.returnedOn !== '') && (
              <Field label="Wohnung zurückerhalten am" hint={RETURNED_ON_HINT} {...tenErrors.field('returnedOn')}>
                <input type="date" value={tenForm.returnedOn} onChange={(e) => setTenForm({ ...tenForm, returnedOn: e.target.value })} />
              </Field>
            )}

            <div className="field-group">
              <div className="field-group-label">Personenzahl - Staffel</div>
              {tenForm.personHistory.map((p, i) => (
                <div className="staffel-row" key={i}>
                  <label className="field">
                    Personenzahl gültig ab
                    <input type="date" value={p.from} onChange={(e) => setTenForm({ ...tenForm, personHistory: tenForm.personHistory.map((x, k) => (k === i ? { ...x, from: e.target.value } : x)) })} />
                  </label>
                  {i === 0
                    ? (
                      // #761: ohne Vorbelegung und Pflicht; die erste Zeile meldet eine fehlende Zahl am Feld.
                      // #880: ohne Wohnzweck (Art am Einzug) keine Pflicht; leer gilt 0.
                      <Field label="Personen" required={tenPersonsRequired} hint={tenPersonsRequired ? undefined : PERSONS_OPTIONAL_HINT} {...tenErrors.field('persons')}>
                        <input value={p.persons} inputMode="numeric" onChange={(e) => setTenForm({ ...tenForm, personHistory: tenForm.personHistory.map((x, k) => (k === i ? { ...x, persons: e.target.value } : x)) })} />
                      </Field>
                    )
                    : (
                      <label className="field">
                        Personen
                        <input value={p.persons} inputMode="numeric" onChange={(e) => setTenForm({ ...tenForm, personHistory: tenForm.personHistory.map((x, k) => (k === i ? { ...x, persons: e.target.value } : x)) })} />
                      </label>
                    )}
                  {tenForm.personHistory.length > 1
                    ? <button className="icon-btn danger" title="Zeile entfernen" aria-label="Zeile entfernen" onClick={() => { tenErrors.clear(); setTenForm({ ...tenForm, personHistory: tenForm.personHistory.filter((_, k) => k !== i) }) }}>🗑</button>
                    : <span />}
                </div>
              ))}
              {/* #880: ohne Wohnzweck sagt es der Hinweis am Feld, der Satz stünde doppelt. */}
              {tenPersonsRequired && <small className="muted">0 Personen für Garage, Stellplatz oder Lager; das Mietverhältnis zählt dann beim Personenschlüssel nicht mit.</small>}
              <button className="btn small secondary field-add" onClick={() => setTenForm({ ...tenForm, personHistory: [...tenForm.personHistory, { from: '', persons: '' }] })}>+ Änderung ab Datum …</button>
            </div>

            {/* #765: die Frage nach den Nebenkosten offen vor den Beträgen; die Staffeln darunter richten sich nach ihr. */}
            <fieldset className="field-group">
              <legend className="field-group-label">{COST_MODEL_QUESTION}</legend>
              <div className="row">
                <Field label="Betriebskosten" hint={<>Bei einer <Term id="flatRate">Pauschale</Term> oder <Term id="inclusiveRent">Inklusivmiete</Term> gibt es keine Betriebskostenabrechnung (§ 556 Abs. 2 BGB).</>}>
                  <select value={tenForm.costModel} onChange={(e) => setTenForm({ ...tenForm, costModel: (Object.keys(COST_MODEL_LABELS) as CostModel[]).find((m) => m === e.target.value) ?? 'settlement' })}>
                    {(Object.keys(COST_MODEL_LABELS) as CostModel[]).map((m) => <option key={m} value={m}>{COST_MODEL_LABELS[m]}</option>)}
                  </select>
                </Field>
                {tenAsksHeating ? (
                  <Field label="Heizung und Warmwasser" hint={<>Eine Pauschale oder Warmmiete erlaubt die <Term id="heatingCostOrdinance">Heizkostenverordnung</Term> nur im Haus mit höchstens zwei Wohnungen, von denen Sie eine selbst bewohnen (§ 2 HeizkostenV).</>}>
                    <select value={tenForm.heatingModel} onChange={(e) => setTenForm({ ...tenForm, heatingModel: (Object.keys(HEATING_MODEL_LABELS) as HeatingModel[]).find((m) => m === e.target.value) ?? 'settlement' })}>
                      {(Object.keys(HEATING_MODEL_LABELS) as HeatingModel[]).map((m) => <option key={m} value={m}>{HEATING_MODEL_LABELS[m]}</option>)}
                    </select>
                  </Field>
                ) : <small className="muted">{noHeatingNote(tenUnitWord)}</small>}
              </div>
              {/* Heizung PR 19 (#97): die Hinweispflicht nach § 6 Abs. 2 Satz 6 CO2KostAufG. */}
              {tenForm.heatingModel === 'selfSupply' && (
                <>
                  <label className="field">
                    <span>Welche Heizung betreibt der Mieter selbst?</span>
                    <select value={tenForm.selfSupplyKind} onChange={(e) => setTenForm({ ...tenForm, selfSupplyKind: selfSupplyKindOptions(tenUnitWord).find((o) => o.value === e.target.value)?.value ?? '' })}>
                      {selfSupplyKindOptions(tenUnitWord).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                    </select>
                  </label>
                  <div className="muted">{selfSupplyTenancyHint(tenUnitWord)} <Term id="co2Refund">Mehr zur CO₂-Erstattung</Term></div>
                </>
              )}
              {partialFlatRateNote(tenForm) !== null && <small className="muted">{partialFlatRateNote(tenForm)}</small>}
              {offersFlatRateTakeover(tenForm) && (
                <NoticeBox level="hint" action={FLAT_RATE_TAKEOVER_TEXT} fix={{ label: FLAT_RATE_TAKEOVER_LABEL, onClick: () => setTenForm(takeOverAsFlatRate(tenForm)) }} />
              )}
              {/* #765 A1: der Rückweg, damit eine übernommene oder gespeicherte Pauschale nicht still verloren geht. */}
              {offersPrepaymentTakeback(tenForm) && (
                <NoticeBox level="hint" action={prepaymentTakebackText(tenForm)} fix={{ label: PREPAYMENT_TAKEBACK_LABEL, onClick: () => setTenForm(takeBackAsPrepayment(tenForm)) }} />
              )}
            </fieldset>

            <div className="field-group">
              <div className="field-group-label">Kaltmiete je Monat (leer lassen, wenn der Mieter nur Betriebskosten zahlt)</div>
              {tenForm.baseRents.map((p, i) => {
                const setRow = (patch: Partial<RentRow>) => setTenForm({ ...tenForm, baseRents: tenForm.baseRents.map((x, k) => (k === i ? { ...x, ...patch } : x)) })
                // Indexfelder bei einer Indexmiete, und überall, wo ein Indexwert gespeichert ist (sonst verschwände er still).
                const showsIndex = tenForm.rentKind === 'index' || p.indexMonth.trim() !== '' || p.indexValue.trim() !== ''
                // #765: Die Art der Stufe erst ab der zweiten Stufe, und wo eine eigene gespeichert ist; die erste ist sonst
                // der Vertragsbeginn.
                const showsReason = tenForm.baseRents.length > 1 || (p.reason !== '' && p.reason !== 'agreement')
                return (
                  <div key={i}>
                    <div className="staffel-row">
                      <MonthField label={scheduleLabel('baseRent')} placeholder={startsSchedule(tenForm.baseRents, i) ? 'ab Einzug' : undefined} value={p.from} start={tenForm.start} today={localToday()} {...tenErrors.field(scheduleField('baseRent', i, 'from'))} onChange={(from) => setRow({ from })} />
                      <Field label="Betrag €/Monat" {...tenErrors.field(scheduleField('baseRent', i, 'amount'))}>
                        <input inputMode="decimal" value={p.amount} placeholder="z. B. 800,00" onChange={(e) => setRow({ amount: e.target.value })} />
                      </Field>
                      {tenForm.baseRents.length > 1
                        ? <button className="icon-btn danger" title="Zeile entfernen" aria-label="Zeile entfernen" onClick={() => { tenErrors.clear(); setTenForm({ ...tenForm, baseRents: tenForm.baseRents.filter((_, k) => k !== i) }) }}>🗑</button>
                        : <span />}
                    </div>
                    {(showsReason || showsIndex) && <div className="field-grid">
                      {showsReason && <Field label="Art der Stufe" {...tenErrors.field(`baseRent.${i}.reason`)}>
                        <select aria-label="Art der Stufe" value={p.reason} onChange={(e) => setRow({ reason: rentReasonOptions(tenForm.rentKind, p.reason).find((o) => o.value === e.target.value)?.value ?? p.reason })}>
                          {rentReasonOptions(tenForm.rentKind, p.reason).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                        </select>
                      </Field>}
                      {showsIndex && (
                        <>
                          <MonthField label="Indexmonat" value={p.indexMonth} start={tenForm.start} today={localToday()} {...tenErrors.field(`baseRent.${i}.indexMonth`)} onChange={(indexMonth) => setRow({ indexMonth })} />
                          <Field label="Indexwert" width="s" {...tenErrors.field(`baseRent.${i}.indexValue`)}>
                            <input aria-label="Indexwert" inputMode="decimal" value={p.indexValue} placeholder="z. B. 121,7" onChange={(e) => setRow({ indexValue: e.target.value })} />
                          </Field>
                          <Field label="Basisjahr" width="s" {...tenErrors.field(`baseRent.${i}.indexBase`)}>
                            <input aria-label="Basisjahr" inputMode="numeric" value={p.indexBase} placeholder={CURRENT_INDEX_BASE} onChange={(e) => setRow({ indexBase: e.target.value })} />
                          </Field>
                        </>
                      )}
                    </div>}
                  </div>
                )
              })}
              <PartialMonthNote rows={tenForm.baseRents} start={tenForm.start} end={tenForm.end} kind="baseRent" />
              <StaggeredGapNote rows={tenForm.baseRents} start={tenForm.start} kind={tenForm.rentKind} />
              {tenForm.rentKind === 'index' && <small className="muted">Indexwerte aus dem <Term id="indexRent">Verbraucherpreisindex</Term>, Monatswerte der aktuellen Reihe (Basis {CURRENT_INDEX_BASE} = 100); ein leeres Basisjahr heißt diese Reihe.</small>}
              <button className="btn small secondary field-add" onClick={() => setTenForm({ ...tenForm, baseRents: [...tenForm.baseRents, { from: '', amount: '', ...EMPTY_RENT_EXTRA, reason: defaultRentReason(tenForm.rentKind, tenForm.baseRents.every((r) => !r.from.trim() && !r.amount.trim())) }] })}>+ Mieterhöhung ab Monat …</button>
            </div>

            {groups?.prepayment && <div className="field-group">
              <div className="field-group-label">NK-<Term id="prepayment">Vorauszahlung</Term> je Monat - Staffel</div>
              {preRows.map((p, i) => (
                <div className="staffel-row" key={i}>
                  <MonthField label={scheduleLabel('prepayment')} placeholder={startsSchedule(preRows, i) ? 'ab Einzug' : undefined} value={p.from} start={tenForm.start} today={localToday()} {...tenErrors.field(scheduleField('prepayment', i, 'from'))} onChange={(from) => setTenForm({ ...tenForm, prepayments: preRows.map((x, k) => (k === i ? { ...x, from } : x)) })} />
                  <Field label="Betrag €/Monat" {...tenErrors.field(scheduleField('prepayment', i, 'amount'))}>
                    <input inputMode="decimal" value={p.amount} placeholder="z. B. 150,00" onChange={(e) => setTenForm({ ...tenForm, prepayments: preRows.map((x, k) => (k === i ? { ...x, amount: e.target.value } : x)) })} />
                  </Field>
                  {preRows.length > 1
                    ? <button className="icon-btn danger" title="Zeile entfernen" aria-label="Zeile entfernen" onClick={() => { tenErrors.clear(); setTenForm({ ...tenForm, prepayments: preRows.filter((_, k) => k !== i) }) }}>🗑</button>
                    : <span />}
                </div>
              ))}
              <PartialMonthNote rows={preRows} start={tenForm.start} end={tenForm.end} kind="prepayment" />
              <button className="btn small secondary field-add" onClick={() => setTenForm({ ...tenForm, prepayments: [...preRows, { from: '', amount: '' }] })}>+ Erhöhung ab Monat …</button>
              {/* #704: wo sich eine eigene Vorauszahlung für Heizung und Warmwasser führen lässt */}
              {(() => {
                // Nur wenn die Heizkosten mit Vorauszahlung abgerechnet werden und noch keine Heizstaffel dasteht (Durchsicht M3).
                const note = settlesHeating(tenForm.heatingModel)
                  ? prepaymentSplitHint(units.find((u) => u.id === tenForm.unitId) ?? { id: tenForm.unitId }, plants, tenForm.heatingPrepayments.length > 0)
                  : null
                return note && <small className="muted">{note}</small>
              })()}
            </div>}

            {groups?.flatRate && (
              <div className="field-group">
                <div className="field-group-label">Pauschale je Monat - Staffel</div>
                <div className="muted">
                  Die Pauschale steht im Mietkonto, wird aber nie abgerechnet. Eine Vorauszahlung für die
                  abgerechnete Art gehört in die Staffel „NK-Vorauszahlung“ oben.
                </div>
                {(tenForm.flatRates.length > 0 ? tenForm.flatRates : [{ from: '', amount: '' }]).map((p, i, alle) => (
                  <div className="staffel-row" key={i}>
                    <MonthField label={scheduleLabel('flatRate')} placeholder={startsSchedule(alle, i) ? 'ab Einzug' : undefined} value={p.from} start={tenForm.start} today={localToday()} {...tenErrors.field(scheduleField('flatRate', i, 'from'))} onChange={(from) => setTenForm({ ...tenForm, flatRates: alle.map((x, k) => (k === i ? { ...x, from } : x)) })} />
                    <Field label="Betrag €/Monat" {...tenErrors.field(scheduleField('flatRate', i, 'amount'))}>
                      <input inputMode="decimal" value={p.amount} placeholder="z. B. 90,00" onChange={(e) => setTenForm({ ...tenForm, flatRates: alle.map((x, k) => (k === i ? { ...x, amount: e.target.value } : x)) })} />
                    </Field>
                    {alle.length > 1
                      ? <button className="icon-btn danger" title="Zeile entfernen" aria-label="Zeile entfernen" onClick={() => { tenErrors.clear(); setTenForm({ ...tenForm, flatRates: alle.filter((_, k) => k !== i) }) }}>🗑</button>
                      : <span />}
                  </div>
                ))}
                <PartialMonthNote rows={tenForm.flatRates} start={tenForm.start} end={tenForm.end} kind="flatRate" />
                <button className="btn small secondary field-add" onClick={() => setTenForm({ ...tenForm, flatRates: [...(tenForm.flatRates.length > 0 ? tenForm.flatRates : [{ from: '', amount: '' }]), { from: '', amount: '' }] })}>+ Änderung ab Monat …</button>
              </div>
            )}

            <VatTenancyFields
              form={tenForm.vat}
              onChange={(vat) => setTenForm({ ...tenForm, vat })}
              unitKind={unitKindAtStart(units, tenForm.unitId, tenForm.start, localToday())}
              parkingKindLeft={parkingKindLeft(units, tenForm.unitId, tenForm.vat.storedVat, tenForm.start, localToday())}
              issuedAfter={tenInvoices !== null && tenInvoices.id === tenForm.id ? issuedAfterOf(tenInvoices.invoices, tenForm.vat.until) : null}
              lost={tenInvoices !== null && tenInvoices.id === tenForm.id ? lostTaxOf(tenInvoices.invoices, tenForm.vat, tenForm.start, tenForm.end) : null}
              start={tenForm.start}
              today={localToday()}
              amounts={{ baseRents: tenForm.baseRents, prepayments: tenForm.prepayments }}
              field={(f) => tenErrors.field(f)}
            />

            <div className="field-group">
              <div className="field-group-label"><Term id="parkingSpace">Stellplatz</Term></div>
              {/* #890: Hinweise und Auswahl nennen die Einheit nach ihrer Art, bei einem Stellplatz als Einheit „einen weiteren“. */}
              <Field label="Stellplatz oder Garage" hint={tenForm.parking === '' ? parkingNoneHint(tenUnitWord) : parkingHints(tenUnitWord)[tenForm.parking]}>
                <select value={tenForm.parking} onChange={(e) => setTenForm({ ...tenForm, parking: parkingOptions(tenUnitWord).find((o) => o.value === e.target.value)?.value ?? '' })}>
                  {parkingOptions(tenUnitWord).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>
              </Field>
              {tenForm.parking !== '' && (() => {
                const choices = parkingUnitChoices(units, tenForm.unitId, tenForm.start, localToday(), tenForm.parkingUnitId)
                const same = parkingUnitSuggestion(tenForm, choices)
                return choices.length > 0 && (
                  <>
                    <Field label="Angelegter Stellplatz" hint={parkingUnitHint(tenForm)}>
                      <select value={tenForm.parkingUnitId} onChange={(e) => setTenForm(withParkingUnit(tenForm, e.target.value, units))}>
                        <option value="">{PARKING_UNIT_NONE}</option>
                        {choices.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
                      </select>
                    </Field>
                    {same && (
                      <p className="muted fine">
                        {`Es gibt einen angelegten Stellplatz „${same.label}“. Ist es derselbe? `}
                        <button type="button" className="btn small ghost" onClick={() => setTenForm(withParkingUnit(tenForm, same.value, units))}>Zuordnen</button>
                      </p>
                    )}
                  </>
                )
              })()}
              {tenForm.parking !== '' && (
                <Field label="Bezeichnung des Stellplatzes" hint="Etwa „Garage 3“ oder „Stellplatz hinter dem Haus“.">
                  <input value={tenForm.parkingLabel} maxLength={100} onChange={(e) => setTenForm({ ...tenForm, parkingLabel: e.target.value })} />
                </Field>
              )}
              {tenForm.parking === 'separate' && (() => {
                const rows = tenForm.parkingRents.length > 0 ? tenForm.parkingRents : [{ from: '', amount: '' }]
                return (
                  <>
                    {rows.map((p, i, alle) => (
                      <div className="staffel-row" key={i}>
                        <MonthField label={scheduleLabel('parkingRent')} placeholder={startsSchedule(alle, i) ? 'ab Einzug' : undefined} value={p.from} start={tenForm.start} today={localToday()} {...tenErrors.field(scheduleField('parkingRent', i, 'from'))} onChange={(from) => setTenForm({ ...tenForm, parkingRents: alle.map((x, k) => (k === i ? { ...x, from } : x)) })} />
                        <Field label="Stellplatzmiete €/Monat" {...tenErrors.field(scheduleField('parkingRent', i, 'amount'))}>
                          <input inputMode="decimal" value={p.amount} placeholder="z. B. 50,00" onChange={(e) => setTenForm({ ...tenForm, parkingRents: alle.map((x, k) => (k === i ? { ...x, amount: e.target.value } : x)) })} />
                        </Field>
                        {alle.length > 1
                          ? <button className="icon-btn danger" title="Zeile entfernen" aria-label="Zeile entfernen" onClick={() => { tenErrors.clear(); setTenForm({ ...tenForm, parkingRents: alle.filter((_, k) => k !== i) }) }}>🗑</button>
                          : <span />}
                      </div>
                    ))}
                    <PartialMonthNote rows={tenForm.parkingRents} start={tenForm.start} end={tenForm.end} kind="parkingRent" />
                    <button className="btn small secondary field-add" onClick={() => setTenForm({ ...tenForm, parkingRents: [...rows, { from: '', amount: '' }] })}>+ Änderung ab Monat …</button>
                  </>
                )
              })()}
            </div>

            {(() => {
              // Bei getrennter Heizkostenabrechnung gehört zu jedem Mietverhältnis seine Heizvorauszahlung,
              // auch zu einem neuen (Durchsicht von #231); die Staffel oben ist dann die übrige Vorauszahlung.
              // Eine eigene Feldgruppe mit dem Abstand der übrigen, und der Satz nennt den Grund
              // (Rückmeldung zur Laienprobe).
              const plant = separateHeatingPlant(units.find((u) => u.id === tenForm.unitId) ?? { id: tenForm.unitId }, plants)
              if (tenForm.heatingPrepayments.length === 0 && plant === null) return null
              const rows = tenForm.heatingPrepayments.length > 0 ? tenForm.heatingPrepayments : [{ from: '', amount: '' }]
              return (
                <div className="field-group">
                  <div className="field-group-label">Heizvorauszahlung je Monat (neben der übrigen Vorauszahlung) - Staffel</div>
                  <p className="muted">
                    {plant
                      ? (
                        <>
                          {plant.separateSpans.some((x) => x.until === null)
                            ? <>Erscheint, weil die Heizung „{plant.name || 'Heizanlage'}“ die Heizkosten getrennt abrechnet (<Term id="separateHeatingSettlement">getrennte Heizkostenabrechnung</Term> mit eigener Vorauszahlung).</>
                            // #704, Durchsicht K3: Ohne Spanne bleibt es bei einer Abrechnung, aufgeteilt ist nur die Vorauszahlung.
                            : <>Erscheint, weil für die Heizung „{plant.name || 'Heizanlage'}“ die Vorauszahlung aufgeteilt ist; die Abrechnung weist beide Vorauszahlungen getrennt aus.</>}
                          {' '}Ändern unter Stammdaten → Heizung.
                        </>
                      )
                      : <>Erscheint, weil für dieses Mietverhältnis eine Heizvorauszahlung eingetragen ist.</>}
                    {/* #712, Durchsicht M3: Deckt die zweite Vorauszahlung auch Wasser, steht es am Eingabefeld. */}
                    {coversWaterNote(plant) !== null && <>{' '}{coversWaterNote(plant)}</>}
                    {' '}Die Staffel „NK-Vorauszahlung“ oben ist dann die übrige Vorauszahlung; ändert sich eine der beiden, tragen Sie die neue ab demselben Monat hier oder oben ein.
                  </p>
                  {rows.map((p, i) => (
                    <div key={i} className="staffel-row">
                      <MonthField label={scheduleLabel('heatingPrepayment')} placeholder={startsSchedule(rows, i) ? 'ab Einzug' : undefined} value={p.from} start={tenForm.start} today={localToday()} {...tenErrors.field(scheduleField('heatingPrepayment', i, 'from'))} onChange={(from) => setTenForm({ ...tenForm, heatingPrepayments: rows.map((x, k) => (k === i ? { ...x, from } : x)) })} />
                      <Field label="Betrag €/Monat" {...tenErrors.field(scheduleField('heatingPrepayment', i, 'amount'))}>
                        <input inputMode="decimal" value={p.amount} placeholder="z. B. 120,00" onChange={(e) => setTenForm({ ...tenForm, heatingPrepayments: rows.map((x, k) => (k === i ? { ...x, amount: e.target.value } : x)) })} />
                      </Field>
                      {rows.length > 1
                        ? <button className="icon-btn danger" title="Zeile entfernen" aria-label="Zeile entfernen" onClick={() => { tenErrors.clear(); setTenForm({ ...tenForm, heatingPrepayments: rows.filter((_, k) => k !== i) }) }}>🗑</button>
                        : <span />}
                    </div>
                  ))}
                  <PartialMonthNote rows={rows} start={tenForm.start} end={tenForm.end} kind="heatingPrepayment" />
                  <button className="btn small secondary field-add" onClick={() => setTenForm({ ...tenForm, heatingPrepayments: [...rows, { from: '', amount: '' }] })}>+ Änderung ab Monat …</button>
                </div>
              )
            })()}

            {/* Aufgeklappt, wenn die gespeicherte IBAN vermutlich falsch ist (#279): Der Hinweis steht darin. */}
            <details className="extra-details" style={{ width: '100%' }} open={storedIbanInvalid(tenancies.find((t) => t.id === tenForm.id)?.iban) || rentJumpField !== null || noteJump || undefined}>
              <summary>Weitere Angaben - Kontakt, Kaution, Vertrag, Mieterhöhung (optional)</summary>
              <div className="row">
                <Field label="E-Mail">
                  <input type="email" value={tenForm.email} onChange={(e) => setTenForm({ ...tenForm, email: e.target.value })} placeholder="mieter@example.de" />
                </Field>
                <Field label="Telefon">
                  <input value={tenForm.phone} onChange={(e) => setTenForm({ ...tenForm, phone: e.target.value })} placeholder="0123 456789" />
                </Field>
                <Field label="Abweichende Anschrift (Schriftverkehr)" hint={ownAddressWarning(tenForm.tenantName, tenForm.correspondenceAddress) ?? 'Straße, PLZ Ort. Steht im Anschriftfeld der Abrechnung, etwa nach dem Auszug.'}>
                  <input value={tenForm.correspondenceAddress} onChange={(e) => setTenForm({ ...tenForm, correspondenceAddress: e.target.value })} placeholder="z. B. Birkenweg 3, 54321 Anderswo" />
                </Field>
                {/* #415, Teil 2: die Anrede im Anschreiben ({Anrede}); ohne Eintrag gilt der Vorschlag im Feld. */}
                <Field label="Anrede im Brief" width="l" hint="Etwa „Sehr geehrte Frau Becker“; ein Komma am Ende ergänzt Mietfuchs. Ohne Eintrag steht im Brief, was im Feld vorgeschlagen ist.">
                  <input value={tenForm.letterSalutation} onChange={(e) => setTenForm({ ...tenForm, letterSalutation: e.target.value })} placeholder={salutationOf(tenForm.tenantName.trim() || 'Name', '')} />
                </Field>
                {/* Je Mietverhältnis neu (Durchsicht zu #279): Der Dialog bleibt offen, wenn „Hier beheben →“
                    oder ein Klick in der Liste ein anderes öffnet, und das Feld wüsste sonst noch,
                    dass es schon verlassen wurde. */}
                <IbanInput
                  key={tenForm.id ?? 'neu'}
                  label="Mieter-IBAN (für Lastschrift / Guthaben-Rückzahlung)"
                  value={tenForm.iban}
                  stored={tenancies.find((t) => t.id === tenForm.id)?.iban}
                  onChange={(iban) => setTenForm({ ...tenForm, iban })}
                  placeholder="DE.."
                  {...tenErrors.field('iban')}
                />
                {/* #945: Zahlungsweg für das Anschreiben der Abrechnung; die Auswahl zeigt den gespeicherten Wert. */}
                <Field label="Zahlungsweg" hint={<>{PAYMENT_METHOD_HINT} <Term id="directDebit">Mehr zur Lastschrift</Term></>}
                  notice={debitWithoutIban(tenForm.paymentMethod, normalizeIban(tenForm.iban)) ? PAYMENT_METHOD_NO_IBAN : undefined}>
                  <select value={tenForm.paymentMethod} onChange={(e) => setTenForm({ ...tenForm, paymentMethod: asPaymentMethod(e.target.value) })}>
                    {PAYMENT_METHOD_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                  </select>
                </Field>
                {/* #191: Art der Miete und Ausschluss von Erhöhungen; gerechnet wird damit nur bei einer Mieterhöhung (#765:
                    deshalb hier beim Vertrag und nicht vor der Kaltmiete). */}
                <div className="field-grid basis-full">
                  <Field label="Art der Miete" hint={RENT_KIND_HINT}>
                    <select aria-label="Art der Miete" data-autofocus={rentJumpField === 'rentKind' || undefined} value={tenForm.rentKind} onChange={(e) => setTenForm({ ...tenForm, rentKind: rentKindOptions().find((o) => o.value === e.target.value)?.value ?? '' })}>
                      {rentKindOptions().map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                    </select>
                  </Field>
                  <Field label="Schließt der Vertrag Mieterhöhungen aus?" hint={EXCLUSION_HINT}>
                    <select aria-label="Schließt der Vertrag Mieterhöhungen aus?" data-autofocus={rentJumpField === 'exclusion' || undefined} value={tenForm.rentIncreaseExcluded} onChange={(e) => setTenForm({ ...tenForm, rentIncreaseExcluded: exclusionOptions().find((o) => o.value === e.target.value)?.value ?? '' })}>
                      {exclusionOptions().map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                    </select>
                  </Field>
                </div>
                <Field label="Vertragsdatum" {...tenErrors.field('contractDate')}>
                  <input type="date" value={tenForm.contractDate} onChange={(e) => setTenForm({ ...tenForm, contractDate: e.target.value })} />
                </Field>
                {/* #334: Fälligkeit der Miete laut Vertrag; „Wie im Gesetz“ nennt, was ohne Angabe gilt. */}
                <Field label={<><Term id="rentDue">Fälligkeit der Miete</Term></>} hint={rentDueHint({ ...tenForm.rentDue, start: tenForm.start, contractDate: tenForm.contractDate })}>
                  <select value={tenForm.rentDue.rentDue} onChange={(e) => setTenForm({ ...tenForm, rentDue: { ...tenForm.rentDue, rentDue: e.target.value as RentDueChoice } })}>
                    {rentDueOptions().map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                  </select>
                </Field>
                {tenForm.rentDue.rentDue === 'dayOfMonth' && (
                  <Field label="Tag des Monats" width="s" required {...tenErrors.field('rentDueDay')}>
                    <input value={tenForm.rentDue.rentDueDay} inputMode="numeric" placeholder="z. B. 15" onChange={(e) => setTenForm({ ...tenForm, rentDue: { ...tenForm.rentDue, rentDueDay: e.target.value } })} />
                  </Field>
                )}
                <label className="checkline">
                  <input type="checkbox" checked={tenForm.rentDue.firstRentAtStart} onChange={(e) => setTenForm({ ...tenForm, rentDue: { ...tenForm.rentDue, firstRentAtStart: e.target.checked } })} />
                  <span>Erste Miete schon bei Mietbeginn fällig</span>
                </label>
                {/* #96 PR 2 (Entwurf B3): Zeile 10 der Anlage V; die eigentliche Folge liegt bei der verbilligten Vermietung.
                    „Zu Wohnzwecken“ wie Kennzahl 62 (Durchsicht K3): Eine Garage zählt nicht, auch wenn der Haken gesetzt ist. */}
                <label className="checkline">
                  <input type="checkbox" checked={tenForm.relative} onChange={(e) => setTenForm({ ...tenForm, relative: e.target.checked })} />
                  <span>An Angehörige zu Wohnzwecken vermietet (für die Steuer, siehe <Term id="cheapRent">verbilligte Vermietung</Term>)</span>
                </label>
                <Field label={<Term id="deposit">Kaution €</Term>} hint={depositLimitHint(tenForm, unitKindAtStart(units, tenForm.unitId, tenForm.start, localToday())) ?? undefined} {...tenErrors.field('deposit')}>
                  <input value={tenForm.deposit} inputMode="decimal" placeholder="z. B. 2.400,00" onChange={(e) => setTenForm({ ...tenForm, deposit: e.target.value })} />
                </Field>
                <Field label="Kautionsstatus" hint={hasDepositEntries ? 'Der Stand ergibt sich aus den Kautionsbuchungen (in der Liste unter „Mehr“ bei „Kaution führen“).' : undefined}>
                  <select value={formTenancy && hasDepositEntries ? depositState(formTenancy, entriesOf(formTenancy.id)).status : tenForm.depositStatus} disabled={!tenForm.deposit.trim() || hasDepositEntries} onChange={(e) => setTenForm({ ...tenForm, depositStatus: e.target.value as DepositStatus })}>
                    {/* Gesperrt sagt das Feld dasselbe wie die Marke der Liste, etwa „abgerechnet“ (Durchsicht #1169, S1) */}
                    {(Object.keys(DEPOSIT_STATUS_LABELS) as DepositStatus[]).map((s) => (
                      <option key={s} value={s}>{formTenancy && hasDepositEntries && s === depositState(formTenancy, entriesOf(formTenancy.id)).status ? depositStatusLabel(depositState(formTenancy, entriesOf(formTenancy.id))) : DEPOSIT_STATUS_LABELS[s]}</option>
                    ))}
                  </select>
                </Field>
                <Field label="Form der Sicherheit">
                  <select value={tenForm.depositForm} onChange={(e) => setTenForm({ ...tenForm, depositForm: DEPOSIT_FORM_OPTIONS.find((o) => o.value === e.target.value)?.value ?? '' })}>
                    {DEPOSIT_FORM_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                  </select>
                </Field>
                <Field label="Notiz">
                  <input data-autofocus={noteJump || undefined} value={tenForm.notes} onChange={(e) => setTenForm({ ...tenForm, notes: e.target.value })} placeholder="freie Notiz zum Mietverhältnis" />
                </Field>
              </div>
            </details>

            {/* #830: Mieter mit Hauswarttätigkeiten. Kosten dieser Art trägt er nicht (sein Anteil bleibt beim Vermieter);
                die Vergütung wird mit der Miete verrechnet und zählt im Mietkonto als bezahlt. */}
            <details className="extra-details" style={{ width: '100%' }} open={tenForm.caretakerTasks.length > 0 || tenForm.caretakerFees.length > 0 || undefined}>
              <summary>Hauswarttätigkeiten des Mieters (optional)</summary>
              <div className="field-group">
                <div className="muted">
                  Erledigt der Mieter Arbeiten im Haus selbst, trägt er für diese Zeit die Positionen nicht, die Sie bei den
                  Kosten als „vom Mieter als Hauswart erledigt“ markieren; seinen Anteil tragen Sie, nicht die übrigen Mieter (siehe <Term id="caretakerTenant">Mieter mit Hauswarttätigkeiten</Term>).
                </div>
                {/* Durchsicht M3: je Tätigkeit ab wann, wahlweise bis wann; sie wirkt nur für diese Tage. Durchsicht M2: nur an
                    Positionen, die als vom Mieter erledigt markiert sind. */}
                {tenForm.caretakerTasks.map((row, i, alle) => (
                  <div className="staffel-row" key={i}>
                    <Field label="Tätigkeit">
                      <select value={row.task} onChange={(e) => setTenForm({ ...tenForm, caretakerTasks: alle.map((x, k) => (k === i ? { ...x, task: CARETAKER_TASKS.find((c) => c.task === e.target.value)?.task ?? x.task } : x)) })}>
                        {CARETAKER_TASKS.map(({ task, label }) => <option key={task} value={task}>{label}</option>)}
                      </select>
                    </Field>
                    <MonthField label="ab" placeholder="ab Einzug" value={row.from} start={tenForm.start} today={localToday()} onChange={(from) => setTenForm({ ...tenForm, caretakerTasks: alle.map((x, k) => (k === i ? { ...x, from } : x)) })} />
                    <MonthField label="bis (optional)" placeholder="ohne Ende" value={row.until} start={tenForm.start} today={localToday()} onChange={(until) => setTenForm({ ...tenForm, caretakerTasks: alle.map((x, k) => (k === i ? { ...x, until } : x)) })} />
                    <button className="icon-btn danger" title="Tätigkeit entfernen" aria-label="Tätigkeit entfernen" onClick={() => setTenForm({ ...tenForm, caretakerTasks: alle.filter((_, k) => k !== i) })}>🗑</button>
                  </div>
                ))}
                <button className="btn small secondary field-add" onClick={() => setTenForm({ ...tenForm, caretakerTasks: [...tenForm.caretakerTasks, { task: CARETAKER_TASKS.find((c) => !tenForm.caretakerTasks.some((x) => x.task === c.task))?.task ?? 'Gebäudereinigung', from: '', until: '' }] })}>+ weitere Tätigkeit</button>
              </div>
              <div className="field-group">
                <div className="field-group-label">Vergütung je Monat, mit der Miete verrechnet - Staffel</div>
                <div className="muted">
                  Zählt im Mietkonto als bezahlte Miete. Umgelegt und als Ausgabe gezählt wird sie nur, wenn Sie sie als
                  Kostenposition „Hauswart“ erfassen. Zahlen Sie die Vergütung getrennt aus, tragen Sie sie hier nicht ein.
                </div>
                {(tenForm.caretakerFees.length > 0 ? tenForm.caretakerFees : [{ from: '', amount: '' }]).map((p, i, alle) => (
                  <div className="staffel-row" key={i}>
                    <MonthField label={scheduleLabel('caretakerFee')} placeholder={startsSchedule(alle, i) ? 'ab Einzug' : undefined} value={p.from} start={tenForm.start} today={localToday()} {...tenErrors.field(scheduleField('caretakerFee', i, 'from'))} onChange={(from) => setTenForm({ ...tenForm, caretakerFees: alle.map((x, k) => (k === i ? { ...x, from } : x)) })} />
                    <Field label="Vergütung €/Monat" {...tenErrors.field(scheduleField('caretakerFee', i, 'amount'))}>
                      <input inputMode="decimal" value={p.amount} placeholder="z. B. 50,00" onChange={(e) => setTenForm({ ...tenForm, caretakerFees: alle.map((x, k) => (k === i ? { ...x, amount: e.target.value } : x)) })} />
                    </Field>
                    {alle.length > 1
                      ? <button className="icon-btn danger" title="Zeile entfernen" aria-label="Zeile entfernen" onClick={() => { tenErrors.clear(); setTenForm({ ...tenForm, caretakerFees: alle.filter((_, k) => k !== i) }) }}>🗑</button>
                      : <span />}
                  </div>
                ))}
                <button className="btn small secondary field-add" onClick={() => setTenForm({ ...tenForm, caretakerFees: [...(tenForm.caretakerFees.length > 0 ? tenForm.caretakerFees : [{ from: '', amount: '' }]), { from: '', amount: '' }] })}>+ Änderung ab Monat …</button>
              </div>
            </details>
            {/* #982: Kleinreparaturklausel, wie im Mietvertrag; die Reparaturen ordnen Sie auf der Seite Kosten zu. */}
            <details className="extra-details" style={{ width: '100%' }} open={tenForm.smallRepair.enabled || undefined}>
              <summary>Kleinreparaturklausel (optional)</summary>
              <div className="field-grid">
                <label className="checkline basis-full">
                  <input type="checkbox" checked={tenForm.smallRepair.enabled} onChange={(e) => setTenForm({ ...tenForm, smallRepair: { ...tenForm.smallRepair, enabled: e.target.checked } })} />
                  <span>Der Mietvertrag enthält eine <Term id="smallRepairClause">Kleinreparaturklausel</Term></span>
                </label>
                {tenForm.smallRepair.enabled && (
                  <>
                    <Field label="Grenze je Reparatur €" required>
                      <input inputMode="decimal" value={tenForm.smallRepair.perRepair} placeholder="z. B. 100,00" onChange={(e) => setTenForm({ ...tenForm, smallRepair: { ...tenForm.smallRepair, perRepair: e.target.value } })} />
                    </Field>
                    <Field label="Jahresgrenze € (optional)" hint="Betrag laut Vertrag">
                      <input inputMode="decimal" value={tenForm.smallRepair.yearAmount} placeholder="z. B. 300,00" onChange={(e) => setTenForm({ ...tenForm, smallRepair: { ...tenForm.smallRepair, yearAmount: e.target.value } })} />
                    </Field>
                    <Field label="oder % der Jahresmiete (optional)" hint="Stehen beide da, gilt der kleinere Betrag.">
                      <input inputMode="decimal" value={tenForm.smallRepair.yearPercent} placeholder="z. B. 6" onChange={(e) => setTenForm({ ...tenForm, smallRepair: { ...tenForm.smallRepair, yearPercent: e.target.value } })} />
                    </Field>
                    {tenForm.smallRepair.yearPercent.trim() !== '' && (
                      <Field label="Jahresmiete" hint={tenForm.costModel === 'inclusive' && tenForm.smallRepair.yearBasis === 'cold' ? SMALL_REPAIR_INCLUSIVE_HINT : undefined}>
                        <select value={tenForm.smallRepair.yearBasis} onChange={(e) => setTenForm({ ...tenForm, smallRepair: { ...tenForm.smallRepair, yearBasis: smallRepairBasisOptions(tenForm.costModel === 'inclusive').find((o) => o.value === e.target.value)?.value ?? 'cold' } })}>
                          {smallRepairBasisOptions(tenForm.costModel === 'inclusive').map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                        </select>
                      </Field>
                    )}
                    {smallRepairFormNotes(tenForm.smallRepair, smallRepairFormContext(tenForm, tenancies.find((t) => t.id === tenForm.id), units))
                      .map((n) => <TextNotice key={n} level="warning" className="basis-full" text={n} />)}
                  </>
                )}
                {/* Durchsicht S6: was im Jahr angerechnet, bezahlt und offen ist; nur am gespeicherten Mietverhältnis mit Klausel. */}
                {tenForm.id !== undefined && tenancies.find((t) => t.id === tenForm.id)?.smallRepair !== undefined && (
                  <SmallRepairYearView tenancyId={tenForm.id} propertyId={propertyId ?? undefined} />
                )}
              </div>
            </details>
          </div>
        </Drawer>
      )}

      {unitForm && (
        <Drawer
          // Ein anderer Datensatz im offenen Fenster ist ein neues Formular (Durchsicht S3)
          key={unitForm.id ?? 'neu'}
          open
          title={unitForm.id ? `${formUnitWord(units, unitForm).noun} bearbeiten` : newUnitTitle(formUnitWord(units, unitForm))}
          subtitle={unitForm.id ? unitForm.name : undefined}
          onClose={() => { unitErrors.clear(); setUnitForm(null) }}
          onSubmit={() => void saving.run(saveUnit)}
          busy={saving.busy}
          value={unitForm}
          errors={unitErrors}
          remove={(() => { const saved = unitForm.id ? units.find((x) => x.id === unitForm.id) : undefined; return saved ? { onRemove: () => void deleteUnit(saved) } : undefined })()}
          actions={<button className="btn" disabled={saving.busy} onClick={() => void saving.run(saveUnit)}>{unitForm.id ? 'Speichern' : 'Anlegen'}</button>}
        >
          <div className="row">
            <Field label="Name" required {...unitErrors.field('name')}>
              <input value={unitForm.name} onChange={(e) => setUnitForm({ ...unitForm, name: e.target.value })} placeholder="z. B. OG links" />
            </Field>
            {/* Art der Einheit (#316, #697): ohne Voreinstellung, auch bei neuen Einheiten; ein Zimmer hat die Art seiner Wohnung. */}
            {unitForm.parentUnitId === '' && (
              <Field label="Was ist diese Einheit?" hint="Ohne Angabe gilt sie als Wohnung, ohne Fläche und Personen wie ein Stellplatz. Bei Gewerbe, Stellplatz und Lager gelten Regeln für Wohnraum wie Mieterhöhung und Kautionsgrenze nicht.">
                <select value={unitForm.kind} onChange={(e) => setUnitForm({ ...unitForm, kind: e.target.value as UnitKind | '' })}>
                  {unitKindOptions().map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>
              </Field>
            )}
            <Field label={areaLabelOf(unitForm.parentUnitId === '' ? unitForm.kind : '')} required hint={unitForm.parentUnitId === '' ? '0 für Garage, Stellplatz oder Lager; sie zählt dann beim Flächenschlüssel nicht mit.' : '0 nur für einen Raum, den niemand bewohnt, etwa einen Abstellraum.'} {...unitErrors.field('areaM2')}>
              <input value={unitForm.areaM2} inputMode="decimal" onChange={(e) => setUnitForm({ ...unitForm, areaM2: e.target.value })} placeholder="z. B. 85,5" />
            </Field>
            <Field label="Zimmer" {...unitErrors.field('rooms')}>
              <input inputMode="decimal" value={unitForm.rooms} onChange={(e) => setUnitForm({ ...unitForm, rooms: e.target.value })} placeholder="z. B. 3" />
            </Field>
            {(property?.kind === 'etw' || unitForm.mea.trim() !== '') && (
              <Field label={<Term id="mea">Miteigentumsanteile</Term>} hint="Aus der Teilungserklärung oder der Hausgeldabrechnung; für den Umlageschlüssel „laut Gemeinschaftsabrechnung“." {...unitErrors.field('mea')}>
                <input value={unitForm.mea} onChange={(e) => setUnitForm({ ...unitForm, mea: e.target.value })} placeholder="z. B. 124" inputMode="decimal" />
              </Field>
            )}
            <Field label="Etage" width="m">
              <input value={unitForm.floor} onChange={(e) => setUnitForm({ ...unitForm, floor: e.target.value })} placeholder="z. B. 1. OG" />
            </Field>
            {/* #964: eigene Hausnummer des Eingangs; leer gilt die Anschrift des Objekts. */}
            <Field label={<Term id="unitAddress">Anschrift des Eingangs</Term>} width="l"
              hint={UNIT_ADDRESS_HINT}>
              <input value={unitForm.address} onChange={(e) => setUnitForm({ ...unitForm, address: e.target.value })} placeholder={unitAddressPlaceholder(unitForm, units, property)} />
            </Field>
            {/* Objekt einer Wohnung (#180): ab zwei Objekten; der Wechsel fragt beim Speichern nach. */}
            {propertyChoices.length > 0 && (
              <Field label="Objekt" hint={moveLock ?? (moving ? 'Beim Speichern fragt Mietfuchs nach, bevor die Wohnung in das andere Objekt wechselt.' : 'Falsch angelegt oder das Haus aufgeteilt? Hier wechselt die Wohnung samt Mietverhältnissen in ein anderes Objekt.')}>
                <select value={unitForm.propertyId} disabled={moveLock !== null} onChange={(e) => setUnitForm({ ...unitForm, propertyId: e.target.value, parentUnitId: savedUnit !== undefined && e.target.value !== savedUnit.propertyId ? '' : unitForm.parentUnitId })}>
                  {propertyChoices.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
                </select>
              </Field>
            )}
            {/* Zimmer einer Wohnung (#573): Die Auswahl bietet nur, was der Server annimmt (parentUnitOptions). */}
            {!moving && (unitForm.parentUnitId !== '' || parentChoices.length > 0) && (
              <Field label={<Term id="roomOfFlat">Liegt als Zimmer in der Wohnung</Term>} hint="Leer lassen, wenn diese Einheit eine Wohnung oder ein Stellplatz ist. Ein Zimmer einer Wohngemeinschaft vermieten Sie einzeln; seine Fläche zählt anteilig an der Wohnung.">
                <select value={unitForm.parentUnitId} onChange={(e) => setUnitForm({ ...unitForm, parentUnitId: e.target.value })}>
                  <option value="">keine, eine eigene Wohnung</option>
                  {parentChoices.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
                </select>
              </Field>
            )}
            {unitHasRooms && (
              <small className="muted basis-full">
                Diese Wohnung hat {roomCountOf(units, unitForm.id ?? '')} Zimmer.
                Die Zimmer werden einzeln vermietet; Nutzung, Personen und Nutzungswechsel tragen Sie deshalb an den Zimmern ein.
              </small>
            )}
            {!unitHasRooms && (<>
            <label className="field">
              Nutzung
              <select value={unitForm.usage} onChange={(e) => setUnitForm({ ...unitForm, usage: e.target.value as UnitUsage })}>
                {(Object.keys(UNIT_USAGE_LABELS) as UnitUsage[]).map((k) => (
                  <option key={k} value={k}>{UNIT_USAGE_LABELS[k]}</option>
                ))}
              </select>
              <small className="muted">
                {unitForm.usage === 'vermietet' && 'Die Wohnung nimmt an der Verteilung teil, ihren Anteil trägt der Mieter.'}
                {unitForm.usage === 'eigen' && <>Zählt in die <Term id="distributionBasis">Verteilbasis</Term>, hat aber keinen Mieter - der Anteil ist Ihr <Term id="ownShare">Eigenanteil</Term>. Richtig für selbst bewohnte Wohnungen, etwa neben einer <Term id="granny">Einliegerwohnung</Term>, denn Kosten für das ganze Haus dürfen nur anteilig umgelegt werden.</>}
                {unitForm.usage === 'ausgenommen' && <>Bleibt vollständig außen vor. Nur richtig, wenn die Wohnung nicht zur <Term id="billingUnit">Abrechnungseinheit</Term> gehört (z. B. separat abgerechnete Einheit) - sonst tragen die Mieter deren Anteil mit.</>}
              </small>
            </label>
            {/* Nutzungswechsel (#259): eine Staffel „ab Tag“, die Nutzung oben gilt bis zum ersten Wechsel. */}
            <div className="field-group">
              <div className="field-group-label"><Term id="usageChange">Nutzungswechsel</Term></div>
              {unitForm.usageChanges.map((c, i) => (
                <div className="staffel-row" key={i}>
                  <Field label="Neue Nutzung ab" required {...unitErrors.field(usageChangeField(i))}>
                    <input type="date" value={c.from} onChange={(e) => setUnitForm({ ...unitForm, usageChanges: unitForm.usageChanges.map((x, k) => (k === i ? { ...x, from: e.target.value } : x)) })} />
                  </Field>
                  <Field label="Nutzung">
                    <select value={c.usage} onChange={(e) => setUnitForm({ ...unitForm, usageChanges: unitForm.usageChanges.map((x, k) => (k === i ? { ...x, usage: e.target.value as UnitUsage } : x)) })}>
                      {(Object.keys(UNIT_USAGE_LABELS) as UnitUsage[]).map((k) => (
                        <option key={k} value={k}>{UNIT_USAGE_LABELS[k]}</option>
                      ))}
                    </select>
                  </Field>
                  <button className="icon-btn danger" title="Zeile entfernen" aria-label="Zeile entfernen" onClick={() => { unitErrors.clear(); setUnitForm({ ...unitForm, usageChanges: unitForm.usageChanges.filter((_, k) => k !== i) }) }}>🗑</button>
                </div>
              ))}
              <small className="muted">Ziehen Sie ein oder vermieten Sie die Wohnung zum ersten Mal, tragen Sie den Tag hier ein. Die Nutzung oben gilt bis zum ersten Wechsel; ein Mietverhältnis zählt nur in der vermieteten Zeit.</small>
              <button className="btn small secondary field-add" onClick={() => setUnitForm({ ...unitForm, usageChanges: [...unitForm.usageChanges, { from: '', usage: unitForm.usage === 'vermietet' ? 'eigen' : 'vermietet' }] })}>+ Wechsel ab Datum …</button>
            </div>
            {usesSelf(unitForm) && personsAsked(unitForm.parentUnitId === '' ? unitForm.kind : '') && (
              <Field label="Personen im eigenen Haushalt" hint="Für den Personenschlüssel und für Zähler, die nach Personen auf Zimmer geteilt werden. Ohne Angabe zählt Ihr Haushalt dort nicht, und die Mieter tragen seinen Anteil mit; Leerstand in dieser Zeit ist dann bei Kosten nach Personen in der Anlage V nicht abziehbar." {...unitErrors.field('selfPersons')}>
                <input inputMode="numeric" value={unitForm.selfPersons} onChange={(e) => setUnitForm({ ...unitForm, selfPersons: e.target.value })} placeholder="z. B. 2" />
              </Field>
            )}
            </>)}
            {/* Umbau (#316): die Art als Staffel ab Tag; die Art oben gilt bis zum ersten Wechsel. Nicht am Zimmer. */}
            {unitForm.parentUnitId === '' && (unitForm.kind !== '' || unitForm.kindChanges.length > 0) && (
              <div className="field-group">
                <div className="field-group-label">Umbau</div>
                {unitForm.kindChanges.map((c, i) => (
                  <div className="staffel-row" key={i}>
                    <Field label="Neue Art ab" required {...unitErrors.field(kindChangeField(i))}>
                      <input type="date" value={c.from} onChange={(e) => setUnitForm({ ...unitForm, kindChanges: unitForm.kindChanges.map((x, k) => (k === i ? { ...x, from: e.target.value } : x)) })} />
                    </Field>
                    <Field label="Art">
                      <select value={c.kind} onChange={(e) => setUnitForm({ ...unitForm, kindChanges: unitForm.kindChanges.map((x, k) => (k === i ? { ...x, kind: e.target.value as UnitKind } : x)) })}>
                        {unitKindOptions().filter((o) => o.value !== '').map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                      </select>
                    </Field>
                    <button className="icon-btn danger" title="Zeile entfernen" aria-label="Zeile entfernen" onClick={() => { unitErrors.clear(); setUnitForm({ ...unitForm, kindChanges: unitForm.kindChanges.filter((_, k) => k !== i) }) }}>🗑</button>
                  </div>
                ))}
                <small className="muted">Bauen Sie die Einheit um, etwa einen Laden zur Wohnung, tragen Sie den Tag hier ein. Die Art oben gilt bis zum ersten Wechsel.</small>
                <button className="btn small secondary field-add" onClick={() => setUnitForm({ ...unitForm, kindChanges: [...unitForm.kindChanges, { from: '', kind: unitForm.kind === 'wohnung' ? 'gewerbe' : 'wohnung' }] })}>+ Umbau ab Datum …</button>
              </div>
            )}
            {/* Leerstandsmiete (#1199): nicht an einer durchgehend selbst genutzten Einheit, dort gibt es keinen Leerstand */}
            {(unitForm.usage !== 'eigen' || unitForm.usageChanges.length > 0 || unitForm.vacancyRents.length > 0) && (
              <VacancyRentFields rows={unitForm.vacancyRents} hasRooms={unitHasRooms} errorOf={unitErrors.field} onRemoved={unitErrors.clear}
                onChange={(vacancyRents) => setUnitForm({ ...unitForm, vacancyRents })} />
            )}
            <FeatureField value={{ features: unitForm.features, text: unitForm.featureText }} used={usedFeatures} {...unitErrors.field('features')}
              onChange={(v) => setUnitForm({ ...unitForm, features: v.features, featureText: v.text })} />
            <LockKeyFields rows={unitForm.lockKeys} kinds={UNIT_LOCK_KEY_KINDS} errorOf={unitErrors.field} onRemoved={unitErrors.clear} onChange={(lockKeys) => setUnitForm({ ...unitForm, lockKeys })}
              hint="Wie viele es zu dieser Einheit insgesamt gibt, auch die beim Mieter. Schlüssel des ganzen Hauses tragen Sie am Objekt ein." />
            <Field label="Notiz">
              <input value={unitForm.notes} onChange={(e) => setUnitForm({ ...unitForm, notes: e.target.value })} placeholder="z. B. Bodenkammer Nr. 4" />
            </Field>
            {/* Anschlüsse (#117, #142): positiv gefragt, gespeichert wird nur die Ausnahme. Nur
                Zählerarten des Objekts, Warmwasser auch an einer selbst abgerechneten Anlage mit Warmwasser (#690),
                und schon gesetzte Ausnahmen; sonst gibt es nichts zu fragen. */}
            {connectionTypes(objectMeters, unitForm.noConnection, { water: waterConnectionAsked(plants, unitForm) }).length > 0 && (
              <details className="extra-details">
                <summary>
                  Weitere Angaben - Anschlüsse{connectionSummary(unitForm.noConnection) ? `: ${connectionSummary(unitForm.noConnection)}` : ''}
                </summary>
                <fieldset className="field no-connection">
                  <legend className="field-legend"><Term id="noConnection">Anschlüsse</Term> dieser Einheit:</legend>
                  <div className="checks">
                    {connectionTypes(objectMeters, unitForm.noConnection, { water: waterConnectionAsked(plants, unitForm) }).map((t) => (
                      <label key={t} className="checkline">
                        <input
                          type="checkbox"
                          checked={!unitForm.noConnection.includes(t)}
                          onChange={(e) => setUnitForm(setConnected(unitForm, t, e.target.checked))}
                        />
                        {METER_TYPE_LABELS[t]}
                      </label>
                    ))}
                  </div>
                  <small className="muted">Hat eine Einheit keinen Anschluss, etwa eine Garage ohne Wasser, das Häkchen entfernen. Dann fehlt ihr kein Zähler, und Verbrauchskosten dieser Art betreffen sie nicht. Das Häkchen „Warmwasser“ steht für die zentrale Anlage: Erwärmt ein Boiler oder Durchlauferhitzer das Wasser in der Wohnung, entfernen Sie es. Die Angabe gilt für alle noch offenen Jahre.</small>
                </fieldset>
              </details>
            )}
          </div>
        </Drawer>
      )}

      {noteTenancy && (
        <NoteReader key={noteTenancy.id} title="Notiz zum Mietverhältnis" subtitle={noteTenancy.tenantName} text={noteTenancy.notes ?? ''}
          onEdit={() => { setNoteFor(null); setNoteJump(true); openTenancy(noteTenancy) }} onClose={() => setNoteFor(null)} />
      )}
      {/* Erst mit den Buchungen: Sonst zeigte das Fenster nach einem Sprung kurz alle Raten als offen und verlor den Fokus (#1036). */}
      {depositTenancy && depositStock === 'ok' && (
        <DepositDrawer tenancy={depositTenancy} entries={entriesOf(depositTenancy.id)} info={depositInfo.find((i) => i.tenancyId === depositTenancy.id)}
          unit={units.find((u) => u.id === depositTenancy.unitId)} units={units} property={property} settings={settings}
          onChanged={() => { setDepositVersion((v) => v + 1); void reload() }} onClose={() => setDepositFor(null)} />
      )}

      {lettersOpen && settings && <TenantsLetterDrawer settings={settings} onManageTemplates={manageTemplates} onClose={() => setLettersOpen(false)} />}
      {letterTenancy && settings && (
        <TenantLetterDrawer key={letterTenancy.id} tenancy={letterTenancy} units={units} property={property ?? null} settings={settings} onManageTemplates={manageTemplates} onClose={() => setLetterFor(null)} />
      )}

      {installmentTenancy && (
        <InstallmentDrawer key={installmentTenancy.id} tenancy={installmentTenancy} unit={units.find((u) => u.id === installmentTenancy.unitId)} units={units}
          property={property} settings={settings} onChanged={() => void reload()} onClose={() => setInstallmentsFor(null)}
          onPayRate={onNavigate ? (pay) => { setInstallmentsFor(null); onNavigate('mietkonto', { kind: 'newPayment', ...pay }) } : undefined} />
      )}

      {vatConvertTenancy && (
        <VatConvertDrawer key={vatConvertTenancy.id} tenancy={vatConvertTenancy} context={vatConvertContext(vatConvertTenancy)} propertyId={propertyId ?? null} onClose={() => setVatConvertFor(null)} onSaved={reload} />
      )}

      {rentIncreaseTenancy && (
        <RentIncreaseDrawer key={rentIncreaseTenancy.id} tenancy={rentIncreaseTenancy} unit={units.find((u) => u.id === rentIncreaseTenancy.unitId)} units={units}
          property={property} settings={settings} onClose={() => {
            setRentIncreaseFor(null)
            setRentIncreaseJump(null)
            setRentIncreaseKept(null)
            // #1044: aus der Liste der angelegten Schreiben gekommen, dorthin zurück
            if (group?.away) { setGroup({ ...group, away: false }); return }
            if (rounds?.away) { setRounds({ ...rounds, away: false }); return }
            // #1067: aus der Übersicht gekommen, dorthin zurück (sie lädt neu: ein angelegter Entwurf steht dann als offen da)
            if (overviewReturn) { setOverviewReturn(false); setOverviewOpen(true) }
          }}
          // Zustimmung, Versand einer Indexanpassung und Rücknahme ändern die Kaltmiete-Staffel: neu laden, sonst zeigte
          // das Formular den alten Stand und scheiterte beim Speichern an der Marke (409).
          onChanged={reload}
          // #793: Die Eingaben gehen mit, ohne Rückfrage; zurück kommen sie nach Speichern oder Abbrechen des Mietverhältnisses.
          jumpTo={rentIncreaseJump}
          initial={rentIncreaseKept?.tenancyId === rentIncreaseTenancy.id ? rentIncreaseKept.kept : null}
          onEditTenancy={(kept, field) => {
            setRentIncreaseKept({ tenancyId: rentIncreaseTenancy.id, kept })
            setRentIncreaseFor(null)
            setRentIncreaseJump(null)
            tenErrors.clear()
            setRentJumpField(field)
            setTenForm(tenancyToForm(rentIncreaseTenancy))
          }} />
      )}

      {overviewOpen && (
        <RentIncreaseOverviewDrawer comparisonText={overviewComparison} onComparisonText={setOverviewComparison}
          onClose={() => setOverviewOpen(false)}
          onGroup={(rows, minimum) => { setOverviewOpen(false); setGroup({ rows, minimum, created: null, roundName: null, away: false }) }}
          onRounds={() => { setOverviewOpen(false); setRounds({ roundId: null, away: false }) }}
          onOpen={(row) => void openFromOverview(row, () => setOverviewOpen(false))} />
      )}

      {group && !group.away && (
        <RentIncreaseGroupDrawer rows={group.rows} minimum={group.minimum} created={group.created} roundName={group.roundName}
          onCreated={(created, roundName) => setGroup((g) => (g ? { ...g, created, roundName } : g))}
          onClose={() => { setGroup(null); setOverviewOpen(true) }}
          onOpen={(row, increaseId) => {
            // Im selben Objekt: zurück zur Liste; ein anderes Objekt hängt die Seite neu ein, dann zurück in die Übersicht
            if (row.propertyId === propertyId) {
              setGroup((g) => (g ? { ...g, away: true } : g))
              setRentIncreaseJump(increaseId)
              setRentIncreaseFor(row.tenancyId)
              return
            }
            void openFromOverview(row, () => setGroup(null), { increaseId })
          }} />
      )}

      {rounds && !rounds.away && (
        <RentIncreaseRoundsDrawer roundId={rounds.roundId} onRound={(roundId) => setRounds((r) => (r ? { ...r, roundId } : r))}
          onClose={() => { setRounds(null); setOverviewOpen(true) }}
          onOpen={(row, roundId) => {
            if (row.propertyId === propertyId) {
              setRounds({ roundId, away: true })
              setRentIncreaseJump(row.id)
              setRentIncreaseFor(row.tenancyId)
              return
            }
            void openFromOverview(row, () => setRounds(null), { increaseId: row.id, roundId })
          }} />
      )}

      {wizardFor && (
        <TenantChangeDrawer
          // Ein anderes Mietverhältnis im offenen Fenster ist ein neues Formular (Durchsicht S3)
          key={wizardFor.id}
          tenancy={wizardFor}
          initialName={wizardName}
          unit={units.find((u) => u.id === wizardFor.unitId)}
          parent={units.find((u) => u.id === units.find((x) => x.id === wizardFor.unitId)?.parentUnitId)}
          plants={plants}
          onClose={() => setWizardFor(null)}
          onDone={async () => {
            savedRef.current = wizardFor.id
            const former = wizardFor.tenantName
            setWizardFor(null)
            // Gespeichert ist der Wechsel; scheitert nur das Neuladen, sagt die Seite es, statt ihn noch einmal anzubieten (#150).
            try {
              await reload()
              setStaleAfterChange(false)
              // Bedienwege (#991): Rückmeldung mit den nächsten Schritten; die Kaution fragt der Wechsel selbst nicht ab.
              toast(`Mieterwechsel gespeichert. Die Kaution von ${former} rechnen Sie unter „Mehr“ bei „Kaution führen“ ab; die Kaution des neuen Mieters tragen Sie an seinem Mietverhältnis mit „✎ Bearbeiten“ ein.`)
            } catch {
              setStaleAfterChange(true)
            }
          }}
        />
      )}
    </>
  )
}

// ---------- Mieterwechsel im Seitenfenster ----------
// Auszugsdatum, Zwischenablesung der Zähler und neuer Mieter (oder Leerstand) in einem Seitenfenster (#346 Schritt 7,
// UI-Durchsicht N16). Gespeichert wird erst mit „Speichern“, in einer Anfrage, die der Server ganz oder gar nicht
// ausführt (#150). Abbrechen ändert nichts; scheitert das Speichern, auch nicht. Die Regeln stehen in tenantChange.ts:
// `tenantChangeProblems` meldet alles auf einmal am Feld, `buildTenantChange` baut denselben Rumpf wie vorher.

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/

function TenantChangeDrawer({ tenancy, unit, parent, plants, initialName = '', onClose, onDone }: {
  initialName?: string
  tenancy: Tenancy
  unit: Unit | undefined
  // Die Wohnung eines Zimmers (#573): Ihre Art gilt für das Zimmer (#880, Personenzahl).
  parent?: Unit
  plants: HeatingPlant[]
  onClose: () => void
  // Nach dem Speichern: Die Seite schließt das Fenster und lädt neu.
  onDone: () => Promise<void>
}) {
  const [meters, setMeters] = useState<Meter[]>([])
  // Nur für Zähler mit zwei Tarifen (#1023): Vor einem Wechsel auf zwei Tarife gibt es nur einen Stand
  const [knownReadings, setKnownReadings] = useState<Reading[]>([])
  const confirm = useConfirm()
  const [endDate, setEndDate] = useState('')
  const [meterValues, setMeterValues] = useState<Record<string, string>>({})
  const [vacancy, setVacancy] = useState(false)
  // #229: neue Anschrift, E-Mail und Telefon des ausziehenden Mieters, vorbelegt mit dem Mietverhältnis.
  const [contact, setContact] = useState<ContactForm>(() => contactForm(tenancy))
  const [newTenant, setNewTenant] = useState<NewTenantForm>(() => ({ ...EMPTY_NEW_TENANT, name: initialName }))
  // #902: für den Hinweis auf dieselbe Mieternummer an einem anderen Mietverhältnis
  const tenantNumbers = useTenantNumbers(true)
  // Der Einzug folgt dem Auszug (Tag danach), bis er selbst geändert wird.
  const [startTouched, setStartTouched] = useState(false)
  // #880: die Art der Einheit am Einzug des Nachmieters; ohne Wohnzweck ist die Personenzahl keine Pflicht.
  const unitKind = unitKindAtStart([unit, parent].filter((u): u is Unit => u !== undefined), tenancy.unitId, newTenant.start, localToday())
  // #881: Sätze, die die Einheit nennen, nach ihrer Art am Einzug des Nachmieters (ohne Einzug heute); ohne Art „Wohnung“.
  const unitWord = tenancyUnitWord([unit, parent].filter((u): u is Unit => u !== undefined), tenancy.unitId, newTenant.start, localToday())
  const texts = tenantChangeTexts(unitWord)
  // Getrennte Heizkostenabrechnung an der Wohnung (Durchsicht von #231): der Nachmieter bekommt seine Heizvorauszahlung.
  const askHeating = unit ? separateHeatingFor(unit, plants) : false
  // Eigene Heizkostenabrechnung an der Wohnung (Heizung PR 10, Entwurf 3.5): Ablesedatum je Zähler und, wenn
  // ein Stand eines Wärme- oder Warmwasserzählers fehlt, die Antwort warum.
  const selfHeating = unit ? plants.some((p) => p.method === 'self' && p.endsOn === null && servesUnit(p, unit)) : false
  const [meterDates, setMeterDates] = useState<Record<string, string>>({})
  const [gap, setGap] = useState<{ status: InterimGapStatus | ''; reason: string }>({ status: '', reason: '' })
  const errors = useFormError<TenantChangeField>()
  const [busy, setBusy] = useState(false)
  // Ableseformular nur mit den Zählern dieser Wohnung (#320)
  const [sheet, setSheet] = useState<{ sheet: ReadingSheet; output: PrintOutput } | null>(null)
  const closeSheet = useCallback(() => setSheet(null), [])

  // Zähler der Wohnung + Hauptzähler (Dokumentation) laden, aus dem Objekt der Wohnung (#92)
  const { property } = useProperty()
  const propertyId = property?.id
  useEffect(() => {
    void api<Meter[]>(withProperty('/api/meters', propertyId))
      // Die Zähler einer Heizanlage (Speicher, Gesamtwärme) gehören nicht zur Zwischenablesung (Durchsicht von #239, M8).
      .then(async (all) => {
        const own = all.filter((m) => (m.unitId === tenancy.unitId || m.unitId === null) && !m.heatingPlantId)
        if (own.some((m) => m.twoTariffs)) setKnownReadings(await api<Reading[]>(withProperty('/api/readings', propertyId)))
        setMeters(own)
      })
      .catch(() => setMeters([]))
  }, [tenancy.unitId, propertyId])

  async function printSheet(output: PrintOutput) {
    try {
      const readings = await api<Reading[]>(withProperty('/api/readings', propertyId))
      setSheet({ sheet: buildReadingSheet({ meters, readings, units: unit ? [unit] : [], plants: [], today: todayIso(), options: { ...DEFAULT_SHEET_OPTIONS, unitId: tenancy.unitId } }), output })
    } catch (e) {
      errors.show(errorText(e))
    }
  }

  function changeEnd(value: string) {
    setEndDate(value)
    if (startTouched) return
    setNewTenant((n) => ({ ...n, start: ISO_DAY.test(value) ? defaultStart(value) : '' }))
    // Der Einzug ist damit gesetzt; eine Meldung „Einzug fehlt“ von vorher gilt nicht mehr (Probe im Browser).
    if (ISO_DAY.test(value)) errors.clearField('start')
  }

  const unitMeters = meters.filter((m) => m.unitId !== null)
  const heatMeters = selfHeating ? unitMeters.filter((m) => m.type === 'waerme' || m.type === 'warmwasser') : []
  const heatMissing = heatMeters.some((m) => parseMeterValue(meterValues[m.id] ?? '') === null)
  const bothTariffs = bothTariffsOn(meters, knownReadings, endDate)
  const singleHints = singleHintsOn(meters, knownReadings, endDate)
  const readCount = meters.filter((m) => standOf(m.id, meterValues, bothTariffs) !== null).length

  async function commit() {
    if (busy) return
    const heatMeterIds = selfHeating ? meters.filter((m) => m.unitId === tenancy.unitId && (m.type === 'waerme' || m.type === 'warmwasser')).map((m) => m.id) : []
    const input = { tenancy, endDate, contact, meters, meterValues, vacancy, newTenant, askHeating, meterDates, heatMeterIds, interimGap: gap, unitKind, bothTariffs }
    const problems = tenantChangeProblems(input)
    if (problems.length > 0) {
      errors.report(problems)
      return
    }
    const change = buildTenantChange(input)
    if ('error' in change) {
      errors.show(change.error)
      return
    }
    errors.clear()
    setBusy(true)
    // #761: dieselbe Rückfrage wie auf der Seite Zähler, bevor die Zwischenablesungen gespeichert werden.
    if (change.body.readings.length > 0) {
      let question: ReturnType<typeof tenantChangeReadingQuestion> = null
      try {
        const readings = await api<Reading[]>(withProperty('/api/readings', propertyId))
        question = tenantChangeReadingQuestion(change.body.readings, change.body.end, meters, readings, todayIso())
      } catch (e) {
        errors.show(errorText(e))
        setBusy(false)
        return
      }
      if (question && !(await confirm(question))) {
        setBusy(false)
        return
      }
    }
    try {
      await api(withProperty(`/api/tenancies/${tenancy.id}/change`, propertyId), { method: 'POST', body: JSON.stringify(change.body) })
    } catch (e) {
      // Gespeichert ist dann nichts; die Meldung bleibt im Seitenfenster stehen (#146).
      errors.show(errorText(e))
      setBusy(false)
      return
    }
    // Gespeichert ist der Wechsel jetzt; Schließen und Neuladen übernimmt die Seite, auch wenn das Neuladen scheitert.
    await onDone()
  }

  const endText = ISO_DAY.test(endDate) ? fmtDate(endDate) : 'Auszugstag'
  return (
    <Drawer
      open
      title={`Mieterwechsel: ${tenancy.tenantName} (${unit?.name ?? '-'})`}
      subtitle="Auszug, Zwischenablesung und neuer Mieter; gespeichert wird alles auf einmal."
      width={560}
      onClose={onClose}
      onSubmit={() => void commit()}
      value={{ endDate, contact, meterValues, meterDates, vacancy, newTenant, gap }}
      busy={busy || sheet?.output === 'pdf'}
      errors={errors}
      actions={<button className="btn" disabled={busy || sheet?.output === 'pdf'} onClick={() => void commit()}>{busy && <span className="spinner" />}Speichern</button>}
    >
      <section className="stack">
        <h3>1. Auszug</h3>
        <Field label="Auszugsdatum (letzter Miettag)" required width="m" {...errors.field('end')}>
          <input type="date" value={endDate} onChange={(e) => changeEnd(e.target.value)} />
        </Field>
        {/* #229: Die Abrechnung geht nach dem Auszug an die neue Anschrift; die Frist nach § 556 Abs. 3 BGB läuft auch
            gegenüber dem bisherigen Mieter. Alles freiwillig, gespeichert am Mietverhältnis. */}
        <p className="muted">{`Wie erreichen Sie ${tenancy.tenantName} nach dem Auszug? Die Betriebskostenabrechnung geht an die neue Anschrift. ${DEADLINE_SENTENCE} Alle Angaben sind freiwillig.`}</p>
        <div className="field-grid">
          <Field label="Neue Anschrift" width="l" hint={ownAddressWarning(tenancy.tenantName, contact.correspondenceAddress) ?? 'Straße, PLZ Ort. Gilt ab dem Speichern für alle Schreiben an diesen Mieter.'} {...errors.field('correspondenceAddress')}>
            <input value={contact.correspondenceAddress} placeholder="z. B. Birkenweg 3, 54321 Anderswo" autoComplete="off" onChange={(e) => setContact({ ...contact, correspondenceAddress: e.target.value })} />
          </Field>
          <Field label="E-Mail" width="l" {...errors.field('email')}>
            <input type="email" value={contact.email} autoComplete="off" onChange={(e) => setContact({ ...contact, email: e.target.value })} />
          </Field>
          <Field label="Telefon" width="m" {...errors.field('phone')}>
            <input type="tel" value={contact.phone} autoComplete="off" onChange={(e) => setContact({ ...contact, phone: e.target.value })} />
          </Field>
        </div>
      </section>

      <section className="stack">
        <h3>2. Zwischenablesung der Zähler</h3>
        <div className="row">
          <PrintButtons label="Ableseformular drucken" disabled={unitMeters.length === 0} describedBy={unitMeters.length === 0 ? 'sheet-none' : undefined} onPrint={(output) => void printSheet(output)} />
          {unitMeters.length === 0 && <span id="sheet-none" className="muted">{texts.noMeters}</span>}
        </div>
        {sheet && <SheetPrinter {...sheet} propertyName={property?.name ?? ''} subtitle={`${unit?.name ?? ''} · Zwischenablesung`} onDone={closeSheet} />}
        {meters.length === 0 ? (
          <p className="muted">Keine Zähler erfasst - nichts abzulesen. (Wasser nach Personen braucht keine Ablesung.)</p>
        ) : (
          <>
            <p className="muted">
              Stände zum {endText} erfassen - dann wird der Verbrauch nach den Ständen statt
              tagesanteilig aufgeteilt.{heatMeters.length > 0 && ' Bei der Heizkostenabrechnung trägt jeder Mieter seinen abgelesenen Verbrauch; die Grundkosten der Heizung teilen sich nach Gradtagen, die des Warmwassers nach Tagen.'}
              {' '}{unitMeters.length === 0 && 'Der Hauptzähler dient nur der Dokumentation.'}
              {' '}Leere Felder werden übersprungen.
            </p>
            {bothTariffs.size > 0 && <p className="muted">{TARIFF_CODES}</p>}
            <div className="field-grid">
              {meters.flatMap((m) => {
                const label = `${m.name} (${m.unitId === null ? 'Hauptzähler' : METER_TYPE_LABELS[m.type] ?? m.type}${m.unit ? `, ${m.unit}` : ''})`
                const field = (key: string, text: string, at: 'meter' | 'meterLow') => (
                  <Field key={key} label={text} hint={singleHints.get(m.id)} {...errors.field(`${at}:${m.id}`)}>
                    <input value={meterValues[key] ?? ''} inputMode="decimal" placeholder="Stand" onChange={(e) => setMeterValues({ ...meterValues, [key]: e.target.value })} />
                  </Field>
                )
                return bothTariffs.has(m.id) ? [<div key={m.id} className={`${TARIFF_PAIR} w-full`}>{field(m.id, `HT ${label}`, 'meter')}{field(lowKey(m.id), `NT ${label}`, 'meterLow')}</div>] : [field(m.id, label, 'meter')]
              })}
              {heatMeters.map((m) => (
                <Field key={`datum-${m.id}`} label={`Ablesedatum ${m.name}`} hint="Leer heißt am Auszugstag." {...errors.field(`meterDate:${m.id}`)}>
                  <input type="date" value={meterDates[m.id] ?? ''} onChange={(e) => setMeterDates({ ...meterDates, [m.id]: e.target.value })} />
                </Field>
              ))}
            </div>
            {heatMeters.length > 0 && (
              <>
                <p className="muted">Bei den Wärme- und Warmwasserzählern tragen Sie das Ablesedatum ein, wenn nicht am Auszugstag abgelesen wurde; gerechnet wird mit dem Stand, wie er abgelesen ist. {INTERIM_FEE_HINT}</p>
                {heatMissing && (
                  <div className="field-grid">
                    <Field label="Warum gibt es keine Zwischenablesung?" required {...errors.field('gapStatus')}>
                      <select value={gap.status} onChange={(e) => setGap({ ...gap, status: INTERIM_GAP_OPTIONS.find((o) => o.value === e.target.value)?.value ?? '' })}>
                        <option value="">Bitte wählen</option>
                        {INTERIM_GAP_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                      </select>
                    </Field>
                    {gap.status === 'impossible' && (
                      <Field label="Grund (steht in der Abrechnung)" required {...errors.field('gapReason')}>
                        <input value={gap.reason} onChange={(e) => setGap({ ...gap, reason: e.target.value })} />
                      </Field>
                    )}
                  </div>
                )}
                {heatMissing && gap.status !== '' && <p className="muted">{gapConsequence(gap.status === 'impossible' ? 'impossible' : 'missed')}</p>}
              </>
            )}
          </>
        )}
      </section>

      <section className="stack">
        <h3>3. Neuer Mieter</h3>
        <label className="checkline">
          <input type="checkbox" checked={vacancy} onChange={(e) => setVacancy(e.target.checked)} />
          <span>{texts.vacancy}</span>
        </label>
        {!vacancy && (
          <div className="field-grid">
            <Field label="Mieter" required {...errors.field('name')}>
              <input value={newTenant.name} onChange={(e) => setNewTenant({ ...newTenant, name: e.target.value })} placeholder="z. B. Familie Müller" />
            </Field>
            {/* #902: leer vorbelegt, denn die Nummer bezeichnet den Mieter; wer die des Vormieters weiterführt, trägt sie ein. */}
            <Field label="Mieternummer des neuen Mieters" width="m" hint="Wahlfrei. Die Nummer des bisherigen Mieters bleibt bei ihm."
              notice={tenantNumberClash(newTenant.tenantNumber ?? '', undefined, tenantNumbers) ?? undefined}>
              <input value={newTenant.tenantNumber ?? ''} onChange={(e) => setNewTenant({ ...newTenant, tenantNumber: e.target.value })} />
            </Field>
            <Field label="Einzug" required hint="Vorgabe: der Tag nach dem Auszug." {...errors.field('start')}>
              <input type="date" value={newTenant.start} onChange={(e) => { setStartTouched(true); setNewTenant({ ...newTenant, start: e.target.value }) }} />
            </Field>
            <Field label="Personen" required={personsRequired(unitKind)} width="s" hint={personsRequired(unitKind) ? undefined : PERSONS_OPTIONAL_HINT} {...errors.field('persons')}>
              <input value={newTenant.persons} inputMode="numeric" onChange={(e) => setNewTenant({ ...newTenant, persons: e.target.value })} />
            </Field>
            <Field label="Kaltmiete €/Monat" width="s" {...errors.field('baseRent')}>
              <input value={newTenant.baseRent} inputMode="decimal" placeholder="z. B. 800,00" onChange={(e) => setNewTenant({ ...newTenant, baseRent: e.target.value })} />
            </Field>
            <Field label={askHeating ? 'Übrige Vorauszahlung €/Monat' : 'Vorauszahlung €/Monat'} width="s" {...errors.field('prepayment')}>
              <input value={newTenant.prepayment} inputMode="decimal" placeholder="z. B. 150,00" onChange={(e) => setNewTenant({ ...newTenant, prepayment: e.target.value })} />
            </Field>
            {askHeating && (
              <Field label="Heizvorauszahlung €/Monat" required width="s" hint={coversWaterNote(unit ? separateHeatingPlant(unit, plants) : null) ?? undefined} {...errors.field('heatingPrepayment')}>
                <input value={newTenant.heatingPrepayment ?? ''} inputMode="decimal" placeholder="z. B. 120,00" onChange={(e) => setNewTenant({ ...newTenant, heatingPrepayment: e.target.value })} />
              </Field>
            )}
          </div>
        )}
      </section>

      <NoticeBox level="hint">
        Beim Speichern passiert: Mietverhältnis „{tenancy.tenantName}“ endet am {ISO_DAY.test(endDate) ? fmtDate(endDate) : 'Auszugsdatum (noch nicht eingetragen)'}
        {readCount > 0 && <> · {readCount} Zwischenablesung{readCount > 1 ? 'en werden' : ' wird'} gespeichert</>}
        {vacancy
          ? texts.vacant
          : newTenant.name.trim() ? <> · neues Mietverhältnis „{newTenant.name}“ ab {ISO_DAY.test(newTenant.start) ? fmtDate(newTenant.start) : 'dem Einzug (noch nicht eingetragen)'}.</> : ' · neues Mietverhältnis wird angelegt.'}
        {!vacancy && successorHeatingNote(tenancy, unitWord) && <> {successorHeatingNote(tenancy, unitWord)}</>}
      </NoticeBox>
    </Drawer>
  )
}

// Der Anteil im angebrochenen Ein- und Auszugsmonat unter einer Staffel (partialMonthNote).
function PartialMonthNote({ rows, start, end, kind }: { rows: readonly { from: string; amount: string }[]; start: string; end: string; kind: ScheduleKind }) {
  const note = partialMonthNote(rows, start, end, kind)
  return note ? <small className="muted">{note}</small> : null
}

// Der Hinweis zum Abstand der Stufen einer Staffelmiete (#191, staggeredGapNote); nur, wenn sich die Staffel lesen lässt.
function StaggeredGapNote({ rows, start, kind }: { rows: readonly RentRow[]; start: string; kind: RentKindChoice }) {
  if (kind !== 'staggered') return null
  const built = buildSchedule(rows, start, 'baseRent')
  if ('problems' in built) return null
  const details = withRentDetails(rows, start, built.schedule, kind)
  const note = 'entries' in details ? staggeredGapNote(details.entries, kind) : null
  return note ? <small className="muted" role="note">{note}</small> : null
}

// Den ✎ der angesprungenen Zeile fokussieren. Steht im Baum vor dem Seitenfenster: Dessen `useLayoutEffect` merkt sich
// das fokussierte Element als Auslöser und gibt ihm beim Schließen den Fokus zurück, Effekte laufen in Baumreihenfolge.
function FocusTenancyRow({ jump }: { jump: { id: string } | null }) {
  useLayoutEffect(() => {
    if (jump) focusTenancyEdit(jump.id)
  }, [jump])
  return null
}

function focusTenancyEdit(id: string): void {
  const row = [...document.querySelectorAll<HTMLElement>('[data-tenancy-id]')].find((r) => r.dataset.tenancyId === id)
  row?.querySelector<HTMLElement>('[data-tenancy-edit]')?.focus()
}
