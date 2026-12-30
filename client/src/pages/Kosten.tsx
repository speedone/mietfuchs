import SmallRepairField from '../components/SmallRepairField'
import { savedNotes } from '../smallRepairForm'
import { participantsOf } from '../../../shared/allocation.ts'
import { GEWERBE_ONLY_CATEGORY, GEWERBE_ONLY_HINT } from '../../../shared/categories.ts'
import InfoTip from '../components/InfoTip'
import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { CostItem, CostKey, Equipment, ExternalMeasure, HeatingPlant, Meter, MeterType, Settlement, Settings, SplitPreviewPart, Tenancy, Unit, UploadEntry } from '../types'
import { ClosedStandNote } from '../components/ClosedStandNote'
import HeatingPeriodSelect from '../components/HeatingPeriodSelect'
import { chosenHeatingPeriod, heatingItemPeriods, heatingTaxYear, itemsOfPeriod, RUNNING_PERIOD_NOTE } from '../heatingSettlementView'
import { localToday } from '../periodForm'
import { plantOptions } from '../heatingForm'
import { filedUnderSettlement } from '../costPeriods'
import { periodLabel, periodOfKey, spansTwoYears } from '../../../shared/period.ts'
import { CATEGORIES, KEY_LABELS, METER_TYPE_LABELS, isNotAllocable, usageOf } from '../types'
import { billingEnergy } from '../../../shared/heatDelivery.ts'
import {
  EMPTY_ITEM_FORM,
  basisUnitsOf,
  buildCostItemBody,
  serviceHomeOf,
  costKeyOptions,
  heatingTargetOptions,
  customSharesSumText,
  itemToForm,
  meterTypeOptions,
  waterMeterHint,
  amountsVatKeyHint,
  showsAmountsVat,
  chimneySweepPlants,
  chimneySweepQuestion,
  notAgreedDroppedText,
  toCentralHeating,
  amountsSumText, AMOUNTS_FEE_HELP, AMOUNTS_HELP, showsAmountsFeeHelp, showsIncludesWater, INCLUDES_WATER_LABEL, INCLUDES_WATER_WHEN, INCLUDES_WATER_HELP, INCLUDES_WATER_CO2_HELP, waterTwiceHints, descriptionHint, interestOnlyDescription, INTEREST_ONLY_LABEL,
  externalHint,
  externalMismatch,
  tenanciesForAmounts,
  EXTERNAL_MEASURE_OPTIONS,
  PARTICIPANT_KEYS,
  categoryNotice,
  selfAmountUnits,
  keyChangeNotice,
  newItemForm,
  externalTotalLabel,
  keyListText,
  showsKeyFields,
  showsTaxUnitField,
  taxScopeOf,
  TAX_SCOPE_SOME,
  taxUnitOptions,
  toggleTaxUnit,
  withTaxUnit,
  withKey,
  withMeterRestType,
  showsMeterRest,
  showsRoomSplit,
  recipientUnits,
  namedRecipients,
  ROOM_SPLIT_OPTIONS,
  meterRestDroppedText,
  keepMeterRest,
  withCategory,
  withLateContext,
  withoutProposed,
  markProposal,
  keepPaidOnYear,
  droppedPaidOnText,
  sameCostOf,
  needsSplitCheck,
  splitDecision,
  showsTaxYear,
  deductionTaxYear,
  paidOnChange,
  showsPaidOn,
  showsSpread,
  keepSpread,
  droppedSpreadText,
  spreadChange,
  spreadDeleteText,
  taxYearChange,
  taxYearOptions,
  type ItemForm,
  type KeyContext,
  costMeterTypes,
  costFieldProblems,
  formPartOf,
  commercialSourceOf,
  type CostField,
  COST_STALE_FIELDS,
  laborKindOf,
  showsLaborKind,
 categoryChoices, settleSelfKey, takePendingSelfKey, type PendingSelfKey, type SelfKeyMemo, caretakerTenancies, showsDoneByCaretaker, doneByCaretakerHint, DONE_BY_CARETAKER_LABEL, costMeterTypeText, costMeterTypeHint, COST_NOTE_HINT, costNoteCount, costNoteProblems } from '../costForm'
import { notAgreedText, openWhy, untickedChoices, withParticipant } from '../contractAgreement'
import ContractAgreementFields, { WhyQuestion } from '../components/ContractAgreementFields'
import CostPeriodFields from '../components/CostPeriodFields'
import Labor35aKindField from '../components/Labor35aKindField'
import { LABOR_35A_SHORT, suggestLabor35aKind } from '../../../shared/labor35a.ts'
import SpreadField from '../components/SpreadField'
import OperatingPowerFields from '../components/OperatingPowerFields'
import TaxYearSelect from '../components/TaxYearSelect'
import { HEATING_CATEGORY } from '../../../shared/heating.ts'
import { hotWaterOf, selfActive } from '../../../shared/heatingPeriod.ts'
import { serviceReceivesOperatingPower } from '../../../shared/operatingPower.ts'
import { joinQuestions, paidOnYear, splitPaidOnQuestions } from '../../../shared/paidOn.ts'
import { spreadEndYears } from '../../../shared/archive.ts'
import { spreadPartsRefusal } from '../../../shared/spread.ts'
import { sourceLabels } from '../costSource'
import { alreadyCarried, carryKeyDetails, carryOverBody, carryOverForm, carryOverRows, withCarryAmount, type CarryRow } from '../carryOver'
import { api, ApiError, errorText, fmtDate, fmtEuro, parseEuro } from '../api'
import { financingText, lostFinancing, showsFinancing } from '../financingForm'
import FinancingDrawer from '../components/FinancingDrawer'
import type { ItemFinancing, Loan } from '../../../shared/types.ts'
import { useLoad } from '../useLoad'
import LoadGate from '../components/LoadGate'
import { useEvaluationQueue } from '../evaluationQueue'
import { dragCarriesFiles, inboxReferral } from '../inboxReferral'
import { InboxCountsContext, useInboxCountsContext, useSharedInboxCounts } from '../useInboxCounts'
import { useMediaQuery } from '../components/MobileNav'
import Co2RefundsCard from '../components/Co2RefundsCard'
import { usePeriod } from '../period'
import { useOpenForm, useProperty, withProperty } from '../property'
import { costShareHint } from '../taxView'
import Drawer from '../components/Drawer'
import { useSaving } from '../useSaving'
import { ifUnchanged, isStale, refreshSeen, staleText } from '../staleRecord'
import Field from '../components/Field'
import DeviceKeyFields from '../components/DeviceKeyFields'
import CommercialShareFields from '../components/CommercialShareFields'
import type { CommercialClosedPart } from '../../../shared/commercialShare.ts'
import { costDeviceKinds } from '../deviceKeyForm'
import { ErrorSummary, useFormError } from '../components/ErrorSummary'
import MeterRestFields from '../components/MeterRestFields'
import PageHeader from '../components/PageHeader'
import Term from '../components/Term'
import { useToast, useConfirm } from '../components/feedback'
import Table from '../components/Table'
import TableTools, { groupedRows, SortHeader } from '../components/TableTools'
import { useTableView } from '../useTableView'
import { costTableSpec, shownSum } from '../costTable'
import { candidateText } from '../triage'
import { RECEIPT_ACCEPT } from '../belegeView'
import { focusOpener, useFocusTarget, useNewTarget, type FocusProps } from '../focus'
import { NoticeBox } from '../components/Notice'
import Card from '../components/Card'
import { ReceiptPreview } from '../components/ReceiptParts'
import { renderThumbnail } from '../pdfPreview'
import { receiptText } from '../pdfIntake'
import { invoiceDateFromText } from '../invoiceDateText'
import { adoptPrevious, receiptItemForm, vendorPrevious, type ReceiptStart } from '../receiptForm'
import { backToWorkLabel, invoiceLinkBody, smallRepairStartNote, workInvoiceForm, workInvoiceIntro, type WorkInvoiceStart } from '../workInvoice'
import type { WorkEntry } from '../../../shared/types.ts'
import { loanStatements, receiptName, statementName } from '../receipts'
import { compareName } from '../../../shared/compareName.ts'
import { receiptHref } from '../eInvoiceView'
import InputVatField from '../components/InputVatField'
import { CREDIT_HINT, EMPTY_INPUT_VAT_FORM, GROSS_AMOUNT_HINT, hasVatTenancyIn, inputVatOf, NACHTRAGEN_NOTE, nachtragenRows, showsInputVat, type NachtragenRow } from '../inputVatForm'
import UstNachtragen from '../components/UstNachtragen'
import { CostBulkBar, CostBulkDrawer, type BulkMode } from '../components/CostBulk'
import CostImportDrawer from '../components/CostImportDrawer'
import NotReadNotice, { notReadOf, type NotRead } from '../components/NotReadNotice'
import { SelectAllRow } from '../components/InboxBulk'
import { keepPresent, selectionState, toggleAll, toggleFile } from '../inboxSelection'
import { bulkDoneText, bulkRows, costDeleteQuestion, selectedPositionsText } from '../costSelection'
import type { BulkChange, BulkKey } from '../../../shared/costBulk.ts'

// `tenancies` für die Einzelbeträge je Mietverhältnis (#94); ohne sie gibt es dort nur keine Felder.
type Props = {
  units: Unit[]; settings: Settings | null; tenancies?: Tenancy[]
  // Von Hand erfassen aus dem Beleg (#490 PR 3): `receiptStart` öffnet das Formular „Kostenposition anlegen“ mit dem Beleg,
  // sobald Positionen und Zähler da sind, und meldet es mit `onReceiptStartDone`.
  receiptStart?: ReceiptStart | null
  onReceiptStartDone?: () => void
  // „Kostenposition anlegen“ aus einer Arbeit (Praxisrunde B zu #801): öffnet das Formular vorbelegt; nach dem Anlegen
  // verknüpft die Seite die Position mit der Arbeit (`PUT /api/works/:id`, Teilrumpf) und bietet `onBackToWork` an.
  workStart?: WorkInvoiceStart | null
  onWorkStartDone?: () => void
  onBackToWork?: (start: WorkInvoiceStart) => void
  // In den Eingang: „Zum Eingang“ und nach dem Anlegen aus dem Beleg (#765, Punkt 5)
  onOpenInbox?: () => void
  // Auf die Seite gezogene Dateien: App.tsx nimmt sie mit in den Eingang (#765, Punkt 5)
  onDropToInbox?: (files: File[]) => void
  // #762: Sprung zur Seite Abrechnung aus dem Hinweis zum abgeschlossenen Stand
  onOpenSettlement?: () => void
  // Für Tests: Vorschaubild und Textschicht ohne pdf.js
  renderThumb?: typeof renderThumbnail
  readReceiptText?: (file: string, mimeType: string) => Promise<string>
} & FocusProps
export const COSTS_SUBTITLE = 'Alle Rechnungen des Abrechnungsjahres erfassen - manuell oder per KI-Belegauswertung.'

// Maßeinheit der Summe der Anteile, für die Vorlagenliste (#141)
const EXTERNAL_UNIT_LABELS: Record<ExternalMeasure, string> = { mea: 'MEA', area: 'm²', units: 'Einheiten' }


// Durchsicht von #241, Runde 2, H1: Das gespeicherte Ziel passt nicht zur Warmwasserbereitung der Heizperiode.
const TARGET_INVALID = 'Ziel: Das gespeicherte Ziel passt nicht dazu, wie die Anlage in dieser Heizperiode das Warmwasser bereitet. Wählen Sie das Ziel neu.'
const TARGET_SHORT = 'Ziel neu wählen'


// Die Zahl im Verweis auf den Eingang kommt aus der Schale (InboxCountsContext); allein (Seitentests, Musterseite)
// rechnet die Seite sie selbst.
export default function Kosten(props: Props) {
  return useInboxCountsContext() ? <CostsPage {...props} /> : <OwnInboxCounts><CostsPage {...props} /></OwnInboxCounts>
}

function OwnInboxCounts({ children }: { children: ReactNode }) {
  const { key, year } = usePeriod()
  const { property } = useProperty()
  const shared = useSharedInboxCounts(property?.id, year, key, null)
  return <InboxCountsContext.Provider value={shared}>{children}</InboxCountsContext.Provider>
}

