import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ClaimLimitationNote } from '../components/ClaimLimitationNote'
import { JUMP_HIGHLIGHT_MS } from '../components/ReceiptParts'
import { useTabRevisit } from '../components/Tabs'
import type { Damage, InstallmentPlanView, MarkPaidPlan, Payment, PaymentListItem, RentLedger, RentMonth, Settings, SettlementClaim, SettlementClaims, Tenancy, TenantClaims, Unit } from '../types'
import { everyClaim } from '../../../shared/claims.ts'
import { arrearsPlanLine } from '../installmentForm'
import { claimPaymentFormOf, claimTargetText, claimRowView, noLedgerText, otherClaimsForYear, otherClaimsIntro, STALE_CLAIM_TEXT, tenantClaimsOf, unreadableClaimText } from '../tenantClaimsView'
import { claimBody, claimFormHints, claimFormOf, claimKindOptions, claimSavedText, CLAIM_TAX_HINT, emptyClaimForm, SUPERSEDED_TEXT, type TenantClaimField, type TenantClaimForm } from '../tenantClaimForm'
import { api, ApiError, dayText, errorText, fmtDate, fmtEuro, loadErrorText } from '../api'
import { isFresh, useLoad } from '../useLoad'
import LoadGate from '../components/LoadGate'
import { ClosedStandNotesOfYear } from '../components/ClosedStandNote'
import { usePeriod } from '../period'
import { periodSpanText } from '../periodForm'
import { CalendarYearSelect } from '../components/PeriodSelect'
import { useOptionalProperty, useProperty, withProperty } from '../property'
import { RENT_UNKNOWN_STATUS, RENT_UNKNOWN_FIX, rentUnknownText, possiblyMoreText, noRentOf, fullyElsewhere, isAfterTransfer, rentTransferText, ownSollCents, rentElsewhereOffer, rentMissingText, rentElsewhereText, rentUnclaimedText, parkingNotParkingNote, bookingDate, carriedRest, creditRest, carryText, ledgerStartText, closingLines, dueDetails, dueLine, monthDueText, deferredText, newPaymentDate, notDemandableNotes, openPartsText, paidLaterText, rowStanding, shareText, tileAmounts, tilePaidPart } from '../ledgerView'
import { holidaysCheckedOn } from '../../../shared/holidaysChecked.ts'
import { rentWithoutRowConfirm, RENT_REFUND_NOTICE, rentRefundForm, claimDesignationOptions, paymentKindOptions, withPaymentTenancy, rowKindOptions, DESIGNATED_MONTH_HINT, OFFSET_PAYMENT_NOTE, offsetMissedText, designationDirectionQuestion, SETTLEMENT_DESIGNATION_HINT, settlementDesignationOptions, STALE_DESIGNATION_TEXT, emptyPaymentForm, hasSettlementPayments, kindChangeQuestion, newPaymentForm, noRentYearText, PAYMENT_KIND_LABELS, PAYMENT_KIND_OPTIONS, paymentBody, paymentChangeBody, paymentEditNotes, paymentFormHints, PAYMENT_STALE_FIELDS, paymentTenancyOptions, paymentToForm, paymentUpdateBody, rentOutsideYear, editSavedText, rentWithoutRow, rentWithoutRowQuestion, savedText, type PaymentDraft, type PaymentField, type PaymentForm } from '../paymentForm'
import { keepDraft, useDraft } from '../useDraft'
import DraftActions from '../components/DraftActions'
import MonthField from '../components/MonthField'
import Term from '../components/Term'
import { monthLabel } from '../monthText'
import Drawer from '../components/Drawer'
import { useSaving } from '../useSaving'
import { ifUnchanged, isStale, staleText, useSeenRecord } from '../staleRecord'
import Field from '../components/Field'
import { useFormError } from '../components/ErrorSummary'
import PageHeader from '../components/PageHeader'
import { useToast, useConfirm } from '../components/feedback'
import UndoRun, { type UndoableRun } from '../components/UndoRun'
import Table from '../components/Table'
import TableTools, { groupedCards, groupedRows, SortHeader } from '../components/TableTools'
import { useTableView } from '../useTableView'
import { paymentTableSpec } from '../paymentTable'
import { claimKey, claimTableSpec, ledgerTableRows, ledgerTableSpec, loosePaymentsText, openWithoutRow, settlementClaimTableSpec } from '../ledgerTable'
import { TenantName } from '../tenancyFileContext'
import { useFocusTarget, useScrollToFocus, useSectionJump, type FocusProps, type JumpTarget } from '../focus'
import EmptyState from '../components/EmptyState'
import { ledgerStep } from '../emptyStock'
import type { NavTarget } from '../nav'
import type { ClaimOrigin, ClaimStart } from '../claimStart'
import { MONTH_SHORT, parseMonthText } from '../monthText'
import PaymentImportDrawer from '../components/PaymentImportDrawer'
import NotReadNotice, { notReadOf, type NotRead } from '../components/NotReadNotice'
import { NoticeBox } from '../components/Notice'
import { PROPERTY_RENT_ELSEWHERE_TARGET } from '../jumpTargets'
import Card from '../components/Card'
import DisclosureButton from '../components/DisclosureButton'
import { arrearsList, foldKey, foldSummary, isFolded, needsAttention, readFold, toggleAll, writeFold, type FoldState } from '../ledgerFold'
import { arrearsOffsetNote, claimPaymentForm, claimsForYear, claimView, offsetHints, unassignedForYear, unassignedText } from '../settlementClaimsView'
import { remindable, reminderCreditNote } from '../settlementReminder'
import { localToday } from '../periodForm'
import { fetchRatePayment, payableRate, type RateOrigin } from '../installmentPayment'
import SettlementReminderDrawer from '../components/SettlementReminder'
import { ActionMenu, type MenuItem } from '../components/ActionMenu'
import RentLetterDrawer from '../components/RentLetterDrawer'
import ClaimNumberField, { useTakenClaimNumbers } from '../components/ClaimNumberField'
import { CLAIM_NUMBER_HINT } from '../claimNumberForm'
import ClaimLetterDrawer from '../components/ClaimLetterDrawer'
import { demandCents } from '../claimLetter'
import { storedClaimDesignation } from '../../../shared/claims.ts'
import { effectiveLandlord } from '../landlord'
import { affectedText, createdText, emptyPlanText, MARK_PAID_EXPLAIN, markPaidBlocked as markPaidBlockedReason, markPaidRequest, markPaidStart, markPaidTenancyOptions, PAID_LATER_EXPLAIN, paidLaterLabel, unresolvedText, withPaidLater, type MarkPaidField, type MarkPaidValue } from '../markPaidForm'
import { DEPOSIT_WAY } from '../../../shared/tenancyMenu.ts'

const MONTHS = MONTH_SHORT
// Zahlungen, die in keiner Zeile stehen, in Worten für „Nicht auf dieser Liste“
const UNASSIGNED = 'der Art „Abrechnung“ ohne passende Abrechnung'
const STALE = 'zu einer Forderung, die es nicht mehr gibt'

