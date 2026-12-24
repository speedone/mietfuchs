import { useEffect, useState } from 'react'
import { CrashView } from '../components/ErrorBoundary'
import PageHeader from '../components/PageHeader'
import Card from '../components/Card'
import Field, { RequiredLegend } from '../components/Field'
import FeatureField from '../components/FeatureField'
import MonthField from '../components/MonthField'
import YearField from '../components/YearField'
import Term from '../components/Term'
import GuideThread from '../components/GuideThread'
import AccessHint from '../components/AccessHint'
import { LoginForm } from '../components/LoginDialog'
import Table from '../components/Table'
import TableTools, { groupedRows, SortHeader } from '../components/TableTools'
import { SavedViewTiles } from '../components/SavedReportViews'
import { SavedViewsProvider, type SavedViews } from '../savedReportViews'
import { READY } from '../useLoad'
import type { SavedReportView } from '../../../shared/types.ts'
import ReportBar, { ReportFailures, WAIT_TEXT } from '../components/ReportBar'
import { EMPTY_REPORT_FILTER, filterGroups, type ReportFilter } from '../reportFilter'
import { selectionOf } from '../reportFilterState'
import type { ReportScope } from '../reportSources'
import { useTableView } from '../useTableView'
import type { TableSpec } from '../tableView'
import Chart from '../components/Chart'
import Drawer from '../components/Drawer'
import DraftActions from '../components/DraftActions'
import EmptyState from '../components/EmptyState'
import Switcher from '../components/Switcher'
import { OtherPropertiesView } from '../components/OtherPropertiesCard'
import { PropertySwitcher } from '../property'
import { ErrorSummary, useFormError } from '../components/ErrorSummary'
import { CalcNoticeGroup, NoticeBox, NoticeGroup, TextNotice } from '../components/Notice'
import { ReceiptPreview } from '../components/ReceiptParts'
import { KeptReceipt } from '../components/KeptReceipt'
import { TakenOff } from '../components/TakenOff'
import { ActionMenu } from '../components/ActionMenu'
import { groupNotices, noticePeople } from '../noticeGroups'
import { useConfirm, useToast } from '../components/feedback'
import { useDraft } from '../useDraft'
import ContractAgreementFields, { WhyQuestion } from '../components/ContractAgreementFields'
import { EMPTY_ITEM_FORM, type ItemForm } from '../costForm'
import MeterRestFields from '../components/MeterRestFields'
import DeviceKeyFields from '../components/DeviceKeyFields'
import VatTenancyFields from '../components/VatTenancyFields'
import PropertyVatFields from '../components/PropertyVatFields'
import InputVatField from '../components/InputVatField'
import { inputVatFormOf, type InputVatForm } from '../inputVatForm'
import { propertyVatFormOf, type PropertyVatForm } from '../vatSettingsForm'
import { vatFormOf, type VatForm } from '../vatForm'
import type { Damage, Meter, Notice, Property, RentIncreasePlan, InstallmentPlanView, Tenancy, Unit, WorkEntry } from '../types'
import Letter from '../components/Letter'
import { PaperPreview } from '../components/LetterDesignDrawer'
import { DEFAULT_LETTER_TEXTS, renderLetterText, resolveTemplate, SAMPLE_LETTER_VALUES } from '../../../shared/letter.ts'
import { epcPayload } from '../../../shared/epcQr.ts'
import type { PaymentQrData } from '../paymentQr'
import { EInvoiceView } from '../components/EInvoiceView'
import UpcomingCard, { AllUpcomingCard } from '../components/UpcomingCard'
import CockpitTabs from '../components/CockpitTabs'
import { upcomingRows } from '../upcomingView'
import { RentIncreasePlanView } from '../components/RentIncreaseDrawer'
import { PlanForm as InstallmentPlanForm, PlanList as InstallmentPlanList } from '../components/InstallmentDrawer'
import { LoanItem } from '../components/LoansCard'
import { LoanFields } from '../components/LoanDrawer'
import { FinancingFields } from '../components/FinancingDrawer'
import { InterestQuestion } from '../components/InterestDrawer'
import { LoanYearsList } from '../components/LoanYearsDrawer'
import { loanToForm, placeGroups, type LoanField, type LoanForm } from '../loanForm'
import { financingToForm, type FinancingField, type FinancingForm } from '../financingForm'
import { periodKey } from '../../../shared/period.ts'
import type { CostItem, Loan } from '../../../shared/types.ts'
import { installmentFormOf, suggestRates, targetCents, type InstallmentField, type InstallmentFormState } from '../installmentForm'
import { dutyGroups } from '../dutyView'
import type { DutyListItem } from '../../../shared/maintenance/duties.ts'
import { DutyGroupCard } from './WartungPruefungen'
import WartungErledigt from './WartungErledigt'
import YearPlan from '../components/YearPlan'
import { UnitProfileView } from '../components/UnitProfile'
import { CalendarFileCard } from '../components/CalendarCards'
import { calendarPeriod } from '../../../shared/period.ts'
import type { EInvoiceView as EInvoiceViewData } from '../types'

const CRASH = new TypeError('Cannot read properties of undefined')

// Eine erfundene E-Rechnung für die Rechnungsansicht (#189)
const E_INVOICE: EInvoiceViewData = {
  invoice: {
    syntax: 'cii', typeCode: '380', number: 'R-2025-0042', issueDate: '2025-03-14', currency: 'EUR',
    seller: 'Haustechnik Beispiel GmbH', sellerAddress: { lines: ['Werkstraße 7'], postcode: '12345', city: 'Musterstadt', country: 'DE' }, sellerVatId: 'DE123456789',
    buyer: 'Erika Mustermann', buyerAddress: { lines: ['Am Hang 3'], postcode: '54321', city: 'Beispieldorf', country: 'DE' },
    periodStart: null, periodEnd: null, deliveryDate: '2025-03-10', dueDate: '2025-03-28', paymentTerms: 'Zahlbar innerhalb von 14 Tagen ohne Abzug.',
    iban: 'DE02120300000000202051', precedingInvoice: null,
    lines: [
      { id: '1', name: 'Wartung Heizung', description: 'Jahreswartung Gasbrennwerttherme', netCents: 12000, unitCode: 'HUR', vat: { category: 'S', rateBasisPoints: 1900 }, quantity: '1.5', unitPrice: '80.00' },
      { id: '2', name: 'Dichtungssatz', description: null, netCents: 1850, unitCode: 'C62', vat: { category: 'S', rateBasisPoints: 1900 }, quantity: '1', unitPrice: '18.50' },
    ],
    charges: [],
    vatGroups: [{ vat: { category: 'S', rateBasisPoints: 1900 }, basisCents: 13850, taxCents: 2632, exemptionReason: null }],
    totals: { lineNet: 13850, allowances: null, charges: null, taxExclusive: 13850, tax: 2632, taxInclusive: 16482, prepaid: null, rounding: null, payable: 16482 },
    sellerTaxNumber: null, notes: [], specificationId: null,
    unreadable: [],
  },
  notes: ['Beispielhinweis der Prüfung.'],
  refusal: null,
}