function CostsPage({ units: allUnits, settings, tenancies = [], focus, onFocusDone, receiptStart, onReceiptStartDone, workStart, onWorkStartDone, onBackToWork, onOpenInbox, onDropToInbox, onOpenSettlement, renderThumb = renderThumbnail, readReceiptText = receiptText }: Props) {
  // Der gewählte Abrechnungszeitraum (#208). `year` ist das Kalenderjahr, in dem er beginnt: Belege
  // tragen Kalenderjahre, und der Hinweis zur Kostenart hängt am Jahr.
  const view = usePeriod()
  const { key, label, at, param, period, year } = view
  const { property } = useProperty()
  const ownedCostHint = costShareHint(property, period.from, period.to)
  const propertyId = property?.id
  const toast = useToast()
  // Kein doppeltes Speichern (Durchsicht S1): `busy` an Fenster und Knopf, ein zweiter Aufruf fällt weg.
  const saving = useSaving()
  const confirm = useConfirm()
  const [items, setItems] = useState<CostItem[]>([])
  // Umsatzsteuer nachtragen (#316, S1-4.3): die Zeilen des offenen Seitenfensters, `null` heißt zu.
  const [vatRows, setVatRows] = useState<NachtragenRow[] | null>(null)
  const [meters, setMeters] = useState<Meter[]>([])
  // Die Ausstattung des Objekts (#801): Mit Geräten an Wohnungen gibt es den Schlüssel „nach Anzahl der Geräte“. Scheitert
  // das Laden, fehlt er nur in der Auswahl; eine Position, die ihn hat, zeigt ihn weiter.
  const [equipment, setEquipment] = useState<Equipment[]>([])
  // Ob die Zähler geantwortet haben: Erst dann steht der Vorschlag zu einem Zählerfoto da, und nur mit ihnen ('ok')
  // wird er festgehalten (Zuordnung).
  const [meterData, setMeterData] = useState<'loading' | 'ok' | 'failed'>('loading')
  const [form, setForm] = useState<ItemForm | null>(null)
  // Eine Wohnung mit Zimmern bekommt selbst keinen Anteil (#573): Die Empfängerlisten bieten sie nur an, wo sie schon genannt ist.
  const namedKey = form ? namedRecipients(form).join('|') : ''
  const units = useMemo(() => recipientUnits(allUnits, namedKey ? namedKey.split('|') : []), [allUnits, namedKey])
  // Verlangt die Vorschau des Aufteilens das Jahr der Zahlung (#208), zeigt das Formular das Feld
  // auch bei einem Zeitraum in einem Kalenderjahr.
  const [needsTaxYear, setNeedsTaxYear] = useState(false)
  useEffect(() => { if (!form) setNeedsTaxYear(false) }, [form])
  const [error, setError] = useState('')
  // Die Fehler des Seitenfensters, im Fuß des Fensters (#346, Schritt 3)
  const formErrors = useFormError<CostField>()
  // Heizung PR 5: Heizpositionen einer Anlage mit eigener Heizperiode tragen deren Schlüssel.
  const [plants, setPlants] = useState<HeatingPlant[]>([])
  // Die Zeilen zum Übernehmen hängen an den Anlagen (eigene Heizperiode); ein Sprung dorthin wartet auf sie (#1004)
  const [plantsLoaded, setPlantsLoaded] = useState(false)
  const [heatingPeriod, setHeatingPeriod] = useState('')
  useEffect(() => {
    api<HeatingPlant[]>(withProperty('/api/heating-plants', propertyId)).then(setPlants).catch(() => setPlants([])).finally(() => setPlantsLoaded(true))
  }, [propertyId])
  // #690: mit der laufenden Heizperiode, wenn sie erst nach dem gewählten Zeitraum endet.
  const heatingOptions = heatingItemPeriods(plants, view.rules, period, localToday())
  // Die Positionen mit dem Zeitraum ihrer Abrechnung, für Vorjahr und „schon erfasst“ (costPeriods.ts).
  const filedItems = useMemo(() => filedUnderSettlement(items, () => view.rules, () => plants), [items, view.rules, plants])
  const heatingKeys = heatingOptions.flatMap((h) => h.options.map((o) => ({ plantId: h.plantId, key: o.value })))
  // Ihre Positionen stehen in der Liste, zählen aber nicht zur Summe des gewählten Zeitraums.
  const runningText = JSON.stringify(heatingOptions.flatMap((h) => h.options.filter((o) => o.current).map((o) => `${h.plantId}|${o.value}`)))
  const inRunningPeriod = (c: Pick<CostItem, 'period' | 'heatingPlantId'>): boolean => !!c.heatingPlantId && (JSON.parse(runningText) as string[]).includes(`${c.heatingPlantId}|${c.period}`)
  // Heizung PR 9: Ab zwei Anlagen wählt der Vermieter die Anlage einer Heizposition. Leer heißt: Der
  // Server ordnet nach den Wohnungen der Position zu (`plantForNewItem`).
  const [heatingPlantId, setHeatingPlantId] = useState('')
  const plantChoices = plantOptions(plants)
  const ownPlant = plantChoices.length > 0 ? heatingOptions.find((h) => h.plantId === heatingPlantId) : heatingOptions[0]
  // Heizung PR 10: die Anlage der Heizposition (gewählt, mit eigener Heizperiode, oder die einzige). Rechnet
  // sie selbst nach der Heizkostenverordnung ab, gibt es nur diesen Schlüssel, und Teil und Ziel sind Pflicht.
  const plantOfForm = form?.category === HEATING_CATEGORY
    ? (plants.find((p) => p.id === (heatingPlantId || ownPlant?.plantId)) ?? (plants.length === 1 ? plants[0] : undefined))
    : undefined
  // #724: die Frage bei „Schornsteinfeger“ und ihr Knopf. Kommt genau eine Anlage in Frage, ist sie die Anlage der
  // Position (ab zwei Anlagen im Objekt die Auswahl „Heizanlage“); sonst bleibt die Wahl beim Vermieter.
  // Durchsicht M2: gefragt mit dem Schlüssel, den die umgestellte Position bekäme (eigene Heizperiode: deren Vorgabe).
  // #690: dieselbe Wahl wie für das Formular (`chosenHeatingPeriod`), mit der Vorgabe der Auswahl, denn der Knopf leert sie.
  const chimneyKeyOf = (p: HeatingPlant): string => chosenHeatingPeriod(heatingOptions.find((h) => h.plantId === p.id), '')?.value ?? key
  const chimneyQuestion = form ? chimneySweepQuestion(form, plants, period, chimneyKeyOf) : null
  // Durchsicht S2: wer vor dem Umstellen als „nicht vereinbart“ erfasst war; die Zeile darunter nennt sie.
  const [droppedNotAgreed, setDroppedNotAgreed] = useState<string[]>([])
  useEffect(() => setDroppedNotAgreed([]), [form === null, form?.id])
  // Was das Formular selbst an Schlüssel und Ziel gesetzt hat, je geöffnetem Formular (#690): Wechselt die Heizperiode
  // zurück in eine mit freien Schlüsseln, nimmt `settleSelfKey` es wieder zurück.
  const selfKeyMemo = useRef<SelfKeyMemo | null>(null)
  // #792: der Schlüssel vor dem Umstellen, bis der Effekt das umgestellte Formular sieht (`takePendingSelfKey`).
  const pendingSelfKey = useRef<PendingSelfKey | null>(null)
  const convertToHeating = () => {
    if (!form) return
    setDroppedNotAgreed(form.notAgreed)
    // #690 mit #724: Auch den Schlüssel nach Heizkostenverordnung setzt hier das Formular. Gilt die eigene Abrechnung in
    // einer danach gewählten Heizperiode nicht (etwa „läuft noch“ nach dem Zurückschalten), geht der freie Schlüssel von
    // vorher zurück, statt dass der Server die Position ablehnt.
    const candidates = chimneySweepPlants(plants, period, chimneyKeyOf)
    const [only, ...more] = candidates
    if (plantChoices.length > 0 && only && more.length === 0) setHeatingPlantId(only.id)
    setHeatingPeriod('')
    const converted = keepMeterRest(form, keepSpread(keepPaidOnYear(form, toCentralHeating(form), period)))
    pendingSelfKey.current = { form: converted, key: { key: form.key, participants: form.participants } }
    setForm(converted)
  }
  const heatingOption = form?.category === HEATING_CATEGORY ? chosenHeatingPeriod(ownPlant, heatingPeriod) : undefined
  // #690: Ob sie selbst abrechnet, entscheidet der Zeitraum der Position, wie beim Server (`guardHeatingSystem`), nicht
  // die Art der Anlage von heute: Vor dem Beginn der eigenen Abrechnung bleibt es bei den freien Schlüsseln.
  const selfPlant = !!plantOfForm && selfActive(plantOfForm, heatingOption?.value ?? key)
  // Die Warmwasserbereitung der Heizperiode des Formulars, nicht die heutige der Anlage (Durchsicht von #241,
  // Runde 2, H1): Eine Position 2025 behält ihr Ziel, auch wenn die Anlage seit 2026 kein Warmwasser bereitet.
  const formHotWater = plantOfForm ? hotWaterOf(plantOfForm, heatingOption?.value ?? key) : 'combined'
  const targetChoices = plantOfForm ? heatingTargetOptions(selfPlant, formHotWater, form?.heatingPart ?? '') : []
  // Ein Ziel, das zur Warmwasserbereitung nicht passt, wird nie still ersetzt, sondern als Fehler am Feld
  // genannt; gespeichert wird erst nach einer Wahl.
  const targetInvalid = !!form && selfPlant && form.heatingTarget !== '' && !targetChoices.some((o) => o.value === form.heatingTarget)
  // Der Speicher gilt dem Formular, in dem gesetzt wurde: Öffnet sich eine andere Position, ohne dass das Fenster
  // dazwischen schließt („Stattdessen … bearbeiten“), beginnt er leer (Integrationsdurchsicht #690, K2). Vor dem
  // Effekt darunter, damit dieser schon mit dem leeren Speicher läuft.
  useEffect(() => { selfKeyMemo.current = null; pendingSelfKey.current = null }, [form?.id])
  useEffect(() => {
    if (!form) { selfKeyMemo.current = null; pendingSelfKey.current = null; return }
    // Gespeichert wird, was zu sehen ist: Bei eigener Abrechnung steht der Schlüssel fest, und eine einzige
    // passende Wahl füllt ein leeres Ziel.
    const taken = takePendingSelfKey(form, selfKeyMemo.current, pendingSelfKey.current)
    pendingSelfKey.current = taken.pending
    const settled = settleSelfKey(form, selfPlant, targetChoices.map((o) => o.value), taken.memo)
    selfKeyMemo.current = settled.memo
    if (settled.form !== form) setForm(settled.form)
  }, [form, selfPlant, targetChoices])
  // Beim Öffnen einer bestehenden Position ihre Heizperiode und Anlage, sonst die Vorgabe der Auswahl. Nur beim
  // Öffnen (neue `formId`), nicht bei jeder neu geladenen Liste: Kam die Liste erst nach der Wahl an (etwa das
  // zweite Laden, sobald das Objekt bekannt ist), setzte sie die gewählte Anlage still auf „automatisch“ zurück.
  const formId = form?.id
  const itemsRef = useRef(items)
  itemsRef.current = items
  // Der Stand der Position beim Öffnen des Formulars (staleRecord.ts): Er geht beim Speichern als `ifUnchanged` mit, damit
  // der Server ablehnt, wenn ein zweites Fenster, ein anderes Gerät oder eine Belegbuchung sie inzwischen geändert hat.
  // Gemerkt beim Öffnen, nicht aus der Liste beim Speichern: Die Liste lädt neu, das offene Formular nicht.
  const seenItem = useRef<CostItem | undefined>(undefined)
  useEffect(() => {
    const item = formId ? itemsRef.current.find((i) => i.id === formId) : undefined
    seenItem.current = item
    setHeatingPeriod(item?.period ?? '')
    setHeatingPlantId(item?.heatingPlantId ?? '')
    if (!item) return
    // Und gleich gegen den Bestand abgeglichen (`refreshSeen`): Andere Wege ändern Positionen, ohne dass diese Liste neu
    // lädt (Heizung einrichten, Betriebsstrom, Lieferung zuordnen, ein anderes Fenster). Solange der Nutzer noch nichts
    // getan hat, zeigt das Formular dann den Stand von jetzt; danach behält es seinen, und das Speichern wird abgelehnt.
    let alive = true
    refreshSeen(seenItem, item, {
      load: () => api<CostItem[]>(withProperty('/api/costItems', propertyId)),
      adopt: (now) => {
        setForm(itemToForm(now))
        setHeatingPeriod(now.period)
        setHeatingPlantId(now.heatingPlantId ?? '')
        load().catch(() => { /* das Formular zeigt den Stand schon */ })
      },
    }, () => alive)
    return () => { alive = false }
  }, [formId])
  // Das Jahr der Zahlung einer Heizposition richtet sich nach ihrer Heizperiode (Durchsicht von #231):
  // Pflicht und vorbelegt, wenn sie über zwei Jahre reicht, sonst kein Feld. Vorbelegt mit dem Jahr
  // des Rechnungsdatums des angehängten Belegs, wenn die Ablage der Belege eines kennt, sonst mit dem Jahr
  // des Endes der Heizperiode; dieselbe Regel wie Belegbuchung und Server (`paymentYear`).
  // Die Ablage der Belege: Rechnungsdatum, Name und Art je Beleg, auch für Vorschau und Datumsvorschlag (#490 PR 3).
  const [uploads, setUploads] = useState<UploadEntry[] | null>(null)
  // Nur die Belege des Objekts (#1079): Die Seite fragt nach dem Beleg einer ihrer Positionen oder einem eben abgelegten.
  const loadUploads = () => api<UploadEntry[]>(withProperty('/api/uploads', propertyId)).then((list) => {
    const next = Array.isArray(list) ? list : []
    setUploads(next)
    return next
  }, () => { setUploads((u) => u ?? []); return [] as UploadEntry[] })
  useEffect(() => { void loadUploads() }, [propertyId])
  const uploadOf = (file: string | undefined): UploadEntry | undefined => (file ? uploads?.find((u) => u.file === file) : undefined)
  const invoiceDates = useMemo(() => new Map((uploads ?? []).flatMap((u) => (u.invoiceDate ? [[u.file, u.invoiceDate] as const] : []))), [uploads])
  // Das Rechnungsdatum des angehängten Belegs im Formular (#490 PR 3). Es gehört zum Beleg, nicht zur Position, und
  // wird mit „Anlegen“/„Speichern“ am Beleg gespeichert. `suggested`: gelesen aus der Textschicht der PDF, ohne KI
  // (#487, 3B), gelb markiert, bis jemand es ändert oder bestätigt; nur ein Datum, nie ein Betrag, und nur beim Anlegen
  // (Durchsicht S3). `touched`: von Hand gesetzt, auch geleert; ein später ankommender Vorschlag überschreibt es nicht.
  const [dateDraft, setDateDraft] = useState<{ file: string; value: string; stored: string; suggested: boolean; touched: boolean } | null>(null)
  const formKey = form ? form.id ?? 'neu' : null
  const formFile = form?.invoiceFile
  const uploadsReady = uploads !== null
  useEffect(() => {
    if (!formKey || !formFile || !uploadsReady) { setDateDraft(null); return }
    const u = uploads?.find((x) => x.file === formFile)
    const stored = u?.invoiceDate ?? ''
    setDateDraft({ file: formFile, value: stored, stored, suggested: false, touched: false })
    if (stored || formKey !== 'neu') return
    let alive = true
    readReceiptText(formFile, u?.mimeType ?? '').then((text) => {
      const date = alive ? invoiceDateFromText(text) : null
      if (date) setDateDraft((d) => (d && d.file === formFile && d.value === '' && !d.touched ? { ...d, value: date, suggested: true } : d))
    }, () => { /* ohne lesbaren Text kein Vorschlag */ })
    return () => { alive = false }
  // Nur beim Öffnen und bei einem anderen Beleg, nicht bei jeder neu geladenen Ablage
  }, [formKey, formFile, uploadsReady])
  // Das Datum, nach dem sich das Jahr der Zahlung richtet (Durchsicht M1): ein bestätigtes oder gespeichertes, nie ein
  // ungeprüfter Vorschlag aus dem Text; absichtlich geleert gilt keins (K4).
  const draftOfForm = form?.invoiceFile && dateDraft?.file === form.invoiceFile ? dateDraft : null
  const formInvoiceDate = draftOfForm
    ? (draftOfForm.suggested ? draftOfForm.stored : draftOfForm.value) || undefined
    : form?.invoiceFile ? invoiceDates.get(form.invoiceFile) : undefined
  // #478 (Durchsicht, Befund 5): mit dem gespeicherten Jahr, damit es sichtbar bleibt und in der Auswahl steht.
  const heatTax = heatingOption && form
    ? heatingTaxYear(heatingOption, form.taxYear, formInvoiceDate, form.id ? items.find((i) => i.id === form.id)?.taxYear ?? null : null)
    : null
  // Vorbelegt wird, solange kein gültiges Jahr dasteht. Ein vom Vermieter gewähltes Jahr bleibt, auch wenn das
  // Rechnungsdatum später ein anderes nahelegt; ein nur vorbelegtes (`autoTaxYear`, Durchsicht M1) folgt dem Datum.
  const [autoTaxYear, setAutoTaxYear] = useState<string | null>(null)
  useEffect(() => { setAutoTaxYear(null) }, [formKey])
  useEffect(() => {
    if (!form || !heatTax?.show || form.taxYear === heatTax.fallback) return
    if (heatTax.valid && form.taxYear !== autoTaxYear) return
    setForm({ ...form, taxYear: heatTax.fallback })
    setAutoTaxYear(heatTax.fallback)
  }, [form, heatTax?.show, heatTax?.valid, heatTax?.fallback, autoTaxYear])

  // Ein gespeicherter Teil einer aufgeteilten Rechnung (#454): Sein Betrag gilt nur für die Tage seines Zeitraums. Gefragt
  // wird am gespeicherten Stand, denn eine neue Rechnung über zwei Zeiträume trägt im Formular noch den ganzen Betrag.
  const storedItem = form?.id ? items.find((i) => i.id === form.id) : undefined
  const noteCount = form ? costNoteCount(form.note) : null
  const formPart = storedItem ? formPartOf(items, storedItem, period) : null
  // Vorwegabzug am Teil einer geteilten Rechnung (Durchsicht von fix/vorwegabzug-teile, S1): Liegt ein Teil, auch dieser,
  // in einer abgeschlossenen Abrechnung, lehnt der Server eine Änderung ab, die ihn träfe; die Teile mit ihren Werten
  // fragt das Formular beim Öffnen. Scheitert die Frage, fehlt nur der Hinweis vorher: Der Server sperrt trotzdem, und die
  // 409 steht beim Speichern in der Sammelmeldung.
  const [commercialClosed, setCommercialClosed] = useState<{ id: string; parts: CommercialClosedPart[] } | null>(null)
  const commercialSourceId = storedItem?.sourceId
  useEffect(() => {
    if (!form?.id || commercialSourceId === undefined) return
    const id = form.id
    let gone = false
    api<{ parts: CommercialClosedPart[] }>(withProperty(`/api/costItems/${encodeURIComponent(id)}/commercial-closed`, propertyId))
      .then((r) => { if (!gone) setCommercialClosed({ id, parts: r.parts }) }, () => { if (!gone) setCommercialClosed(null) })
    return () => { gone = true }
  }, [form?.id, commercialSourceId, propertyId])
  const commercialClosedParts = commercialClosed !== null && commercialClosed.id === form?.id ? commercialClosed.parts : []
  const commercialSource = storedItem ? commercialSourceOf(items, storedItem, view.rules) : null
  // Eine Rechnung, ein Jahr des Beginns der Verteilung (Integrationsdurchsicht 0.14, S1): An einem Teil einer aufgeteilten
  // Rechnung sagt das Feld vor dem Speichern, was der Server ablehnt, mit denselben Sätzen (shared/spread.ts).
  // Nur, wenn im Formular Verteilung, Zahlungsdatum oder Jahr der Zahlung geändert sind (Durchsicht K4), wie der Server
  // (`requireSourceOneYear`); an einer unveränderten Wahl steht kein Satz.
  const formPaidOn = form && showsPaidOn(form) && form.paidOn !== '' ? form.paidOn : null
  const formTaxYear = form && form.taxYear !== '' ? Number(form.taxYear) : null
  const spreadTouched = form !== null && storedItem !== undefined && (form.spreadYears !== (storedItem.spreadYears != null ? String(storedItem.spreadYears) : '')
    || formPaidOn !== (storedItem.paidOn ?? null) || formTaxYear !== (storedItem.taxYear ?? null))
  const spreadProblem = form && storedItem?.sourceId && spreadTouched && form.spreadYears !== '' && showsSpread(form)
    ? spreadPartsRefusal(form.description, [
      { period: storedItem.period, paidOn: formPaidOn, taxYear: formTaxYear },
      ...items.filter((i) => i.sourceId === storedItem.sourceId && i.id !== storedItem.id),
    ])
    : null
  // Die Jahre des Zeitraums der Position für die übliche Spanne des Zahlungsdatums (#255 PR 3, R-4): bei einer
  // Heizposition unter eigener Heizperiode deren Jahre, sonst die des Abrechnungszeitraums.
  const periodSpan = { startYear: Number(period.from.slice(0, 4)), endYear: Number(period.to.slice(0, 4)) }
  const paidOnSpanOfForm = heatingOption
    ? { startYear: heatingOption.startYear, endYear: heatingOption.endYear }
    : periodSpan
  // #478 (E4): Ein gespeichertes Jahr der Zahlung, das vom Kalenderjahr des Zeitraums abweicht, zeigt das Formular, und
  // die Auswahl enthält es, auch außerhalb der üblichen Spanne (der angezeigte Wert ist der gespeicherte).
  const storedTaxYear = storedItem?.taxYear ?? null
  const showTaxYear = heatTax ? heatTax.show : showsTaxYear(period, needsTaxYear, storedTaxYear, form?.category, form?.operatingPower === 'deduction' ? '' : form?.taxYear)
  // Was das eingetragene Datum ändert, schon beim Eintragen unter dem Feld (R-2).
  const livePaidOnChanges = form && showsPaidOn(form)
    ? paidOnChange(form.id ? items.find((i) => i.id === form.id) ?? null : null, {
      paidOn: form.paidOn === '' ? null : form.paidOn,
      taxYear: heatTax ? (heatTax.show && form.taxYear !== '' ? Number(form.taxYear) : null) : form.taxYear !== '' && form.operatingPower !== 'deduction' ? Number(form.taxYear) : null,
      period: heatingOption?.value ?? key,
    }, paidOnSpanOfForm).filter((q) => !q.startsWith('Haben Sie die Steuererklärung'))
    : []

  // „Aus dem Vorjahr übernehmen“ (#141): die Vorlagen, solange die Liste offen ist. Eingetragene
  // Beträge gehen beim Verlassen verloren, deshalb zählt die Liste als offenes Formular.
  const [carry, setCarry] = useState<CarryRow[] | null>(null)
  useOpenForm(carry?.some((r) => r.amount.trim() !== '') ?? false)
  // Ob die Positionen dieses Objekts da sind: Erst dann schlägt das Formular aus dem Beleg den gemerkten Schlüssel vor.
  const [itemsLoaded, setItemsLoaded] = useState(false)
  const [financing, setFinancing] = useState<{ saved: ItemFinancing[]; loans: Loan[] }>({ saved: [], loans: [] })
  // Offene Fenster „Zur Finanzierung zuordnen“, eines nach dem anderen; `carried`: nach der Übernahme aus dem Vorjahr
  const [assigning, setAssigning] = useState<{ id: string; carried?: true }[]>([])
  const loadFinancing = useCallback(async (signal?: AbortSignal) => {
    if (!propertyId) return
    try {
      const [saved, loans] = await Promise.all([api<ItemFinancing[]>(withProperty('/api/item-financing', propertyId), { signal }), api<Loan[]>(withProperty('/api/loans', propertyId), { signal })])
      if (!signal?.aborted) setFinancing({ saved, loans })
    } catch { if (!signal?.aborted) setFinancing({ saved: [], loans: [] }) }
  }, [propertyId])
  // Aus dem Vorjahr übernommen: Der Server nimmt die Zuordnung mit (`financingFrom`), solange das Darlehen läuft; sonst fragt das Fenster.
  const askFinancing = useCallback(async (created: readonly { from: string; id: string }[]) => {
    if (!propertyId || created.length === 0) return
    try {
      const saved = await api<ItemFinancing[]>(withProperty('/api/item-financing', propertyId))
      setAssigning(lostFinancing(created, saved).map((id) => ({ id, carried: true })))
    } catch { /* dann nennt der Bericht die Position */ }
  }, [propertyId])
  // Der Abruf der Seite (#758, useLoad): die Positionen; die Zähler laufen daneben und melden sich über `meterData`.
  const loadPage = useCallback((signal: AbortSignal) => {
    api<Meter[]>(withProperty('/api/meters', propertyId), { signal }).then((m) => { if (!signal.aborted) { setMeters(m); setMeterData('ok') } }, () => { if (!signal.aborted) setMeterData('failed') })
    api<Equipment[]>(withProperty('/api/equipment', propertyId), { signal }).then((e) => { if (!signal.aborted) setEquipment(e) }, () => { if (!signal.aborted) setEquipment([]) })
    // Zuordnung zur Finanzierung (#1148); scheitert es, fehlt nur ihr Abschnitt im Fenster
    void loadFinancing(signal)
    return api<CostItem[]>(withProperty('/api/costItems', propertyId), { signal }).then(
      (list) => { if (signal.aborted) return; setItems(list); setItemsFailed(false); if (propertyId) setItemsLoaded(true) },
      (e: unknown) => { if (!signal.aborted) setItemsFailed(true); throw e },
    )
    // Neu laden, wenn das Objekt wechselt (#92).
  }, [propertyId, loadFinancing])
  // `load` nach dem Speichern ist derselbe Abruf noch einmal (der letzte zählt, useLoad)
  const { state: loadState, retry: retryLoad, reload: load } = useLoad(loadPage)
  // Ist die Abrechnung des Jahres abgeschlossen (#142)? Das sagt `ClosedStandNote` über der Liste (#762).
  // „Hier beheben →“ aus der Abrechnung (#142): die betroffene Position zum Bearbeiten öffnen.
  // Vorher der Fokus auf das ✎ der Position bzw. „+ Kostenposition anlegen“, damit er beim Schließen dorthin
  // zurückkehrt (Durchsicht zu #554).
  const [costJump, setCostJump] = useState<{ id: string } | null>(null)
  useFocusTarget(focus, 'costItem', items, (i) => i.id, (i) => {
    // #1051: Suche und Filter zurück, die Position bleibt zu sehen (`costView` steht unten)
    costView.reveal()
    costView.pin(i.id)
    // Den Fokus setzt `FocusCostRow`, wenn die Zeile wieder zu sehen ist (Integrationsdurchsicht S1)
    setCostJump({ id: i.id })
    setError('')
    setForm(itemToForm(i))
  }, onFocusDone)
  const [importing, setImporting] = useState(false)
  // Was sich beim Einlesen nicht lesen ließ, bleibt stehen, bis es jemand ausblendet
  const [notRead, setNotRead] = useState<NotRead | null>(null)
  const newItemButton = useRef<HTMLButtonElement>(null)
  const descriptionInput = useRef<HTMLInputElement>(null)
  // „Kostenposition anlegen“ aus dem Cockpit (#554): das Formular „Kostenposition anlegen“ wie „+ Kostenposition anlegen“, sobald
  // Positionen und Zähler da sind (sonst fehlte der gemerkte Schlüssel, wie beim Formular aus dem Beleg).
  useNewTarget(focus, 'costItem', itemsLoaded && meterData !== 'loading', () => { focusOpener(newItemButton.current); setError(''); setForm(newItemForm(units, meters, keyCtx)) }, onFocusDone)
  // Eine Kostenart, die nur im Vorjahr steht (#1004, aus dem Vergleich und dem Cockpit): die Liste zum Übernehmen öffnen
  // (offen bleibt sie, wie sie ist) und den Fokus auf den Betrag dieser Kostenart setzen, sobald die Zeile gezeichnet ist.
  const [carryFocus, setCarryFocus] = useState<string | null>(null)
  useEffect(() => {
    if (!itemsLoaded || !plantsLoaded || focus?.kind !== 'carryOver') return
    setError('')
    setCarry((open) => open ?? carryOverRows(items, at, period, { rules: view.rules, plants }, { units, tenancies }))
    setCarryFocus(focus.category)
    onFocusDone?.()
  // Nur beim Sprung, nicht bei jeder Eingabe: Bestand und Zeitraum stehen, sobald die Positionen geladen sind
  }, [focus, itemsLoaded, plantsLoaded])
  useEffect(() => {
    if (carryFocus === null || !carry) return
    setCarryFocus(null)
    const row = [...document.querySelectorAll<HTMLElement>('[data-carry-category]')].find((e) => e.dataset.carryCategory === carryFocus)
    // Keine Zeile der Kostenart (schon übernommen): dann die Überschrift der Liste, damit der Fokus nicht verloren geht
    ;(row ?? document.querySelector<HTMLElement>('[data-carry-head]'))?.focus()
  }, [carry, carryFocus])

  // Von Hand erfassen aus dem Beleg (#490 PR 3, #487 Teil 2): das Formular „Kostenposition anlegen“ mit dem Beleg und der
  // Kostenart aus seinem Namen. Gewartet wird auf Positionen, Zähler und Ablage, sonst fehlte der gemerkte Schlüssel.
  // `fromReceipt`: der Beleg, aus dem das offene Formular stammt; nach dem Anlegen sagt die Seite, dass er gebucht ist.
  const [fromReceipt, setFromReceipt] = useState<string | null>(null)
  const [bookedNote, setBookedNote] = useState<{ text: string; itemId: string | null; work?: WorkInvoiceStart; cancelled?: true } | null>(null)
  // Die Arbeit, aus der das offene Formular stammt (Praxisrunde B)
  const [fromWork, setFromWork] = useState<WorkInvoiceStart | null>(null)
  // Die Kostenart aus dem Dateinamen ist ein Vorschlag (Durchsicht S2): gelb, solange sie dasteht
  const [categoryHint, setCategoryHint] = useState<string | null>(null)
  const openFromReceipt = (u: ReceiptStart) => {
    setError('')
    setBookedNote(null)
    const next = receiptItemForm(u, units, meters, keyCtx)
    setForm(next)
    setFromReceipt(u.file)
    setCategoryHint(next.category || null)
  }
  const [itemsFailed, setItemsFailed] = useState(false)
  const startDone = useRef<ReceiptStart | null>(null)
  useEffect(() => {
    if (!receiptStart || startDone.current === receiptStart) return
    // Ohne Objekt oder ohne Positionen kein Formular, aber ein Satz (Durchsicht K2), statt still nichts zu öffnen
    if (!propertyId || itemsFailed) {
      startDone.current = receiptStart
      setError(`Das Formular zum Beleg „${receiptName(receiptStart)}“ ließ sich nicht öffnen: ${propertyId ? 'Die Kosten dieses Objekts sind nicht geladen. Laden Sie die Seite neu.' : 'Legen Sie zuerst ein Objekt an.'}`)
      onReceiptStartDone?.()
      return
    }
    if (!itemsLoaded || meterData === 'loading' || uploads === null) return
    startDone.current = receiptStart
    // Die Ablage kennt den Beleg vielleicht noch nicht (eben hochgeladen); dann zählt, was der Sprung mitbringt.
    if (!uploads.some((u) => u.file === receiptStart.file)) setUploads((list) => [...(list ?? []), { ...receiptStart, size: 0, mtime: '', uploadedAt: '', sha256: '', kind: 'receipt', folderId: null, serial: null, bookedItemIds: [], bookedCents: {}, assessment: null }])
    openFromReceipt(receiptStart)
    onReceiptStartDone?.()
  })
  // Aus einer Arbeit (Praxisrunde B): wie aus dem Beleg, sobald Positionen und Zähler da sind
  const workDone = useRef<WorkInvoiceStart | null>(null)
  useEffect(() => {
    if (!workStart || workDone.current === workStart) return
    if (!propertyId || itemsFailed) {
      workDone.current = workStart
      setError('Das Formular zur Rechnung der Arbeit ließ sich nicht öffnen: Die Kosten dieses Objekts sind nicht geladen. Laden Sie die Seite neu.')
      onWorkStartDone?.()
      return
    }
    if (!itemsLoaded || meterData === 'loading') return
    workDone.current = workStart
    setError('')
    setBookedNote(null)
    setForm(workInvoiceForm(workStart, units, meters, keyCtx, tenancies, allUnits))
    setFromWork(workStart)
    onWorkStartDone?.()
  })
  // Ein anderes Formular nimmt die Bestätigung weg; geschlossen, stammt kein Formular mehr aus dem Beleg oder der Arbeit
  useEffect(() => { if (form) setBookedNote(null); else { setFromReceipt(null); setCategoryHint(null); setFromWork(null) } }, [form])
  // Nach dem Anlegen aus dem Beleg: der Fokus auf „Zum Eingang“, sonst auf die neue Position
  const bookedRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!bookedNote) return
    const box = bookedRef.current
    const target = box?.querySelector<HTMLElement>('button')
      ?? [...document.querySelectorAll<HTMLElement>('tr[data-item]')].find((el) => el.dataset.item === bookedNote.itemId) ?? box
    target?.focus()
  }, [bookedNote])

  // Verbrauchsschlüssel ist nur sinnvoll, wenn Wohnungszähler existieren
  const unitMeterTypes = useMemo(() => costMeterTypes(meters), [meters])
  const deviceKinds = useMemo(() => costDeviceKinds(equipment), [equipment])
  // Wohnungen der Abrechnungseinheit - nur sie können einen vereinbarten Anteil tragen
  const basisUnits = useMemo(() => basisUnitsOf(units), [units])
  // Live-Summe der Anteile, damit der Vermieter-Rest schon bei der Eingabe sichtbar ist
  const sumText = form ? customSharesSumText(form, units) : ''

  // Bereits hochgeladene Belege (für die nachträgliche Zuordnung zu einer Position)
  // Jahresauszüge und Dokumente der Darlehen, an denen das Objekt beteiligt ist (#1148), der des gewählten Jahres zuerst
  const loanFiles = useMemo(() => (uploads ?? []).flatMap((u) => loanStatements(u, propertyId ?? '').map((l) => ({ file: u.file, year: l.year ?? 0, label: statementName(u, l) })))
    .sort((a, b) => Number(b.year === year) - Number(a.year === year) || b.year - a.year), [uploads, propertyId, year])
  const knownFiles = useMemo(() => {
    const m = new Map<string, string>()
    const statements = new Set(loanFiles.map((f) => f.file))
    for (const it of items) if (it.invoiceFile && !statements.has(it.invoiceFile) && !m.has(it.invoiceFile)) m.set(it.invoiceFile, it.vendor || it.category)
    return [...m.entries()]
  }, [items, loanFiles])

  async function uploadInvoice(f: File) {
    const fd = new FormData()
    fd.append('file', f)
    // Wird die Position nicht gespeichert, steht der Beleg im Eingang dieses Objekts und
    // Jahres (#170) statt ohne Zuordnung.
    if (property?.id) fd.append('propertyId', property.id)
    fd.append('year', String(year))
    try {
      const res = await api<{ file: string }>('/api/upload', { method: 'POST', body: fd })
      setForm((prev) => (prev ? { ...prev, invoiceFile: res.file } : prev))
    } catch (e) {
      formErrors.show(`Der Beleg wurde nicht hochgeladen: ${errorText(e)}`)
    }
  }

  // Die Positionen des Zeitraums und die Heizpositionen der Heizperioden, die darin enden (Heizung PR 5).
  const heatingKeysText = JSON.stringify(heatingKeys)
  // #455: „Teil von N · Rechnung gesamt …“ je Teil, einmal für alle Zeilen
  const partLabels = useMemo(() => sourceLabels(items), [items])
  const yearItems = useMemo(() => itemsOfPeriod(items, key, JSON.parse(heatingKeysText) as { plantId: string; key: string }[]), [items, key, heatingKeysText])
  // Woraus eine neue Position ihren Schlüssel vorgeschlagen bekommt (#141): die Positionen des
  // Objekts, das Jahr und die Art des Objekts.
  // Mit dem Zeitraum der Abrechnung je Position: Eine Heizposition mit eigener Heizperiode zählt dort,
  // wo ihre Heizperiode endet, wie in der Übernahme aus dem Vorjahr.
  const keyCtx: KeyContext = useMemo(() => ({ items: filedItems, year, at, propertyKind: property?.kind ?? null, serviceHeating: plants.some((p) => p.method === 'service' && (p.endsOn ?? null) === null) }), [filedItems, year, at, property?.kind, plants])
  // Kommen Heizanlagen, Positionen oder Zähler erst nach dem Öffnen an, folgt der Vorschlag einer neuen Position ihnen,
  // solange der Nutzer den Schlüssel nicht angefasst hat (`withLateContext`, B19, #704).
  useEffect(() => {
    setForm((prev) => (prev ? withLateContext(prev, units, meters, keyCtx) : prev))
  }, [keyCtx, units, meters])
  const totalCents = yearItems.reduce((a, i) => a + (inRunningPeriod(i) ? 0 : i.amountCents), 0)

  // Nach Beleg (Rechnung) gruppiert - alle Positionen eines Belegs stehen zusammen, mit
  // Zwischensumme = Belegsumme. So lassen sich die einzelnen Beträge und die Summe direkt
  // mit der Rechnung abgleichen (z. B. Wasser, Abwasser, Kanal- und Niederschlagsbeitrag
  // eines Versorgers). Manuell erfasste Positionen ohne Beleg stehen einzeln am Ende.
  type CostGroup = { key: string; label: string; invoiceFile?: string; items: CostItem[] }
  const grouped = useMemo(() => {
    const withInvoice: CostGroup[] = []
    const withoutInvoice: CostGroup[] = []
    for (const it of yearItems) {
      if (it.invoiceFile) {
        const g = withInvoice.find((x) => x.invoiceFile === it.invoiceFile)
        if (g) { g.items.push(it); if (!g.label && it.vendor) g.label = it.vendor }
        else withInvoice.push({ key: `f:${it.invoiceFile}`, label: it.vendor || '', invoiceFile: it.invoiceFile, items: [it] })
      } else {
        withoutInvoice.push({ key: `i:${it.id}`, label: it.vendor || it.category, items: [it] })
      }
    }
    // Fallback-Beschriftung, falls kein Rechnungssteller hinterlegt ist
    for (const g of withInvoice) if (!g.label) g.label = g.items.map((i) => i.category).find(Boolean) || 'Beleg'
    return [...withInvoice, ...withoutInvoice]
  }, [yearItems])
  // #1051: Sortierung, Suche und Chips. Ursprüngliche Reihenfolge ist die der Gruppen; sortiert oder eingegrenzt steht die
  // Liste flach (ohne Kopf- und Zwischensummenzeilen), der Beleg dann in der Zeile.
  const listedItems = useMemo(() => grouped.flatMap((g) => g.items), [grouped])
  const costSpec = useMemo(() => costTableSpec(units, inRunningPeriod), [units, runningText])
  const costView = useTableView({ id: 'kosten', rows: listedItems, spec: costSpec })
  const flat = costView.state.sort !== null || costView.result.narrowed || costView.state.group !== undefined
  // Was zu sehen ist, eben gespeicherte eingeschlossen, wie „n von m“ darüber (Integrationsdurchsicht S2)
  const shown = shownSum(listedItems, costView.result.shown, inRunningPeriod)

  // Mehrere Positionen gemeinsam (#1012, costSelection.ts): ab zwei Positionen ein Kästchen je Zeile. Ausgewählt werden
  // kann nur, was zu sehen ist; was Suche oder Filter ausblenden, fällt aus der Auswahl (`keepPresent`), damit keine
  // unsichtbare Position mitgeändert oder mitgelöscht wird.
  const selecting = yearItems.length >= 2
  const selectable = useMemo(() => listedItems.filter((i) => costView.result.shown.has(i.id)).map((i) => i.id), [listedItems, costView.result])
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set())
  const chosen = keepPresent(selected, selecting ? selectable : [])
  useEffect(() => { if (chosen !== selected) setSelected(chosen) }, [chosen, selected])
  const chosenItems = listedItems.filter((i) => chosen.has(i.id))
  const [bulkMode, setBulkMode] = useState<BulkMode | null>(null)
  const [bulkBusy, setBulkBusy] = useState(false)
  // Ablehnungen: im offenen Fenster dort (M1), sonst als Sammelmeldung über der Leiste (S6)
  const bulkErrors = useFormError()
  // Ist die Abrechnung des Zeitraums abgeschlossen, lehnt der Server jede gemeinsame Aktion ab; die Leiste sagt es vorher
  // (Durchsicht S5). Heizpositionen mit eigener Heizperiode prüft weiter nur der Server.
  const [periodClosed, setPeriodClosed] = useState(false)
  useEffect(() => {
    if (!selecting) return
    const ctrl = new AbortController()
    setPeriodClosed(false)
    api<{ closed: unknown }>(withProperty(`/api/settlement/${param}`, propertyId), { signal: ctrl.signal })
      .then((r) => { if (!ctrl.signal.aborted) setPeriodClosed(r.closed != null) }, () => {})
    return () => ctrl.abort()
  }, [selecting, param, propertyId, items])
  // Wechselt Objekt oder Zeitraum, beginnt die Auswahl neu
  useEffect(() => { setSelected(new Set()); setBulkMode(null) }, [key, propertyId])
  const periodSpan2 = spansTwoYears(period) ? { startYear: Number(period.from.slice(0, 4)), endYear: Number(period.to.slice(0, 4)) } : null
  // Nach einer Aktion: der Fokus auf „Alle auswählen“, fehlt es, auf „+ Kostenposition anlegen“ (wie `focusAfterBulk` im Eingang)
  const focusAfterBulk = () => {
    requestAnimationFrame(() => {
      const all = document.querySelector<HTMLInputElement>('[data-cost-select-all] input[data-select-all]')
      ;(all ?? newItemButton.current)?.focus()
    })
  }
  async function runBulk(path: string, method: 'PUT' | 'POST', body: object, done: string) {
    setBulkBusy(true)
    bulkErrors.clear()
    try {
      await api(withProperty(path, propertyId), { method, body: JSON.stringify(body) })
    } catch (e) {
      bulkErrors.show(errorText(e))
      // Geändert inzwischen (409 `stale`): neu laden, die Auswahl bleibt für den nächsten Versuch
      if (e instanceof ApiError && e.data.stale === true) await load()
      return false
    } finally {
      setBulkBusy(false)
    }
    setSelected(new Set())
    setBulkMode(null)
    await load()
    toast(done)
    focusAfterBulk()
    return true
  }
  async function deleteChosen() {
    const items = chosenItems
    if (items.length === 0) return
    const consequences = [...new Set(items.map((i) => spreadDeleteText(i, property ? spreadEndYears(property) : null)).filter((t) => t !== ''))]
    const ok = await confirm({ ...costDeleteQuestion(items, consequences), confirmLabel: 'Löschen', danger: true })
    if (!ok) return
    await runBulk('/api/cost-items/delete', 'POST', { items: bulkRows(items) }, bulkDoneText('delete', items.length))
  }
  async function applyBulk(change: BulkChange, items: CostItem[]) {
    await runBulk('/api/cost-items/bulk', 'PUT', { items: bulkRows(items), change }, bulkDoneText(change, items.length))
  }
  // Der Hinweis zum vereinbarten Schlüssel wie im Formular (Gegenprüfung M2), je Position, gleiche Sätze einmal
  const keyNotices = (list: readonly CostItem[], k: BulkKey): string[] =>
    [...new Set(list.map((i) => keyChangeNotice({ ...itemToForm(i), key: k }, units, keyCtx)).filter((t) => t !== ''))]

  // Die Vorlagen gehören zum gewählten Jahr und Objekt; wechselt eines davon, schließt die Liste.
  useEffect(() => { setCarry(null) }, [key, propertyId])
  const previousCount = useMemo(() => filedItems.filter((i) => i.period === at.previous).length, [filedItems, at.previous])

  function updateCarry(index: number, patch: Partial<CarryRow>) {
    setCarry((rows) => rows && rows.map((r, i) => (i === index ? { ...r, ...patch } : r)))
  }

  // Erst alle angehakten Zeilen prüfen, dann anlegen (#139): Eine Zeile ohne Betrag wird genannt,
  // statt still zu fehlen. Angelegte Zeilen verschwinden aus der Liste; scheitert eine, bleibt der
  // Rest stehen, damit ein zweiter Versuch nichts doppelt anlegt.
  // Gesperrt, solange ein Durchgang läuft (Durchsicht): Ein Doppelklick legte sonst alles zweimal
  // an, denn der zweite Klick kommt, bevor die Liste neu gezeichnet ist. Deshalb ein Ref und nicht
  // nur der gesperrte Knopf.
  const carryBusy = useRef(false)
  const [carrySaving, setCarrySaving] = useState(false)
  async function adoptCarry() {
    if (!carry || carryBusy.current) return
    carryBusy.current = true
    setCarrySaving(true)
    try {
      await adoptCarryRows(carry)
    } finally {
      carryBusy.current = false
      setCarrySaving(false)
    }
  }
  async function adoptCarryRows(rows: CarryRow[]) {
    const chosen = rows.filter((row) => row.checked)
    const blocked = chosen.flatMap((row) => {
      const built = carryOverBody(row, units, period, tenancies)
      return 'error' in built ? [`„${row.description}“: ${built.error}`] : []
    })
    if (blocked.length > 0) {
      setError(`Nicht übernommen: ${blocked.join(' ')}`)
      return
    }
    // Schon im Jahr erfasst und trotzdem angehakt: ausdrücklich nachfragen (Durchsicht), sonst
    // stünde dieselbe Rechnung zweimal in der Abrechnung.
    const twice = chosen.filter((row) => alreadyCarried(filedItems, row, at))
    if (twice.length > 0) {
      const ok = await confirm({
        title: 'Schon erfasst',
        message: `${twice.map((r) => `„${r.description}“`).join(', ')} ${twice.length === 1 ? 'ist' : 'sind'} für ${label} schon erfasst. Legen Sie ${twice.length === 1 ? 'die Position' : 'die Positionen'} trotzdem noch einmal an, wird dieselbe Rechnung zweimal verteilt.`,
        confirmLabel: 'Trotzdem anlegen',
        cancelLabel: 'Abbrechen',
      })
      if (!ok) return
    }
    setError('')
    const done = new Set<string>()
    const created: { from: string; id: string }[] = []
    for (const row of chosen) {
      const built = carryOverBody(row, units, period, tenancies)
      if ('error' in built) continue
      try {
        const saved = await api<unknown>(withProperty('/api/costItems', propertyId), { method: 'POST', body: JSON.stringify({ ...built.body, financingFrom: row.source.id }) })
        done.add(row.source.id)
        const id = idOf(saved)
        if (id !== null) created.push({ from: row.source.id, id })
        keepCreated(id)
      } catch (e) {
        setError(`„${row.description}“ wurde nicht übernommen: ${errorText(e)}`)
        break
      }
    }
    removeCarried(done)
    await load()
    if (done.size > 0) toast(`${done.size} ${done.size === 1 ? 'Position' : 'Positionen'} aus ${at.previousLabel} für ${label} angelegt.`)
    await askFinancing(created)
  }
  // #1051, Integrationsdurchsicht S3: Neu Angelegtes bleibt zu sehen, auch wenn Suche oder Filter es ausblendeten; sonst
  // sähe es aus, als fehle es, und lüde zur zweiten Eingabe ein. Ohne Kennung in der Antwort gehen Suche und Filter zurück.
  function keepCreated(id: string | null) {
    if (id !== null) { costView.pin(id); return }
    if (!costView.result.narrowed) return
    costView.reveal()
    toast('Suche und Filter sind zurückgesetzt, damit Sie die neue Position sehen.')
  }
  // Angelegte Zeilen verschwinden aus der Liste, gleich auf welchem Weg (Knopf oder Formular).
  function removeCarried(ids: Set<string>) {
    if (ids.size === 0) return
    setCarry((rows) => {
      if (!rows) return rows
      const rest = rows.filter((r) => !ids.has(r.source.id))
      return rest.length > 0 ? rest : null
    })
  }
  // Die Zeile, aus der das offene Formular stammt („Im Formular öffnen“): Nach dem Speichern
  // verschwindet sie aus der Liste, sonst legte der Knopf sie ein zweites Mal an (Durchsicht).
  const [formCarryId, setFormCarryId] = useState<string | null>(null)
  // Die Vorjahresposition, aus der das Formular stammt, auch über den Rechnungssteller: Ihre Zuordnung zur Finanzierung geht mit.
  const [financingFrom, setFinancingFrom] = useState<string | null>(null)
  useEffect(() => { if (!form) { setFormCarryId(null); setFinancingFrom(null) } }, [form])
  // #258: Wohnungen, bei denen „Steht nicht im Mietvertrag von:“ gewählt ist (mehrere Mietverhältnisse). Bloße Hilfe der
  // Anzeige, damit die Häkchen darunter stehen bleiben; die Antwort selbst steht im Formular. Je Fenster neu, und neu nach
  // einem Wechsel von Schlüssel oder Kostenart (beide setzen die Teilnehmer zurück oder blenden die Frage aus).
  const [whyChosen, setWhyChosen] = useState<string[]>([])
  const formOpen = form !== null
  useEffect(() => setWhyChosen([]), [formOpen, form?.id, form?.key, form?.category])

  // Rechnungssteller des Vorjahres (#487, 2A): Vorschläge zum Tippen und, bei einem Treffer, die Vorlage zum Übernehmen.
  // Nur beim Anlegen; wer eine Position bearbeitet, meint ihre Angaben.
  const newForm = !!form && !form.id
  const previousRows = useMemo(() => (newForm ? carryOverRows(items, at, period, { rules: view.rules, plants }, { units, tenancies }) : []),
    [newForm, items, at, period, view.rules, plants, units, tenancies])
  const previousVendors = useMemo(() => [...new Set(previousRows.map((r) => r.source.vendor?.trim() ?? '').filter(Boolean))].sort(compareName), [previousRows])
  const vendorRows = form && newForm ? vendorPrevious(previousRows, form.vendor, form) : []
  const categorySuggested = !!form && !!fromReceipt && categoryHint !== null && form.category === categoryHint
  function adoptRow(r: CarryRow) {
    if (!form) return
    setForm(adoptPrevious(form, r))
    setFinancingFrom(r.source.id)
    if (r.heating) { setHeatingPlantId(r.heating.plantId); setHeatingPeriod(r.heating.period) }
  }

  async function saveItem() {
    if (!form) return
    // Alles, was hier schiefgeht, gehört zum offenen Fenster und steht in seiner Sammelmeldung.
    const setError = formErrors.set
    // Die Angaben mit eigenem Feld, alle auf einmal (#346, Schritt 3): Beschreibung, Betrag, Lohnanteil und Ziel.
    // Die übrigen Regeln der gemeinsamen Prüfung (shared/costItem.ts) melden danach ihren Satz mit Ort.
    const missing = [...costFieldProblems(form, targetInvalid ? { text: TARGET_INVALID, short: TARGET_SHORT } : null), ...costNoteProblems(form.note, storedItem?.note)]
    if (missing.length > 0) {
      formErrors.report(missing)
      return
    }
    // #983: Liegt der Leistungszeitraum ganz in einem anderen Abrechnungszeitraum, fragt das Formular, bevor es baut: Wer
    // verschiebt, speichert in den anderen (`target`), mit allem, was am Zeitraum hängt (Jahr der Zahlung, Mieter des
    // Zeitraums); wer bleibt, bestätigt dem Server die Rückfrage (`confirmServicePeriod`).
    const serviceHome = serviceHomeOf(form, period, view.rules, storedItem ?? null)
    let target = period
    let entry = form
    let keepService = false
    if (serviceHome) {
      // Hauptknopf (und Fokus) ist der empfohlene Weg: verschieben, wenn es geht; sonst bleibt nur das Lassen.
      const title = 'Anderer Abrechnungszeitraum?'
      const keepLabel = `In ${periodLabel(period)} lassen`
      if (serviceHome.moved) {
        let keep = false
        const move = await confirm({
          title, message: serviceHome.message, confirmLabel: `In ${periodLabel(serviceHome.home)} speichern`,
          alternativeLabel: keepLabel, onAlternative: () => { keep = true }, cancelLabel: 'Abbrechen',
        })
        if (move) {
          target = serviceHome.home
          entry = serviceHome.moved
        } else if (!keep) return
        else keepService = true
      } else {
        const keep = await confirm({
          title,
          message: `${serviceHome.message}${serviceHome.advice ? ` ${serviceHome.advice}` : ''}`,
          confirmLabel: keepLabel, cancelLabel: 'Abbrechen',
        })
        if (!keep) return
        keepService = true
      }
    }
    const targetKey = target.key
    // Heizung PR 16: nach der Energie der Abrechnung (bei Contracting bezahlt in der Regel der Lieferant den Strom des Kessels).
    const built = buildCostItemBody(entry, units, target, tenancies, plantOfForm ? billingEnergy(plantOfForm) : undefined, commercialSourceOf(items, entry.id ? items.find((i) => i.id === entry.id) : undefined))
    // Die offene Warum-Frage und „Steht nicht im Mietvertrag von:“ ohne Häkchen (#258) stehen am Feld und in der
    // Sammelmeldung, alles andere als Satz.
    const unticked = untickedChoices(entry, whyChosen, units, tenancies, target)
    if ('error' in built && !('problems' in built)) {
      setError(built.error)
      return
    }
    if ('problems' in built || unticked.length > 0) {
      formErrors.report([...('problems' in built ? built.problems : []), ...unticked])
      return
    }
    setError('')
    // Eine Heizposition der Anlage mit eigener Heizperiode steht unter deren Heizperiode (G-A2). Reicht
    // die Heizperiode über zwei Kalenderjahre, ist das Jahr der Zahlung Pflicht (vorbelegt, siehe
    // `heatTax`); liegt sie in einem Kalenderjahr, gibt es keines.
    if (heatTax?.show && !heatTax.valid) {
      setError('Bitte geben Sie das Jahr der Zahlung an (für die Steuer, § 11 Abs. 2 EStG); die Heizperiode reicht über zwei Kalenderjahre.')
      return
    }
    const heating = heatingOption && ownPlant
      ? { period: heatingOption.value, heatingPlantId: ownPlant.plantId, taxYear: heatTax?.show && form.taxYear !== '' ? Number(form.taxYear) : null }
      : form.category === HEATING_CATEGORY && plantChoices.length > 0 && heatingPlantId !== ''
        ? { heatingPlantId }
        : {}
    const editing = !!form.id
    // Das Zahlungsdatum (#255 PR 3, R-2, R-4): Ändert es das Steuerjahr, widerspricht es dem Jahr der Zahlung oder liegt
    // es außerhalb der üblichen Spanne, fragt das Formular nach; der Server verlangt dieselbe Bestätigung.
    const paidOnQuestions = paidOnChange(editing ? items.find((i) => i.id === form.id) ?? null : null,
      { ...built.body, ...('period' in heating ? { period: heating.period } : {}), taxYear: 'taxYear' in heating ? heating.taxYear ?? null : built.body.taxYear }, paidOnSpanOfForm)
    // #478 (E2): ebenso ein Jahr der Zahlung außerhalb der üblichen Spanne; beide Rückfragen in einer, bestätigt für beide.
    const taxYearQuestions = taxYearChange(editing ? items.find((i) => i.id === form.id) ?? null : null,
      { period: 'period' in heating && heating.period ? heating.period : targetKey, taxYear: 'taxYear' in heating ? heating.taxYear ?? null : built.body.taxYear }, paidOnSpanOfForm)
    // #262 PR 3 (E-9): die Verteilung nach § 82b EStDV, dieselbe Rückfrage wie der Server (`spreadQuestions`), mit den
    // übrigen Teilen derselben Rechnung, an die er die Wahl mitschreibt. Seit #493 eine Rückfrage für alles (`joinQuestions`).
    const stored = editing ? items.find((i) => i.id === form.id) ?? null : null
    const otherParts = stored?.sourceId === undefined ? [] : items
      .filter((i) => i.sourceId === stored.sourceId && i.id !== stored.id)
      .sort((a, b) => (a.period < b.period ? -1 : a.period > b.period ? 1 : 0))
      .map((i) => { const p = periodOfKey(view.rules, i.period); return p === null ? i.period : periodLabel(p) })
    const spreadQuestions = spreadChange(stored, {
      period: 'period' in heating && heating.period ? heating.period : targetKey, paidOn: built.body.paidOn,
      taxYear: 'taxYear' in heating ? heating.taxYear ?? null : built.body.taxYear, spreadYears: built.body.spreadYears,
    }, otherParts, property ? spreadEndYears(property) : null)
    const questions = joinQuestions(paidOnQuestions, taxYearQuestions, spreadQuestions)
    const titleOf = (onlySpread: boolean): string => (onlySpread ? 'Verteilung für die Steuer ändert sich' : 'Steuerjahr ändert sich')
    let confirmPaidOn = false
    if (questions.length > 0) {
      const ok = await confirm({ title: titleOf(paidOnQuestions.length + taxYearQuestions.length === 0), message: questions.join(' '), confirmLabel: 'So speichern', cancelLabel: 'Abbrechen' })
      if (!ok) return
      confirmPaidOn = true
    }
    // Ein Dialog bestätigt alles, was er gezeigt hat (Kennzeichen des Servers: `paidOn`, `taxYear`, `spread`).
    const confirmed = { confirmPaidOn: true, confirmTaxYear: true, confirmSpread: true }
    const bodyOf = (): string => JSON.stringify({ ...built.body, ...heating, ...(keepService ? { confirmServicePeriod: true } : {}), ...(confirmPaidOn ? confirmed : {}), ...(editing ? ifUnchanged(seenItem.current) : financingFrom !== null ? { financingFrom } : {}) })
    // Die Ablehnung des Servers im Fuß des Fensters; die Eingabe bleibt stehen. Kennt das Formular einen älteren Stand
    // oder ist die Position gelöscht, lädt die Liste dahinter neu, damit sie nach dem Schließen den Stand von jetzt zeigt.
    const refused = (e: unknown): void => {
      setError(staleText(e, seenItem.current, COST_STALE_FIELDS) ?? errorText(e))
      if (editing && (isStale(e) || (e instanceof ApiError && e.status === 404))) load().catch(() => { /* die Meldung im Fenster steht schon */ })
    }
    const body = bodyOf()
    // Antwortet der Server dennoch mit seiner Rückfrage (409, `question: 'paidOn'`), weil sich der Bestand seit dem
    // Laden geändert hat, wird sie zur Rückfrage der Seite, mit seinen Sätzen; bestätigt geht derselbe Rumpf mit
    // `confirmPaidOn` noch einmal hinaus (Durchsicht von #255 PR 3, M1).
    const sendConfirmed = async (send: (b: string) => Promise<unknown>, body: string): Promise<boolean> => {
      try {
        await send(body)
        return true
      } catch (e) {
        // #983, Durchsicht: Die Rückfrage zum Leistungszeitraum kommt, wenn das Formular nicht gefragt hat (Bestand oder
        // Zeitraumregeln inzwischen geändert); bestätigt bleibt die Position im gewählten Zeitraum.
        if (e instanceof ApiError && e.status === 409 && e.data.question === 'servicePeriod' && (JSON.parse(body) as { confirmServicePeriod?: boolean }).confirmServicePeriod !== true) {
          const ok = await confirm({ title: 'Anderer Abrechnungszeitraum?', message: e.message, confirmLabel: 'So speichern', cancelLabel: 'Abbrechen' })
          if (!ok) return false
          return sendConfirmed(send, JSON.stringify({ ...JSON.parse(body), confirmServicePeriod: true }))
        }
        if (!(e instanceof ApiError && e.status === 409 && (e.data.question === 'paidOn' || e.data.question === 'taxYear' || e.data.question === 'spread')) || confirmPaidOn) throw e
        const ok = await confirm({ title: titleOf(e.data.question === 'spread'), message: e.message, confirmLabel: 'So speichern', cancelLabel: 'Abbrechen' })
        if (!ok) return false
        await send(JSON.stringify({ ...JSON.parse(body), ...confirmed }))
        return true
      }
    }
    // Eine kalte Rechnung über zwei Abrechnungszeiträume (#208, Entwurf 3.4): erst die Vorschau,
    // dann nach Rückfrage alle Teile auf einmal.
    if (needsSplitCheck(built.body, editing ? items.find((i) => i.id === form.id) : null)) {
      let parts: SplitPreviewPart[]
      try {
        parts = (await api<{ parts: SplitPreviewPart[] }>(
          editing ? `/api/costItems/${form.id}/split/preview` : withProperty('/api/costItems/split/preview', propertyId),
          { method: 'POST', body },
        )).parts
      } catch (e) {
        setError(errorText(e))
        return
      }
      if (parts.length > 1) {
        // Ein Zahlungsdatum beantwortet die Frage nach dem Jahr der Zahlung ebenso (#255 PR 3).
        const decision = splitDecision(parts, form.taxYear !== '' ? form.taxYear : showsPaidOn(form) && form.paidOn !== '' ? String(paidOnYear(form.paidOn)) : '', form.operatingPower === 'deduction')
        if ('error' in decision) {
          setNeedsTaxYear(decision.needsTaxYear)
          setError(decision.error)
          return
        }
        // Verteilt (§ 82b EStDV), aber die Teile flössen ohne Datum in verschiedenen Jahren ab (S1): wie der Server, vor der
        // Rückfrage. Mit Verteilung trägt jeder Teil das Jahr der Zahlung (S6a).
        const refusal = form.spreadYears !== '' && showsSpread(form)
          ? spreadPartsRefusal(form.description, parts.map((p) => ({ period: p.period, paidOn: showsPaidOn(form) && form.paidOn !== '' ? form.paidOn : null, taxYear: form.taxYear !== '' ? Number(form.taxYear) : null })))
          : null
        if (refusal !== null) {
          setError(refusal)
          return
        }
        const ok = await confirm({ title: 'Rechnung aufteilen?', message: decision.message, confirmLabel: 'Aufteilen und speichern', cancelLabel: 'Abbrechen' })
        if (!ok) return
        // Das Datum gilt für jeden Teil, und jeder Teil zählt mit seinem eigenen Zeitraum (Durchsicht M1): gefragt wird
        // mit den Teilen der Vorschau und derselben Regel wie der Server (`splitPaidOnQuestions`).
        if (!confirmPaidOn) {
          const asked = splitPaidOnQuestions(editing ? items.find((i) => i.id === form.id) ?? null : null, built.body, parts)
          if (asked.length > 0) {
            const sure = await confirm({ title: 'Steuerjahr ändert sich', message: asked.join(' '), confirmLabel: 'So speichern', cancelLabel: 'Abbrechen' })
            if (!sure) return
            confirmPaidOn = true
          }
        }
        // Die Kennungen der Teile, für die Verknüpfung mit einer Arbeit (Durchsicht S1)
        const partIds: string[] = []
        try {
          const done = await sendConfirmed(async (b) => {
            const saved: unknown = await api(withProperty(editing ? `/api/costItems/${form.id}/split` : '/api/costItems/split', propertyId), { method: editing ? 'PUT' : 'POST', body: b })
            if (Array.isArray(saved)) for (const part of saved as unknown[]) if (typeof part === 'object' && part !== null && 'id' in part && typeof part.id === 'string') partIds.push(part.id)
          }, bodyOf())
          if (!done) return
        } catch (e) {
          refused(e)
          return
        }
        const desc = form.description.trim()
        if (partIds.length > 0) for (const id of partIds) costView.pin(id)
        else if (!editing) keepCreated(null)
        const noted = await afterSaved(form, editing, null, partIds)
        const from = financingFrom
        setForm(null)
        await load()
        if (!noted) toast(`„${desc}“ auf ${parts.length} Abrechnungszeiträume aufgeteilt.`)
        if (!editing && from !== null) await askFinancing(partIds.map((id) => ({ from, id })))
        return
      }
    }
    // Eine neue Position, für die dieselbe Rechnung schon erfasst sein könnte (shared/duplicates.ts):
    // nachfragen, wie im Eingang. Nur beim Neuanlegen; wer bearbeitet, meint diese.
    if (!editing) {
      const same = sameCostOf(items, { category: form.category, description: form.description, vendor: form.vendor, amountCents: built.body.amountCents, key: built.body.key, directUnitId: built.body.directUnitId, heatingPart: built.body.heatingPart, invoiceDate: built.body.invoiceDate }, propertyId, targetKey)
      const first = same[0]
      if (first) {
        let instead = false
        const ok = await confirm({
          title: 'Dieselbe Rechnung?',
          message: `Für ${periodLabel(target)} ist ${same.map(candidateText).join(', ')} schon erfasst. Ist das dieselbe Rechnung? Dann bearbeiten Sie besser die vorhandene Position, sonst wird sie zweimal verteilt.`,
          confirmLabel: 'Trotzdem anlegen',
          alternativeLabel: `Stattdessen „${first.description}“ bearbeiten`,
          onAlternative: () => { instead = true },
          cancelLabel: 'Abbrechen',
        })
        if (instead) { setForm(itemToForm(first)); return }
        if (!ok) return
      }
    }
    // Lehnt der Server ab (#146), bleibt der Dialog offen und zeigt seinen Satz.
    const created: { item: unknown } = { item: null }
    try {
      const done = await sendConfirmed(async (b) => {
        created.item = await (editing
          ? api(withProperty(`/api/costItems/${form.id}`, propertyId), { method: 'PUT', body: b })
          : api(withProperty('/api/costItems', propertyId), { method: 'POST', body: b }))
      }, body)
      if (!done) return
    } catch (e) {
      refused(e)
      return
    }
    const desc = form.description.trim()
    if (!editing && formCarryId) removeCarried(new Set([formCarryId]))
    const createdId = idOf(created.item)
    if (!editing) keepCreated(createdId)
    const noted = await afterSaved(form, editing, createdId)
    const from = financingFrom
    setForm(null)
    await load()
    // Aus dem Beleg angelegt, sagt es die Bestätigung oben (Durchsicht K6)
    if (!noted) toast(target.key !== period.key ? `„${desc}“ in ${periodLabel(target)} gespeichert.` : editing ? `„${desc}“ gespeichert.` : `„${desc}“ angelegt.`)
    if (!editing && from !== null && createdId !== null) await askFinancing([{ from, id: createdId }])
    // #982, Gegenprüfung: eine mit der Kostenart weggefallene Kleinreparatur
    for (const note of savedNotes(created.item)) toast(note)
  }

  // Nach dem Speichern einer Position mit Beleg (#490 PR 3): das Rechnungsdatum am Beleg, wenn es sich geändert hat (ein
  // Vorschlag aus dem Beleg, der stehen blieb, ebenso). Eine neue Position nimmt den Beleg aus der Warteschlange
  // („Gespeichert, nicht ausgewertet“ ist erledigt); aus dem Beleg geöffnet, sagt die Seite danach, dass er gebucht ist.
  // Aus einer Arbeit geöffnet (Praxisrunde B), hängen danach die neue Position, die Teile einer aufgeteilten (`partIds`) oder
  // die stattdessen bearbeitete vorhandene Position (Durchsicht S2) an der Arbeit.
  async function afterSaved(saved: ItemForm, editing: boolean, createdId: string | null, partIds: readonly string[] = []): Promise<boolean> {
    const file = saved.invoiceFile
    if (file && dateDraft?.file === file && dateDraft.value !== dateDraft.stored && !(editing && dateDraft.suggested)) {
      try {
        await api(`/api/uploads/${encodeURIComponent(file)}`, { method: 'PUT', body: JSON.stringify({ invoiceDate: dateDraft.value || null }) })
        void loadUploads()
      } catch (e) {
        toast(`Das Rechnungsdatum wurde nicht am Beleg gespeichert: ${errorText(e)}`, 'error')
      }
    }
    if (!editing && file) forgetFile(file)
    const workIds = partIds.length > 0 ? [...partIds] : createdId ? [createdId] : editing && saved.id ? [saved.id] : []
    if (fromWork && workIds.length > 0) {
      setBookedNote({ text: await linkToWork(fromWork, workIds, saved.description.trim(), editing ? 'gespeichert' : 'angelegt'), itemId: workIds[0] ?? null, work: fromWork })
      return true
    }
    if (!editing && file && fromReceipt === file) {
      setBookedNote({ text: `„${saved.description.trim()}“ ist angelegt, der Beleg „${receiptName(uploadOf(file) ?? { file, originalName: '' })}“ hängt daran.`, itemId: createdId })
      return true
    }
    return false
  }

  // Die neue Position an die Arbeit hängen: Arbeit frisch holen, Teilrumpf mit ihrem Stand (kein neuer Geldweg).
  async function linkToWork(start: WorkInvoiceStart, itemIds: readonly string[], desc: string, done: string): Promise<string> {
    try {
      const work = (await api<WorkEntry[]>(withProperty('/api/works', propertyId))).find((w) => w.id === start.workId)
      if (!work) return `„${desc}“ ist ${done}. Die Arbeit gibt es nicht mehr; die Position steht ohne Verknüpfung.`
      const body = invoiceLinkBody(work, itemIds)
      if (body) await api(withProperty(`/api/works/${encodeURIComponent(work.id)}`, propertyId), { method: 'PUT', body: JSON.stringify(body) })
      return `„${desc}“ ist ${done} und mit der Arbeit verknüpft.`
    } catch (e) {
      return `„${desc}“ ist ${done}, aber nicht mit der Arbeit verknüpft (${errorText(e)}). Haken Sie sie im Fenster der Arbeit unter „Kosten“ an.`
    }
  }

  async function deleteItem(i: CostItem) {
    const ok = await confirm({
      title: `Kostenposition löschen?`,
      // #262 PR 3 (E-9): Bei einer verteilten Position entfallen die Anteile der Folgejahre.
      message: `„${i.description}“ (${fmtEuro(i.amountCents)}) wird gelöscht.${spreadDeleteText(i, property ? spreadEndYears(property) : null) ? ` ${spreadDeleteText(i, property ? spreadEndYears(property) : null)}` : ''}`,
      confirmLabel: 'Löschen',
      danger: true,
    })
    if (!ok) return
    try {
      await api(withProperty(`/api/costItems/${i.id}`, propertyId), { method: 'DELETE' })
    } catch (e) {
      // Gelöscht wird im Fenster „Bearbeiten“ (#991): der Fehler in dessen Sammelmeldung
      formErrors.show(errorText(e))
      return
    }
    formErrors.clear()
    setForm(null)
    await load()
    toast(`„${i.description}“ gelöscht.`)
  }

  // Ein Eingang für die Belege (#765, Punkt 5, inboxReferral.ts): Abgelegt und ausgewertet wird im Eingang der Seite
  // Belege. Die Seite nennt, was dort für ihr Objekt und ihren Zeitraum ansteht (die Warteschlange der App und die offenen
  // Auswertungen des Servers, neu gefragt, sobald ein Eintrag fertig ist), und führt mit „Zum Eingang“ dorthin. Eine
  // Datei, die man auf die Seite zieht, nimmt App.tsx mit in den Eingang (`onDropToInbox`); solange ein Seitenfenster oder
  // eine Rückfrage offen ist, bleibt das Ziehen beim Browser (das Feld „Beleg“ des Formulars nimmt eine Datei selbst).
  // Die Warteschlange braucht die Seite außerdem, um einen eben von Hand gebuchten Beleg aus ihr zu nehmen (`forgetFile`).
  const { queue: all, forgetFile } = useEvaluationQueue()
  // Was im Eingang für Objekt und Zeitraum ansteht (useInboxCounts.ts, dieselbe Zahl wie in der Seitenleiste); eine Zahl
  // nur, wenn Auswertungen und Bestand der Belege zur Auswahl passen, sonst nur der Weg
  const shared = useInboxCountsContext()
  const counts = shared?.counts ?? { busy: 0, total: 0 }
  const countsFresh = shared?.fresh ?? false
  // Ohne Zeigegerät (Handy) lässt sich nichts ziehen; dann nennt der Satz es nicht
  const canDrag = useMediaQuery('(any-pointer: fine)')
  const referral = inboxReferral(countsFresh ? counts : { busy: 0, total: 0 }, canDrag)
  // „Dateien ablegen …“: derselbe Weg wie das Ziehen, über den Dateidialog (kein Klick mehr als mit der früheren Ablage)
  const chooser = useRef<HTMLInputElement>(null)
  const [dragOver, setDragOver] = useState(false)
  const dropToInbox = useRef(onDropToInbox)
  dropToInbox.current = onDropToInbox
  const dropsToInbox = !!onDropToInbox
  useEffect(() => {
    if (!dropsToInbox) return
    // Gezählt über Betreten und Verlassen, denn jedes Kind der Seite meldet beides
    let depth = 0
    const ignored = (e: DragEvent) => !dragCarriesFiles(e.dataTransfer) || document.querySelector('dialog[open]') !== null
    const enter = (e: DragEvent) => { if (ignored(e)) return; depth++; setDragOver(true) }
    const leave = (e: DragEvent) => { if (ignored(e)) return; depth = Math.max(0, depth - 1); if (depth === 0) setDragOver(false) }
    const over = (e: DragEvent) => {
      if (ignored(e)) return
      e.preventDefault()
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy'
    }
    const drop = (e: DragEvent) => {
      depth = 0
      setDragOver(false)
      if (ignored(e)) return
      e.preventDefault()
      const files = [...(e.dataTransfer?.files ?? [])]
      if (files.length > 0) dropToInbox.current?.(files)
    }
    window.addEventListener('dragenter', enter)
    window.addEventListener('dragleave', leave)
    window.addEventListener('dragover', over)
    window.addEventListener('drop', drop)
    return () => {
      window.removeEventListener('dragenter', enter)
      window.removeEventListener('dragleave', leave)
      window.removeEventListener('dragover', over)
      window.removeEventListener('drop', drop)
    }
  }, [dropsToInbox])

  // #316 S1-4.3: Positionen des Zeitraums, die einen Mieter mit Umsatzsteuer treffen (Knopf „Umsatzsteuer nachtragen …“).
  const vatTenancyIn = property ? hasVatTenancyIn(tenancies, allUnits, property.id) : null
  const nachtragenAll = vatTenancyIn ? nachtragenRows(items, vatTenancyIn, period) : []
  // #889: Gibt es darunter Positionen ohne Angabe, nennt das Feld im Formular den Weg dorthin.
  const vatRowsMissing = nachtragenAll.some((r) => r.saved.inputVatCents === null)
  const inputVatShown = !!form && !!vatTenancyIn && showsInputVat(vatTenancyIn, { serviceFrom: form.serviceFrom, serviceTo: form.serviceTo, ...(form.inputVatHad ? { inputVatCents: 0 } : {}) }, period)

  // Eine Zeile der Kostenpositionen; `flat`: sortiert oder eingegrenzt, der Beleg steht dann in der Zeile (#1051)
  const itemRow = (i: CostItem, flat: boolean) => (
                <tr key={i.id} data-item={i.id} tabIndex={-1} {...costView.rowProps(i.id)}>
                  <td data-label="Kostenart">
                    {/* #1012: das Kästchen in der ersten Zelle, damit es am Handy im Titel der Karte steht (Durchsicht S3) */}
                    {selecting && (
                      <label className="row-select no-print">
                        <input type="checkbox" checked={chosen.has(i.id)} disabled={bulkBusy} onChange={() => setSelected(toggleFile(chosen, i.id))} aria-label={`${i.description} (${fmtEuro(i.amountCents)}) auswählen`} />
                      </label>
                    )}
                    {i.category}
                    {isNotAllocable(i.category) && <span className="badge gray badge-next">Vermieter</span>}
                  </td>
                  <td data-label="Beschreibung">
                    {i.description}
                    {!i.invoiceFile && i.vendor && <div className="muted">{i.vendor}</div>}
                    {flat && i.invoiceFile && <div className="muted">{i.vendor ? `${i.vendor} · ` : ''}<a href={receiptHref(i.invoiceFile)} target="_blank" rel="noreferrer">📎 Beleg</a></div>}
                    {/* #455: ein Teil einer aufgeteilten Rechnung, die Summe über alle Zeiträume */}
                    {partLabels.get(i.id) && <div className="muted">{partLabels.get(i.id)}</div>}
                    {inRunningPeriod(i) && <div className="muted">{RUNNING_PERIOD_NOTE}</div>}
                    {/* #703: die Notiz des Vermieters, aufklappbar zu lesen, ohne das Formular zu öffnen */}
                    {i.note && <CostNote text={i.note} />}
                  </td>
                  <td data-label="Umlageschlüssel">
                    {/* Nicht umlagefähig (#142): kein Schlüssel, die Position trägt der Vermieter. */}
                    {keyListText(i, units)}
                    {showsKeyFields(i.category) && <>
                    {/* Eine Einschränkung auf Teilnehmer (#105) soll man in der Liste sehen, nicht erst im Formular. */}
                    {participantsOf(i) && (
                      <div className="muted">nur {(participantsOf(i) ?? []).map((id) => units.find((u) => u.id === id)?.name ?? '?').join(', ') || 'keine Wohnung'}</div>
                    )}
                    {notAgreedText(i.notAgreedTenancyIds, tenancies) && <div className="muted">{notAgreedText(i.notAgreedTenancyIds, tenancies)}</div>}
                    {i.key === 'direct' && <div className="muted">{units.find((u) => u.id === i.directUnitId)?.name}</div>}
                    {i.key === 'meter' && <div className="muted">{i.meterType ? costMeterTypeText(i.meterType, unitMeterTypes) : 'kein Zählertyp'}</div>}
                    {i.key === 'custom' && (
                      <div className="muted">
                        {Object.entries(i.customShares ?? {})
                          .map(([unitId, pct]) => `${units.find((u) => u.id === unitId)?.name ?? '?'}: ${pct.toLocaleString('de-DE', { maximumFractionDigits: 2 })} %`)
                          .join(' · ') || 'keine Anteile'}
                      </div>
                    )}
                    </>}
                  </td>
                  <td className="num" data-label="Betrag">
                    {fmtEuro(i.amountCents)}
                    {!!i.labor35aCents && <div className="muted">davon <Term id="labor35a">§35a-Lohn</Term>: {fmtEuro(i.labor35aCents)}</div>}
                    {!!i.labor35aCents && <div className="muted">{LABOR_35A_SHORT[i.labor35aKind ?? 'ohneAngabe']}</div>}
                    {/* #889: die enthaltene Steuer wie der Lohnanteil; „keine“ (0) und ohne Angabe zeigen nichts. */}
                    {!!i.inputVatCents && <div className="muted">darin <Term id="inputVat">Umsatzsteuer</Term>: {fmtEuro(i.inputVatCents)}</div>}
                    {/* #255 PR 3: das Zahlungsdatum für die Steuer, wenn eines eingetragen ist. */}
                    {i.paidOn && <div className="muted">bezahlt am {fmtDate(i.paidOn)}</div>}
                  </td>
                  <td className="actions no-print">
                    <button className="btn small secondary" aria-label={`Kostenposition bearbeiten: ${i.description}`}
                      onClick={() => {
                        costView.pin(i.id)
                        setError('')
                        setForm(itemToForm(i))
                      }}
                    >
                      ✎ Bearbeiten
                    </button>
                  </td>
                </tr>
  )

  return (
    <>
      {/* Ein Ort je Aktion (#991): Anlegen, aus dem Vorjahr übernehmen und Belege ablegen stehen oben rechts, der
          Primärknopf zuerst; in der Karte darunter bleiben Summe und der Weg in den Eingang. */}
      <PageHeader title="Kosten" subtitle={COSTS_SUBTITLE} actions={<>
        <button ref={newItemButton} className="btn" onClick={() => { setError(''); setForm(newItemForm(units, meters, keyCtx)) }}>+ Kostenposition anlegen</button>
        {previousCount > 0 && !carry && (
          <button className="btn secondary" onClick={() => { setError(''); setCarry(carryOverRows(items, at, period, { rules: view.rules, plants }, { units, tenancies })) }}>
            Aus {at.previousLabel} übernehmen …
          </button>
        )}
        <button type="button" className="btn secondary" onClick={() => { setError(''); setImporting(true) }}>Kosten einlesen</button>
        {onDropToInbox && (
          <>
            <button type="button" className="btn secondary" onClick={() => chooser.current?.click()}>Dateien ablegen …</button>
            <input ref={chooser} type="file" accept={RECEIPT_ACCEPT} multiple className="sr-only" tabIndex={-1} aria-label="Belege für den Eingang auswählen"
              onChange={(e) => { const files = [...(e.target.files ?? [])]; e.target.value = ''; if (files.length > 0) onDropToInbox(files) }} />
          </>
        )}
      </>} />
      {importing && <CostImportDrawer propertyId={propertyId} onClose={() => setImporting(false)} onDone={(message, rejected) => { setImporting(false); setNotRead(notReadOf(message, rejected)); void load(); toast(message) }} />}
      {notRead && <NotReadNotice notRead={notRead} onHide={() => setNotRead(null)} />}
      {error && <NoticeBox level="error" action={error} />}
      {/* Nach dem Anlegen aus dem Beleg (#490 PR 3): Erfolg, kein Hinweis; weiter im Eingang, wenn man von dort kam */}
      {bookedNote && (
        <div ref={bookedRef} className={`${bookedNote.cancelled ? 'card' : 'ok'} no-print flex flex-wrap items-center gap-2`} role="status" tabIndex={-1}>
          <span>{bookedNote.cancelled ? '' : '✓ '}{bookedNote.text}</span>
          {bookedNote.work && onBackToWork
            ? <button type="button" className="btn small secondary" onClick={() => bookedNote.work && onBackToWork(bookedNote.work)}>{backToWorkLabel(bookedNote.work)}</button>
            : onOpenInbox && <button type="button" className="btn small secondary" onClick={onOpenInbox}>Zum Eingang</button>}
        </div>
      )}
      {/* #142, #762: abgeschlossen am, versendet am, der Unterschied je Mieter und der Weg zur Abrechnung */}
      <div className="no-print"><ClosedStandNote page="kosten" onNavigate={onOpenSettlement} /></div>

      <LoadGate state={loadState} retry={retryLoad} what="Kostenpositionen">
      <div className={`card no-print ${dragOver ? 'over outline-2 outline-dashed outline-accent' : ''}`} data-inbox-referral="">
        <div className="row">
          <div className="grow" />
          <div>
            <div className="muted">Erfasste Kosten {label}</div>
            <div className="big-number">{fmtEuro(totalCents)}</div>
          </div>
        </div>
        {/* Belege per KI: der Weg in den Eingang (#765, Punkt 5) */}
        <div className="row center mt-3">
          <p className="muted m-0 flex-1 min-w-64">{referral.text}</p>
          {/* Nach dem Anlegen aus dem Beleg steht derselbe Knopf in der Bestätigung oben, einmal genügt */}
          {onOpenInbox && !bookedNote && <button type="button" className="btn secondary" onClick={onOpenInbox}>Zum Eingang</button>}
        </div>
        {referral.status && <p className="m-0 mt-2" role="status">{referral.status}</p>}
      </div>


      {carry && (
        <Card title={<span data-carry-head tabIndex={-1}>Positionen aus {at.previousLabel} für {label} übernehmen</span>} className="no-print">
          <p className="muted">
            Tragen Sie je Zeile den Betrag {label} ein; angelegt wird erst mit dem Knopf unten, ohne Beleg.{' '}
            <InfoTip label="Was wird übernommen?">
              Kostenart, Beschreibung, Rechnungssteller, der Umlageschlüssel samt Angaben und die Notiz. Eine Zeile mit Betrag ist angehakt.
            </InfoTip>
          </p>
          <Table>
            <thead>
              <tr>
                <th><span className="sr-only">Übernehmen</span></th>
                <th>Kostenart</th>
                {/* Betrag gleich hinter der Kostenart: Auf dem Handy scrollt die Tabelle waagerecht
                    (Table.tsx), und das Feld, das man ausfüllen muss, soll ohne Wischen dastehen. */}
                <th className="num">Betrag {label} €</th>
                <th className="num">§35a-Lohn €</th>
                {spansTwoYears(period) && <th>Jahr der Zahlung (Steuer)</th>}
                <th>Beschreibung</th>
                <th>Umlageschlüssel</th>
                <th><span className="sr-only">Formular</span></th>
              </tr>
            </thead>
            <tbody>
              {carry.map((r, i) => (
                <tr key={r.source.id}>
                  <td>
                    <input type="checkbox" aria-label={`${r.description} übernehmen`} checked={r.checked} disabled={!r.inline}
                      onChange={(e) => updateCarry(i, { checked: e.target.checked })} />
                  </td>
                  <td>
                    {r.source.category}
                    {alreadyCarried(filedItems, r, at) && <div><span className="badge gray">schon für {label} erfasst</span></div>}
                  </td>
                  <td className="num">
                    {r.inline && (
                      <input aria-label={`Betrag ${label} für ${r.description}`} data-carry-category={r.source.category} value={r.amount} onChange={(e) => updateCarry(i, withCarryAmount(r, e.target.value, alreadyCarried(filedItems, r, at)))}
                        placeholder="-" inputMode="decimal" className="input-num" />
                    )}
                    {r.checked && !r.amount.trim() && <div><span className="badge red">Betrag fehlt</span></div>}
                    <div className="muted">{at.previousLabel}: {fmtEuro(r.source.amountCents)}</div>
                  </td>
                  <td className="num">
                    {r.inline && <input aria-label={`§35a-Lohn ${label} für ${r.description}`} value={r.labor35a} onChange={(e) => updateCarry(i, { labor35a: e.target.value })} placeholder="-" inputMode="decimal" className="input-num" />}
                    {r.inline && showsLaborKind(r) && <div className="muted">{LABOR_35A_SHORT[laborKindOf(carryOverForm(r)) || 'ohneAngabe']}</div>}
                  </td>
                  {/* Reicht der Zeitraum über zwei Kalenderjahre, ist das Jahr der Zahlung Pflicht (#208, Durchsicht von #226, I2). */}
                  {spansTwoYears(period) && (
                    <td>
                      {r.inline && r.heating && r.taxYear && <span className="muted">{r.taxYear}</span>}
                      {r.inline && !r.heating && <TaxYearSelect label={`Jahr der Zahlung für ${r.description}`} value={r.taxYear ?? ''} years={taxYearOptions(periodSpan, r.taxYear ? Number(r.taxYear) : null)} onChange={(v) => updateCarry(i, { taxYear: v })} />}
                    </td>
                  )}
                  <td>
                    <input aria-label="Beschreibung" value={r.description} onChange={(e) => updateCarry(i, { description: e.target.value })} className="input-wide" />
                    {/* #703: die Notiz des Vorjahres, etwa wie die Rechnung zu buchen ist; sie kommt mit */}
                    {r.source.note && <CostNote text={r.source.note} />}
                  </td>
                  <td>
                    {keyListText(r.source, units)}
                    {showsKeyFields(r.source.category) && participantsOf(r.source) && (
                      <div className="muted">nur {(participantsOf(r.source) ?? []).map((id) => units.find((u) => u.id === id)?.name ?? '?').join(', ')}</div>
                    )}
                    {/* Was übernommen wird (`r.notAgreed`), ohne Mieter, die im neuen Zeitraum nicht mehr wohnen (#258). */}
                    {showsKeyFields(r.source.category) && notAgreedText(r.notAgreed, tenancies) && <div className="muted">{notAgreedText(r.notAgreed, tenancies)}</div>}
                    {showsKeyFields(r.source.category) && r.source.key === 'meter' && r.source.meterType && <div className="muted">{costMeterTypeText(r.source.meterType, unitMeterTypes)}</div>}
                    {/* Durchsicht: Anteile samt Summe, Wohnung der Direktzuordnung */}
                    {showsKeyFields(r.source.category) && (() => {
                      const d = carryKeyDetails(r.source, units)
                      return d && <div className={d.warn ? '' : 'muted'}>{d.warn ? <span className="badge red">{d.text}</span> : d.text}</div>
                    })()}
                    {showsKeyFields(r.source.category) && r.source.key === 'external' && r.source.externalBasis && (
                      <div className="muted">
                        {r.source.externalBasis.total.toLocaleString('de-DE', { maximumFractionDigits: 6 })} {EXTERNAL_UNIT_LABELS[r.source.externalBasis.measure]} in der Anlage; Kosten der Gemeinschaft {label} €:
                      </div>
                    )}
                    {showsKeyFields(r.source.category) && r.source.key === 'external' && r.source.externalBasis && (
                      <input
                        aria-label={`Kosten der Gemeinschaft ${label} für ${r.description}`}
                        value={r.externalTotalAmount}
                        onChange={(e) => updateCarry(i, { externalTotalAmount: e.target.value })}
                        placeholder="Kosten der Gemeinschaft €"
                        inputMode="decimal"
                        className="input-cell"
                      />
                    )}
                    {r.newTenants.map((n) => {
                      const ask = n.ask === 'named' ? 'im Vertrag ausdrücklich genannt?'
                        : n.ask === 'keyAgreed' ? 'Sieht der Mietvertrag die Verteilung nach Anzahl der Geräte vor?' : 'Trägt sie diese Kosten laut Vertrag?'
                      const name = `${n.unitId}-${n.tenancyId}-${r.source.id}`
                      const set = (answer: boolean) => updateCarry(i, { newTenants: r.newTenants.map((x) => (x === n ? { ...x, answer } : x)) })
                      return (
                        <div key={n.tenancyId + n.ask} role="group" aria-label={`Neuer Mieter in ${n.unitName} (${n.tenantName})`}>
                          <div>Neuer Mieter in {n.unitName} ({n.tenantName}): {ask}</div>
                          <label><input type="radio" name={name} checked={n.answer === true} onChange={() => set(true)} /> Ja</label>{' '}
                          <label><input type="radio" name={name} checked={n.answer === false} onChange={() => set(false)} /> Nein</label>
                        </div>
                      )
                    })}
                    {!r.inline && <div className="muted">{r.formReason ?? 'Einzelbeträge je Mieter bitte im Formular eintragen.'}</div>}
                    {r.heatingNote && <div className="muted">{r.heatingNote}</div>}
                  </td>
                  <td>
                    <button className="btn small ghost" data-carry-category={r.inline ? undefined : r.source.category} onClick={() => { setError(''); setForm(carryOverForm(r)); setFormCarryId(r.source.id); setFinancingFrom(r.source.id) }}>Im Formular öffnen</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </Table>
          <div className="row">
            <button className="btn" onClick={() => void adoptCarry()} disabled={carrySaving || carry.every((r) => !r.checked)}>
              {carry.filter((r) => r.checked).length} {carry.filter((r) => r.checked).length === 1 ? 'Position' : 'Positionen'} für {label} anlegen
            </button>
            <button className="btn ghost" onClick={() => setCarry(null)}>Schließen</button>
          </div>
        </Card>
      )}

      <Card title={<>Kostenpositionen {label}</>} aside={(() => {
        // #316 S1-4.3: nur mit Positionen, die einen Mieter mit Umsatzsteuer treffen.
        const rows = nachtragenAll
        return rows.length > 0 ? <button className="btn small secondary" onClick={() => setVatRows(rows)}>Umsatzsteuer nachtragen …</button> : undefined
      })()}>
        {vatRows && <UstNachtragen rows={vatRows} propertyId={propertyId ?? null} periodTo={period.to} onClose={() => setVatRows(null)} onSaved={async () => { await load() }} />}
        {yearItems.length === 0 && <div className="empty">Noch keine Kosten für {label} erfasst. Legen Sie oben rechts mit „+ Kostenposition anlegen“ eine an, oder legen Sie mit „Dateien ablegen …“ Ihre Rechnungen in den Eingang. Stehen sie schon in einer Tabelle, nehmen Sie „Kosten einlesen“.</div>}
        {yearItems.length > 0 && (
          <>
          <TableTools view={costView} noun={{ one: 'Position', many: 'Positionen', none: 'Keine Position' }} searchIn="Kostenart, Beschreibung, Rechnungssteller, Betrag"
            list={{ title: 'Kosten', context: [{ label: 'Zeitraum', value: label }], tag: label }} />
          {selecting && selectable.length > 0 && (
            <div data-cost-select-all>
              <SelectAllRow disabled={bulkBusy} count={selectable.length} state={selectionState(chosen, selectable)} selected={chosen.size} note="" countText={selectedPositionsText}
                onToggle={() => setSelected(toggleAll(chosen, selectable))} />
            </div>
          )}
          {/* Durchsicht Schritt 2, K3: Ohne Treffer ist die Tabelle samt Fuß weg; die Summe aller bleibt zu lesen */}
          {costView.noMatch && <p className="muted">{`Summe aller Positionen${yearItems.some(inRunningPeriod) ? ' (ohne laufende Heizperiode)' : ''}: ${fmtEuro(totalCents)}`}</p>}
          <div hidden={costView.noMatch}>
          <Table className="stacked">
            <thead>
              <tr>
                <SortHeader view={costView} column="category">Kostenart</SortHeader>
                <SortHeader view={costView} column="description">Beschreibung</SortHeader>
                <SortHeader view={costView} column="key">Umlageschlüssel</SortHeader>
                <SortHeader view={costView} column="amount" className="num">Betrag</SortHeader>
                <th className="no-print"><span className="sr-only">Aktionen</span></th>
              </tr>
            </thead>
            <tbody>
              {flat ? groupedRows(costView, 5, (i) => itemRow(i, true)) : grouped.map((g) => (
              <Fragment key={g.key}>
              {g.invoiceFile && (
                <tr className="group-head">
                  <td colSpan={5}>
                    {g.label}
                    <a href={receiptHref(g.invoiceFile)} target="_blank" rel="noreferrer">📎 Beleg</a>
                  </td>
                </tr>
              )}
              {g.items.map((i) => itemRow(i, false))}
              {g.invoiceFile && g.items.length > 1 && (
                <tr className="subtotal">
                  <td colSpan={3}>Summe Beleg - {g.label}</td>
                  <td className="num">{fmtEuro(g.items.reduce((a, i) => a + i.amountCents, 0))}</td>
                  <td className="no-print" />
                </tr>
              )}
              </Fragment>
              ))}
            </tbody>
            <tfoot>
              {costView.result.narrowed && (
                <tr>
                  <td colSpan={3}>{`Summe der gezeigten (${shown.count}${shown.running ? ', ohne laufende Heizperiode' : ''})`}</td>
                  <td className="num">{fmtEuro(shown.cents)}</td>
                  <td className="no-print"></td>
                </tr>
              )}
              <tr>
                <td colSpan={3}>{yearItems.some(inRunningPeriod) ? 'Summe (ohne laufende Heizperiode)' : 'Summe'}</td>
                <td className="num">{fmtEuro(totalCents)}</td>
                <td className="no-print"></td>
              </tr>
            </tfoot>
          </Table>
          </div>
          {/* Eine Ablehnung beim Löschen: Sammelmeldung über der Leiste, mit Fokus und Ansage (Durchsicht S6); beim Ändern
              steht sie im Fenster (M1) */}
          {!bulkMode && <ErrorSummary errors={bulkErrors} className="no-print" />}
          {chosen.size > 0 && (
            <CostBulkBar count={chosen.size} years={periodSpan2 !== null} busy={bulkBusy}
              blocked={periodClosed ? `Die Abrechnung ${label} ist abgeschlossen; Positionen darin ändern Sie einzeln im Fenster „Bearbeiten“.` : null}
              onKey={() => { bulkErrors.clear(); setBulkMode('key') }} onTaxYear={() => { bulkErrors.clear(); setBulkMode('taxYear') }} onDelete={() => void deleteChosen()}
              onClear={() => { setSelected(new Set()); bulkErrors.clear(); focusAfterBulk() }} />
          )}
          </>
        )}

      </Card>
      </LoadGate>
      {bulkMode && (
        <CostBulkDrawer key={bulkMode} mode={bulkMode} selected={chosenItems} all={items} pageKey={key} span={periodSpan2} keyNotices={keyNotices} busy={bulkBusy} errors={bulkErrors}
          onClose={() => { bulkErrors.clear(); setBulkMode(null) }} onApply={(change, list) => void applyBulk(change, list)} />
      )}

      {/* Heizung PR 19 (#97): CO₂-Erstattung an Mieter, die selbst heizen; nur, wenn es einen gibt. */}
      {tenancies.some((t) => t.heatingModel === 'selfSupply') && (
        <Co2RefundsCard propertyId={property?.id ?? null} period={{ key: view.key, label: view.label }} tenancies={tenancies} units={units} />
      )}

      <FocusCostRow jump={costJump} />

      {form && (
        <Drawer
          // Ein anderer Datensatz im offenen Fenster („Stattdessen … bearbeiten“) ist ein neues Formular,
          // mit eigenem Stand vor der ersten Eingabe (Durchsicht S3).
          key={form.id ?? 'neu'}
          open
          title={form.id ? 'Kostenposition bearbeiten' : 'Kostenposition anlegen'}
          subtitle={form.id ? form.description : fromReceipt ? `aus dem Beleg ${receiptName(uploadOf(fromReceipt) ?? { file: fromReceipt, originalName: '' })}` : undefined}
          onClose={() => {
            formErrors.clear()
            // Bedienwege (#991): abgebrochen aus dem Beleg sagt die Seite, wo er bleibt, mit dem Weg zurück
            if (fromReceipt && !form.id) setBookedNote({ text: `Nicht angelegt. Der Beleg „${receiptName(uploadOf(fromReceipt) ?? { file: fromReceipt, originalName: '' })}“ steht weiter im Eingang unter „Ohne Position“.`, itemId: null, cancelled: true })
            setForm(null)
          }}
          onSubmit={() => void saving.run(saveItem)}
          busy={saving.busy}
          // Heizanlage und Heizperiode bearbeitet das Fenster neben dem Formular (Durchsicht M3), das Rechnungsdatum des
          // Belegs ebenso (#490 PR 3)
          // Ohne den gemerkten Vorschlag (`proposed`): Er ist keine Eingabe und darf nicht nach „Änderungen verwerfen?“ fragen.
          value={{ form: withoutProposed(form), heatingPlantId, heatingPeriod, invoiceDate: dateDraft?.value ?? '' }}
          errors={formErrors}
          remove={(() => { const saved = form.id ? items.find((x) => x.id === form.id) : undefined; return saved ? { onRemove: () => void deleteItem(saved) } : undefined })()}
          actions={<button className="btn" disabled={saving.busy} onClick={() => void saving.run(saveItem)}>{form.id ? 'Speichern' : 'Anlegen'}</button>}
        >
          {/* Aus einer Arbeit (Praxisrunde B): woher, was danach geschieht, und ob der Zeitraum gewechselt wurde */}
          {fromWork && !form.id && (
            <div className="field-group">
              <p className="m-0">{workInvoiceIntro(fromWork)}</p>
              {smallRepairStartNote(fromWork, tenancies, allUnits) && <p className="m-0">{smallRepairStartNote(fromWork, tenancies, allUnits)}</p>}
              {fromWork.periodNote && <p className="m-0 muted">{fromWork.periodNote}</p>}
            </div>
          )}
          {/* Der Beleg oben (#490 PR 3): Wer von Hand erfasst, liest ab, was er einträgt */}
          {form.invoiceFile && (
            <ReceiptPreview upload={uploadOf(form.invoiceFile) ?? { file: form.invoiceFile, mimeType: /\.pdf$/i.test(form.invoiceFile) ? 'application/pdf' : 'image/*', originalName: '' }} render={renderThumb} />
          )}
          {categoryNotice(form.category, year, property?.cableBuiltBeforeDec2021 ?? null) && <NoticeBox level="warning" action={categoryNotice(form.category, year, property?.cableBuiltBeforeDec2021 ?? null)} />}
          {/* #724: Schornsteinfeger neben einer zentralen Anlage mit eigener Heizkostenabrechnung. Der Knopf ändert nur den
              Entwurf (Kostenart, Schlüssel, Teil „Betrieb“); gespeichert wird erst mit „Speichern“ bzw. „Anlegen“. */}
          {chimneyQuestion && (
            <NoticeBox level="hint" title={chimneyQuestion.title} action={chimneyQuestion.text} fix={{ label: chimneyQuestion.button, onClick: convertToHeating }} />
          )}
          {form.category === HEATING_CATEGORY && notAgreedDroppedText(droppedNotAgreed, tenancies) && <NoticeBox level="hint" action={notAgreedDroppedText(droppedNotAgreed, tenancies)} />}
          <div className="row">
            {/* Leer nur aus einem Beleg, dessen Name keine Kostenart nennt: Die Auswahl zeigt das ehrlich, statt still die
                erste Kostenart (angezeigt = gespeichert) */}
            <Field label={<>Kostenart{categorySuggested && <> <span className="badge amber">Vorschlag aus dem Dateinamen</span></>}</>}
              required={form.category === ''} hint={form.category === GEWERBE_ONLY_CATEGORY ? GEWERBE_ONLY_HINT : undefined} {...formErrors.field('category')}>
              <select value={form.category} className={categorySuggested ? 'bg-amber-soft border-signal-amber' : undefined} onChange={(e) => setForm(markProposal(keepMeterRest(form, keepSpread(keepPaidOnYear(form, withCategory(form, e.target.value, units, meters, keyCtx), period)))))}>
                {form.category === '' && <option value="">Bitte wählen</option>}
                {categoryChoices(units, form.category).map((c) => <option key={c}>{c}</option>)}
              </select>
            </Field>
            {form.category === HEATING_CATEGORY && plantChoices.length > 0 && (
              <label className="field">
                Heizanlage
                <select value={heatingPlantId} onChange={(e) => {
                  setHeatingPlantId(e.target.value)
                  setHeatingPeriod('')
                  // Recht I2 der Durchsicht von #238: Die Wahl der Anlage beteiligt deren Wohnungen, damit die
                  // Position nicht über zwei Anlagen verteilt wird.
                  const chosen = plants.find((p) => p.id === e.target.value)
                  if (chosen?.units && PARTICIPANT_KEYS.includes(form.key) && basisUnits.length > 1) {
                    setForm({ ...form, participants: chosen.units.map((u) => u.unitId).filter((id) => basisUnits.some((b) => b.id === id)) })
                  }
                }}>
                  <option value="">automatisch (nach den beteiligten Wohnungen)</option>
                  {plantChoices.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>
                <small className="muted">Automatisch: Mietfuchs nimmt die Anlage, an der alle beteiligten Wohnungen hängen und die zu Beginn des Leistungszeitraums heizt; passt keine eindeutig, bleibt die Position ohne Anlage, und die Abrechnung sagt es.</small>
              </label>
            )}
            {/* Vorgabe ist die erste Option (`chosenHeatingPeriod`): die endende Heizperiode, in einem Rumpfzeitraum ohne
                endende die laufende (#690). */}
            {form.category === HEATING_CATEGORY && ownPlant && ownPlant.options.length > 0 && (
              <HeatingPeriodSelect options={ownPlant.options} value={heatingPeriod || (ownPlant.options[0]?.value ?? '')} onChange={setHeatingPeriod} />
            )}
            <Field label="Beschreibung" required hint={descriptionHint(form) ?? undefined} {...formErrors.field('description')}>
              <input ref={descriptionInput} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder="z. B. Grundsteuer 2025" />
            </Field>
            {interestOnlyDescription(form) !== null && (
              <div><button type="button" className="btn small secondary" onClick={() => {
                setForm({ ...form, description: interestOnlyDescription(form) ?? form.description })
                // Der Knopf verschwindet mit dem Hinweis; der Fokus bleibt bei dem, was er geändert hat.
                descriptionInput.current?.focus()
              }}>{INTEREST_ONLY_LABEL}</button></div>
            )}
            <Field label="Rechnungssteller">
              <input value={form.vendor} list={previousVendors.length > 0 ? 'kosten-vorjahr-lieferanten' : undefined} onChange={(e) => setForm({ ...form, vendor: e.target.value })} />
            </Field>
            {previousVendors.length > 0 && (
              <datalist id="kosten-vorjahr-lieferanten">{previousVendors.map((v) => <option key={v} value={v} />)}</datalist>
            )}
            {/* Derselbe Rechnungssteller im Vorjahr (#487, 2A): Kostenart, Beschreibung und Schlüssel übernehmbar, nie der Betrag */}
            {/* Der Live-Bereich steht immer da (Durchsicht K5), leer unsichtbar ohne Lücke; nur sein Inhalt kommt und geht */}
            <div className={vendorRows.length > 0 ? 'basis-full stack tight' : 'sr-only'} aria-live="polite" data-vendor-hint>
            {vendorRows.length > 0 && (
              <>
                {vendorRows.map((r) => (
                  <div key={r.source.id} className="flex flex-wrap items-center gap-2">
                    <span>Im Vorjahr: „{r.source.description}“, {r.source.category}, {fmtEuro(r.source.amountCents)}.</span>
                    <button type="button" className="btn small secondary" onClick={() => adoptRow(r)}>
                      Übernehmen<span className="sr-only"> („{r.source.description}“ aus dem Vorjahr)</span>
                    </button>
                  </div>
                ))}
                <small className="muted">Übernimmt Kostenart, Beschreibung und Umlageschlüssel, nicht den Betrag.</small>
              </>
            )}
            </div>
            {/* #139: Eine Gutschrift senkt die Kosten des Jahres und wird verteilt wie eine Rechnung. */}
            {/* #889: Erscheint das Feld zur Umsatzsteuer, sagt der Hinweis, dass der Betrag brutto ist (wie auf dem Beleg). */}
            <Field label="Betrag €" required hint={inputVatShown ? `${GROSS_AMOUNT_HINT} ${CREDIT_HINT}` : CREDIT_HINT} {...formErrors.field('amount')}>
              <input value={form.amount} inputMode="decimal" onChange={(e) => setForm({ ...form, amount: e.target.value })} placeholder="z. B. 480,00" />
            </Field>
            {/* #1434: Kauf oder Verkauf im Zeitraum. */}
            {ownedCostHint && <NoticeBox level="hint" className="basis-full">{ownedCostHint}</NoticeBox>}
            {/* Laienprobe B19: Welcher Betrag der Messdienstabrechnung gemeint ist, steht dort, wo er eingetragen wird; über die volle Breite. */}
            {form.category === HEATING_CATEGORY && form.key === 'amounts' && plants.some((p) => p.method === 'service') && (
              <NoticeBox level="warning" className="basis-full">
                Abrechnung des Messdienstes: Tragen Sie die Kosten vor „Abzüglich CO₂-Kosten Vermieter“ ein, also die Summe der Kosten aller Nutzer plus
                den CO₂-Anteil des Vermieters, nicht die Summe nach dem Abzug. Danach füllen Sie auf der Seite Heizkosten die Karte „CO₂-Kosten“ aus;
                ihre Probe prüft diesen Betrag.
              </NoticeBox>
            )}
            <Field label={<>davon <Term id="labor35a">§35a-Lohn</Term> €</>} hint="Lohn- und Arbeitskosten nach § 35a EStG; der Mieter kann sie steuerlich absetzen." {...formErrors.field('labor35a')}>
              <input value={form.labor35a} inputMode="decimal" onChange={(e) => setForm({ ...form, labor35a: e.target.value })} />
            </Field>
            {/* #698: die Art nur, wo ein Lohnanteil steht; vorgeschlagen nach Kostenart und Beschreibung, an einer
                gespeicherten Position ohne Angabe erst auf Klick. */}
            {showsLaborKind(form) && (
              <Labor35aKindField value={laborKindOf(form)} suggested={suggestLabor35aKind(form.category, form.description)} onChange={(labor35aKind) => setForm({ ...form, labor35aKind })}
                hint="Der Mieter trägt sie in seiner Steuererklärung je Art getrennt ein. Ein Minijob zählt als haushaltsnahe Dienstleistung." />
            )}
            {/* #316 S1-4.3: enthaltene Umsatzsteuer, nur im Objekt mit einem Mietverhältnis mit Umsatzsteuer im Zeitraum der Position. */}
            {inputVatShown && (
              <InputVatField form={form.inputVat ?? EMPTY_INPUT_VAT_FORM} onChange={(inputVat) => setForm({ ...form, inputVat })} category={form.category} costKey={form.key} serviceTo={form.serviceTo || null} periodTo={period.to} field={formErrors.field('inputVat')} />
            )}
            {/* #889: der Weg für ältere Positionen ohne Angabe, nur solange es welche gibt (dann steht der Knopf an der Karte). */}
            {inputVatShown && vatRowsMissing && <p className="muted basis-full">{NACHTRAGEN_NOTE}</p>}
            {/* #830, Durchsicht M2: nur an der Rechnung für die Arbeit, die ein Mieter selbst erledigt, trägt er nicht mit. */}
            {(() => {
              const found = caretakerTenancies(form, units, tenancies, period)
              if (!showsDoneByCaretaker(form, found)) return null
              return (
                <div className="field">
                  <label className="checkline">
                    <input type="checkbox" checked={form.doneByCaretaker} onChange={(e) => setForm({ ...form, doneByCaretaker: e.target.checked })} />
                    <span>{DONE_BY_CARETAKER_LABEL} (<Term id="caretakerTenant">Mieter mit Hauswarttätigkeiten</Term>)</span>
                  </label>
                  <div className="muted">{doneByCaretakerHint(form, found)}</div>
                </div>
              )
            })()}
            {/* #982: Kleinreparatur des Mieters, nur an „Nicht umlagefähig“ und nur mit einem Mieter mit Klausel. */}
            <SmallRepairField category={form.category} value={form.smallRepair} onChange={(smallRepair) => setForm({ ...form, smallRepair })} units={units} tenancies={tenancies} propertyId={propertyId} itemId={form.id ?? null} amount={form.amount} inputVatCents={smallRepairInputVat(form.inputVat, form.amount, inputVatShown)} allUnits={allUnits}
              places={form.key === 'direct' && form.directUnitId ? [form.directUnitId] : form.participants ?? (!form.id && fromWork?.unitId ? [fromWork.unitId] : [])} description={form.description} {...formErrors.field('smallRepair')} />
            {/* Betriebsstrom (Heizung PR 15): sichtbar ohne Aufklappen, wer ihn braucht. */}
            <OperatingPowerFields form={form} items={items} periodKey={key} plantEnergy={plantOfForm ? billingEnergy(plantOfForm) : undefined} service={serviceReceivesOperatingPower(plants, period)} onChange={setForm} />
            <details className="extra-details" open={!!(selfPlant || form.serviceFrom || form.serviceTo || form.taxYear || form.paidOn || form.heatingPart !== '' || showTaxYear || form.spreadYears !== '' || droppedSpreadText(storedItem, form))}>
              <summary>Weitere Angaben - Leistungszeitraum{showTaxYear ? ', Jahr der Zahlung' : ''}{showsPaidOn(form) ? ', Bezahlt am' : ''}{showsSpread(form) ? ', Verteilung' : ''}{form.category === HEATING_CATEGORY ? ', Brennstoff/Energie' : ''} (optional)</summary>
              <CostPeriodFields form={form} onChange={setForm} showTaxYear={showTaxYear} years={heatTax?.show ? heatTax.years : taxYearOptions(periodSpan, storedTaxYear, form.taxYear !== '' ? Number(form.taxYear) : null)} emptyLabel={heatTax ? (heatTax.show && heatingOption && heatingOption.startYear === heatingOption.endYear ? `wie Heizperiode (${heatingOption.startYear})` : undefined) : spansTwoYears(period) ? undefined : `wie Abrechnungsjahr (${year})`} billTaxYear={deductionTaxYear(form, items)} paidOnChanges={livePaidOnChanges} droppedPaidOn={droppedPaidOnText(form, period)} />
              {/* #262 PR 3 (E-9): Verteilung nach § 82b EStDV neben „Bezahlt am“, nur wo der Server sie annimmt. */}
              {showsSpread(form) && <SpreadField form={form} period={period} ends={property ? spreadEndYears(property) : null} problem={spreadProblem} onChange={setForm} />}
              {droppedSpreadText(storedItem, form) && <p className="muted" role="status">{droppedSpreadText(storedItem, form)}</p>}
            </details>
            {/* Nicht umlagefähig (#142): nichts zu verteilen, also keine Auswahl, die etwas anderes verspräche. */}
            {!showsKeyFields(form.category) && (
              <div className="field muted">
                <span><Term id="notAllocable">Nicht umlagefähig</Term>: Diese Position trägt der Vermieter allein; ein Umlageschlüssel entfällt.</span>
              </div>
            )}
            {/* #163: Für die Steuer zählt, wen eine Reparatur betrifft. Die Abrechnung liest das nicht. */}
            {showsTaxUnitField(form.category) && (
              <label className="field">
                <Term id="mixedUse">Betrifft (für die Steuer)</Term>
                <select value={taxScopeOf(form)} onChange={(e) => setForm(withTaxUnit(form, e.target.value))}>
                  {taxUnitOptions(units, { some: true }).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>
              </label>
            )}
            {/* Bestimmte Einheiten, etwa das Dach des Hinterhauses (Durchsicht): Die Kästchen zeigen genau
                die gespeicherten Teilnehmer. */}
            {showsTaxUnitField(form.category) && taxScopeOf(form) === TAX_SCOPE_SOME && (
              <div className="field-group">
                <div className="field-group-label">Betroffene Einheiten (für die Steuer)</div>
                <div className="checks">
                  {units.map((u) => (
                    <label key={u.id} className="field checkline">
                      <span>
                        <input
                          type="checkbox"
                          aria-label={`${u.name} (betroffen)`}
                          checked={(form.participants ?? []).includes(u.id)}
                          onChange={(e) => setForm(toggleTaxUnit(form, u.id, e.target.checked))}
                        />{' '}
                        {u.name}
                      </span>
                    </label>
                  ))}
                </div>
              </div>
            )}
            {showsKeyFields(form.category) && <>
            <label className="field">
              <Term id="allocationKey">Umlageschlüssel</Term>
              <select value={form.key} onChange={(e) => setForm(withKey(form, e.target.value as CostKey, unitMeterTypes, keyCtx))}>
                {costKeyOptions(unitMeterTypes, form.key, selfPlant, deviceKinds, form.category).map((k) => (
                  <option key={k} value={k}>{KEY_LABELS[k]}</option>
                ))}
              </select>
              {/* #447: Ohne Wohnungszähler fehlt „nach Verbrauch“ in der Auswahl; der Satz sagt, warum (costForm.ts). */}
              {meterData === 'ok' && waterMeterHint(form, meters, units, property?.kind) && <small className="muted">{waterMeterHint(form, meters, units, property?.kind)}</small>}
              {amountsVatKeyHint(form) && <small className="muted">{amountsVatKeyHint(form)}</small>}
            </label>
            {/* Heizung PR 10: Ziel der Heizposition. Bei eigener Abrechnung Pflicht (Teil steht unter „Weitere
                Angaben“); bei freien Schlüsseln teilt „nur Heizung“ beim Mieterwechsel nach Gradtagen. */}
            {form.category === HEATING_CATEGORY && plantOfForm && (
              <Field
                required={!!selfPlant}
                label={`Ziel${selfPlant ? '' : ' (beim Mieterwechsel)'}`}
                // Am Feld die kurze Fassung, schon vor dem Speichern; der Satz steht beim Speichern in der Sammelmeldung, mit Link.
                {...formErrors.field('target')}
                error={formErrors.field('target').error ?? (targetInvalid ? TARGET_SHORT : undefined)}
                hint={selfPlant
                  ? 'Bereitet die Anlage auch das Warmwasser, gehört der Brennstoff zu Heizung und Warmwasser; Mietfuchs teilt ihn nach dem gemessenen Warmwasseranteil. Den Teil der Heizkosten wählen Sie unter „Weitere Angaben“.'
                  : '„nur Heizung“: Beim Mieterwechsel teilen sich diese Kosten nach Gradtagen statt nach Tagen (§ 9b Abs. 2 HeizkostenV), wenn die Heizanlage so eingestellt ist.'}
              >
                <select value={targetChoices.some((o) => o.value === form.heatingTarget) ? form.heatingTarget : ''} onChange={(e) => setForm({ ...form, heatingTarget: targetChoices.find((o) => o.value === e.target.value)?.value ?? '' })}>
                  {selfPlant && (targetChoices.length !== 1 || targetInvalid) && <option value="">Bitte wählen</option>}
                  {targetChoices.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>
              </Field>
            )}
            {/* #141: anders als dieselbe Kostenart im Vorjahr? Dasselbe sagt die Abrechnung. */}
            {keyChangeNotice(form, units, keyCtx) && (
              <NoticeBox level="warning">
                {keyChangeNotice(form, units, keyCtx)} Mehr dazu: <Term id="keyChange" />.
              </NoticeBox>
            )}
            {form.key === 'meter' && (
              <label className="field">
                Zählertyp
                <select value={form.meterType} onChange={(e) => setForm(withMeterRestType(form, e.target.value as MeterType | ''))}>
                  <option value="">Bitte wählen</option>
                  {meterTypeOptions(unitMeterTypes, form.meterType).map((t) => (
                    <option key={t} value={t}>{METER_TYPE_LABELS[t]}</option>
                  ))}
                </select>
                {costMeterTypeHint(form.meterType, unitMeterTypes) && <small className="muted">{costMeterTypeHint(form.meterType, unitMeterTypes)}</small>}
              </label>
            )}
            {/* #801: Art der Geräte und die Frage nach der Vereinbarung im Mietvertrag. */}
            <DeviceKeyFields form={form} units={units} tenancies={tenancies} period={period} kinds={deviceKinds} onChange={setForm} />
            {/* #1015: ein Betrag oder Anteil vorweg auf die Gewerbeeinheiten, der Rest nach dem Schlüssel. */}
            <CommercialShareFields form={form} units={units} onChange={setForm} field={formErrors.field('commercialShare')} part={storedItem ? { item: storedItem, period } : null} source={commercialSource} closedParts={commercialClosedParts} />
            {/* #98: Bezugszähler und verteilter Rest; ohne Wahl wie bisher („tragen Sie“). */}
            {showsMeterRest(form) && (
              <MeterRestFields form={form} meters={meters} units={units} allUnits={allUnits} onChange={setForm} field={formErrors.field('meterRest')} />
            )}
            {/* #573: Der Zähler einer Wohnung mit Zimmern geht erst auf die Wohnung, dann nach Fläche oder Personentagen auf die Zimmer. */}
            {showsRoomSplit(form, allUnits, meters) && (
              <label className="field">
                Zähler der Wohnung auf die Zimmer verteilen nach:
                <select value={form.roomSplit} onChange={(e) => setForm({ ...form, roomSplit: e.target.value === 'persons' ? 'persons' : 'area' })}>
                  {ROOM_SPLIT_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>
              </label>
            )}
            {meterRestDroppedText(form) && <small className="muted basis-full">{meterRestDroppedText(form)}</small>}
            {form.key === 'custom' && (
              <div className="field-group">
                <div className="field-group-label"><Term id="agreedShares">Vereinbarte Anteile</Term></div>
                <div className="muted">
                  Anteil je Wohnung in Prozent, wie im Mietvertrag vereinbart (§ 556a Abs. 1 BGB).
                  Was unter 100 % fehlt, trägt in der Abrechnung der Vermieter. Ein leeres Feld zählt als 0 %, wenn die übrigen Anteile schon 100 % ergeben.
                  Sonst tragen Sie bei den Wohnungen hier 0 ein, wo nichts vereinbart ist.
                </div>
                <div className="row">
                  {basisUnits.map((u) => (
                    <label key={u.id} className="field">
                      {/* Name und Kennzeichen in einer Zeile - .field ist eine Flex-Spalte,
                          ein direktes Kind würde sich sonst über die ganze Breite ziehen. */}
                      <span className="label-line">
                        {u.name}
                        {usageOf(u) === 'eigen' && <span className="badge gray">Eigennutzung</span>}
                      </span>
                      <input
                        value={form.customShares[u.id] ?? ''}
                        onChange={(e) => setForm({ ...form, customShares: { ...form.customShares, [u.id]: e.target.value } })}
                        placeholder="z. B. 40"
                        inputMode="decimal"
                      />
                    </label>
                  ))}
                </div>
                <div className="muted">Summe: {sumText}</div>
              </div>
            )}
            {form.key === 'external' && (
              <div className="field-group">
                <div className="field-group-label">Laut Gemeinschaftsabrechnung</div>
                <div className="muted">
                  Betrag oben ist Ihr Anteil laut <Term id="homeownersStatement">Hausgeldabrechnung</Term>. Hier die Angaben der Gemeinschaft
                  zu dieser Kostenart, meist nach <Term id="mea">Miteigentumsanteilen</Term>; sie erscheinen im Rechenweg der Abrechnung (§ 556a Abs. 3 BGB).
                </div>
                <div className="row">
                  <label className="field">
                    Maßstab
                    <select value={form.externalMeasure} onChange={(e) => setForm({ ...form, externalMeasure: e.target.value as ExternalMeasure })}>
                      {EXTERNAL_MEASURE_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                    </select>
                  </label>
                  <label className="field">
                    {externalTotalLabel(form.externalMeasure)}
                    <input value={form.externalTotal} onChange={(e) => setForm({ ...form, externalTotal: e.target.value })} inputMode="decimal" />
                  </label>
                  <label className="field">
                    Kosten der Gemeinschaft (ganze Anlage) €
                    <input value={form.externalTotalAmount} onChange={(e) => setForm({ ...form, externalTotalAmount: e.target.value })} placeholder="z. B. 50.000,00" inputMode="decimal" />
                  </label>
                </div>
                {/* #144: weicht der rechnerische Anteil vom Betrag ab, steht er markiert da */}
                {/* #573: mit allen Einheiten, damit eine Wohnung mit Zimmern einmal zählt (die Empfängerlisten bieten sie nicht an). */}
                {externalHint(form, allUnits, formPart) && (
                  externalMismatch(form, allUnits, formPart)
                    ? <NoticeBox level="warning"><strong>{externalHint(form, allUnits, formPart)}</strong></NoticeBox>
                    : <div className="muted">{externalHint(form, allUnits, formPart)}</div>
                )}
              </div>
            )}
            {form.key === 'amounts' && (
              <div className="field-group">
                <div className="field-group-label"><Term id="individualAmounts">Einzelbeträge</Term> je Mieter</div>
                <div className="muted">{AMOUNTS_HELP}</div>
                {/* Sammelbetrag des Messdienstes (#704): nur bei „Heizung und Warmwasser“. Der Haken ändert keine Zahl. Er steht über den
                    Betragsfeldern, gleich unter dem Satz, der sonst nur die Zwischensumme verlangt (Durchsicht S7). */}
                {showsIncludesWater(form) && (
                  <>
                    <label className="field checkline">
                      <span>
                        <input type="checkbox" checked={form.includesWater} onChange={(e) => setForm({ ...form, includesWater: e.target.checked })} />
                        {INCLUDES_WATER_LABEL}
                      </span>
                    </label>
                    <div className="muted">{INCLUDES_WATER_WHEN} <Term id="combinedLine">Was ist eine Sammelzeile?</Term></div>
                    {form.includesWater && <div className="muted">{INCLUDES_WATER_HELP}</div>}
                    {form.includesWater && <div className="muted">{INCLUDES_WATER_CO2_HELP}</div>}
                    {waterTwiceHints(form, yearItems).map((text) => <NoticeBox key={text} level="warning" action={text} />)}
                  </>
                )}
                {showsAmountsFeeHelp(form.category) && <div className="muted"><Term id="changeFee">Nutzerwechselgebühr</Term>: {AMOUNTS_FEE_HELP}</div>}
                {tenanciesForAmounts(tenancies, units, period, form.participants).length === 0 ? (
                  <div className="muted">In diesem Jahr gibt es kein Mietverhältnis in diesem Objekt.</div>
                ) : (
                  <div className="row">
                    {tenanciesForAmounts(tenancies, units, period, form.participants).map((t) => (
                      <Fragment key={t.id}>
                        <label className="field">
                          {t.tenantName} ({units.find((u) => u.id === t.unitId)?.name ?? '-'})
                          <input
                            value={form.tenancyAmounts[t.id] ?? ''}
                            onChange={(e) => setForm({ ...form, tenancyAmounts: { ...form.tenancyAmounts, [t.id]: e.target.value } })}
                            placeholder="z. B. 312,40"
                            inputMode="decimal"
                          />
                        </label>
                        {/* #316 (S1-6d, Spezifikation 6.5): Weist der Messdienst je Nutzer netto und Steuer aus, steht die Steuer hier.
                            Sichtbar auch, solange ein Wert drinsteht (Durchsicht D3, `showsAmountsVat`). */}
                        {showsAmountsVat(t, form) && (
                          <label className="field">
                            darin Umsatzsteuer ({t.tenantName})
                            <input
                              value={form.tenancyAmountsVat[t.id] ?? ''}
                              onChange={(e) => setForm({ ...form, tenancyAmountsVat: { ...form.tenancyAmountsVat, [t.id]: e.target.value } })}
                              placeholder="z. B. 77,90"
                              inputMode="decimal"
                            />
                          </label>
                        )}
                      </Fragment>
                    ))}
                  </div>
                )}
                {selfAmountUnits(units, form.participants).length > 0 && (
                  <div className="row">
                    {selfAmountUnits(units, form.participants).map((u) => (
                      <label key={u.id} className="field">
                        <span>{u.name} (selbstgenutzt, Ihr <Term id="ownShare">Eigenanteil</Term>)</span>
                        <input
                          value={form.selfAmounts[u.id] ?? ''}
                          onChange={(e) => setForm({ ...form, selfAmounts: { ...form.selfAmounts, [u.id]: e.target.value } })}
                          placeholder="z. B. 600,00"
                          inputMode="decimal"
                        />
                      </label>
                    ))}
                  </div>
                )}
                <div className="muted">{amountsSumText(form, units, tenancies, period)}</div>
              </div>
            )}
            {PARTICIPANT_KEYS.includes(form.key) && basisUnits.length > 1 && (
              <details className="extra-details" open={form.participants !== null}>
                <summary>Weitere Optionen: nur bestimmte Wohnungen beteiligen</summary>
                <div className="muted">
                  Etwa der Aufzug nur für ein Haus oder die Waschküche nur für ihre Nutzer. Nur die
                  angehakten Wohnungen bilden die <Term id="distributionBasis">Verteilbasis</Term>.
                </div>
                <div className="checks">
                  {basisUnits.map((u) => {
                    const checked = form.participants === null || form.participants.includes(u.id)
                    return (
                      <Fragment key={u.id}>
                      <label className="field checkline">
                        <span>
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(e) => {
                              const next = withParticipant(form, u.id, e.target.checked, basisUnits.map((x) => x.id), units, tenancies, period)
                              if (openWhy(next).length === 0) formErrors.clearField('participants')
                              setWhyChosen((x) => x.filter((id) => id !== u.id))
                              setForm(next)
                            }}
                          />{' '}
                          {u.name}
                        </span>
                      </label>
                      {/* #258: Warum trägt die gerade abgewählte Wohnung nicht? Direkt darunter, kein Dialog. */}
                      {(openWhy(form).includes(u.id) || (checked && whyChosen.includes(u.id))) && (
                        <WhyQuestion form={form} unit={u} units={units} tenancies={tenancies} period={period} onChange={setForm}
                          field={formErrors.field('participants')} first={openWhy(form)[0] === u.id}
                          chosen={whyChosen.includes(u.id)} onChoose={(contract) => setWhyChosen((x) => [...x.filter((id) => id !== u.id), ...(contract ? [u.id] : [])])} />
                      )}
                      </Fragment>
                    )
                  })}
                </div>
              </details>
            )}
            {form.key === 'direct' && (
              <label className="field">
                Wohnung
                <select value={form.directUnitId} onChange={(e) => setForm({ ...form, directUnitId: e.target.value })}>
                  <option value="">Bitte wählen</option>
                  {units.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
                </select>
              </label>
            )}
            {/* #258: unten im Abschnitt Schlüssel; bei „Sonstige Betriebskosten“ die Frage je Mieter. */}
            <ContractAgreementFields form={form} units={units} tenancies={tenancies} period={period} onChange={setForm} />
            </>}
            <div className="field-group">
              <div className="field-group-label">Beleg (Rechnungskopie)</div>
              {form.invoiceFile ? (
                <>
                <div className="row center">
                  <a href={receiptHref(form.invoiceFile)} target="_blank" rel="noreferrer">
                    📎 {form.invoiceFile.replace(/^\d+_/, '')}
                  </a>
                  <button className="btn small ghost" onClick={() => setForm({ ...form, invoiceFile: undefined })}>
                    Zuordnung lösen
                  </button>
                </div>
                {/* Das Rechnungsdatum gehört zum Beleg (#490 PR 3); ohne KI ein Vorschlag aus dem Text der PDF (#487, 3B) */}
                {dateDraft?.file === form.invoiceFile && (
                  <>
                  <Field label={<>Rechnungsdatum{dateDraft.suggested && <> <span className="badge amber">Vorschlag aus dem Beleg</span></>}</>}
                    hint={[
                      dateDraft.suggested ? 'Aus dem Text des Belegs gelesen. Stimmt es, lassen Sie es stehen oder bestätigen Sie es.' : '',
                      // Durchsicht K7: Wer das Datum korrigiert, soll wissen, dass es das Jahr der Zahlung mitnimmt
                      heatTax?.show ? 'Bestimmt das Jahr der Zahlung unter „Weitere Angaben“, solange Sie dort keines wählen.' : '',
                    ].filter(Boolean).join(' ') || undefined}>
                    <input type="date" value={dateDraft.value} className={dateDraft.suggested ? 'bg-amber-soft border-signal-amber' : undefined}
                      onChange={(e) => setDateDraft({ ...dateDraft, value: e.target.value, suggested: false, touched: true })} />
                  </Field>
                  {dateDraft.suggested && (
                    <div>
                      <button type="button" className="btn small secondary" onClick={() => setDateDraft({ ...dateDraft, suggested: false, touched: true })}>
                        Bestätigen<span className="sr-only"> (Rechnungsdatum)</span>
                      </button>
                    </div>
                  )}
                  </>
                )}
                </>
              ) : (
                <>
                  {/* Sichtprüfung E26: ein eigener Knopf statt des Dateifelds des Browsers („Choose File“) */}
                  <div className="row center">
                    <label className="btn secondary small">
                      Beleg hochladen …
                      <input type="file" className="sr-only" accept={RECEIPT_ACCEPT} onChange={(e) => { const f = e.target.files?.[0]; if (f) void uploadInvoice(f) }} />
                    </label>
                    <span className="muted">PDF oder Foto</span>
                  </div>
                  {knownFiles.length + loanFiles.length > 0 && (
                    <label className="field">
                      oder vorhandenen Beleg zuordnen
                      <select value="" onChange={(e) => { if (e.target.value) setForm({ ...form, invoiceFile: e.target.value }) }}>
                        <option value="">Bitte wählen</option>
                        {loanFiles.length > 0 && <optgroup label="Vom Darlehen">{loanFiles.map((f) => <option key={`${f.file} ${f.label}`} value={f.file}>{f.label}</option>)}</optgroup>}
                        {knownFiles.length > 0 && (
                          <optgroup label="An anderen Kostenpositionen">
                            {knownFiles.map(([f, label]) => (
                              <option key={f} value={f}>{label} - {f.replace(/^\d+_/, '')}</option>
                            ))}
                          </optgroup>
                        )}
                      </select>
                    </label>
                  )}
                </>
              )}
            </div>
            {/* Zuordnung zur Finanzierung (#1148), nur an einer gespeicherten Position und nur, wo ein Darlehen im Spiel ist */}
            {storedItem && showsFinancing(storedItem, financing.saved.find((f) => f.costItemId === storedItem.id) ?? null, financing.loans.length > 0) && (
              <div className="field-group">
                <div className="field-group-label">Finanzierung (für den Bericht „Rendite und Geldfluss“)</div>
                <div className="row center">
                  <span>{financingText(financing.saved.find((f) => f.costItemId === storedItem.id) ?? null, storedItem, financing.loans)}</span>
                  <button type="button" className="btn small secondary" onClick={() => setAssigning([{ id: storedItem.id }])}>{financing.saved.some((f) => f.costItemId === storedItem.id) ? 'Zuordnung ändern' : 'Zuordnen'}</button>
                </div>
              </div>
            )}
            {/* Durchsicht #703, S2: kein `maxLength`, das eingefügten Text still kürzte; Zähler nahe der Grenze, darüber der Satz am Feld */}
            <Field label="Notiz" hint={<>{COST_NOTE_HINT}{noteCount !== null && <> <span>{noteCount}</span></>}</>} {...formErrors.field('note')}
              error={formErrors.field('note').error ?? costNoteProblems(form.note, storedItem?.note)[0]?.short}>
              <textarea rows={3} value={form.note} onChange={(e) => { formErrors.clearField('note'); setForm({ ...form, note: e.target.value }) }} />
            </Field>
          </div>
        </Drawer>
      )}
      {assigning[0] && propertyId && (
        <FinancingDrawer key={assigning[0].id} propertyId={propertyId} itemId={assigning[0].id} carried={assigning[0].carried === true} offerReceipt={assigning[0].carried === true}
          onClose={() => setAssigning((list) => list.slice(1))} onSaved={() => { setAssigning((list) => list.slice(1)); void loadFinancing() }} />
      )}
    </>
  )
}

// Die Notiz an der Kostenposition (#703) in Liste und Übernahme: eingeklappt, Zeilenumbrüche wie eingetippt.
// Das ✎ der angesprungenen Position fokussieren, sobald ihre Zeile zu sehen ist (Integrationsdurchsicht S1). Steht im
// Baum vor dem Seitenfenster: Dessen `useLayoutEffect` merkt sich das fokussierte Element als Auslöser, Effekte laufen in
// Baumreihenfolge (wie `FocusTenancyRow` in Stammdaten.tsx).
function FocusCostRow({ jump }: { jump: { id: string } | null }) {
  useLayoutEffect(() => {
    if (jump === null) return
    const row = [...document.querySelectorAll<HTMLElement>('tr[data-item]')].find((r) => r.dataset.item === jump.id)
    row?.querySelector<HTMLElement>('[aria-label^="Kostenposition bearbeiten"]')?.focus({ preventScroll: true })
  }, [jump])
  return null
}

const idOf = (saved: unknown): string | null => (typeof saved === 'object' && saved !== null && 'id' in saved && typeof saved.id === 'string' ? saved.id : null)

function CostNote({ text }: { text: string }) {
  return (
    <details className="mt-1">
      <summary className="muted">Notiz</summary>
      <div className="whitespace-pre-wrap wrap-anywhere">{text}</div>
    </details>
  )
}

// Die Steuer der Kostenposition für die Vorschau der Kleinreparatur (#982, Gegenprüfung zu S2); ohne lesbare Angabe keine.
function smallRepairInputVat(form: Parameters<typeof inputVatOf>[0] | undefined, amount: string, shown: boolean): number | null {
  const cents = parseEuro(amount)
  if (!shown || form === undefined || cents === null) return null
  const v = inputVatOf(form, cents)
  return 'problem' in v ? null : v.inputVatCents
}