// `onNavigate`: der Weg in die Stammdaten aus dem Leerzustand (emptyStock.ts). Als Reiter „Zahlungen“ der Seite
// Mietkonto (#991, Schritt 4) stellt der Seitenkopf nur seine Knöpfe in den Kopf der Seite (TabActions.tsx).
export const PAYMENTS_SUBTITLE = 'Welche Monate sind bezahlt? Soll (Bruttomiete) gegen tatsächliche Eingänge - pro Mietverhältnis.'
export default function Mietkonto({ focus, onFocusDone, onNavigate }: FocusProps & { onNavigate?: (tab: NavTarget, focus?: JumpTarget) => void } = {}) {
  // Das Mietkonto rechnet im Kalenderjahr (#208, Entwurf 3.11).
  const { calendarYear: year, calendar, label, period } = usePeriod()
  const { property } = useProperty()
  const propertyId = property?.id
  const toast = useToast()
  // Kein doppeltes Speichern (Durchsicht S1): `busy` an Fenster und Knopf, ein zweiter Aufruf fällt weg.
  const saving = useSaving()
  const confirm = useConfirm()
  const [ledger, setLedger] = useState<RentLedger | null>(null)
  const [tenancies, setTenancies] = useState<Tenancy[]>([])
  const [units, setUnits] = useState<Unit[]>([])
  // Der Leerzustand eines Jahres ohne Mietverhältnis: der fehlende Schritt mit Knopf (emptyStock.ts)
  const emptyStep = ledgerStep(units, tenancies, year)
  const [payments, setPayments] = useState<PaymentListItem[]>([])
  // Ist im Objekt je eine Miete erfasst (`ledgerInUse` am Server)?
  const recordsRent = payments.some((p) => p.kind === 'rent' && p.amountCents > 0 && !p.fromDeposit)
  // #1119: ab wann ein anderes Programm die Mieten führt, wenn davor ein Mietkonto geführt ist
  const elsewhereFrom = recordsRent && !ledger?.rows.some((r) => r.rentElsewhere?.from === null) ? property?.rentElsewhereFrom : undefined
  // #1293: im gezeigten Jahr keine Mietzahlung erfasst; steht vor den Zahlen
  const missingText = ledger === null ? null : rentMissingText(ledger, payments, localToday())
  const elsewhereOffer = ledger === null ? null : rentElsewhereOffer(property?.rentElsewhereFrom !== undefined || ledger.rows.some((r) => r.rentTransfer !== undefined), ledger.totals.openCents, payments, tenancies, localToday(), missingText !== null)
  // Ergebnis der abgeschlossenen Abrechnungen als offener Posten (#763), aus der einen Stelle des Servers.
  const [claims, setClaims] = useState<SettlementClaims | null>(null)
  // Sonstige Forderungen gegen den Mieter (#1035, #900), aus der einen Stelle des Servers (tenantClaims.ts).
  const [otherClaims, setOtherClaims] = useState<TenantClaims | null>(null)
  // #900: „Forderung anlegen“/„Bearbeiten“ im Seitenfenster; `id` null heißt neu. Schäden des Objekts für die Auswahl.
  const [claimEdit, setClaimEdit] = useState<{ id: string | null; form: TenantClaimForm; from?: ClaimStart; knownNumber?: string } | null>(null)
  // #1125: angelegt aus Meldung, Schaden oder Arbeit, mit dem Weg zurück dorthin
  const [claimDone, setClaimDone] = useState<{ text: string; origin: ClaimOrigin; designation: string } | null>(null)
  // Auch die mit unlesbarem Tag (#1395): Zahlungen darauf nennen sie weiter beim Namen
  const everyOtherClaim = useMemo(() => (otherClaims ? everyClaim(otherClaims) : []), [otherClaims])
  const doneClaim = claimDone ? everyOtherClaim.find((c) => c.designation === claimDone.designation) : undefined
  const claimDoneRef = useRef<HTMLDivElement>(null)
  useEffect(() => { if (claimDone) claimDoneRef.current?.querySelector('button')?.focus() }, [claimDone])
  useEffect(() => { if (claimEdit) setClaimDone(null) }, [claimEdit])
  const claimErrors = useFormError<TenantClaimField>()
  const takenNumbers = useTakenClaimNumbers(claimEdit !== null)
  const [damages, setDamages] = useState<Damage[]>([])
  const [arrearsPlans, setArrearsPlans] = useState<InstallmentPlanView[] | null>([])
  const [settings, setSettings] = useState<Settings | null>(null)
  const [reminder, setReminder] = useState<SettlementClaim | null>(null)
  // Auszug des Mietkontos oder Zahlungserinnerung zur Miete für ein Mietverhältnis drucken (#696); die Zahlen holt das Fenster.
  // #1071: Schreiben zu einer Forderung (Mietverhältnis und die Forderung der Zeile)
  const [claimLetterFor, setClaimLetterFor] = useState<{ tenancyId: string; designation: string } | null>(null)
  const [letterFor, setLetterFor] = useState<{ tenancyId: string; start: 'statement' | 'standing' | 'reminder' } | null>(null)
  const [form, setForm] = useState<PaymentForm | null>(null)
  const [error, setError] = useState('')
  const formErrors = useFormError<PaymentField>()
  // „Zahlung bearbeiten“ (#764): Datum, Betrag und Notiz im Fenster; sein Stand beim Öffnen geht als `ifUnchanged` mit (staleRecord.ts).
  const [edit, setEdit] = useState<{ payment: PaymentListItem; form: PaymentForm; discardRowDraft?: () => void } | null>(null)
  const editErrors = useFormError<PaymentField>()
  const seenPayment = useSeenRecord(edit?.payment.id, payments, {
    load: () => api<PaymentListItem[]>(withProperty('/api/payments', propertyId)),
    adopt: (now) => {
      setEdit((e) => ({ payment: now, form: paymentToForm(now), discardRowDraft: e?.discardRowDraft }))
      load().catch(() => { /* das Fenster zeigt den Stand schon */ })
    },
  })
  // „Monate als bezahlt erfassen“ (#608): Wahl im Seitenfenster, Vorschau des Servers mit Folgenummer je Anfrage.
  const [markPaid, setMarkPaid] = useState<MarkPaidValue | null>(null)
  const [markPaidPlan, setMarkPaidPlan] = useState<MarkPaidPlan | null>(null)
  // Der zuletzt angelegte Lauf mit „Rückgängig …“ (#1004); gilt nur im Jahr, in dem er angelegt wurde
  const [undoRun, setUndoRun] = useState<UndoableRun | null>(null)
  useEffect(() => setUndoRun(null), [year])
  // Vom bezahlten Monat zu seinen Zahlungen (#1004): hervorgehoben in „Zahlungseingänge“, die erste bekommt den Fokus
  const [shownPayments, setShownPayments] = useState<{ ids: string[], seq: number }>({ ids: [], seq: 0 })
  useEffect(() => setShownPayments((s) => ({ ids: [], seq: s.seq })), [year])
  useEffect(() => {
    const first = shownPayments.ids[0]
    if (first === undefined) return
    const row = document.querySelector<HTMLElement>(`tr[data-payment="${CSS.escape(first)}"]`)
    row?.scrollIntoView?.({ block: 'center' })
    row?.focus()
    // Nur kurz hervorgehoben, wie jeder Sprung (Durchsicht K3); der Fokus bleibt.
    const t = setTimeout(() => setShownPayments((s) => (s.seq === shownPayments.seq ? { ids: [], seq: s.seq } : s)), JUMP_HIGHLIGHT_MS)
    return () => clearTimeout(t)
  }, [shownPayments])
  // Aus der globalen Suche zu einer Forderung (#1250), ebenso
  const [shownClaim, setShownClaim] = useState<{ key: string | null, seq: number }>({ key: null, seq: 0 })
  useEffect(() => {
    if (shownClaim.key === null) return
    const row = document.querySelector<HTMLElement>(`tr[data-claim="${CSS.escape(shownClaim.key)}"]`)
    row?.scrollIntoView?.({ block: 'center' })
    row?.focus()
    const t = setTimeout(() => setShownClaim((s) => (s.seq === shownClaim.seq ? { key: null, seq: s.seq } : s)), JUMP_HIGHLIGHT_MS)
    return () => clearTimeout(t)
  }, [shownClaim])
  // Die Zahl der Monate vor der ersten erfassten Zahlung aus der letzten Vorschau (#888): Das Häkchen bleibt stehen,
  // solange die nächste lädt.
  const [paidLaterSeen, setPaidLaterSeen] = useState(0)
  // Warum es keine Vorschau gibt (ein Monat außerhalb des Jahres …). Nicht am Feld: Das Feld nimmt seine Meldung bei der
  // nächsten Eingabe selbst zurück (`onFix`), und gefragt wird bei jeder.
  const [markPaidNote, setMarkPaidNote] = useState<string | null>(null)
  const markPaidErrors = useFormError<MarkPaidField>()
  const markPaidSeq = useRef(0)
  // „Hier beheben →“ aus der Abrechnung (#142): die Zeile des Mietverhältnisses hervorheben.
  const [focusedId, setFocusedId] = useState<string | null>(null)
  const scrollToFocus = useScrollToFocus()
  // Sprung aus „Im Rückstand“ (#792): der Fokus auf den Aufklapper der Karte, nach dem Öffnen. Der Zeitgeber gehört zum
  // Effekt und wird beim nächsten Sprung und beim Abbau der Seite gelöscht. `seq` macht jeden Klick zu einem neuen Sprung.
  const [focusToggle, setFocusToggle] = useState<{ tenancyId: string; seq: number } | null>(null)
  useEffect(() => {
    if (!focusToggle) return
    const timer = setTimeout(() => {
      document.querySelector<HTMLElement>(`[aria-controls="mietkonto-${focusToggle.tenancyId}"]`)?.focus({ preventScroll: true })
    }, 60)
    return () => clearTimeout(timer)
  }, [focusToggle])
  // Karten je Mieter einklappbar (#765, Punkt 9, ledgerFold.ts): die Wahl je Sitzung, Objekt und Jahr; ein Sprung öffnet sein Ziel.
  const foldStore = foldKey(propertyId, year)
  const [fold, setFoldState] = useState<FoldState>(() => readFold(foldStore))
  useEffect(() => { setFoldState(readFold(foldStore)) }, [foldStore])
  const setFold = (next: (s: FoldState) => FoldState) => setFoldState((s) => { const n = next(s); writeFold(foldStore, n); return n })
  useFocusTarget(focus, 'rentLedger', ledger?.rows ?? null, (r) => r.tenancyId, (r) => {
    accounts.show(r.tenancyId)
    setFold((st) => ({ ...st, [r.tenancyId]: 'open' }))
    setFocusedId(r.tenancyId)
    scrollToFocus()
    setFocusToggle((f) => ({ tenancyId: r.tenancyId, seq: (f?.seq ?? 0) + 1 }))
  }, onFocusDone)
  // #1099: Ein Sprung zur Karte der Posten (Berichte, Cockpit) zeigt sie auch ohne Posten im Jahr, mit einem Satz, und
  // behält sie, solange die Seite offen ist. Bereit ist der Sprung mit dem Mietkonto: Scheitert nur das Laden der Posten
  // (`claims` null), nennt die Karte das, statt den Sprung hängen zu lassen (C1).
  const claimsWanted = focus?.kind === 'section' && focus.section === 'settlementClaims'
  const [claimsJumped, setClaimsJumped] = useState(false)
  useEffect(() => { if (claimsWanted) setClaimsJumped(true) }, [claimsWanted])
  const jumpAt = useSectionJump(focus, ['settlementClaims', 'tenantClaims'], ledger !== null, onFocusDone)

  // `fetchAll` wirft bei einem Fehler (useLoad, #758); `load` nach dem Speichern zeigt ihn als Satz über der Seite.
  const fetchAll = useCallback((signal: AbortSignal) => {
    return Promise.all([
      api<RentLedger>(withProperty(`/api/rentledger/${year}`, propertyId), { signal }),
      api<Tenancy[]>(withProperty('/api/tenancies', propertyId), { signal }),
      api<PaymentListItem[]>(withProperty('/api/payments', propertyId), { signal }),
      api<Unit[]>(withProperty('/api/units', propertyId), { signal }),
      // #763: Posten aus den Abschlüssen und der Absender der Erinnerung; ein Fehler lässt nur die Karte weg.
      api<SettlementClaims>(withProperty('/api/settlement-claims', propertyId), { signal }).then((c) => (c && Array.isArray(c.claims) && Array.isArray(c.unassigned) ? { ...c, staleDesignations: Array.isArray(c.staleDesignations) ? c.staleDesignations : [] } : null), () => null),
      api<Settings>('/api/settings', { signal }).catch(() => null),
      // #1035, #900: ein Fehler lässt nur die Karte und die Auswahl „Für Forderung“ leer.
      api<TenantClaims>(withProperty('/api/tenant-claims', propertyId), { signal }).then(tenantClaimsOf, () => null),
      // #900: Schäden des Objekts für „Schaden“ an der Forderung; ein Fehler lässt nur die Auswahl leer.
      api<Damage[]>(withProperty('/api/damages', propertyId), { signal }).then((d) => (Array.isArray(d) ? d.filter((x) => x.kind !== 'request') : []), () => []),
      // #1093 (Durchsicht S1): Ratenvereinbarungen über den Rückstand für die Karte des Mieters; ein Fehler lässt nur die Zeile weg, und das Blatt sagt es.
      api<InstallmentPlanView[]>(withProperty('/api/installment-plans', propertyId), { signal }).then((v) => (Array.isArray(v) ? v.filter((x) => x.subject === 'arrears') : []), () => null),
    ])
      .then(([l, t, p, u, c, st, oc, dm, ip]) => { if (signal.aborted) return; setLedger(l); setTenancies(t); setPayments(p); setUnits(u); setClaims(c); setSettings(st); setOtherClaims(oc); setDamages(dm); setArrearsPlans(ip); setError('') })
  }, [year, propertyId])
  const { state: loadState, retry, reload } = useLoad(fetchAll)
  const load = useCallback(() => reload().catch((e: unknown) => setError(loadErrorText(e))), [reload])
  // Als Reiter des Mietkontos: zurück aus dem Kontoauszug zeigt, was dort gebucht wurde (Durchsicht Schritt 4, M1)
  useTabRevisit(load)
  // Was gespeichert wird, nimmt Jahr und Ziele aus den GELADENEN Daten: Passt das gewählte Jahr nicht zum gezeigten Mietkonto, ist nichts zu buchen
  const fits = ledger !== null && ledger.year === year && isFresh(loadState)

  // Durchsicht B2: Rückfrage, wenn eine Zahlung einer Abrechnung zugeordnet wird, deren offener Rest in die andere Richtung
  // geht (paymentForm.ts, `designationDirectionQuestion`). `true`: speichern.
  async function designationConfirmed(p: { id?: string; tenancyId: string; designatedSettlement?: string | null; amountCents: number }): Promise<boolean> {
    if (!p.designatedSettlement) return true
    const claim = claims?.claims.find((c) => c.tenancyId === p.tenancyId && c.designation === p.designatedSettlement)
    const question = designationDirectionQuestion(claim, { ...(p.id !== undefined ? { id: p.id } : {}), amountCents: p.amountCents })
    return question === null || confirm(question)
  }

  // #900: gespeicherte Forderung anlegen oder ändern; lehnt der Server ab, bleibt das Fenster offen und zeigt seinen Satz.
  async function saveClaim() {
    if (!claimEdit) return
    const built = claimBody(claimEdit.form, claimEdit.knownNumber)
    if ('problems' in built) {
      claimErrors.report(built.problems)
      return
    }
    claimErrors.clear()
    let saved: { id: string }
    try {
      saved = await api<{ id: string }>(withProperty(claimEdit.id ? `/api/tenant-claims/${encodeURIComponent(claimEdit.id)}` : '/api/tenant-claims', propertyId), {
        method: claimEdit.id ? 'PUT' : 'POST',
        body: JSON.stringify(built.body),
      })
    } catch (e) {
      claimErrors.show(errorText(e))
      return
    }
    const said = claimSavedText(built.body, claimEdit.id === null)
    const from = claimEdit.from
    setClaimEdit(null)
    otherClaimsView.pin(claimKey({ tenancyId: built.body.tenancyId, designation: storedClaimDesignation(saved.id) }))
    if (from && onNavigate) setClaimDone({ text: said, origin: from.origin, designation: storedClaimDesignation(saved.id) })
    else toast(said)
    await load()
  }
  async function deleteClaim(id: string, label: string) {
    const ok = await confirm({ title: 'Forderung löschen?', message: `„${label}“ wird gelöscht.`, confirmLabel: 'Löschen', danger: true })
    if (!ok) return
    try {
      await api<unknown>(withProperty(`/api/tenant-claims/${encodeURIComponent(id)}`, propertyId), { method: 'DELETE' })
    } catch (e) {
      toast(errorText(e), 'error')
      return
    }
    toast('Forderung gelöscht.')
    await load()
  }

  async function savePayment() {
    if (!form) return
    const built = paymentBody(form)
    if ('problems' in built) {
      formErrors.report(built.problems)
      return
    }
    formErrors.clear()
    if (rentWithoutRow(form, ledger)) {
      const ok = await confirm(rentWithoutRowConfirm(form, ledger, year, tenancyName(form.tenancyId)))
      if (!ok) return
    }
    // Durchsicht B2: Eine zugeordnete Zahlung zählt ganz bei ihrem Posten; gegen dessen offenen Rest fragt es vorher.
    if (!(await designationConfirmed(built.body))) return
    // Lehnt der Server ab (#146), bleibt der Dialog offen und zeigt seinen Satz.
    let created: unknown = null
    try {
      created = await api<unknown>(withProperty('/api/payments', propertyId), {
        method: 'POST',
        body: JSON.stringify(built.body),
      })
    } catch (e) {
      formErrors.show(errorText(e))
      return
    }
    keepCreated([idOf(created)])
    // #1094: kam die Zahlung von einer Rate, nach dem Speichern die nächste derselben Rate anbieten (frisch gefragt)
    if (formRate) setNextRate(formRate)
    setForm(null)
    await load()
    toast(savedText(built.body, year))
  }

  // #1051, Integrationsdurchsicht S3: Neu Angelegtes bleibt zu sehen, auch wenn Suche oder Filter es ausblendeten; sonst
  // sähe es aus, als fehle es, und lüde zur zweiten Eingabe ein. Ohne Kennung in der Antwort gehen Suche und Filter zurück.
  function keepCreated(ids: (string | null)[]) {
    if (ids.every((id) => id !== null)) { for (const id of ids) if (id !== null) paymentView.pin(id); return }
    if (!paymentView.result.narrowed) return
    paymentView.reveal()
    toast('Suche und Filter sind zurückgesetzt, damit Sie die neuen Zahlungen sehen.')
  }

  async function saveEdit() {
    if (!edit) return
    const built = paymentUpdateBody(edit.payment, edit.form, { lockedAmountDate: edit.payment.fromBank === true })
    if ('problems' in built) {
      editErrors.report(built.problems)
      return
    }
    editErrors.clear()
    if (Object.keys(built.body).length === 0) {
      edit.discardRowDraft?.()
      setEdit(null)
      return
    }
    // Wie beim Anlegen und in der Zeile: Eine Miete in einem Jahr ohne Mietverhältnis und eine Umstellung der Art fragen vorher.
    const now = { kind: built.body.kind ?? edit.payment.kind, date: built.body.date ?? edit.payment.date }
    const tenancy = tenancies.find((t) => t.id === edit.payment.tenancyId)
    if ((built.body.date !== undefined || built.body.kind !== undefined) && tenancy && rentOutsideYear(now, tenancy)) {
      const ok = await confirm({
        title: 'Miete ohne Mietverhältnis im Jahr?',
        message: rentWithoutRowQuestion(Number(now.date.slice(0, 4)), tenancy.tenantName),
        confirmLabel: 'Trotzdem als Miete speichern',
      })
      if (!ok) return
    }
    // Auch, wenn sich nur der Betrag einer schon zugeordneten Zahlung ändert (zweite Durchsicht, 5).
    const designation = built.body.designatedSettlement !== undefined ? built.body.designatedSettlement : edit.payment.designatedSettlement
    if ((built.body.designatedSettlement || built.body.amountCents !== undefined) && designation
      && !(await designationConfirmed({ id: edit.payment.id, tenancyId: edit.payment.tenancyId, designatedSettlement: designation, amountCents: built.body.amountCents ?? edit.payment.amountCents }))) return
    if (built.body.kind !== undefined) {
      const ok = await confirm({ ...kindChangeQuestion({ date: now.date, amountCents: built.body.amountCents ?? edit.payment.amountCents }, built.body.kind, fmtDate(now.date)), confirmLabel: 'Art umstellen' })
      if (!ok) return
    }
    try {
      await api(withProperty(`/api/payments/${edit.payment.id}`, propertyId), { method: 'PUT', body: JSON.stringify({ ...built.body, ...ifUnchanged(seenPayment.current) }) })
    } catch (e) {
      editErrors.show(staleText(e, seenPayment.current, PAYMENT_STALE_FIELDS) ?? errorText(e))
      if (isStale(e)) load().catch(() => { /* die Meldung im Fenster steht schon */ })
      return
    }
    // Der offene Entwurf der Zeile ging ins Fenster und ist mit dem Speichern erledigt.
    edit.discardRowDraft?.()
    setEdit(null)
    await load()
    toast(editSavedText(built.body, year))
  }

  async function deletePayment(p: PaymentListItem) {
    const ok = await confirm({
      title: 'Zahlung löschen?',
      // Eine Zahlung aus der Kaution (#228) nimmt ihre Verrechnung mit; der Stand der Kaution steigt wieder.
      // Eine aus dem Kontoauszug gebuchte Zahlung (#644): Ihr Umsatz steht danach wieder unter „Offene Umsätze“.
      message: `Zahlung vom ${fmtDate(p.date)} über ${fmtEuro(p.amountCents)} wird gelöscht.${p.fromDeposit ? ' Die Verrechnung in der Kaution fällt mit weg.' : ''}${p.fromBank ? ` Der Umsatz vom ${fmtDate(p.date)} aus dem Kontoauszug ist danach wieder offen.` : ''}`,
      confirmLabel: 'Löschen',
      danger: true,
    })
    if (!ok) return
    const inDrawer = edit?.payment.id === p.id
    try {
      await api(withProperty(`/api/payments/${p.id}`, propertyId), { method: 'DELETE' })
    } catch (e) {
      // Aus dem Fenster gelöscht steht der Fehler in dessen Sammelmeldung, sonst als Mitteilung (H3)
      if (inDrawer) editErrors.show(errorText(e))
      else toast(errorText(e), 'error')
      return
    }
    if (inDrawer) { editErrors.clear(); setEdit(null) }
    await load()
    toast('Zahlung gelöscht.')
  }

  // Klick auf einen offenen/teilweisen Monat (#608): die Zahlung für diesen Monat, vorbelegt mit dem offenen Rest, dem
  // Fälligkeitstag (`bookingDate`) und dem Monat laut Verwendungszweck. Gespeichert wird erst im Fenster (#309).
  function bookMonth(tenancyId: string, mo: RentMonth) {
    const open = mo.sollCents - mo.paidCents
    if (open <= 0) return
    formErrors.clear()
    setForm({
      ...emptyPaymentForm(tenancyId, bookingDate(year, mo, new Date())),
      amount: (open / 100).toLocaleString('de-DE', { minimumFractionDigits: 2 }),
      designatedMonth: `${year}-${String(mo.month).padStart(2, '0')}`,
    })
  }

  // Jede Änderung verwirft die Vorschau und fragt neu; eine verspätete Antwort auf eine ältere Anfrage zählt nicht.
  function previewMarkPaid(value: MarkPaidValue) {
    const seq = ++markPaidSeq.current
    setMarkPaidPlan(null)
    const built = markPaidRequest(value, ledger?.rows ?? [], year, new Date())
    markPaidErrors.clear()
    if ('problems' in built) {
      // Einen Text, der kein Monat ist, meldet das Monatsfeld selbst (beim Verlassen); hier nur, was als Monat nicht passt.
      const shown = built.problems.filter((p) => p.field !== 'through' || parseMonthText(value.through).kind === 'month')
      setMarkPaidNote(shown.length > 0 ? shown.map((p) => p.text).join(' ') : null)
      return
    }
    setMarkPaidNote(null)
    api<MarkPaidPlan>(withProperty(`/api/rentledger/${year}/mark-paid/plan`, propertyId), { method: 'POST', body: JSON.stringify(built.body) })
      .then((plan) => { if (seq === markPaidSeq.current) { setMarkPaidPlan(plan); setPaidLaterSeen(plan.paidLater.length) } })
      .catch((e: unknown) => { if (seq === markPaidSeq.current) markPaidErrors.set(errorText(e), { focus: false }) })
  }
  // Die Vorschau folgt dem Zustand des Fensters (Öffnen und jede Änderung); die Felder selbst setzen nur den Zustand.
  useEffect(() => {
    // Nur bei geänderter Wahl; ein Wechsel von Jahr oder Objekt baut die Seite neu auf.
    if (markPaid) previewMarkPaid(markPaid)
  }, [markPaid])
  const changeMarkPaid = (value: MarkPaidValue) => setMarkPaid(value)
  function closeMarkPaid() {
    markPaidSeq.current++
    markPaidErrors.clear()
    setMarkPaid(null)
    setMarkPaidPlan(null)
    setMarkPaidNote(null)
    setPaidLaterSeen(0)
  }

  async function createMarkPaid() {
    if (!markPaid || !markPaidPlan || markPaidPlan.payments.length === 0) return
    const built = markPaidRequest(markPaid, ledger?.rows ?? [], year, new Date())
    if ('problems' in built) {
      markPaidErrors.report(built.problems)
      return
    }
    let count = 0
    let groupId: number | null = null
    try {
      const done = await api<{ count: number, groupId?: number | null, payments?: unknown[] }>(withProperty(`/api/rentledger/${year}/mark-paid`, propertyId), {
        method: 'POST', body: JSON.stringify({ ...built.body, token: markPaidPlan.token }),
      })
      count = done.count
      groupId = done.groupId ?? null
      if (count > 0) keepCreated(Array.isArray(done.payments) && done.payments.length === count ? done.payments.map(idOf) : [null])
    } catch (e) {
      // 409: Der Stand hat sich seit der Vorschau geändert; die neue Vorschau steht dann da, angelegt ist nichts.
      if (e instanceof ApiError && e.status === 409 && e.data.plan) {
        markPaidSeq.current++
        setMarkPaidPlan(e.data.plan as MarkPaidPlan)
        markPaidErrors.show('Der Stand hat sich geändert. Bitte prüfen Sie die Vorschau noch einmal; angelegt ist noch nichts.')
        return
      }
      markPaidErrors.show(errorText(e))
      return
    }
    closeMarkPaid()
    await load()
    // #1004: mit „Rückgängig …“ stehen bleiben, statt als Mitteilung zu verschwinden; ohne Gruppe (ältere Antwort) wie bisher
    if (groupId !== null) setUndoRun({ groupId, text: createdText(count) })
    else toast(createdText(count))
  }

  const tenancyNames = useMemo(() => new Map(tenancies.map((t) => [t.id, t.tenantName])), [tenancies])
  const tenancyName = (id: string) => tenancyNames.get(id) ?? '-'

  // Zahlungen des Jahres, neueste zuerst
  const yearPayments = useMemo(() => payments
    .filter((p) => p.date >= `${year}-01-01` && p.date <= `${year}-12-31`)
    .sort((a, b) => b.date.localeCompare(a.date)), [payments, year])
  // #1051: Sortierung, Suche und Chip „Art“; eine Zeile mit offenem Entwurf bleibt zu sehen (`keep`), ein Sprung von
  // einem bezahlten Monat nimmt Suche und Filter zurück.
  const paymentSpec = useMemo(() => paymentTableSpec(tenancyNames, (p) => {
    if (p.kind === 'tenantClaim') return claimTargetText(otherClaims, p)
    const settled = p.designatedSettlement ? claims?.claims.find((c) => c.designation === p.designatedSettlement && c.tenancyId === p.tenancyId)?.label : undefined
    return settled && p.kind === 'settlement' ? `für die ${settled}` : null
  }), [tenancyNames, otherClaims, claims])
  const [dirtyPayments, setDirtyPayments] = useState<ReadonlySet<string>>(() => new Set())
  const markDirty = useCallback((id: string, dirty: boolean) => setDirtyPayments((s) => {
    if (s.has(id) === dirty) return s
    const next = new Set(s)
    if (dirty) next.add(id)
    else next.delete(id)
    return next
  }), [])
  const paymentView = useTableView({ id: 'zahlungen', rows: yearPayments, spec: paymentSpec, keep: dirtyPayments })
  // Wer eine Zeile ändert, behält sie auch nach dem Speichern im Blick, bis sich Suche oder Filter ändern (Durchsicht
  // Schritt 2, M1): sonst fiele der Fokus nach dem Speichern in eine ausgeblendete Zeile.
  const pinPayment = paymentView.pin
  const yearOtherClaims = useMemo(() => (ledger && otherClaims ? otherClaimsForYear(everyClaim(otherClaims), ledger.year) : []), [ledger, otherClaims])
  const yearSettlementClaims = useMemo(() => (ledger && claims ? claimsForYear(claims.claims, ledger.year, Number(localToday().slice(0, 4))) : []), [ledger, claims])
  // Übersicht je Mieter, sonstige Forderungen und Posten aus Abrechnungen (#1139, #1140, ledgerTable.ts)
  const accountRows = useMemo(() => (ledger ? ledgerTableRows(ledger, {
    claims: claims?.claims ?? [], currentYear: Number(localToday().slice(0, 4)),
    yearStatements: yearSettlementClaims, yearClaims: yearOtherClaims,
    plans: (arrearsPlans ?? []).map((p) => ({ tenancyId: p.tenancyId, text: `${arrearsPlanLine(p, { today: ledger.year < Number(localToday().slice(0, 4)) })}.` })),
  }) : []), [ledger, claims, arrearsPlans, yearSettlementClaims, yearOtherClaims])
  const accountSpec = useMemo(() => ledgerTableSpec(ledger?.year ?? year, Number(localToday().slice(0, 4))), [ledger, year])
  const accounts = useTableView({ id: 'mietkonto', rows: accountRows, spec: accountSpec })
  const formerRows = accounts.rows.filter((r) => r.row === null)
  const uncertainFormer = (ledger?.rentGaps ?? []).flatMap((g) => (g.end !== null && accounts.isShown(g.tenancyId) && !(ledger?.carriedOnly ?? []).some((c) => c.tenancyId === g.tenancyId) ? [{ ...g, end: g.end }] : []))
  const claimSpec = useMemo(() => claimTableSpec(localToday()), [])
  const otherClaimsView = useTableView({ id: 'forderungen', rows: yearOtherClaims, spec: claimSpec })
  const settlementView = useTableView({ id: 'posten', rows: yearSettlementClaims, spec: settlementClaimTableSpec })
  // Was in keiner Zeile steht, nennt das Blatt mit Zahl und Betrag; sonst wäre „Wer schuldet mir wie viel?“ still unvollständig.
  const looseStatements = ledger && claims ? unassignedForYear(claims.unassigned, ledger.year) : []
  const staleClaims = ledger && otherClaims ? otherClaims.stale.filter((x) => x.date.startsWith(`${ledger.year}-`)) : []
  const NOT_LOADED = '(ließen sich nicht laden)'
  const accountsLeftOut = [
    ...openWithoutRow(accountRows, yearSettlementClaims, yearOtherClaims),
    loosePaymentsText(looseStatements, UNASSIGNED), loosePaymentsText(staleClaims, STALE),
    claims === null && `Nachzahlungen und Guthaben aus Abrechnungen ${NOT_LOADED}`, otherClaims === null && `sonstige Forderungen ${NOT_LOADED}`,
    arrearsPlans === null && `Ratenvereinbarungen ${NOT_LOADED}`,
  ].filter(Boolean).join('; ')
  // Solange das gewählte Jahr lädt, stünde das vorige auf dem Blatt.
  const listWait = !fits || (loadState.phase === 'ready' && loadState.loading) ? 'Drucken und CSV gibt es, sobald das Mietkonto geladen ist.' : null
  const yearInfo = { context: [{ label: 'Jahr', value: String(ledger?.year ?? year) }], tag: String(ledger?.year ?? year), wait: listWait }
  const onPaymentDirty = useCallback((id: string, dirty: boolean) => {
    markDirty(id, dirty)
    if (dirty) pinPayment(id)
  }, [markDirty, pinPayment])
  // Aus der globalen Suche (#1060): wie vom bezahlten Monat, Suche und Filter zurück, die Zeile hervorgehoben mit Fokus
  useFocusTarget(focus, 'payment', yearPayments, (p) => p.id, (p) => {
    paymentView.show(p.id)
    setShownPayments((s) => ({ ids: [p.id], seq: s.seq + 1 }))
  }, onFocusDone)
  useFocusTarget(focus, 'claim', yearOtherClaims, claimKey, (c) => {
    otherClaimsView.show(claimKey(c))
    setShownClaim((s) => ({ key: claimKey(c), seq: s.seq + 1 }))
  }, onFocusDone)
  const claimMissed = focus?.kind === 'claim' && fits && !yearOtherClaims.some((c) => claimKey(c) === focus.id)
  useEffect(() => { if (claimMissed) onFocusDone?.() }, [claimMissed, onFocusDone])
  // Gibt es das Mietverhältnis in diesem Jahr nicht, ist das Ziel verbraucht: Sonst rollte die Seite erst nach einem späteren
  // Wechsel des Jahrs dorthin (Durchsicht #1168, M2).
  const ledgerMissed = focus?.kind === 'rentLedger' && fits && !ledger.rows.some((r) => r.tenancyId === focus.id)
  useEffect(() => { if (ledgerMissed) onFocusDone?.() }, [ledgerMissed, onFocusDone])
  // #1094: aus „Zahlung erfassen“ an einer Rate der Ratenvereinbarung das Formular vorbelegt öffnen, sobald das Jahr geladen ist.
  // Je Ziel genau einmal (Durchsicht C4), auch wenn der Aufrufer es nicht zurücknimmt oder mit neuem Rückruf neu zeichnet.
  // Liegt die Rate auf mehreren Monaten, steht der Rest als Satz im Formular (`notice`, Durchsicht M1).
  const consumedJump = useRef<JumpTarget | null>(null)
  const [formNotice, setFormNotice] = useState<string | null>(null)
  // Durchsicht UX: Nach dem Speichern verschwände der Satz mit den weiteren Zahlungen. Stattdessen bleibt die Rate gemerkt
  // (`formRate` solange das Formular offen ist, `nextRate` danach), und solange sie fällig und offen ist, bietet ein Kasten
  // „Nächste Zahlung dieser Rate erfassen“ an; der fragt den Vorschlag neu, er ist also immer aktuell.
  const [formRate, setFormRate] = useState<RateOrigin | null>(null)
  const [nextRate, setNextRate] = useState<RateOrigin | null>(null)
  const [preparingNext, setPreparingNext] = useState(false)
  useEffect(() => {
    if (focus?.kind !== 'newPayment' || !fits || consumedJump.current === focus) return
    consumedJump.current = focus
    formErrors.clear()
    setForm(focus.form)
    setFormNotice(focus.notice ?? null)
    setFormRate(focus.rate ?? null)
    setNextRate(null)
    onFocusDone?.()
  }, [focus, fits, formErrors, onFocusDone])
  // #1125: „Forderung anlegen“ aus Meldung, Schaden oder Arbeit, ebenso je Ziel einmal
  useEffect(() => {
    if (focus?.kind !== 'newClaim' || !fits || consumedJump.current === focus) return
    consumedJump.current = focus
    claimErrors.clear()
    setClaimEdit({ id: null, form: focus.start.form, from: focus.start })
    onFocusDone?.()
  }, [focus, fits, claimErrors, onFocusDone])
  useEffect(() => { if (!form) { setFormNotice(null); setFormRate(null) } }, [form])
  const nextToday = localToday()
  // #1288: Eine Rückzahlung von heute steht im laufenden Jahr; unter einem früheren bliebe das Guthaben stehen und lüde zur zweiten ein
  const currentYear = Number(nextToday.slice(0, 4))
  const canRefund = year >= currentYear
  const nextPlan = nextRate ? arrearsPlans?.find((p) => p.id === nextRate.planId) : undefined
  const offerNext = nextRate !== null && nextPlan !== undefined && form === null && payableRate(nextPlan, nextRate.index, nextToday)
  async function payNext() {
    if (!nextRate || !nextPlan) return
    setPreparingNext(true)
    try {
      const start = await fetchRatePayment(nextPlan, nextRate.index, nextToday, propertyId)
      if (!start) { setNextRate(null); return }
      formErrors.clear()
      setForm(start.form)
      setFormNotice(start.notice ?? null)
      setFormRate(start.rate ?? null)
      setNextRate(null)
    } catch (e) {
      // Integrationsdurchsicht S1: den Satz des Servers zeigen, kein Formular öffnen
      toast(errorText(e), 'error')
    } finally {
      setPreparingNext(false)
    }
  }
  // „Zahlungen einlesen“ (#1024) und was sich dabei nicht lesen ließ
  const [importing, setImporting] = useState(false)
  const [notRead, setNotRead] = useState<NotRead | null>(null)
  const markPaidBlocked = ledger ? markPaidBlockedReason(ledger.rows, year, new Date()) : null
  // Die Einzelheiten zur Fälligkeit (#334): ob die Feiertage am Stichtag gelesen oder abgeglichen sind, entscheidet der Text.
  const dueChecked = ledger?.asOf ? holidaysCheckedOn(ledger.asOf) : false

  const offerLine = elsewhereOffer && onNavigate && (
    <span className="no-print">{elsewhereOffer}{' '}
      <button type="button" className="btn small ghost" onClick={() => onNavigate('stammdaten', PROPERTY_RENT_ELSEWHERE_TARGET)}>Am Objekt einstellen</button>
    </span>
  )
  return (
    <>
      <PageHeader context="calendar" title="Mietkonto" subtitle={PAYMENTS_SUBTITLE} actions={
          <>
            {/* Ohne Mietverhältnis führt der Leerzustand zum Anlegen; ein gesperrter Knopf ohne Grund stünde nur im Weg (#991) */}
            {tenancies.length > 0 && (
              <button
                className="btn"
                onClick={() => { formErrors.clear(); setForm(newPaymentForm(ledger, newPaymentDate(year, new Date()))) }}
                disabled={!fits}
              >
                + Zahlung anlegen
              </button>
            )}
            {/* #900: Schaden, Schlüssel, Sonstiges; auch ohne geführtes Mietkonto. */}
            {tenancies.length > 0 && (
              <button className="btn secondary" disabled={!fits} onClick={() => {
                claimErrors.clear()
                setClaimEdit({ id: null, form: emptyClaimForm(tenancies.length === 1 ? tenancies[0]?.id ?? '' : '', localToday()) })
              }}>
                + Forderung anlegen
              </button>
            )}
            {tenancies.length > 0 && <button type="button" className="btn secondary" disabled={!fits} onClick={() => setImporting(true)}>Zahlungen einlesen</button>}
            {/* #608: offene Monate in einem Schritt, mit Vorschau; Teilzahlungen bleiben bei „+ Zahlung anlegen“. Ohne
                Mietverhältnis im Jahr sagt der Leerzustand den Grund mit Weg, der gesperrte Knopf wiederholte ihn (#999). */}
            {tenancies.length > 0 && ledger?.rows.length !== 0 && (
              <>
                <button
                  className="btn secondary"
                  disabled={!ledger || !fits || markPaidBlocked !== null}
                  aria-describedby={markPaidBlocked !== null ? 'mark-paid-blocked' : undefined}
                  onClick={() => setMarkPaid(markPaidStart(year, new Date(), ledger?.rows ?? []))}
                >
                  Monate als bezahlt erfassen …
                </button>
                {markPaidBlocked !== null && <span id="mark-paid-blocked" className="muted">{markPaidBlocked}</span>}
              </>
            )}
          </>
        } />
      {importing && <PaymentImportDrawer propertyId={propertyId} onClose={() => setImporting(false)} onDone={(message, rejected) => { setImporting(false); setNotRead(notReadOf(message, rejected)); void load(); toast(message) }} />}
      {notRead && <NotReadNotice notRead={notRead} onHide={() => setNotRead(null)} />}
      {error && <NoticeBox level="error" action={error} />}
      {claimDone && (
        <div ref={claimDoneRef} className="ok no-print flex flex-wrap items-center gap-2" role="status">
          <span>{`✓ ${claimDone.text}`}</span>
          <button type="button" className="btn small secondary" onClick={() => onNavigate?.('wartung', { kind: claimDone.origin.kind, id: claimDone.origin.id })}>{claimDone.origin.label}</button>
          {doneClaim && demandCents(doneClaim) > 0 && !doneClaim.superseded && (
            <button type="button" className="btn small secondary" onClick={() => setClaimLetterFor({ tenancyId: doneClaim.tenancyId, designation: doneClaim.designation })}>
              Schreiben drucken …<span className="sr-only">{` für ${doneClaim.tenantName}, ${doneClaim.label}`}</span>
            </button>
          )}
        </div>
      )}
      {offerNext && nextPlan && nextRate && (
        <NoticeBox level="info" title="Rate noch nicht ganz bezahlt"
          action={`Die Rate vom ${dayText(nextPlan.rates[nextRate.index]?.dueOn ?? '')} (${nextPlan.tenantName}, ${nextPlan.label}) ist noch offen.`}>
          <div className="flex gap-2 flex-wrap">
            <button type="button" className="btn small secondary" disabled={preparingNext} onClick={() => void payNext()}>
              {preparingNext ? 'Wird vorbereitet …' : 'Nächste Zahlung dieser Rate erfassen'}
            </button>
            <button type="button" className="btn small secondary" disabled={preparingNext} onClick={() => setNextRate(null)}>Ausblenden</button>
          </div>
        </NoticeBox>
      )}
      {/* #762: welcher Stand? Das Mietkonto führt das Ergebnis der abgeschlossenen Abrechnung, wie es abgeschlossen wurde */}
      {undoRun && <div className="mb-6"><UndoRun key={undoRun.groupId} run={undoRun} onClose={() => setUndoRun(null)} onUndone={async (shown) => { if (shown) setUndoRun(null); await load() }} /></div>}
      <div className="no-print mb-6"><ClosedStandNotesOfYear page="mietkonto" year={year} onNavigate={onNavigate ? () => onNavigate('abrechnung') : undefined} /></div>

      {/* Das Abrechnungsjahr wählt die Seitenleiste (#346 Schritt 8). Weicht der Zeitraum vom Kalenderjahr ab, ist
          das Kalenderjahr des Mietkontos eine andere Größe und wird hier gewählt (#208). */}
      {!calendar && (
        <div className="card no-print">
          <div className="row">
            <CalendarYearSelect className="width-s" />
          </div>
          <div className="info">Die Abrechnung {label} umfasst {periodSpanText(period)}. Das Mietkonto zeigt das Kalenderjahr.</div>
        </div>
      )}

      {missingText && fits && <p className="muted">{missingText}{offerLine && ' '}{offerLine}</p>}
      {ledger && fits && (
        <div className="kpis">
          <div className="kpi">
            <div className="v">{fmtEuro(ledger.totals.sollYearCents - ledger.rows.reduce((a, r) => a + (r.rentElsewhere?.sollCents ?? 0), 0))}</div>
            <div className="l">Soll {year} (brutto){ledger.rows.some((r) => r.rentElsewhere) && ', ohne Monate im anderen Programm'}</div>
          </div>
          <div className="kpi">
            <div className="v">{fmtEuro(ledger.totals.paidYearCents)}</div>
            <div className="l">Miete eingegangen</div>
          </div>
          {hasSettlementPayments(payments, year) && (
            <div className="kpi">
              <div className="v">{fmtEuro(ledger.totals.settlementYearCents)}</div>
              <div className="l">aus der Abrechnung (gesondert)</div>
            </div>
          )}
          <div className="kpi">
            <div className="v" style={{ color: ledger.totals.openCents > 0 ? 'var(--red)' : 'var(--green)' }}>
              {fmtEuro(ledger.totals.openCents)}
            </div>
            <div className="l">offene Rückstände</div>
          </div>
          {(ledger.totals.notDemandableCents ?? 0) > 0 && (
            <div className="kpi">
              <div className="v" style={{ color: 'var(--muted)' }}>{fmtEuro(ledger.totals.notDemandableCents)}</div>
              <div className="l">nicht mehr einzeln einforderbar</div>
            </div>
          )}
        </div>
      )}

      {!missingText && fits && offerLine && <p className="muted no-print">{offerLine}</p>}

      {form && (
        <Drawer
          open
          title="Zahlung anlegen"
          onClose={() => { formErrors.clear(); setForm(null) }}
          onSubmit={() => void saving.run(savePayment)}
          busy={saving.busy}
          value={form}
          errors={formErrors}
          actions={<button className="btn" disabled={saving.busy} onClick={() => void saving.run(savePayment)}>Anlegen</button>}
        >
          {(ledger?.rows.length ?? 0) === 0 && !formNotice && <div className="info">{noRentYearText(year)}</div>}
          {formNotice && <div className="info">{formNotice}</div>}
          <div className="row">
            <label className="field">
              Art
              <select value={form.kind} onChange={(e) => {
                const kind = PAYMENT_KIND_OPTIONS.find((o) => o.value === e.target.value)?.value
                if (kind) setForm({ ...form, kind })
              }}>
                {paymentKindOptions(everyOtherClaim, form.tenancyId).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
            </label>
            <Field label="Mietverhältnis" required {...formErrors.field('tenancyId')}>
              <select value={form.tenancyId} onChange={(e) => setForm(withPaymentTenancy(form, e.target.value))}>
                <option value="">Bitte wählen</option>
                {paymentTenancyOptions(form.kind, ledger, tenancies, (id) => units.find((u) => u.id === id)?.name ?? '-', form.tenancyId).map((o) => (
                  <option key={o.value} value={o.value}>{o.label}</option>
                ))}
              </select>
            </Field>
            <Field label="Datum" required {...formErrors.field('date')}>
              <input type="date" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} />
            </Field>
            <Field label="Betrag €" required {...formErrors.field('amount')}>
              <input value={form.amount} inputMode="decimal" placeholder="z. B. 1.000,00" onChange={(e) => setForm({ ...form, amount: e.target.value })} />
            </Field>
            <Field label="Notiz">
              <input value={form.note} placeholder="z. B. Überweisung, Abrechnung 2025" onChange={(e) => setForm({ ...form, note: e.target.value })} />
            </Field>
            {/* #763: Für welche Abrechnung (§ 366 Abs. 1 BGB); gespeist aus den Posten dieses Mietverhältnisses. */}
            {form.kind === 'settlement' && (
              <Field label="Für Abrechnung" hint={SETTLEMENT_DESIGNATION_HINT}>
                <select value={form.designatedSettlement ?? ''} onChange={(e) => setForm({ ...form, designatedSettlement: e.target.value })}>
                  {settlementDesignationOptions(claims?.claims ?? [], form.tenancyId, form.designatedSettlement ?? '').map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>
              </Field>
            )}
            {/* #1035, #900: Für welche sonstige Forderung; Pflicht bei dieser Art. */}
            {form.kind === 'tenantClaim' && (
              <Field label="Für Forderung" required {...formErrors.field('designatedClaim')}>
                <select value={form.designatedClaim ?? ''} onChange={(e) => setForm({ ...form, designatedClaim: e.target.value })}>
                  {claimDesignationOptions(everyOtherClaim, form.tenancyId, form.designatedClaim ?? '').map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>
              </Field>
            )}
            {/* Nur an einer Miete (#281): Eine Zahlung aus der Abrechnung gilt dem Saldo, nicht einem Monat. */}
            {form.kind === 'rent' && (
              <MonthField label="Für Monat (laut Verwendungszweck)" value={form.designatedMonth} placeholder="kein Monat"
                hint={DESIGNATED_MONTH_HINT} start={form.date} onChange={(designatedMonth) => setForm({ ...form, designatedMonth })}
                {...formErrors.field('designatedMonth')} />
            )}
          </div>
          {paymentFormHints(form, everyOtherClaim).map((h) => <NoticeBox key={h} level="hint" action={h} />)}
        </Drawer>
      )}

      {claimEdit && (() => {
        const f = claimEdit.form
        const set = (patch: Partial<TenantClaimForm>) => setClaimEdit({ ...claimEdit, form: { ...f, ...patch } })
        const keepsLedger = recordsRent && property?.rentElsewhereFrom === undefined
        const ownDamages = damages.filter((d) => d.id === f.damageId || d.tenancyId === null || d.tenancyId === f.tenancyId)
        return (
          <Drawer
            open
            title={claimEdit.id ? 'Forderung bearbeiten' : 'Forderung anlegen'}
            onClose={() => { claimErrors.clear(); setClaimEdit(null) }}
            onSubmit={() => void saving.run(saveClaim)}
            busy={saving.busy}
            value={f}
            errors={claimErrors}
            actions={<button className="btn" disabled={saving.busy} onClick={() => void saving.run(saveClaim)}>{claimEdit.id ? 'Speichern' : 'Anlegen'}</button>}
          >
            {claimEdit.from && <div className="info">{claimEdit.from.notice}</div>}
            <div className="row">
              <Field label="Mietverhältnis" required {...claimErrors.field('tenancyId')}>
                <select value={f.tenancyId} disabled={claimEdit.id !== null} onChange={(e) => set({ tenancyId: e.target.value })}>
                  <option value="">Bitte wählen</option>
                  {!tenancies.some((t) => t.id === f.tenancyId) && f.tenancyId !== '' && <option value={f.tenancyId}>unbekanntes Mietverhältnis</option>}
                  {tenancies.map((t) => <option key={t.id} value={t.id}>{`${t.tenantName} · ${units.find((u) => u.id === t.unitId)?.name ?? '-'}`}</option>)}
                </select>
              </Field>
              <Field label="Art" required {...claimErrors.field('kind')}>
                <select value={f.kind} onChange={(e) => set({ kind: claimKindOptions(keepsLedger, f.kind).find((o) => o.value === e.target.value)?.value ?? '' })}>
                  {claimKindOptions(keepsLedger, f.kind).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>
              </Field>
              <Field label={f.kind === 'arrears' ? 'Stand am' : 'Tag der Forderung'} required {...claimErrors.field('date')}>
                <input type="date" value={f.date} onChange={(e) => set({ date: e.target.value })} />
              </Field>
              <Field label="Betrag €" required {...claimErrors.field('amount')}>
                <input value={f.amount} inputMode="decimal" placeholder="z. B. 250,00" onChange={(e) => set({ amount: e.target.value })} />
              </Field>
              <Field label="Grund" required {...claimErrors.field('reason')}>
                <input value={f.reason} placeholder="z. B. Brandfleck im Parkett, Wohnzimmer" onChange={(e) => set({ reason: e.target.value })} />
              </Field>
              {f.kind !== 'arrears' && f.kind !== '' && (
                <label className="field">
                  Schaden (optional)
                  <select value={f.damageId} onChange={(e) => set({ damageId: e.target.value })}>
                    <option value="">kein Schaden gewählt</option>
                    {f.damageId !== '' && !damages.some((d) => d.id === f.damageId) && <option value={f.damageId}>ein Schaden, den es so nicht mehr gibt</option>}
                    {ownDamages.map((d) => <option key={d.id} value={d.id}>{`${d.title} (${fmtDate(d.noticedOn)})`}</option>)}
                  </select>
                </label>
              )}
              <Field label="Notiz" {...claimErrors.field('note')}>
                <input value={f.note} onChange={(e) => set({ note: e.target.value })} />
              </Field>
            </div>
            <ClaimNumberField value={f.number} stored={claimEdit.knownNumber ?? ''} hint={CLAIM_NUMBER_HINT} self={{ tenancyId: f.tenancyId, designation: claimEdit.id === null ? null : storedClaimDesignation(claimEdit.id) }}
              taken={takenNumbers} error={claimErrors.field('number')} onChange={(number) => set({ number })} />
            {f.kind !== 'arrears' && f.kind !== '' && (
              <label className="checkline">
                <input type="checkbox" checked={f.taxable} onChange={(e) => set({ taxable: e.target.checked })} />
                Zahlungen darauf zählen in der Steuer als Einnahme
              </label>
            )}
            {f.kind !== 'arrears' && f.kind !== '' && <NoticeBox level="hint" action={CLAIM_TAX_HINT} />}
            {claimFormHints(f, elsewhereFrom, property?.rentElsewhereFrom !== undefined).map((h) => <NoticeBox key={h} level="hint" action={h} />)}
          </Drawer>
        )
      })()}

      {edit && (
        <Drawer
          open
          key={edit.payment.id}
          title="Zahlung bearbeiten"
          onClose={() => { editErrors.clear(); setEdit(null) }}
          onSubmit={() => void saving.run(saveEdit)}
          busy={saving.busy}
          value={edit.form}
          errors={editErrors}
          remove={{ onRemove: () => void deletePayment(edit.payment) }}
          actions={<button className="btn" disabled={saving.busy} onClick={() => void saving.run(saveEdit)}>Speichern</button>}
        >
          <p><strong>{tenancyName(edit.payment.tenancyId)}</strong></p>
          <div className="row">
            <Field label="Datum" required {...editErrors.field('date')}>
              <input type="date" value={edit.form.date} disabled={edit.payment.fromBank === true} onChange={(e) => setEdit({ ...edit, form: { ...edit.form, date: e.target.value } })} />
            </Field>
            <Field label="Betrag €" required {...editErrors.field('amount')}>
              <input value={edit.form.amount} inputMode="decimal" disabled={edit.payment.fromBank === true} onChange={(e) => setEdit({ ...edit, form: { ...edit.form, amount: e.target.value } })} />
            </Field>
            <Field label="Notiz">
              <input value={edit.form.note} onChange={(e) => setEdit({ ...edit, form: { ...edit.form, note: e.target.value } })} />
            </Field>
            <label className="field">
              Art
              <select value={edit.form.kind} onChange={(e) => {
                const kind = PAYMENT_KIND_OPTIONS.find((o) => o.value === e.target.value)?.value
                if (kind) setEdit({ ...edit, form: { ...edit.form, kind } })
              }}>
                {paymentKindOptions(everyOtherClaim, edit.payment.tenancyId).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
            </label>
            {edit.form.kind === 'settlement' && (
              <Field label="Für Abrechnung" hint={SETTLEMENT_DESIGNATION_HINT}>
                <select value={edit.form.designatedSettlement ?? ''} onChange={(e) => setEdit({ ...edit, form: { ...edit.form, designatedSettlement: e.target.value } })}>
                  {settlementDesignationOptions(claims?.claims ?? [], edit.payment.tenancyId, edit.form.designatedSettlement ?? '').map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>
              </Field>
            )}
            {edit.form.kind === 'tenantClaim' && (
              <Field label="Für Forderung" required {...editErrors.field('designatedClaim')}>
                <select value={edit.form.designatedClaim ?? ''} onChange={(e) => setEdit({ ...edit, form: { ...edit.form, designatedClaim: e.target.value } })}>
                  {claimDesignationOptions(everyOtherClaim, edit.payment.tenancyId, edit.form.designatedClaim ?? '').map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>
              </Field>
            )}
            {edit.form.kind === 'rent' && (
              <MonthField label="Für Monat (laut Verwendungszweck)" value={edit.form.designatedMonth} placeholder="kein Monat" hint={DESIGNATED_MONTH_HINT}
                start={edit.form.date} onChange={(designatedMonth) => setEdit({ ...edit, form: { ...edit.form, designatedMonth } })} {...editErrors.field('designatedMonth')} />
            )}
          </div>
          {paymentFormHints(edit.form, everyOtherClaim).map((h) => <NoticeBox key={h} level="hint" action={h} />)}
          {paymentEditNotes(edit.payment).map((h) => <NoticeBox key={h} level="hint" action={h} />)}
        </Drawer>
      )}

      {markPaid && (
        <Drawer
          open
          title="Monate als bezahlt erfassen"
          onClose={closeMarkPaid}
          onSubmit={() => void saving.run(createMarkPaid)}
          busy={saving.busy}
          value={markPaid}
          errors={markPaidErrors}
          actions={<button className="btn" disabled={saving.busy || !markPaidPlan || markPaidPlan.payments.length === 0} onClick={() => void saving.run(createMarkPaid)}>Anlegen</button>}
        >
          <div className="row">
            <Field label="Mietverhältnis" {...markPaidErrors.field('tenancyId')}>
              <select value={markPaid.tenancyId} onChange={(e) => changeMarkPaid({ ...markPaid, tenancyId: e.target.value })}>
                {markPaidTenancyOptions(ledger?.rows ?? []).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
            </Field>
            <MonthField label="Bis Monat" value={markPaid.through} start={`${year}-01-01`}
              onChange={(through) => changeMarkPaid({ ...markPaid, through })} {...markPaidErrors.field('through')} />
          </div>
          <p className="muted">{MARK_PAID_EXPLAIN}</p>
          {/* #888: Monate vor der ersten erfassten Zahlung; das Häkchen bleibt stehen, solange es gesetzt ist. */}
          {(markPaid.includePaidLater || (markPaidPlan?.paidLater.length ?? paidLaterSeen) > 0) && (
            <div className="field">
              <label className="checkline">
                <input type="checkbox" aria-describedby="mark-paid-later-hint" checked={markPaid.includePaidLater === true} onChange={(e) => changeMarkPaid(withPaidLater(markPaid, e.target.checked))} />{' '}
                {paidLaterLabel(markPaidPlan?.paidLater.length ?? paidLaterSeen)}
              </label>
              <small id="mark-paid-later-hint" className="muted">{PAID_LATER_EXPLAIN}</small>
            </div>
          )}
          {markPaidPlan === null ? (
            <p className={markPaidNote ? undefined : 'muted'} role="status">{markPaidNote ?? 'Die Vorschau wird nach jeder Änderung neu berechnet.'}</p>
          ) : markPaidPlan.payments.length === 0 ? (
            <p role="status">{emptyPlanText(markPaid.through, markPaidPlan.paidLater.length, property?.rentElsewhereFrom === undefined ? undefined : elsewhereFrom ?? null)}</p>
          ) : (
            <>
              {affectedText(markPaidPlan) && <NoticeBox level="warning" title="Auch andere Monate ändern sich" action={affectedText(markPaidPlan)} />}
              {unresolvedText(markPaidPlan) && <NoticeBox level="hint" action={unresolvedText(markPaidPlan)} />}
              <Table className="stacked">
                <thead>
                  <tr>
                    <th>Mietverhältnis</th>
                    <th>Monat</th>
                    <th>Datum</th>
                    <th className="num">Betrag</th>
                  </tr>
                </thead>
                <tbody>
                  {markPaidPlan.payments.map((p) => (
                    <tr key={`${p.tenancyId}/${p.month}`}>
                      <td data-label="Mietverhältnis"><TenantName tenancyId={p.tenancyId} name={p.tenantName} />{` · ${p.unitName}`}</td>
                      <td data-label="Monat">{monthLabel(p.month)}</td>
                      <td data-label="Datum">{fmtDate(p.date)}</td>
                      <td className="num" data-label="Betrag">{fmtEuro(p.amountCents)}</td>
                    </tr>
                  ))}
                </tbody>
              </Table>
              <p><strong>{`Summe: ${fmtEuro(markPaidPlan.totalCents)}`}</strong>{` in ${markPaidPlan.payments.length === 1 ? 'einer Zahlung' : `${markPaidPlan.payments.length} Zahlungen`}`}</p>
            </>
          )}
        </Drawer>
      )}

      <LoadGate state={loadState} retry={retry} what="Mietkonto und Zahlungen">
      {ledger?.rows.length === 0 && (
        <div className="card">
          <EmptyState action={onNavigate ? { label: emptyStep.label, onClick: () => onNavigate(emptyStep.tab, emptyStep.focus ?? undefined) } : null}>{emptyStep.text}</EmptyState>
        </div>
      )}

      {/* Sichtprüfung E34: einmal über den Karten statt in jeder */}
      {ledger && ledger.rows.some((r) => r.sollYearCents > 0) && (
        <>
          {arrearsList(ledger.rows).length > 0 && (
            <div className="row center no-print">
              <strong>Im Rückstand:</strong>
              {arrearsList(ledger.rows).map((a) => (
                <button key={a.tenancyId} type="button" className="btn small ghost text-red" onClick={() => {
                  accounts.show(a.tenancyId)
                  setFold((st) => ({ ...st, [a.tenancyId]: 'open' }))
                  setFocusedId(a.tenancyId)
                  scrollToFocus()
                  setFocusToggle((f) => ({ tenancyId: a.tenancyId, seq: (f?.seq ?? 0) + 1 }))
                }}>{a.label}</button>
              ))}
            </div>
          )}
          <details className="muted no-print mt-2">
            <summary>Farben und Klick auf einen Monat</summary>
            <p>Grün heißt bezahlt, Gelb teilweise bezahlt, Rot offen; gestrichelte Monate zählen noch nicht als Rückstand, gelb gestrichelte sind schon teilweise bezahlt. Unter dem Soll steht, was gezahlt und was offen ist; „gestundet“ heißt: Eine Ratenvereinbarung schiebt diesen Teil auf eine spätere Rate. Klick auf einen roten oder gelben Monat öffnet die Zahlung für diesen Monat, vorbelegt mit dem offenen Rest, dem Fälligkeitstag und dem Monat laut Verwendungszweck. Eine Zahlung ohne Monat im Verwendungszweck tilgt die älteste offene Forderung, nicht unbedingt den angeklickten Monat (§ 366 BGB).</p>
          </details>
          {/* #281: Das Konto läuft ab Beginn des Mietverhältnisses, verteilt nach § 366 BGB (Entwurf E4). */}
          <NoticeBox level="hint"
            action={<>Das Mietkonto rechnet ab Beginn des Mietverhältnisses: Ein Rückstand aus dem Vorjahr steht als Übertrag da, eine im Dezember gezahlte Januarmiete deckt den Januar. Zahlungen verteilt Mietfuchs nach der <Term id="paymentOrder">Tilgungsreihenfolge</Term>.</>}
            more={<p>Nennt der Mieter keinen Monat, tilgt eine Zahlung zuerst die offenen Vorauszahlungen, dann Kaltmiete und Pauschale, jeweils die ältesten zuerst. Beispiel: Offen sind 600 € Kaltmiete und 200 € Vorauszahlung, der Mieter zahlt 300 €. Dann sind 200 € auf die Vorauszahlung und 100 € auf die Kaltmiete angerechnet; offen bleiben 500 € Kaltmiete (BGH, Urteil vom 21.03.2018, VIII ZR 84/17, Rn. 56 und 57). Nennt er einen Monat, tragen Sie ihn an der Zahlung bei „Für Monat“ ein.</p>} />
        </>
      )}
      {accountRows.length > 0 && (
        <TableTools view={accounts} noun={{ one: 'Mietkonto', many: 'Mietkonten', none: 'Kein Mietkonto' }} searchIn="Mieter, Wohnung, Betrag" sortAlways
          list={{
            title: 'Mietkonto je Mieter', ...yearInfo,
            sections: [{ title: formerRows.length > 0 ? `Mietverhältnisse im Jahr ${year}` : null, rows: accounts.rows.filter((r) => r.row !== null) }, { title: 'Frühere Mietverhältnisse', rows: formerRows }],
            leftOut: accountsLeftOut || null,
          }} />
      )}
      {ledger && ledger.rows.length > 1 && (
        <div className="row center no-print mb-2">
          <button type="button" className="btn small ghost" onClick={() => setFold(() => toggleAll(ledger.rows.map((r) => r.tenancyId), 'open'))}>Alle öffnen</button>
          <button type="button" className="btn small ghost" onClick={() => setFold(() => toggleAll(ledger.rows.map((r) => r.tenancyId), 'closed'))}>Alle schließen</button>
        </div>
      )}
      {ledger && groupedCards(accounts, ({ row: r }) => {
        if (r === null) return null
        const noRent = noRentOf(r)
        const gap = ledger.rentGaps?.find((g) => g.tenancyId === r.tenancyId)
        const standing = rowStanding(r, ledger.asOf)
        // Fälligkeit je Karte (#334), aus den Daten des Servers.
        const due = dueLine(r, ledger.asOf)
        const carry = carryText(r, year)
        const partialLines = r.months.flatMap((mo) => {
          const text = openPartsText(mo)
          return text ? [`${MONTHS[mo.month - 1]}: ${text}`] : []
        })
        // Tolerant gegen eine Antwort ohne die Felder von #281 (älterer Server im offenen Tab), wie `settlementOnly`.
        const notes = notDemandableNotes(r.notDemandable ?? [])
        // Sichtprüfung E35: Bei Inklusivmiete gibt es keine Vorauszahlung; „0,00 €“ sähe aus wie ein fehlender Betrag.
        const inclusive = tenancies.find((t) => t.id === r.tenancyId)?.costModel === 'inclusive' && r.prepaymentYearCents === 0
        const folded = isFolded(fold, r.tenancyId, needsAttention(r, ledger.asOf, gap !== undefined))
        const bodyId = `mietkonto-${r.tenancyId}`
        return (
          <Card key={r.tenancyId} {...accounts.rowProps(r.tenancyId, focusedId === r.tenancyId ? 'focus-target' : undefined)}
            title={<><TenantName tenancyId={r.tenancyId} name={r.tenantName} /> <span className="muted normal">· {r.unitName}</span></>}
            aside={standing.kind === 'arrears' ? (
              <span className="badge red">{fmtEuro(standing.cents)} offen</span>
            ) : standing.kind === 'viaSettlement' ? (
              <span className="badge">über die Abrechnung</span>
            ) : standing.kind === 'rentUnknown' ? (
              <span className="badge">{RENT_UNKNOWN_STATUS}</span>
            ) : standing.kind === 'credit' ? (
              <span className="badge green">{fmtEuro(standing.cents)} vorausbezahlt</span>
            ) : standing.kind === 'dueAwaiting' && standing.since ? (
              <span className="badge">fällig seit {`${standing.since.slice(8, 10)}.${standing.since.slice(5, 7)}.`}</span>
            ) : standing.kind === 'deferred' ? (
              <span className="badge">{fmtEuro(standing.cents)} gestundet</span>
            ) : standing.kind === 'nothingDue' ? (
              <span className="badge">noch nichts fällig</span>
            ) : standing.kind === 'paidSoFar' ? (
              <span className="badge green">bisher bezahlt</span>
            ) : standing.kind === 'elsewhere' ? (
              <span className="badge">{fullyElsewhere(r) ? 'in einem anderen Programm' : 'nichts offen erfasst'}</span>
            ) : standing.kind === 'transferred' ? (
              <span className="badge">nach dem Übergang</span>
            ) : !noRent ? (
              <span className="badge green">vollständig bezahlt</span>
            ) : null}>

            {/* #1093 (Durchsicht S1): Vereinbarung über den Rückstand mit Gesamtbetrag, gezahlt und Rest, auch zugeklappt */}
            {(arrearsPlans ?? []).filter((p) => p.tenancyId === r.tenancyId).map((p) => (
              <p key={p.id} className={p.overdueCents > 0 ? 'text-red' : 'muted'}>{arrearsPlanLine(p, { today: year < Number(localToday().slice(0, 4)) })}</p>
            ))}
            {/* Zugeklappt eine Zeile mit dem, was man wissen muss; im Druck steht immer alles */}
            <div className="row center no-print">
              {folded && <span className="muted flex-1 min-w-64">{foldSummary(r, year)}</span>}
              <DisclosureButton open={!folded} controls={bodyId} className="btn small ghost"
                closedLabel="Monate und Beträge" openLabel="Monate und Beträge schließen"
                onToggle={() => setFold((st) => ({ ...st, [r.tenancyId]: folded ? 'open' : 'closed' }))} />
              {/* #696: nur dieser eine Mieter, als Brief; die Seite selbst druckt alle hintereinander. */}
              <button type="button" className="btn small secondary" onClick={() => setLetterFor({ tenancyId: r.tenancyId, start: 'statement' })}>
                Auszug, Stand oder Erinnerung drucken …<span className="sr-only">{`, ${r.tenantName}`}</span>
              </button>
            </div>
            <div id={bodyId} className={folded ? 'hidden print:block' : undefined}>
            {gap && <NoticeBox level="warning" action={possiblyMoreText(gap)} />}
            {noRent === 'zero' ? (
              <p className="muted">Kaltmiete mit 0 € hinterlegt, für {year} ist nichts zu zahlen.</p>
            ) : noRent ? (
              <NoticeBox level="warning">
                Keine Kaltmiete hinterlegt - unter <em>Stammdaten → Mietverhältnis bearbeiten</em> die Kaltmiete-Staffel
                eintragen, dann erscheint hier das Soll. (Reine NK-Vorauszahlungen zählen ebenfalls ins Soll.)
                Ist keine Kaltmiete vereinbart, tragen Sie 0 € ein.
              </NoticeBox>
            ) : (
              <>
                {carry && <p className={r.openingBalanceCents < 0 ? 'text-red' : 'muted'}><strong>{carry}</strong></p>}
                {ledgerStartText(r) && <p className="muted">{ledgerStartText(r)}</p>}
                {rentElsewhereText(r, year) && <p className="muted">{rentElsewhereText(r, year)}</p>}
                {rentTransferText(r) && <p className="muted">{rentTransferText(r)}</p>}
                {rentUnclaimedText(r) && <p className="muted">{rentUnclaimedText(r)}</p>}
                {due && (
                  <details className={`no-print rent-due ${due.tone === 'red' ? 'text-red' : 'muted'}`}>
                    <summary>{due.text}</summary>
                    {/* Rot ist nur die Zeile „offen seit …“, die Erklärung bleibt ruhig lesbar (UI-Durchsicht 0.17.0) */}
                    <p className="muted">{dueDetails(property?.state, dueChecked, r.dueRule)}</p>
                  </details>
                )}
                <div className="rent-grid">
                  {r.months.map((mo) => {
                    // Vor dem Beginn der Erfassung im Objekt (#281): nicht erfasst, weder bezahlt noch offen, kein Buchungsknopf.
                    const notRecorded = mo.status === 'notRecorded'
                    const notRecordedText = notRecorded && r.rentElsewhere && (r.rentElsewhere.from === null || `${year}-${String(mo.month).padStart(2, '0')}` >= r.rentElsewhere.from) ? 'in einem anderen Programm' : 'nicht erfasst'
                    // #1093: ein gestrichelter Monat mit Teilzahlung gelb gestrichelt (Gelb heißt teilweise bezahlt)
                    const cls = mo.sollCents === 0 || notRecorded ? 'none' : `${mo.status}${tilePaidPart(mo) ? ' text-amber border-amber' : ''}`
                    const partial = shareText(mo)
                    const later = paidLaterText(mo)
                    const parts = openPartsText(mo)
                    // Nicht mehr einzeln einforderbar (E5): gedämpft gekennzeichnet; der Status bleibt, was die Zahlungen sagen.
                    const via = (mo.notDemandableCents ?? 0) > 0 ? 'Vorauszahlung: über die Abrechnung' : null
                    const dueText = monthDueText(mo)
                    const deferred = deferredText(mo)
                    // #1093: gezahlt, offen und gestundet sichtbar in der Kachel, nicht nur im Titel
                    const amounts = tileAmounts(mo)
                    // Umsatzsteuer (#316, S1-5): nur bei einem Mietverhältnis mit Steuerstaffel und Steuer im Monat.
                    const vatText = (mo.sollVatCents ?? 0) !== 0 ? `davon USt ${fmtEuro(mo.sollVatCents ?? 0)}` : null
                    const extra = [vatText, parts, deferred, later, via, dueText].filter((x) => x !== null).join(' · ')
                    const detail = mo.sollCents === 0 ? (isAfterTransfer(r, year, mo.month) ? 'nach dem Übergang' : 'kein Mietverhältnis') : notRecorded ? `Soll ${fmtEuro(mo.sollCents)} · ${mo.paidCents > 0 ? `gezahlt ${fmtEuro(mo.paidCents)}, der Rest ` : ''}${notRecordedText}` : `Soll ${fmtEuro(mo.sollCents)}${partial ? ` (${partial})` : ''} · gezahlt ${fmtEuro(mo.paidCents)}${mo.status === 'notDue' ? ' · zählt noch nicht als Rückstand' : ''}${extra ? ` · ${extra}` : ''}`
                    const content = (
                      <>
                        <span className="m">{MONTHS[mo.month - 1]}</span>
                        <span className="a">{mo.sollCents === 0 ? '-' : fmtEuro(mo.sollCents)}</span>
                        {partial && mo.sollCents !== 0 && <span className="m">{partial}</span>}
                        {notRecorded && mo.sollCents !== 0 && (notRecordedText === 'nicht erfasst' ? <span className="m">nicht erfasst</span> : <span className="a">anderswo</span>)}
                        {later && <span className="m">{later}</span>}
                        {via && !amounts.some((x) => x.label === 'über die Abrechnung') && <span className="a">über die Abrechnung</span>}
                        {amounts.map((x) => <span key={x.label} className="a">{`${x.label} ${fmtEuro(x.cents)}`}</span>)}
                        {deferred && amounts.length === 0 && <span className="m">gestundet</span>}
                      </>
                    )
                    // Ein Monat mit offenem Rest ist ein Knopf, damit er auch per Tastatur die Zahlung
                    // öffnet; der Zusatz steht unsichtbar hinter dem sichtbaren Text (WCAG 2.5.3).
                    // Später bezahlt (`paidLaterOn`): nichts mehr zu buchen, also kein Knopf (Durchsicht, Befund 4).
                    if (!notRecorded && !mo.paidLaterOn && mo.sollCents - mo.paidCents > 0) {
                      return (
                        <button
                          type="button"
                          key={mo.month}
                          className={`rent-month ${cls}`}
                          title={detail}
                          onClick={() => bookMonth(r.tenancyId, mo)}
                        >
                          {content}
                          {/* Was die Kachel schon sichtbar nennt (#1093), wiederholt der Zusatz nicht; die Herkunft der Stundung schon */}
                          <span className="sr-only">{`: ${[
                            amounts.length > 0 ? null : `gezahlt ${fmtEuro(mo.paidCents)}`,
                            mo.status === 'notDue' ? 'zählt noch nicht als Rückstand' : null,
                            parts,
                            deferred && amounts.length > 0 ? 'gestundet durch die Ratenvereinbarung' : deferred,
                            via, dueText, 'Zahlung anlegen',
                          ].filter((x) => x !== null).join(', ')}`}</span>
                        </button>
                      )
                    }
                    // Bezahlt (#1004): führt zu den Zahlungen des Jahres, die ihn tilgen; eine aus dem Vorjahr steht nicht in der Liste
                    const listed = cls === 'paid' ? (mo.paymentIds ?? []).filter((id) => yearPayments.some((p) => p.id === id)) : []
                    if (listed.length > 0) {
                      return (
                        <button type="button" key={mo.month} className={`rent-month ${cls} cursor-pointer`} title={detail}
                          onClick={() => { paymentView.reveal(); for (const id of listed) paymentView.pin(id); setShownPayments((s) => ({ ids: listed, seq: s.seq + 1 })) }}>
                          {content}
                          <span className="sr-only">{`: bezahlt${dueText ? `, ${dueText}` : ''}, zu den Zahlungen`}</span>
                        </button>
                      )
                    }
                    return (
                      <div key={mo.month} className={`rent-month ${cls}`} title={detail}>
                        {content}
                        {dueText && <span className="sr-only">{`, ${dueText}`}</span>}
                      </div>
                    )
                  })}
                </div>
                {/* Was an teilweise bezahlten Monaten offen ist (#281, E4): die Reihenfolge der Tilgung sichtbar. */}
                {partialLines.length > 0 && <p className="muted">{partialLines.join('; ')}</p>}
                <Table>
                  <tbody>
                    <tr>
                      <td>Kaltmiete (netto)</td>
                      <td className="num">{fmtEuro(r.baseRentYearCents)}</td>
                    </tr>
                    <tr>
                      <td>NK-Vorauszahlung</td>
                      <td className="num">{inclusive ? <span className="muted">in der Miete enthalten</span> : fmtEuro(r.prepaymentYearCents)}</td>
                    </tr>
                    {r.heatingPrepaymentYearCents !== undefined && (
                      <tr>
                        <td>Heizvorauszahlung</td>
                        <td className="num">{fmtEuro(r.heatingPrepaymentYearCents)}</td>
                      </tr>
                    )}
                    {r.flatRateYearCents > 0 && (
                      <tr>
                        <td>NK-Pauschale (ohne Abrechnung)</td>
                        <td className="num">{fmtEuro(r.flatRateYearCents)}</td>
                      </tr>
                    )}
                    {r.parkingRentYearCents !== undefined && (
                      <tr>
                        <td>Stellplatz (eigener Posten, ohne Abrechnung)</td>
                        <td className="num">{fmtEuro(r.parkingRentYearCents)}</td>
                      </tr>
                    )}
                    <tr>
                      <td><strong>Soll {year} (brutto)</strong></td>
                      <td className="num"><strong>{fmtEuro(r.sollYearCents)}</strong></td>
                    </tr>
                    {r.rentElsewhere && r.rentElsewhere.sollCents > 0 && (
                      <tr>
                        <td>davon in Monaten im anderen Programm</td>
                        <td className="num">{fmtEuro(r.sollYearCents - ownSollCents(r))}</td>
                      </tr>
                    )}
                    {r.sollVatCents !== undefined && (
                      <tr>
                        <td>davon Umsatzsteuer im Soll</td>
                        <td className="num">{fmtEuro(r.sollVatCents)}</td>
                      </tr>
                    )}
                    <tr>
                      <td>Miete eingegangen</td>
                      <td className="num">{fmtEuro(r.paidYearCents)}</td>
                    </tr>
                    {r.paidVatCents !== undefined && (
                      <tr>
                        <td>davon Umsatzsteuer im Gezahlten</td>
                        <td className="num">{fmtEuro(r.paidVatCents)}</td>
                      </tr>
                    )}
                    {hasSettlementPayments(payments, year, r.tenancyId) && (
                      <tr>
                        <td>Abrechnung (Nachzahlung/Guthaben), gesondert</td>
                        <td className="num">{fmtEuro(r.settlementYearCents)}</td>
                      </tr>
                    )}
                    {/* Zeilenende (#281, E4): Endsaldo zum 31.12., darunter getrennt Rückstand und nicht mehr einzeln
                        einforderbarer Teil. */}
                    {closingLines(r, year).map((line) => (
                      <tr key={line.label}>
                        <td>{line.label === `Stand 31.12.${year}` ? <strong>{line.label}</strong> : line.label}</td>
                        <td className="num" style={{ color: line.tone === 'red' ? 'var(--red)' : line.tone === 'green' ? 'var(--green)' : 'var(--muted)' }}>
                          {fmtEuro(line.cents)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </Table>
                {r.rentUnknown && !gap && <NoticeBox level="warning" action={`${rentUnknownText(r.arrearsCents)} ${RENT_UNKNOWN_FIX}`} />}
                {notes.map((n) => <NoticeBox key={n.text} level={n.level} action={n.text} />)}
                {/* #790, fünfte Durchsicht S3: Ein Teil des Rückstands ist die nachgezahlte Vorauszahlung, die die Abrechnung
                    zurückgibt; ihn zu mahnen, verlangte dasselbe Geld zweimal. */}
                {r.arrearsCents > 0 && claims && (() => {
                  const note = arrearsOffsetNote(claims.claims, r.tenancyId, ledger.year, new Date().getFullYear())
                  return note ? <NoticeBox level="hint" action={note} /> : null
                })()}
                {/* #890, Durchsicht M1: Stellplatz mit Umsatzsteuer an einer Einheit, die kein Stellplatz ist. */}
                {parkingNotParkingNote(r) !== null && <NoticeBox level="warning" action={parkingNotParkingNote(r) ?? ''} />}
                {/* #1013, Durchsicht S2: eine Aufrechnung gegen einen beim Versand schon bezahlten Monat. */}
                {offsetMissedText(r.offsetMissed ?? []) !== null && <NoticeBox level="warning" action={offsetMissedText(r.offsetMissed ?? []) ?? ''} />}
                {(r.designatedOutside?.length ?? 0) > 0 && (
                  <NoticeBox level="hint" action={`Bei ${r.designatedOutside?.length === 1 ? 'einer Zahlung' : `${r.designatedOutside?.length} Zahlungen`} liegt der Monat laut Verwendungszweck außerhalb des Mietverhältnisses oder vor dem Beginn des Mietkontos; Mietfuchs verteilt sie deshalb nach der gesetzlichen Reihenfolge. Prüfen Sie Beginn und Ende des Mietverhältnisses oder den Monat an der Zahlung.`} />
                )}
              </>
            )}
            </div>
          </Card>
        )
      }, { rows: accounts.rows.filter((r) => r.row !== null) })}

      {ledger && (ledger.settlementOnly ?? []).some((r) => accounts.isShown(r.tenancyId)) && (
        <Card title="Abrechnung früherer Mietverhältnisse">
          <p className="muted">Nachzahlungen und Guthaben aus der Abrechnung, gezahlt im Jahr {year}, für Mietverhältnisse, die in diesem Jahr nicht mehr bestanden.</p>
          <Table>
            <tbody>
              {ledger.settlementOnly.filter((r) => accounts.isShown(r.tenancyId)).map((r) => (
                <tr key={r.tenancyId}>
                  <td><TenantName tenancyId={r.tenancyId} name={r.tenantName} /> <span className="muted">· {r.unitName}</span></td>
                  <td className="num">{fmtEuro(r.settlementYearCents)}</td>
                </tr>
              ))}
            </tbody>
          </Table>
        </Card>
      )}

      {/* Ein Rückstand eines Ausgezogenen verschwindet nicht (#281, E2). */}
      {ledger && (ledger.carriedOnly ?? []).some((r) => accounts.isShown(r.tenancyId)) && (
        <Card title="Offene Salden früherer Mietverhältnisse">
          <p className="muted">Mietverhältnisse, die vor {year} endeten und zum 31.12.{year} noch offen sind.</p>
          {(ledger.carriedOnly ?? []).filter((r) => accounts.isShown(r.tenancyId)).map((r) => (
            <div key={r.tenancyId}>
              <p><TenantName tenancyId={r.tenancyId} name={r.tenantName} />, {carriedRest(r)} <span className="muted">· {r.unitName}</span></p>
              {/* Eine Karte haben sie in diesem Jahr nicht; der Stand (#1140) öffnet sich deshalb von hier. */}
              <div className="no-print flex gap-2 flex-wrap">
                {r.openCents > 0 && (
                  <button type="button" className="btn small secondary" onClick={() => setLetterFor({ tenancyId: r.tenancyId, start: 'reminder' })}>
                    Zahlungserinnerung drucken …<span className="sr-only">{`, ${r.tenantName}`}</span>
                  </button>
                )}
                <button type="button" className="btn small secondary" onClick={() => setLetterFor({ tenancyId: r.tenancyId, start: 'standing' })}>
                  Stand drucken …<span className="sr-only">{`, ${r.tenantName}`}</span>
                </button>
              </div>
              {notDemandableNotes(r.notDemandable ?? []).map((n) => <NoticeBox key={n.text} level={n.level} action={n.text} />)}
              {(ledger.rentGaps ?? []).filter((g) => g.tenancyId === r.tenancyId).map((g) => <NoticeBox key={g.from} level="warning" action={possiblyMoreText(g)} />)}
            </div>
          ))}
        </Card>
      )}

      {/* #1297: nach dem Konto ausgeglichen, es kann aber etwas offen sein, weil Kaltmiete fehlt */}
      {ledger && uncertainFormer.length > 0 && (
        <Card title="Möglicher Rückstand früherer Mietverhältnisse">
          <p className="muted">Mietverhältnisse, die vor {year} endeten. In den Rückständen ist nichts davon gezählt.</p>
          {uncertainFormer.map((g) => (
            <div key={g.tenancyId}>
              <p><TenantName tenancyId={g.tenancyId} name={g.tenantName} />, {`ausgezogen am ${fmtDate(g.end)}`} <span className="muted">· {g.unitName}</span></p>
              <NoticeBox level="warning" action={possiblyMoreText(g)} />
            </div>
          ))}
        </Card>
      )}

      {/* #1288: ein Guthaben aus zu viel gezahlter Miete ebenso */}
      {ledger && (ledger.creditOnly ?? []).some((r) => accounts.isShown(r.tenancyId)) && (
        <Card title="Zu viel gezahlte Miete früherer Mietverhältnisse">
          <p className="muted">Mietverhältnisse, die vor {year} endeten.{!canRefund && <span className="no-print"> Eine Rückzahlung erfassen Sie im Mietkonto {currentYear}.</span>}</p>
          {(ledger.creditOnly ?? []).filter((r) => accounts.isShown(r.tenancyId)).map((r) => (
            <div key={r.tenancyId}>
              <p><TenantName tenancyId={r.tenancyId} name={r.tenantName} />, {creditRest(r)} <span className="muted">· {r.unitName}</span></p>
              {canRefund && (
                <button type="button" className="btn small secondary no-print" disabled={!fits} onClick={() => { formErrors.clear(); setForm(rentRefundForm(r, localToday())); setFormNotice(RENT_REFUND_NOTICE) }}>
                  Rückzahlung erfassen<span className="sr-only">{`, ${r.tenantName}`}</span>
                </button>
              )}
            </div>
          ))}
        </Card>
      )}

      {/* #763: Nachzahlung und Guthaben jeder abgeschlossenen Abrechnung mit Stand, auch für ausgezogene Mieter. Ohne
          Posten im Jahr fehlt die Karte. Sie steht unter den Mietkonten (zuerst, wer im Rückstand ist) und klappt nicht ein (#765): Sie ist eine
          Tabelle mit einer Zeile je Posten, also schon kurz, und sie fehlt, sobald im Jahr nichts dazu steht. */}
      {/* Jahr und Posten aus den GELADENEN Daten (#758): Solange das gewählte Jahr noch lädt, zeigt die Karte das Jahr des
          gezeigten Mietkontos und ist wie alles im Gate nicht bedienbar; die Knöpfe fragen zusätzlich `fits`. */}
      {ledger && (() => {
        const shown = yearSettlementClaims
        const loose = looseStatements
        if (shown.length === 0 && loose.length === 0) {
          if (!claimsWanted && !claimsJumped) return null
          return (
            <Card title="Nachzahlungen und Guthaben aus Abrechnungen" {...jumpAt('settlementClaims')}>
              {claims
                ? <p className="muted">Im Jahr {ledger.year} keine offenen Posten aus abgeschlossenen Abrechnungen.</p>
                : <p className="muted">Die Posten aus abgeschlossenen Abrechnungen ließen sich nicht laden. Bitte laden Sie die Seite neu.</p>}
            </Card>
          )
        }
        return (
          <Card title="Nachzahlungen und Guthaben aus Abrechnungen" {...jumpAt('settlementClaims')}>
            <p className="muted">Ergebnis jeder abgeschlossenen Abrechnung; ein <Term id="settlementClaim">Posten</Term> bleibt offen, bis Zahlungen der Art „Abrechnung“ ihn ausgleichen.</p>
            <TableTools view={settlementView} noun={{ one: 'Posten', many: 'Posten', none: 'Kein Posten' }} searchIn="Mieter, Abrechnung, Betrag" list={{ title: 'Nachzahlungen und Guthaben aus Abrechnungen', ...yearInfo, leftOut: loosePaymentsText(looseStatements, UNASSIGNED) }} />
            <div hidden={settlementView.noMatch}>
              <Table className="stacked" aria-label="Nachzahlungen und Guthaben aus Abrechnungen">
                <thead>
                  <tr>
                    <SortHeader view={settlementView} column="tenant">Mieter</SortHeader>
                    <SortHeader view={settlementView} column="statement">Abrechnung</SortHeader>
                    <SortHeader view={settlementView} column="due" className="num">Ergebnis</SortHeader>
                    <SortHeader view={settlementView} column="status">Stand</SortHeader>
                    <th><span className="sr-only">Aktionen</span></th>
                  </tr>
                </thead>
                <tbody>
                  {groupedRows(settlementView, 5, (c) => {
                    const v = claimView(c)
                    // Heute, nicht der 31.12. des gezeigten Jahres: Eine Zahlung zählt für die Abrechnung erst nach dem Ende ihres
                    // Zeitraums (Durchgang im Browser: am 31.12.2025 gebucht, glich sie die Abrechnung 2025 nicht aus).
                    const form = claimPaymentForm(c, localToday())
                    // Ohne Karte in diesem Jahr (davor ausgezogen) ist der Posten der einzige Weg zum Stand (#1140).
                    const noCard = !ledger.rows.some((r) => r.tenancyId === c.tenancyId) && tenancies.some((t) => t.id === c.tenancyId)
                    return (
                      <tr key={c.key} {...settlementView.rowProps(c.key)}>
                        <td data-label="Mieter"><TenantName tenancyId={c.tenancyId} name={c.tenantName} /> <span className="muted">· {c.unitName}</span></td>
                        <td data-label="Abrechnung">{v.meta}{v.later && <><br /><span className="muted">{v.later}</span></>}{v.paid && <><br /><span className="muted">{v.paid}</span></>}{v.offset && <><br /><span className="muted">{v.offset}</span></>}{v.installment && <><br /><span className="muted">{v.installment}</span></>}
                          {/* K2 der Durchsicht: Jede Zahlung zum Posten öffnet ihr Fenster, auch wenn sie in einem anderen Jahr steht. */}
                          {c.payments.map((cp) => {
                            const pay = payments.find((x) => x.id === cp.paymentId)
                            return pay ? (
                              <div key={cp.paymentId}>
                                <button type="button" className="btn small ghost" disabled={!fits} onClick={() => { editErrors.clear(); settlementView.pin(c.key); setEdit({ payment: pay, form: paymentToForm(pay) }) }}>
                                  {`Zahlung vom ${fmtDate(cp.date)} bearbeiten …`}<span className="sr-only">{` (${c.tenantName}, ${c.label})`}</span>
                                </button>
                              </div>
                            ) : null
                          })}
                        </td>
                        <td className="num" data-label="Ergebnis">{v.result}</td>
                        <td data-label="Stand"><span className={`badge${v.badge.tone === 'red' ? ' red' : v.badge.tone === 'green' ? ' green' : ''}`}>{v.badge.text}</span></td>
                        <td data-label={form || remindable(c) || noCard ? 'Aktionen' : undefined}>
                          <div className="flex gap-2 flex-wrap">
                            {form && <button type="button" className="btn small secondary" disabled={!fits} onClick={() => { formErrors.clear(); settlementView.pin(c.key); setForm(form) }}>Zahlung anlegen<span className="sr-only">{` für ${c.tenantName}, ${c.label}`}</span></button>}
                            {remindable(c) && <button type="button" className="btn small secondary" disabled={!fits} onClick={() => setReminder(c)}>Zahlungserinnerung drucken …<span className="sr-only">{` an ${c.tenantName}`}</span></button>}
                            {noCard && <ActionMenu context={`${c.tenantName}, ${c.label}`} items={[{ id: 'standing', label: 'Stand drucken …', reason: null }]} onSelect={() => setLetterFor({ tenancyId: c.tenancyId, start: 'standing' })} />}
                          </div>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </Table>
            </div>
            {loose.map((u) => <NoticeBox key={`${u.paymentId}-${u.cents}`} level="hint" action={unassignedText(u)} />)}
            {offsetHints(shown).map((h) => <NoticeBox key={h} level="hint" action={h} />)}
          </Card>
        )
      })()}

      {letterFor && ledger && (() => {
        const t = tenancies.find((x) => x.id === letterFor.tenancyId)
        return t ? (
          <RentLetterDrawer key={`${letterFor.tenancyId}-${letterFor.start}`} tenancy={t} year={ledger.year} property={property ?? null} unit={units.find((u) => u.id === t.unitId) ?? null} units={units} start={letterFor.start}
            claims={claims ? claimsForYear(claims.claims, ledger.year, Number(localToday().slice(0, 4))) : []} qrDefault={settings?.printPaymentQr === true}
            landlord={effectiveLandlord(property ?? null, settings ?? { landlordName: '', iban: '', paymentDeadlineDays: 30, landlordAddress: '', landlordContact: '' })}
            {...(onNavigate ? { onRentElsewhere: () => { setLetterFor(null); onNavigate('stammdaten', PROPERTY_RENT_ELSEWHERE_TARGET) } } : {})}
            onClose={() => setLetterFor(null)} />
        ) : null
      })()}

      {claimLetterFor && otherClaims && (() => {
        const t = tenancies.find((x) => x.id === claimLetterFor.tenancyId)
        return t ? (
          <ClaimLetterDrawer key={`${claimLetterFor.tenancyId}-${claimLetterFor.designation}`} tenancy={t} first={claimLetterFor.designation} claims={otherClaims.claims}
            property={property ?? null} unit={units.find((u) => u.id === t.unitId) ?? null} units={units} qrDefault={settings?.printPaymentQr === true}
            landlord={effectiveLandlord(property ?? null, settings ?? { landlordName: '', iban: '', paymentDeadlineDays: 30, landlordAddress: '', landlordContact: '' })}
            onSaved={() => void load().catch(() => { /* gespeichert ist gespeichert; die Liste zieht beim nächsten Laden nach */ })} onClose={() => setClaimLetterFor(null)} />
        ) : null
      })()}

      {reminder && (() => {
        const t = tenancies.find((x) => x.id === reminder.tenancyId)
        return t ? (
          <SettlementReminderDrawer claim={reminder} creditNote={reminderCreditNote(claims?.claims ?? [], reminder)} tenancy={t} property={property ?? null} unit={units.find((u) => u.id === t.unitId) ?? null} units={units} onClose={() => setReminder(null)}
            landlord={effectiveLandlord(property ?? null, settings ?? { landlordName: '', iban: '', paymentDeadlineDays: 30, landlordAddress: '', landlordContact: '' })} />
        ) : null
      })()}

      {/* #1035, #900: sonstige Forderungen gegen den Mieter, auch ohne geführtes Mietkonto. Ohne Forderung im Jahr fehlt die Karte. */}
      {ledger && otherClaims && (() => {
        const shown = yearOtherClaims
        const stale = staleClaims
        if (shown.length === 0 && stale.length === 0) return null
        return (
          <Card title="Sonstige Forderungen" {...jumpAt('tenantClaims')}>
            <p className="muted">{otherClaimsIntro(shown)}</p>
            {(!recordsRent || property?.rentElsewhereFrom !== undefined) && <p className="muted">{noLedgerText(elsewhereFrom)}</p>}
            {shown.length > 0 && (
              <>
                <TableTools view={otherClaimsView} noun={{ one: 'Forderung', many: 'Forderungen', none: 'Keine Forderung' }} searchIn="Mieter, Forderung, Betrag" list={{ title: 'Sonstige Forderungen', ...yearInfo, leftOut: loosePaymentsText(staleClaims, STALE) }} />
                <div hidden={otherClaimsView.noMatch}>
                  <Table className="stacked" aria-label="Sonstige Forderungen">
                    <thead>
                      <tr>
                        <SortHeader view={otherClaimsView} column="tenant">Mieter</SortHeader>
                        <SortHeader view={otherClaimsView} column="claim">Forderung</SortHeader>
                        <SortHeader view={otherClaimsView} column="amount" className="num">Betrag</SortHeader>
                        <SortHeader view={otherClaimsView} column="status">Stand</SortHeader>
                        <th><span className="sr-only">Aktionen</span></th>
                      </tr>
                    </thead>
                    <tbody>
                      {groupedRows(otherClaimsView, 5, (c) => {
                        const v = claimRowView(c)
                        const pay = claimPaymentFormOf(c, localToday())
                        // Wer im gezeigten Jahr keine Karte hat, kommt nur hier an seinen Stand (wie bei den Abrechnungsposten)
                        const noCard = !ledger.rows.some((r) => r.tenancyId === c.tenancyId) && tenancies.some((t) => t.id === c.tenancyId)
                        const { claimId } = c
                        const rare: MenuItem<'standing' | 'delete'>[] = [
                          ...(noCard ? [{ id: 'standing' as const, label: 'Stand drucken …', reason: null }] : []),
                          ...(claimId !== undefined ? [{ id: 'delete' as const, label: 'Löschen …', reason: fits ? null : 'Das Mietkonto wird noch geladen.', danger: true }] : []),
                        ]
                        return (
                          <tr key={claimKey(c)} {...otherClaimsView.rowProps(claimKey(c), shownClaim.key === claimKey(c) ? 'focus-target' : undefined)} data-claim={claimKey(c)} tabIndex={-1}>
                            <td data-label="Mieter"><TenantName tenancyId={c.tenancyId} name={c.tenantName} /> <span className="muted">· {c.unitName}</span></td>
                            <td data-label="Forderung">{c.label}{c.number !== undefined && <><br /><span className="muted">Nummer {c.number}</span></>}{v.paid && <><br /><span className="muted">{v.paid}</span></>}{c.superseded && <><br /><span className="muted">{SUPERSEDED_TEXT}</span></>}{v.installment && <><br /><span className="muted">{v.installment}</span></>}{c.dateUnreadable && <><br /><span>{unreadableClaimText(c)}</span></>}<ClaimLimitationNote limitation={c.limitation} inRates={c.installmentPlanId !== undefined} today={localToday()} /></td>
                            <td className="num" data-label="Betrag">{v.amount}</td>
                            <td data-label="Stand"><span className={`badge${v.badge.tone === 'red' ? ' red' : v.badge.tone === 'green' ? ' green' : ''}`}>{v.badge.text}</span></td>
                            <td data-label={pay || c.claimId || c.openCents > 0 || rare.length > 0 ? 'Aktionen' : undefined}>
                              {demandCents(c) > 0 && !c.superseded && !c.dateUnreadable && <><button type="button" className="btn small secondary" onClick={() => setClaimLetterFor({ tenancyId: c.tenancyId, designation: c.designation })}>Schreiben drucken …<span className="sr-only">{` für ${c.tenantName}, ${c.label}`}</span></button>{' '}</>}
                              {pay && <button type="button" className="btn small secondary" disabled={!fits} onClick={() => { formErrors.clear(); otherClaimsView.pin(claimKey(c)); setForm(pay) }}>{c.openCents < 0 ? 'Erstattung anlegen' : 'Zahlung anlegen'}<span className="sr-only">{` für ${c.tenantName}, ${c.label}`}</span></button>}
                              {claimId !== undefined && <>{' '}<button type="button" className="btn small secondary" disabled={!fits} aria-label={`${c.label} bearbeiten`} onClick={() => { claimErrors.clear(); otherClaimsView.pin(claimKey(c)); setClaimEdit({ id: claimId, form: claimFormOf(c), knownNumber: c.number ?? '' }) }}>✎ Bearbeiten</button></>}
                              {rare.length > 0 && <>{' '}<ActionMenu context={`${c.tenantName}, ${c.label}`} items={rare} onSelect={(id) => { if (id === 'standing') setLetterFor({ tenancyId: c.tenancyId, start: 'standing' }); else if (claimId !== undefined) void deleteClaim(claimId, c.label) }} /></>}
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </Table>
                </div>
              </>
            )}
            {stale.map((x) => <NoticeBox key={x.paymentId} level="hint" title={`Zahlung vom ${fmtDate(x.date)} über ${fmtEuro(x.cents)} (${tenancyName(x.tenancyId)})`} action={STALE_CLAIM_TEXT} />)}
          </Card>
        )
      })()}

      <Card title={<>Zahlungseingänge {year}</>}>
        {yearPayments.length === 0 ? (
          <div className="empty">Noch keine Zahlungen für {year} erfasst. {property?.rentElsewhereFrom !== undefined && `${year}-12` >= property.rentElsewhereFrom ? 'Die Mieten ziehen Sie in einem anderen Programm ein; hier brauchen Sie keine zu erfassen.' : <>Oben rechts mit „+ Zahlung anlegen“; zahlen die Mieter pünktlich, alle Monate mit „Monate als bezahlt erfassen …“ in einem Schritt.</>}</div>
        ) : (
          <>
          {/* #1051: Suche und Chips gleich unter dem Kopf der Karte wie auf den anderen Seiten */}
          <TableTools view={paymentView} noun={{ one: 'Zahlung', many: 'Zahlungen', none: 'Keine Zahlung' }} searchIn="Mieter, Notiz, Betrag, Monat"
            list={{ title: 'Zahlungseingänge', context: [{ label: 'Jahr', value: String(year) }], tag: String(year) }} />
          {/* „Für Monat“ (#281): leer heißt nach gesetzlicher Reihenfolge; die Hilfe steht einmal über der Tabelle. */}
          <p className="muted">{`Für Monat: ${DESIGNATED_MONTH_HINT} Leer heißt: nach gesetzlicher Reihenfolge.`}</p>
          <div hidden={paymentView.noMatch}>
          <Table className="stacked">
            <thead>
              <tr>
                <SortHeader view={paymentView} column="date">Datum</SortHeader>
                <SortHeader view={paymentView} column="tenancy">Mieter</SortHeader>
                <SortHeader view={paymentView} column="kind">Art</SortHeader>
                <th>Für Monat</th>
                <th>Notiz</th>
                <SortHeader view={paymentView} column="amount" className="num">Betrag</SortHeader>
                <th className="no-print"></th>
              </tr>
            </thead>
            <tbody>
              {groupedRows(paymentView, 7, (p) => (
                <PaymentRow key={p.id} payment={p} hidden={!paymentView.isShown(p.id)} onDirty={onPaymentDirty} tenancyName={tenancyName(p.tenancyId)} onSaved={load} shown={shownPayments.ids.includes(p.id)}
                  settlementLabel={p.designatedSettlement ? claims?.claims.find((c) => c.designation === p.designatedSettlement && c.tenancyId === p.tenancyId)?.label ?? null : null}
                  claimText={claimTargetText(otherClaims, p)}
                  stale={claims?.staleDesignations.some((x) => x.paymentId === p.id) ?? false} onDelete={deletePayment} onEdit={(x, rowDraft, discardRowDraft) => { paymentView.pin(x.id); editErrors.clear(); setEdit({ payment: x, form: { ...paymentToForm(x), kind: rowDraft.kind, designatedMonth: rowDraft.month }, discardRowDraft }) }}
                  outside={ledger?.rows.some((r) => r.designatedOutside?.includes(p.id)) ?? false} />
              ))}
            </tbody>
          </Table>
          </div>
          </>
        )}
      </Card>
      </LoadGate>
    </>
  )
}

// Eine Zeile der Zahlungseingänge (#281, #309): Art und Monat laut Verwendungszweck sind ein Entwurf mit „Speichern“
// und „Verwerfen“, wie die übrigen Auswahlfelder; nichts speichert beim Anklicken. Eine Umstellung der Art fragt vor dem
// Speichern (kindChangeQuestion), denn sie verschiebt den Betrag zwischen den Monaten und „gesondert“. Gesendet wird nur,
// was sich geändert hat (paymentChangeBody).
function PaymentRow({ payment: p, tenancyName, outside, settlementLabel = null, claimText = '', stale = false, shown = false, hidden = false, onDirty, onSaved, onDelete, onEdit }: {
  payment: PaymentListItem
  // #1051: passt nicht zu Suche oder Filter (ausgeblendet, nicht ausgehängt: der Entwurf bleibt)
  hidden?: boolean
  // Meldet einen offenen Entwurf, damit die Zeile sichtbar bleibt
  onDirty?: (id: string, dirty: boolean) => void
  // Hervorgehoben, weil ein bezahlter Monat zu ihr geführt hat (#1004)
  shown?: boolean
  tenancyName: string
  // #763: die bestimmte Abrechnung einer Zahlung der Art „Abrechnung“, und ob es sie nicht mehr gibt (wieder geöffnet).
  settlementLabel?: string | null
  // #1035, #900: die bestimmte sonstige Forderung einer Zahlung der Art „Forderung“; `null`, wenn es sie nicht mehr gibt.
  claimText?: string
  stale?: boolean
  // Der Monat laut Verwendungszweck liegt außerhalb des Mietverhältnisses (wirkt wie keine Bestimmung).
  outside: boolean
  onSaved: () => Promise<unknown>
  onDelete: (p: PaymentListItem) => void
  onEdit: (p: PaymentListItem, rowDraft: PaymentDraft, discardRowDraft: () => void) => void
}) {
  const confirm = useConfirm()
  const toast = useToast()
  const propertyId = useOptionalProperty()?.property?.id
  const saved: PaymentDraft = { kind: p.kind, month: p.designatedMonth ?? '' }
  const draft = useDraft(saved, { scope: p.id })
  const value = draft.value
  const what = `Zahlung vom ${fmtDate(p.date)}`
  const dirty = draft.dirty
  useEffect(() => {
    onDirty?.(p.id, dirty)
    return () => onDirty?.(p.id, false)
  }, [onDirty, p.id, dirty])
  async function save(v: PaymentDraft): Promise<unknown> {
    const built = paymentChangeBody(p, v)
    if ('problem' in built) throw new Error(built.problem)
    if (built.body.kind !== undefined) {
      const ok = await confirm({ ...kindChangeQuestion(p, built.body.kind, fmtDate(p.date)), confirmLabel: 'Art umstellen' })
      if (!ok) return keepDraft
    }
    if (Object.keys(built.body).length === 0) return undefined
    await api(withProperty(`/api/payments/${p.id}`, propertyId), { method: 'PUT', body: JSON.stringify(built.body) })
    await onSaved()
    toast(built.body.kind !== undefined
      ? `${what} ist jetzt „${PAYMENT_KIND_OPTIONS.find((o) => o.value === built.body.kind)?.label ?? built.body.kind}“.`
      : `${what} gespeichert.`)
    return undefined
  }
  return (
    // Mittig, weil die Auswahl „Art“ höher ist als eine Textzeile: oben ausgerichtet stand der Text über ihrer Mitte
    // (N6 aus #341)
    <tr className={`*:align-middle${shown ? ' focus-target' : ''}${hidden ? ' hidden' : ''}`} hidden={hidden || undefined} data-payment={p.id} tabIndex={-1}>
      <td data-label="Datum">{fmtDate(p.date)}</td>
      <td data-label="Mieter">{tenancyName}</td>
      <td data-label="Art">
        {/* Der Wert ist der gezeigte; ein unbekannter stünde sonst als erster Eintrag da. */}
        {/* Eine Zahlung aus der Kaution (#228): Die Art ändert nur die Kautionsbuchung, hier steht sie als Text. */}
        {p.fromDeposit || p.fromOffset ? <span>{PAYMENT_KIND_LABELS[p.kind]}</span> : <>
        <span className="print-only">{PAYMENT_KIND_LABELS[p.kind]}</span>
        <select
          className="no-print"
          aria-label={`Art der ${what}`}
          value={value.kind}
          onChange={(e) => {
            const kind = PAYMENT_KIND_OPTIONS.find((o) => o.value === e.target.value)?.value
            if (kind) draft.set({ ...value, kind })
          }}
        >
          {rowKindOptions(p.kind).map((o) => <option key={o.value} value={o.value}>{PAYMENT_KIND_LABELS[o.value]}</option>)}
        </select>
        </>}
      </td>
      <td data-label="Für Monat">
        {/* #1013: Die Buchung der Aufrechnung gilt dem Monat aus dem Anschreiben; sie folgt dem Versanddatum. */}
        {p.fromOffset ? <span>{p.kind === 'rent' ? (p.designatedMonth ? monthLabel(p.designatedMonth) : '–') : settlementLabel ? `für die ${settlementLabel}` : 'gilt dem Saldo'}</span> : value.kind === 'rent' ? (
          <>
            <span className="print-only">{p.designatedMonth ? monthLabel(p.designatedMonth) : '–'}</span>
            <MonthField className="no-print" label={<span className="sr-only">Für Monat (laut Verwendungszweck), {what}</span>}
              value={value.month} placeholder="kein Monat" start={p.date}
              onChange={(month) => draft.set({ ...value, month })} />
            {outside && <span className="muted">außerhalb des Mietverhältnisses oder vor dem Mietkonto, verteilt nach gesetzlicher Reihenfolge</span>}
          </>
        ) : (
          <>
            <span className="muted">{p.kind === 'tenantClaim' ? claimText : p.kind === 'settlement' && settlementLabel ? `für die ${settlementLabel}` : 'gilt dem Saldo'}</span>
            {p.kind === 'settlement' && stale && <div><small className="muted">{STALE_DESIGNATION_TEXT}</small></div>}
          </>
        )}
        <DraftActions draft={draft} onSave={save} what={what} />
      </td>
      <td className="muted" data-label="Notiz">{p.note ?? ''}</td>
      <td className="num wraps" data-label="Betrag">
        {fmtEuro(p.amountCents)}
        {p.fromDeposit && <div><small className="muted">aus der Kaution; ändern Sie sie {DEPOSIT_WAY}</small></div>}
        {p.fromBank && <div><small className="muted">aus dem Kontoauszug</small></div>}
        {p.fromOffset && <div><small className="muted">{OFFSET_PAYMENT_NOTE}</small></div>}
      </td>
      <td className="actions no-print">
        {/* Eine Zahlung aus der Kaution ändert die Kautionsbuchung (Betrag und Datum), nicht diese Zeile. */}
        {!p.fromDeposit && !p.fromOffset && <button className="btn small secondary" aria-label={`${what} bearbeiten`} onClick={() => onEdit(p, value, draft.discard)}>✎ Bearbeiten</button>}
        {/* Gelöscht wird im Fenster „Zahlung bearbeiten“ (#991); eine Zahlung aus der Kaution hat keins und behält den Knopf */}
        {p.fromDeposit && <button className="btn small ghost danger-ghost" aria-label={`${what} löschen`} onClick={() => onDelete(p)}>Löschen …</button>}
      </td>
    </tr>
  )
}

const idOf = (saved: unknown): string | null => (typeof saved === 'object' && saved !== null && 'id' in saved && typeof saved.id === 'string' && saved.id !== '' ? saved.id : null)