// Der Zahlungs-QR-Code (#624) mit den Beispielwerten des Anschreibens: 40,00 € Nachzahlung.
const SAMPLE_PURPOSE = resolveTemplate(DEFAULT_LETTER_TEXTS.paymentPurpose, SAMPLE_LETTER_VALUES)
const SAMPLE_PAYMENT_QR: PaymentQrData | null = (() => {
  const payload = epcPayload({ name: SAMPLE_LETTER_VALUES.Vermieter, iban: SAMPLE_LETTER_VALUES.IBAN, amountCents: 4000, purpose: SAMPLE_PURPOSE })
  return payload === null ? null : { payload, name: SAMPLE_LETTER_VALUES.Vermieter, iban: SAMPLE_LETTER_VALUES.IBAN, amountCents: 4000, purpose: SAMPLE_PURPOSE }
})()

// Musterseite (#346 Schritt 12, Spezifikation Abschnitt 9): alle Bausteine der Oberfläche auf einer Seite, mit festen
// Werten und ohne Anfrage an den Server. Aufgerufen mit `?muster`, nicht in der Navigation. `npm run screenshots`
// fotografiert sie hell und dunkel, der Browserlauf prüft sie mit axe und der Messung abgeschnittener Felder wie jede
// Seite. Wer einen Baustein ändert, sieht ihn hier.
const UNITS = [{ value: 'eg', label: 'EG links' }, { value: 'og', label: 'OG rechts' }]
// Feste Wohnungen und Mietverhältnisse für die Fragen zu „nicht im Mietvertrag vereinbart“ (#258)
const CONTRACT_UNITS: Unit[] = [
  { id: 'eg', propertyId: 'muster', name: 'EG links', areaM2: 60, participates: true },
  { id: 'og', propertyId: 'muster', name: 'OG rechts', areaM2: 70, participates: true },
]
const contractTenancy = (id: string, unitId: string, tenantName: string): Tenancy => ({ id, unitId, tenantName, persons: 1, personHistory: [], start: '2020-01-01', end: null, prepayments: [], prepaymentOverrides: {}, baseRents: [] })
// Feste Objekte für die Karte „Weitere Objekte“ und den Umschalter mit „+“
const muster = (id: string, name: string, kind: Property['kind'], address: string): Property => ({ id, name, kind, address, landlordName: null, iban: null, paymentDeadlineDays: null })
const PROPERTIES = [muster('lw', 'Lindenweg 12', 'mfh', 'Lindenweg 12, 12345 Musterstadt'), muster('ka', 'Kastanienallee 5, WE 7', 'etw', 'Kastanienallee 5, 12345 Musterstadt')]
const CONTRACT_TENANCIES = [contractTenancy('t1', 'eg', 'Anna Becker'), contractTenancy('t2', 'og', 'Jonas Hartmann')]
const CONTRACT_PERIOD = { from: '2025-01-01', to: '2025-12-31' }
// Mieterwechsel in OG rechts: „Steht nicht im Mietvertrag von:“ mit je einem Häkchen
const CHANGE_TENANCIES = [contractTenancy('t1', 'eg', 'Anna Becker'), { ...contractTenancy('t2', 'og', 'Jonas Hartmann'), end: '2025-06-30' }, { ...contractTenancy('t3', 'og', 'Lea Schneider'), start: '2025-07-01' }]

// Bezugszähler und Rest (#98): Hauptzähler, ein WG-Zähler und ein Gartenzähler für einen Teil des Hauses, zwei Wohnungszähler.
const restMeter = (id: string, name: string, unitId: string | null, scope?: 'common'): Meter => ({ id, propertyId: 'muster', name, unitId, type: 'kaltwasser', unit: 'm³', ...(scope ? { scope } : {}) })
const REST_METERS: Meter[] = [restMeter('haupt', 'Hauptwasser', null), restMeter('wg', 'WG-Zähler', null, 'common'), restMeter('garten', 'Garten', null, 'common'), restMeter('w-eg', 'Wasser EG', 'eg'), restMeter('w-og', 'Wasser OG', 'og')]

// Zwei Mieter mit Rückstand im Mietkonto, für den Kasten gleicher Hinweise.
const ARREARS_PEOPLE = noticePeople([
  { tenancyId: 'r1', tenantName: 'Anna Becker', unitName: 'EG links' },
  { tenancyId: 'r2', tenantName: 'Jonas Hartmann', unitName: 'OG rechts' },
])
const ARREARS_SAMPLE: Notice[] = [['r1', 'Anna Becker (EG links)', '374,80 €'], ['r2', 'Jonas Hartmann (OG rechts)', '120,00 €']].map(([id = '', who = '', open = '']) => ({
  code: 'prepayment.arrears', level: 'warning', title: 'Rückstand im Mietkonto', subject: { kind: 'rentLedger', id },
  text: `Im Mietkonto 2025 von ${who} sind ${open} offen. Fehlt nur eine Buchung, tragen Sie die Zahlung im Mietkonto nach.`,
}))

const dutySample = (over: Partial<DutyListItem>): DutyListItem => ({
  id: 'lift:elevator.main', equipmentId: 'lift', dutyKey: 'elevator.main', title: 'Hauptprüfung des Aufzugs', rank: 'due', lawParam: 'betrsichv.elevator-main',
  applies: 'yes', intervalMonths: 24, calendarYears: false, lastDoneOn: '2024-11-15', nextDue: '2026-11-30', latestDue: null, responsible: 'landlord',
  costCategory: null, note: null, lastDoneMissing: false, equipmentLabel: 'Aufzug', kindLabel: 'Aufzug', unitId: null, unitName: null, meterId: null,
  norm: 'BetrSichV Anhang 2 Abschnitt 2 Nr. 4.1', setting: null, ...over,
})
const DUTY_SAMPLE: DutyListItem[] = [
  dutySample({}),
  dutySample({ id: 'sm:smokeAlarm.inspection', equipmentId: 'sm', dutyKey: 'smokeAlarm.inspection', title: 'Inspektion und Wartung der Rauchwarnmelder', rank: 'recommended', norm: 'DIN 14676-1', lastDoneOn: '2025-12-01', nextDue: '2026-12-01', latestDue: '2027-03-01', equipmentLabel: 'Rauchwarnmelder', unitName: 'EG links' }),
  dutySample({ id: 'h:heating.check', equipmentId: 'h', dutyKey: 'heating.check', title: 'Heizungsprüfung', responsible: 'community', nextDue: '2027-05-01', equipmentLabel: 'Heizung', norm: '§ 60a GModG' }),
]
// Schäden und eine Arbeit für den Reiter „Erledigt & Schäden“ (#801, PR 7; Entwurf 2026-12-05 9.5)
const DAMAGE_SAMPLE: Damage[] = [
  { id: 's1', propertyId: 'p1', unitId: 'u1', equipmentId: null, tenancyId: null, noticedOn: '2026-11-02', reportedBy: 'Mieterin EG', contractor: null, title: 'Balkontür beschädigt', description: null, cause: 'tenant', insurance: 'claimed', status: 'commissioned', doneOn: null, kind: null },
  { id: 's2', propertyId: 'p1', unitId: null, equipmentId: null, tenancyId: null, noticedOn: '2026-08-14', reportedBy: null, contractor: null, title: 'Sturmschaden am Dach', description: null, cause: 'chance', insurance: 'paid', status: 'done', doneOn: '2026-09-01', kind: null },
  { id: 's3', propertyId: 'p1', unitId: 'u1', equipmentId: null, tenancyId: null, noticedOn: '2026-11-20', reportedBy: 'Mieterin EG', contractor: null, title: 'Abfluss im Bad verstopft', description: null, cause: 'unknown', insurance: null, status: 'open', doneOn: null, kind: 'request' },
]
const WORK_SAMPLE: WorkEntry[] = [
  { id: 'w1', propertyId: 'p1', unitId: 'u1', equipmentId: null, dutyKey: null, kind: 'repair', doneOn: '2026-11-20', contractor: 'Glaserei Klar', byCommunity: false, description: 'Glas der Balkontür getauscht', note: null, damageId: 's1', costItemIds: ['c1'], dutyEquipmentIds: [] },
]


export default function Muster() {
  const [crashOpen, setCrashOpen] = useState(false)
  const toast = useToast()
  const confirm = useConfirm()
  const errors = useFormError<'betrag'>()
  const [open, setOpen] = useState(false)
  const [drawerForm, setDrawerForm] = useState({ name: '' })
  const [features, setFeatures] = useState({ features: ['Balkon', 'Einbauküche'], text: '' })
  const [month, setMonth] = useState('2025-03')
  const [year, setYear] = useState('2031')
  const [unit, setUnit] = useState('eg')
  const [propertyId, setPropertyId] = useState('lw')
  const draft = useDraft('og')
  const [why, setWhy] = useState<ItemForm>({ ...EMPTY_ITEM_FORM, category: 'Aufzug', participants: ['og'], pendingWhy: ['eg'], notAgreed: ['t2'] })
  const [change, setChange] = useState<ItemForm>({ ...EMPTY_ITEM_FORM, category: 'Aufzug', notAgreed: ['t3'] })
  const [changeChosen, setChangeChosen] = useState(true)
  const [other, setOther] = useState<ItemForm>({ ...EMPTY_ITEM_FORM, category: 'Sonstige Betriebskosten', named: ['t1'] })
  // #801: Schlüssel nach Geräten, eine gespeicherte Art ohne Geräte und „Bei einzelnen“ vereinbart.
  const [devices, setDevices] = useState<ItemForm>({ ...EMPTY_ITEM_FORM, category: 'Sonstige Betriebskosten', key: 'devices', deviceKind: 'windows', keyAgreed: ['t1'] })
  // Umsatzsteuer am Mietverhältnis (#316): Option mit Ende und Grund, wie an einem Laden
  const [vat, setVat] = useState<VatForm>(() => ({ ...vatFormOf({ vat: [{ from: '2026-01', treatment: 'opted', onTop: 'yes', amountsBasis: 'net', optedAreaM2: null, endReason: null, consentOn: null }] }, 2026), until: '07.2027', endReason: 'withdrawn' as const }))
  // Umsatzsteuer am Objekt (#316): eigene Angaben mit Status und Steuernummer
  const [propertyVat, setPropertyVat] = useState<PropertyVatForm>(() => propertyVatFormOf({ ownVatEntity: true, vatStatus: [{ from: '2026-01-01', status: 'regular' }], taxNumber: '21/815/08150' }))
  // Enthaltene Umsatzsteuer an der Kostenposition (#316): Stadtwerke aus Teilbeträgen
  const [inputVat, setInputVat] = useState<InputVatForm>(() => inputVatFormOf({ inputVatCents: 9200, inputVatByRate: [{ rate: 7, included: false, netCents: 50000, vatCents: 3500 }, { rate: 19, included: false, netCents: 30000, vatCents: 5700 }], invoiceDate: '2026-03-01' }))
  // Ratenvereinbarung (#988): Formular einer bestehenden Vereinbarung über einen Mietrückstand, ohne Server.
  const installmentErrors = useFormError<InstallmentField>()
  const loanErrors = useFormError<LoanField>()
  const [financing, setFinancing] = useState<FinancingForm>(financingToForm(null))
  const financingErrors = useFormError<FinancingField>()
  const [chosenInterest, setChosenInterest] = useState<{ ids: string[]; receipt: boolean }>({ ids: ['zinsen'], receipt: false })
  const [loan, setLoan] = useState<LoanForm>(() => loanToForm(SAMPLE_LOAN))
  const [installment, setInstallment] = useState<InstallmentFormState>(() => installmentFormOf(SAMPLE_INSTALLMENT))
  const [restOff, setRestOff] = useState<ItemForm>({ ...EMPTY_ITEM_FORM, category: 'Wasser/Abwasser', key: 'meter', meterType: 'kaltwasser' })
  const [restOn, setRestOn] = useState<ItemForm>({
    ...EMPTY_ITEM_FORM, category: 'Wasser/Abwasser', key: 'meter', meterType: 'kaltwasser',
    meterRest: { referenceMeterId: 'wg', behindMeterIds: ['w-og'], key: 'area', unitIds: null, subMeters: [{ meterId: 'garten', target: { key: 'direct', unitIds: ['eg'] } }] },
  })
  // Die Sammelmeldung mit einer Meldung am Feld, ohne den Fokus beim Laden zu nehmen
  useEffect(() => {
    errors.report([{ field: 'betrag', short: 'Betrag fehlt', text: 'Betrag: Bitte tragen Sie den Betrag laut Rechnung ein.' }], { focus: false })
  }, [])

  return (
    <>
      <PageHeader
        context="none"
        title="Musterseite"
        subtitle="Alle Bausteine der Oberfläche mit festen Werten. Nur zum Prüfen, nicht in der Navigation."
        actions={<button className="btn secondary" onClick={() => toast('Eine Mitteilung.')}>Mitteilung zeigen</button>}
      />

      <Card title="Knöpfe">
        <div className="row">
          <button className="btn">Primär</button>
          <button className="btn secondary">Sekundär</button>
          <button className="btn ghost">Ruhig</button>
          <button className="btn small">Klein</button>
          <button className="btn" disabled>Gesperrt</button>
          <button className="btn ghost danger-ghost ml-auto" onClick={() => void confirm({ title: 'Muster löschen?', message: 'Eine Rückfrage mit Gefahr; der Startfokus steht auf „Abbrechen“.', confirmLabel: 'Löschen', danger: true })}>
            Muster löschen …
          </button>
        </div>
        {/* Seltene Aktionen einer Zeile im Menü „Mehr“ (#765, Punkt 6); gelöscht wird im Fenster „Bearbeiten“ (#991) */}
        <div className="row">
          <ActionMenu context="Muster" onSelect={(id) => toast(`Gewählt: ${id}`)} items={[
            { id: 'eins', label: 'Mieterwechsel', reason: null },
            { id: 'zwei', label: 'Mieterhöhung', reason: 'Nach dem Auszug ist keine Mieterhöhung mehr möglich.' },
            { id: 'drei', label: 'Akte öffnen', reason: null },
          ]} />
        </div>
      </Card>

      <Card title="Felder in Stufen">
        <RequiredLegend />
        <div className="field-grid">
          <Field label="Betrag €" required width="s" {...errors.field('betrag')}>
            <input inputMode="decimal" defaultValue="" />
          </Field>
          <Field label="Kurzer Text" width="m"><input defaultValue="Hausmeister" /></Field>
          <Field label="Bezeichnung" width="l" hint="Ein Hinweis unter dem Feld."><input defaultValue="Lindenweg 12" /></Field>
          <Field label={<><Term id="allocationKey">Umlageschlüssel</Term> der Wohnung</>} width="m">
            <select value={unit} onChange={(e) => setUnit(e.target.value)}>
              {UNITS.map((u) => <option key={u.value} value={u.value}>{u.label}</option>)}
            </select>
          </Field>
          <MonthField label="Ab Monat" value={month} onChange={setMonth} today="2026-10-21" width="s" />
          <YearField label="Geeicht bis Ende (Jahr)" value={year} onChange={setYear} today="2026-10-21" />
          <FeatureField value={features} used={[{ name: 'Balkon', units: 4 }, { name: 'Kaminofen', units: 1 }]} onChange={setFeatures} />
          <Field label="Notiz" width="full"><textarea defaultValue="Ein Textfeld über die ganze Breite." /></Field>
        </div>
        <ErrorSummary errors={errors} />
      </Card>

      {/* Reiter „Anstehend“ der Seite „Ausstattung & Wartung“ (#801, PR 4): Pflicht, Empfehlung, Gemeinschaft */}
      {dutyGroups(DUTY_SAMPLE, '2026-10-21').map((g) => <DutyGroupCard key={g.key} group={g} onSet={() => toast('Einstellen geöffnet.')}
        onWork={() => toast('Arbeit anlegen geöffnet.')} onDocument={() => toast('Dokument anlegen geöffnet.')} />)}
      {/* Jahresplan im Reiter „Anstehend“ (#801, Entwurf 2026-12-05 9.3): dieselben Zeilen, Monate als Spalten */}
      <Card title="Jahresplan">
        <YearPlan groups={dutyGroups(DUTY_SAMPLE, '2026-10-21')} works={[]} today="2026-10-21"
          onDone={() => toast('Erledigt eintragen geöffnet.')} onOpenWork={() => toast('Arbeit geöffnet.')} />
      </Card>
      {/* Steckbrief je Wohnung im Reiter „Geräte“ (#801, Entwurf 2026-12-05 9.4) */}
      <Card title="Steckbrief: EG links">
        <UnitProfileView unitName="EG links" onDocuments={() => toast('Ordner der Wohnung geöffnet.')} profile={{
          equipment: ['Rauchwarnmelder (3)', 'Gastherme'],
          next: [{ label: 'Eichfrist: Wasserzähler Bad', due: '2026-12-31', note: null }, { label: 'Inspektion und Wartung der Rauchwarnmelder: Rauchwarnmelder', due: '2027-03-01', note: null },
            { label: 'Wartung: Gastherme', due: '2027-04-15', note: 'Durch den Mieter' }],
          recent: [{ label: 'Schaden: Wasserfleck an der Decke', date: '2026-10-02', cents: null }, { label: 'Reparatur: Silikonfuge erneuert', date: '2026-09-14', cents: 18000 }],
          documentsNodeId: 'unit:u1',
          documentsPath: ['property:p1', 'unit:u1'],
        }} />
      </Card>
      {/* Kalenderdatei (#801, PR 8): ab Werk alle Objekte, ohne Namen */}
      <CalendarFileCard propertyId="p1" propertyName="Lindenstraße 5" multipleProperties />
      {/* Reiter „Erledigt & Schäden“ (#801, Entwurf 2026-12-05 9.5): Arbeiten und Schäden nach Datum, Kosten aus den verknüpften Arbeiten */}
      <WartungErledigt damages={DAMAGE_SAMPLE} units={[{ id: 'u1', name: 'EG links' }]} equipment={[{ id: 'sm', label: 'Rauchwarnmelder' }]}
        works={WORK_SAMPLE} costItems={[{ id: 'c1', amountCents: 42000, vendor: 'Glaserei Klar' }]}
        onNewWork={() => toast('Arbeit anlegen geöffnet.')} onNewDamage={() => toast('Schaden anlegen geöffnet.')}
        onEditWork={() => toast('Arbeit geöffnet.')} onWorkDocument={() => toast('Dokument anlegen geöffnet.')}
        onEditDamage={() => toast('Schaden geöffnet.')} onDamageWork={() => toast('Arbeit anlegen geöffnet.')} onDamageReminder={() => toast('Termin anlegen geöffnet.')} onDamageDone={() => toast('Meldung erledigt.')}
        onDamageDocument={() => toast('Dokument anlegen geöffnet.')} onCosts={() => toast('Kosten je Wohnung geöffnet.')} />

      <Card title="Seitenfenster" aside={<button className="btn secondary" onClick={() => { setDrawerForm({ name: '' }); setOpen(true) }}>+ Muster anlegen</button>}>
        <p className="muted">„+ … anlegen“ öffnet ein Seitenfenster; Esc mit Eingabe fragt nach.</p>
        {open && (
          <Drawer open title="Muster anlegen" onClose={() => setOpen(false)} value={drawerForm}
            actions={<button className="btn" onClick={() => { setOpen(false); toast('Angelegt.') }}>Anlegen</button>}>
            <Field label="Name" required width="l"><input value={drawerForm.name} onChange={(e) => setDrawerForm({ name: e.target.value })} /></Field>
          </Drawer>
        )}
      </Card>

      <Card title="Entwurf am Feld">
        <div className="row">
          <Field label="Wohnung" width="m">
            <select value={draft.value} onChange={(e) => draft.set(e.target.value)}>
              {UNITS.map((u) => <option key={u.value} value={u.value}>{u.label}</option>)}
            </select>
          </Field>
          <DraftActions draft={draft} what="Wohnung" onSave={async () => { toast('Gespeichert.') }} />
        </div>
      </Card>

      <Card title="Nicht im Mietvertrag vereinbart">
        <div className="checks">
          {why.pendingWhy.includes('eg') && (
            <WhyQuestion form={why} unit={CONTRACT_UNITS[0]} units={CONTRACT_UNITS} tenancies={CONTRACT_TENANCIES} period={CONTRACT_PERIOD} onChange={setWhy} />
          )}
          {changeChosen && (
            <WhyQuestion form={change} unit={CONTRACT_UNITS[1]} units={CONTRACT_UNITS} tenancies={CHANGE_TENANCIES} period={CONTRACT_PERIOD} onChange={setChange}
              chosen={changeChosen} onChoose={setChangeChosen} />
          )}
        </div>
        <ContractAgreementFields form={why} units={CONTRACT_UNITS} tenancies={CONTRACT_TENANCIES} period={CONTRACT_PERIOD} onChange={setWhy} />
        <ContractAgreementFields form={other} units={CONTRACT_UNITS} tenancies={CONTRACT_TENANCIES} period={CONTRACT_PERIOD} onChange={setOther} />
      </Card>

      <Card title="Verteilung nach Anzahl der Geräte">
        <DeviceKeyFields form={devices} units={CONTRACT_UNITS} tenancies={CONTRACT_TENANCIES} period={CONTRACT_PERIOD} kinds={['smokeAlarm']} onChange={setDevices} />
      </Card>

      <Card title="Umsatzsteuer am Mietverhältnis">
        <VatTenancyFields form={vat} onChange={setVat} unitKind="gewerbe" issuedAfter={{ count: 3, vatCents: 11400 }} start="2026-01-01" today="2026-12-06" field={(f) => ({ id: `muster-${f}`, onFix: () => {} })} />
      </Card>

      <Card title="Umsatzsteuer am Objekt">
        <PropertyVatFields form={propertyVat} onChange={setPropertyVat} saved={{ ownVatEntity: true }} landlord={null} field={(f) => ({ id: `muster-${f}` })} />
      </Card>

      <Card title="Umsatzsteuer an der Kostenposition">
        <InputVatField form={inputVat} onChange={setInputVat} category="Wasser/Abwasser" costKey="meter" serviceTo={null} periodTo="2026-12-31" />
      </Card>

      <Card title="Verbrauch ohne eigenen Zähler">
        <div className="row">
          <MeterRestFields form={restOff} meters={REST_METERS} units={CONTRACT_UNITS} onChange={setRestOff} />
          <MeterRestFields form={restOn} meters={REST_METERS} units={CONTRACT_UNITS} onChange={setRestOn} />
        </div>
      </Card>

      {/* Die Leiste des Fadens einer Anleitung (#488, PR 2); in der App unten angeheftet, hier im Fluss. */}
      <Card title="Faden einer Anleitung">
        <GuideThread guide="garage" step={3} sticky={false} onNext={async () => { toast('Nächster Schritt.'); return true }} onBack={() => toast('Zurück zur Anleitung.')} onClose={() => toast('Leiste geschlossen.')} />
      </Card>

      {/* „Demnächst fällig“ im Cockpit (#190): jede Art einmal, abgelaufen, offen und zur Information. */}
      <UpcomingCard
        list={{ today: '2026-11-20', until: '2027-02-18', items: [
          { kind: 'deposit', id: 'deposit:t1', date: '2026-08-31', tenancyId: 't1', tenantName: 'Erika Mustermann', balanceCents: 160000 },
          { kind: 'calibration', id: 'calibration:m1', date: '2025-12-31', meterId: 'm1', meterName: 'Warmwasser OG' },
          { kind: 'settlement', id: 'settlement:2025-01', date: '2026-12-31', period: calendarPeriod(2025), label: '2025', closed: true },
          { kind: 'objection', id: 'objection:2024-01', date: '2027-01-31', period: calendarPeriod(2024), label: '2024', sentAt: '2026-01-20' },
        ] }}
        onAction={(a) => toast(`Sprung: ${a.label}`)}
      />

      {/* Cockpit über alle Objekte (#700): der Umschalter und „Demnächst fällig“ mit dem Objekt je Zeile */}
      <CockpitTabs view="all" own="Lindenweg 12 · 2025" onChange={(v) => toast(`Ansicht: ${v === 'all' ? 'Alle Objekte' : 'gewähltes Objekt'}`)}><p className="muted">Inhalt der Ansicht</p></CockpitTabs>
      <AllUpcomingCard
        upcoming={{ today: '2026-11-20', until: '2027-02-18', rows: [
          ...upcomingRows({ today: '2026-11-20', until: '2027-02-18', items: [{ kind: 'calibration', id: 'calibration:m1', date: '2025-12-31', meterId: 'm1', meterName: 'Warmwasser OG' }] })
            .map((r) => ({ ...r, key: `haus:${r.id}`, propertyId: 'haus', propertyName: 'Lindenweg 12' })),
          ...upcomingRows({ today: '2026-11-20', until: '2027-02-18', items: [{ kind: 'settlement', id: 'settlement:2025-01', date: '2026-12-31', period: calendarPeriod(2025), label: '2025', closed: false }] })
            .map((r) => ({ ...r, key: `hof:${r.id}`, propertyId: 'hof', propertyName: 'Birkenhof 3' })),
        ] }}
        currentId="haus"
        onAction={(r) => toast(`Sprung: ${r.action.label} (${r.propertyName})`)}
      />

      {/* Die Anmeldung (#528): das Formular der Anmeldeseite und des Dialogs, der Hinweis im Übergang aus der Seitenleiste */}
      <Card title="Anmeldung">
        <LoginForm info={null} onSignedIn={() => toast('Angemeldet.')} />
        <AccessHint onOpen={() => toast('Zur Karte „Anmeldung“.')} />
      </Card>

      {/* Der Beleg oben im Kostenformular (#490 PR 3): Vorschaubild und „Beleg in neuem Tab öffnen“ als ein Link */}
      <Card title="Beleg im Kostenformular">
        <ReceiptPreview upload={{ file: 'muster-beleg.pdf', originalName: 'Müllabfuhr_2025.pdf', mimeType: 'application/pdf' }} render={() => Promise.reject(new Error('ohne Server'))} />
      </Card>

      <Card title="Fehler beim Anzeigen">
        <CrashView error={CRASH} title="" inWindow onRetry={() => toast('Neuer Versuch.')} reloadPage={() => toast('Neu geladen.')} />
        <button type="button" className="btn secondary small" onClick={() => setCrashOpen(true)}>Fehler im Fenster zeigen</button>
        {/* Wie `WindowErrorBoundary`, ohne wirklich zu werfen: Der Browserlauf zählt Fehler der Konsole */}
        {crashOpen && (
          <Drawer open title="Dieses Fenster lässt sich gerade nicht anzeigen" value={CRASH} onClose={() => setCrashOpen(false)} cancelLabel="Schließen">
            <CrashView error={CRASH} title="" inWindow />
          </Drawer>
        )}
      </Card>

      <Card title="Hinweise">
        <NoticeBox level="error" title="Fehler" action="Eine Position wird nicht verteilt, weil Angaben fehlen." fix={{ label: 'Hier beheben →', onClick: () => toast('Sprung zur Stelle.') }} />
        <NoticeBox level="warning" title="Warnung" action="Geld landet anders als vermutlich gewollt." more="Begründung aus einer Fundstelle (BGH VIII ZR 156/11)." />
        <NoticeBox level="hint" title="Hinweis" action="Bitte prüfen, ohne sicheren Fehler." />
        <KeptReceipt failure={{ error: 'OpenAI lehnt den Schlüssel ab. Bitte den Schlüssel in den Einstellungen prüfen.', file: 'beleg.pdf', reason: 'key', kept: true }}
          onManual={() => toast('Kostenformular mit dem Beleg.')} onRetry={() => toast('Neuer Versuch.')} onOpenSettings={() => toast('KI-Einstellungen.')} />
        <TakenOff fileName="beleg.pdf" onShow={() => toast('Sprung in den Eingang.')} />
        <TextNotice level="info" text="Eine Auskunft als fertiger Text. Sie wird in Sätze zerlegt." />
        {/* „Zu prüfen“ auf der Seite Abrechnung: stille Hinweise (ohne Betrag, Kürzung, Aufforderung) in einer Zeile. */}
        <NoticeGroup level="hint" summary="2 Hinweise (Erster, Zweiter)">
          <NoticeBox level="hint" title="Erster" action="Ein Hinweis in der Gruppe." />
          <NoticeBox level="hint" title="Zweiter" action="Noch einer." />
        </NoticeGroup>
        {/* Gleicher Hinweis bei mehreren Mietern: ein Kasten, je Mieter Name, eigene Sätze und „Hier beheben →“ (noticeGroups.ts). */}
        {groupNotices(ARREARS_SAMPLE, ARREARS_PEOPLE).map((it, i) => it.kind === 'group' && (
          <CalcNoticeGroup key={i} item={it} fixOf={() => ({ label: 'Hier beheben → Mietkonto', onClick: () => toast('Sprung zum Mietkonto.') })} />
        ))}
        <div className="ok">✓ Ein Erfolg.</div>
      </Card>

      <Card title="Tabelle">
        <Table className="stacked">
          <thead><tr><th>Wohnung</th><th>Mieter</th><th className="num">Betrag</th></tr></thead>
          <tbody>
            <tr><td data-label="Wohnung">EG links</td><td data-label="Mieter">Anna Becker</td><td className="num" data-label="Betrag">930,00 €</td></tr>
            <tr><td data-label="Wohnung">OG rechts</td><td data-label="Mieter">Jonas Hartmann</td><td className="num" data-label="Betrag">740,00 €</td></tr>
          </tbody>
        </Table>
      </Card>

      {/* #1051: Tabelle mit Sortierung über die Köpfe, ab zehn Zeilen Suche und Chips */}
      <SortableSample />
      <ReportBarSample />
      <SavedViewsSample />

      {/* Grafik-Baustein (E29): Balken gruppiert und gestapelt, Linie; darunter immer die Tabelle derselben Zahlen */}
      <Card title="Grafik">
        <Chart kind="stacked" title="Kosten je Wohnung 2026" categoryHeader="Wohnung" categories={['Ganzes Haus', 'EG links', 'OG rechts']}
          series={[{ key: 'bk', label: 'Betriebskosten', values: [412000, 18000, 9500] }, { key: 'rep', label: 'Erhaltung und Reparatur', values: [125000, 64000, 0] }]} />
        <Chart kind="grouped" title="Kosten je Jahr" categoryHeader="Wohnung" categories={['EG links', 'OG rechts']}
          series={[{ key: '2025', label: '2025', values: [52000, 31000] }, { key: '2026', label: '2026', values: [82000, 9500] }]} />
        <Chart kind="line" title="Verlauf der Gesamtkosten" categoryHeader="Jahr" categories={['2023', '2024', '2025', '2026']}
          series={[{ key: 'summe', label: 'Summe', values: [498000, 521000, 560500, 628500] }]} />
      </Card>

      {/* Bei einem Objekt mit Erklärung, ab zwei mit der Liste der übrigen */}
      <OtherPropertiesView current="Lindenweg 12" others={[]} onCreate={() => toast('Neues Objekt.')} onSwitch={() => {}} />
      <OtherPropertiesView current="Lindenweg 12" others={PROPERTIES.slice(1)} onCreate={() => toast('Neues Objekt.')} onSwitch={(p) => toast(`Gewechselt zu „${p.name}“.`)} />

      {/* Das Anschreiben einer Abrechnung (#415) mit den Vorgaben und Beispielwerten, dazu der Ergebniskasten */}
      <Card title="Anschreiben und Ergebnis">
        <Letter
          paragraphs={(['subject', 'salutation', 'intro', 'backPayment', 'adjustCustom', 'receipts', 'closing', 'greeting', 'signature'] as const)
            .map((block) => ({ block, text: renderLetterText(resolveTemplate(DEFAULT_LETTER_TEXTS[block], SAMPLE_LETTER_VALUES), { date: '2026-03-15', attachments: 0 }) }))}
          sender="Max Vermieter"
          returnLine="Max Vermieter · Lindenweg 12, 12345 Musterstadt"
          recipient={['Erika Mustermann', 'Lindenweg 12', '12345 Musterstadt']}
          info={[{ label: 'Ansprechpartner', value: 'Max Vermieter' }, { label: 'Telefon', value: '0123 456789' }, { label: null, value: 'Musterstadt, 15.03.2026' }]}
          foldMarks={false}
          paymentQr={SAMPLE_PAYMENT_QR}
        />
        <dl className="statement-facts">
          <dt>Mieter</dt><dd>Erika Mustermann</dd>
          <dt>Mietobjekt</dt><dd>Lindenweg 12, 12345 Musterstadt</dd>
          <dt>Wohnung</dt><dd>EG links</dd>
          <dt>Abrechnungszeitraum</dt><dd>01.01.2025 – 31.12.2025 (365 Tage)</dd>
        </dl>
        <dl className="result-box">
          <dt>Ihre Kosten</dt><dd>1.240,00 €</dd>
          <dt>Ihre Vorauszahlungen</dt><dd>1.200,00 €</dd>
          <dt className="result-strong">Nachzahlung</dt><dd className="result-strong">40,00 €</dd>
        </dl>
      </Card>

      {/* Logo und Briefpapier (#415, Teil 2b): die Vorschau aus dem Seitenfenster, ohne Datei */}
      <Card title="Vorschau des Briefpapiers">
        <PaperPreview paper={null} logo={null} margins={{ top: 40, right: 20, bottom: 30, left: 25 }} />
      </Card>

      {/* Rechnungsansicht einer E-Rechnung als XML-Datei (#189) */}
      <EInvoiceView view={E_INVOICE} />

      {/* Mieterhöhung (#191): die Rechnung aus dem Seitenfenster, mit festen Werten */}
      <Card title="Rechnung einer Mieterhöhung">
        <RentIncreasePlanView plan={SAMPLE_RENT_INCREASE} />
      </Card>

      <Card title="Ratenvereinbarung">
        <InstallmentPlanList plans={[SAMPLE_INSTALLMENT]} canCreate onNew={() => undefined} onEdit={() => undefined} onPrint={() => undefined} />
        <InstallmentPlanForm form={installment} setForm={setInstallment} options={{ settlements: [], months: [], claims: [] }} plan={SAMPLE_INSTALLMENT} errors={installmentErrors}
          onSuggest={() => {
            const r = suggestRates(installment, targetCents(installment, { settlements: [], months: [], claims: [] }, SAMPLE_INSTALLMENT))
            if ('problems' in r) installmentErrors.report(r.problems)
            else setInstallment({ ...installment, rates: r.body })
          }} />
      </Card>

      {/* Darlehen (#1148): Karte, Jahreswerte und Aufteilung ohne Server */}
      <Card title="Darlehen">
        <LoanItem loan={SAMPLE_LOAN} others={['Haus B']} propertyId="a" today="2026-12-05" onEdit={() => undefined} onYears={() => undefined} />
        <LoanYearsList loan={SAMPLE_LOAN} propertyId="a" propertyName="Haus A" today="2026-12-05" onTerms={() => undefined} onYear={() => undefined} onRepayment={() => undefined} onFile={() => undefined} onFileYear={() => undefined} onRemoveFile={() => undefined} />
        <FinancingFields form={financing} setForm={setFinancing} item={SAMPLE_INTEREST} loans={[SAMPLE_LOAN]} errors={financingErrors} />
        <InterestQuestion loanLabel={SAMPLE_LOAN.label} year={2025} candidates={[SAMPLE_INTEREST]} hasStatement chosen={chosenInterest} setChosen={setChosenInterest} />
        <LoanFields form={loan} setForm={setLoan} errors={loanErrors} openTerms storedIban={null} propertyId="a" propertyName="Haus A"
          places={placeGroups([{ id: 'a', name: 'Haus A' }, { id: 'b', name: 'Haus B' }], [{ id: 'b1', name: 'EG', propertyId: 'b' }], [])} />
      </Card>

      <Card title="Umschalter und Leerzustand">
        <Switcher label="Wohnung" className="switcher-field width-s" value={unit} options={UNITS} onChange={setUnit} />
        {/* Der Umschalter des Objekts mit „+“, so breit wie in der Seitenleiste */}
        <div className="width-m">
          <PropertySwitcher properties={PROPERTIES} value={propertyId} onChange={setPropertyId} onCreate={() => toast('Neues Objekt.')} />
        </div>
        <EmptyState action={{ label: 'Wohnung anlegen', onClick: () => toast('Anlegen.') }}>Noch keine Wohnung erfasst.</EmptyState>
      </Card>
    </>
  )
}

// Zinsen als Kostenposition, noch ohne Beleg (#1148, Schritt 4)
const SAMPLE_INTEREST: CostItem = { id: 'zinsen', propertyId: 'a', period: periodKey('2025-01'), category: 'Nicht umlagefähig', description: 'Darlehenszinsen Kauf', key: 'area', amountCents: 480_000 }

// Mietrückstand in drei Raten, die erste bezahlt, die zweite überfällig, mit Verfallklausel (#988).
const SAMPLE_LOAN: Loan = {
  id: 'darlehen', label: 'Kauf 2019', lender: 'Beispielbank', iban: null, amountCents: 30_000_000, paidOutOn: '2019-04-01', firstPaymentOn: '2019-05-31', endsOn: null, note: null,
  splits: [
    { validFrom: null, parts: [{ propertyId: 'a', unitId: null, amountCents: 16_000_000 }, { propertyId: 'b', unitId: 'b1', amountCents: 12_000_000 }] },
    { validFrom: '2025-07-01', parts: [{ propertyId: 'a', unitId: null, amountCents: 16_000_000 }] },
  ],
  terms: [{ validFrom: null, rateMilli: 1900, paymentCents: 117_500, repaymentKind: 'annuity', fixedUntil: '2030-06-30' }],
  years: [{ year: 2025, interestCents: 480_000, principalCents: 900_000, balanceCents: 23_500_000 }, { year: 2024, interestCents: 500_000, principalCents: null, balanceCents: 24_600_000 }],
  repayments: [{ id: 'r1', kind: 'extra', date: '2025-06-02', amountCents: 200_000, newLoanId: null }], files: [],
}
const SAMPLE_INSTALLMENT: InstallmentPlanView = {
  id: 'ip', tenancyId: 't1', subject: 'arrears', months: [{ month: '2026-03', cents: 60000 }, { month: '2026-04', cents: 60000 }],
  agreedOn: '2026-05-04', createdOn: '2026-05-04', totalCents: 120000, acceleration: true, note: 'Telefonisch besprochen, Ausdruck unterschrieben zurück am 12.05.',
  rates: [
    { dueOn: '2026-06-01', cents: 40000, paidCents: 40000, state: 'paid' },
    { dueOn: '2026-07-01', cents: 40000, paidCents: 10000, state: 'overdue' },
    { dueOn: '2026-08-01', cents: 40000, paidCents: 0, state: 'open' },
  ],
  tenantName: 'Erika Mustermann', unitName: 'EG links', label: 'Mietrückstand März und April 2026',
  paidCents: 50000, openCents: 70000, overdueCents: 30000, lapsedOn: '2026-07-01',
}

const SAMPLE_RENT_INCREASE: RentIncreasePlan = {
  kind: 'comparison', state: 'possible', needs: [], currentCents: 50000, currentSince: '2020-01-01', receivedOn: '2026-11-20', today: '2026-11-20', capBaseDay: '2024-02-01',
  earliestReceivedOn: '2021-01-02', effectiveFrom: '2027-02', earliestEffectiveFrom: '2021-04',
  consent: { consentEnd: '2027-01-31', consentEndOnWorkday: '2027-02-01', suitFrom: '2027-02-02', suitEnd: '2027-04-30' },
  cap: null, comparison: null, index: null, maxCents: 55657, newCents: 55657, staggered: null, legalValues: [], refusals: [],
  steps: [{ label: 'Bisherige Miete', value: '500,00 € (ab Januar 2020)' }, { label: 'Vergleichsmiete × Fläche', value: '9,05 € je m² × 61,5 m² = 556,57 €' }],
  warnings: ['Die eingegebene Fläche von 61,5 m² weicht von der Wohnfläche der Wohnung (60 m²) ab.'],
  reasons: ['Geht das Verlangen am 20.11.2026 zu, kann der Mieter bis zum 31.01.2027 zustimmen und schuldet die erhöhte Miete ab Februar 2027.'],
}

// Muster der sortierbaren Tabelle (#1051) mit festen Werten; ab zehn Zeilen stehen Suche und Chips darüber.
type SampleRow = { id: string; name: string; area: number; rent: number | null }
const SAMPLE_ROWS: SampleRow[] = Array.from({ length: 12 }, (_, i) => ({ id: `w${i + 1}`, name: `Wohnung ${i + 1}`, area: 38 + i * 6, rent: i % 5 === 4 ? null : 42000 + i * 3100 }))
const SAMPLE_SPEC: TableSpec<SampleRow> = {
  key: (r) => r.id,
  text: (r) => r.name,
  columns: [
    { id: 'name', label: 'Wohnung', value: (r) => r.name },
    { id: 'area', label: 'Wohnfläche', value: (r) => r.area, format: 'area' },
    { id: 'rent', label: 'Kaltmiete', value: (r) => r.rent, format: 'cents' },
  ],
  filters: [
    { id: 'rented', label: 'Vermietet', group: 'Stand', test: (r) => r.rent !== null },
    { id: 'free', label: 'Frei', group: 'Stand', test: (r) => r.rent === null },
  ],
  groupings: [{ id: 'state', label: 'Stand', of: (r) => (r.rent === null ? { key: 'free', label: 'Frei', order: 1 } : { key: 'rented', label: 'Vermietet', order: 0 }) }],
  sums: [{ label: 'Kaltmiete', format: 'cents', of: (rows) => rows.reduce((a, r) => a + (r.rent ?? 0), 0) }],
  ranges: [{ id: 'area', label: 'Wohnfläche', unit: 'm²', kind: 'number', value: (r) => r.area }],
}
// Leiste der Berichte (#1144) mit festen Werten: zwei Objekte, eine wirksame und eine graue Marke, ein Objekt nicht geladen,
// Ausgabe gesperrt
const SAMPLE_PLACES: Property[] = ['Lindenweg 12', 'Hafenstraße 3'].map((name, i) => ({ id: `muster-${i}`, name, kind: 'mfh', address: '', landlordName: null, iban: null, paymentDeadlineDays: null }))
const SAMPLE_SCOPE: ReportScope = { counts: 'calendar', time: 'year', dims: ['usage', 'cost'], groupings: ['property', 'category'] }
function ReportBarSample() {
  const [filter, setFilter] = useState<ReportFilter>({ ...EMPTY_REPORT_FILTER, properties: { kind: 'all' }, filters: ['cost:Grundsteuer', 'free:yes'] })
  const sel = selectionOf('costsByUnit', SAMPLE_SCOPE, { filter, setFilter }, SAMPLE_PLACES, SAMPLE_PLACES[0] ?? null, null)
  return (
    <Card title="Leiste eines Berichts">
      <ReportBar sel={sel} groups={filterGroups(SAMPLE_SCOPE, { usage: ['wohnung', 'gewerbe'], cost: ['Grundsteuer', 'Müllabfuhr'] }, filter)} ranges={[]} rows={12}
        print={() => ({ title: 'Muster', facts: [], columns: [], rows: [] })} csv={() => {}} wait={WAIT_TEXT} />
      <ReportFailures failed={[{ id: 'muster-1', name: 'Hafenstraße 3', error: 'Der Server antwortet nicht.' }]} retry={() => {}} />
    </Card>
  )
}
// Gespeicherte Ansichten (#1147): die Kacheln der Seite und die Leiste mit offener, geänderter Ansicht, der ein Objekt fehlt
const SAMPLE_VIEWS: SavedReportView[] = [
  { id: 'muster-ansicht', name: 'Kosten für die Steuerberatung', report: 'costsByUnit', settings: { v: 1, properties: { kind: 'some', items: [{ id: 'muster-0', name: 'Lindenweg 12' }, { id: 'weg', name: 'Verkauftes Haus' }] }, time: { kind: 'year', year: 2024 }, filters: [] } },
  { id: 'muster-neuer', name: 'Aus einer neueren Fassung', report: 'unbekannt', settings: { v: 1, properties: { kind: 'all' }, time: { kind: 'default' }, filters: [] } },
]
const SAMPLE_SAVED: SavedViews = { views: SAMPLE_VIEWS, state: READY, retry: () => {}, put: () => {}, refresh: async () => {}, openId: 'muster-ansicht', setOpenId: () => {} }
function SavedViewsSample() {
  const [filter, setFilter] = useState<ReportFilter>({ ...EMPTY_REPORT_FILTER, properties: { kind: 'all' } })
  const sel = selectionOf('costsByUnit', SAMPLE_SCOPE, { filter, setFilter }, SAMPLE_PLACES, SAMPLE_PLACES[0] ?? null, null)
  return (
    <>
      <SavedViewTiles saved={SAMPLE_SAVED} stock={{ units: 2, tenancies: 2, meters: 1, properties: 2 }} properties={SAMPLE_PLACES} onOpen={() => {}} />
      <Card title="Leiste mit offener Ansicht">
        <SavedViewsProvider value={SAMPLE_SAVED}>
          <ReportBar sel={sel} groups={[]} ranges={[]} rows={12} print={() => ({ title: 'Muster', facts: [], columns: [], rows: [] })} csv={() => {}} wait={null} />
        </SavedViewsProvider>
      </Card>
    </>
  )
}
function SortableSample() {
  const view = useTableView({ id: 'muster', rows: SAMPLE_ROWS, spec: SAMPLE_SPEC })
  return (
    <Card title="Tabelle mit Sortierung und Suche">
      <TableTools view={view} noun={{ one: 'Wohnung', many: 'Wohnungen', none: 'Keine Wohnung' }} searchIn="Wohnung" list={{ title: 'Wohnungen' }} />
      <div hidden={view.noMatch}>
        <Table className="stacked">
          <thead>
            <tr>
              <SortHeader view={view} column="name">Wohnung</SortHeader>
              <SortHeader view={view} column="area" className="num">Wohnfläche</SortHeader>
              <SortHeader view={view} column="rent" className="num">Kaltmiete</SortHeader>
            </tr>
          </thead>
          <tbody>
            {groupedRows(view, 3, (r) => (
              <tr key={r.id} {...view.rowProps(r.id)}>
                <td data-label="Wohnung">{r.name}</td>
                <td className="num" data-label="Wohnfläche">{r.area} m²</td>
                <td className="num" data-label="Kaltmiete">{r.rent !== null ? `${(r.rent / 100).toLocaleString('de-DE', { minimumFractionDigits: 2 })} €` : ''}</td>
              </tr>
            ))}
          </tbody>
        </Table>
      </div>
    </Card>
  )
}
