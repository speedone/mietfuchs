import { dayOfStamp } from '../../../shared/today.ts'
import { Fragment, type ReactNode, useCallback, useEffect, useMemo, useId, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { PAGE_NUMBER_CSS, startPrint } from '../printJob'
import { fitForPrint } from '../printFit'
import { pdfBridge, pdfDoneText, pdfFailedText, pdfFileName, runPdfExport, waitForPrintRender, type PdfMode } from '../pdfExport'
import type { CostItem, HeatingSettlementInfo, LetterTemplates, Notice, NoticeSubject, PeriodKey, Settings, Settlement, SettlementObjection, SettlementObjections, SupplementsAnswer, SettlementRow, Statement, Tenancy, TenancyLetter, Unit, UploadEntry } from '../types'
import {
  heatingChoices, heatingOnlyNote, heatingOverridesWith, prepaymentEditRow, prepaymentSplit, recommendedDeadlineText, settlementPaths, totalLabel,
} from '../heatingSettlementView'
import { api, ApiError, errorText, fmtDate, fmtEuro, loadErrorText, parseEuro } from '../api'
import { isFresh, useLoad } from '../useLoad'
import LoadGate from '../components/LoadGate'
import { appFetch } from '../access'
import { invoiceLabel, renderInvoicePages } from '../pdfPreview'
import { usePeriod } from '../period'
import { useFocusTarget, useRefocus, useSectionJump, type JumpTarget } from '../focus'
import { CHECKS_TARGET, NEW_TENANCY_TARGET, OBJECTIONS_TARGET, invoiceDataFixes, senderFix } from '../jumpTargets'
import { itemsOfFile, settledInvoiceFiles, statementInvoiceFiles, type BookedFiles, type PlantPeriods } from '../costPeriods'
import { filesByItem } from '../receipts'
import { useOpenForm, useProperty, withProperty } from '../property'
import { keepDraft, useConfirmDiscard, useDraft } from '../useDraft'
import { ifUnchanged } from '../staleRecord'
import { PRINT_KEYS, PRINT_STALE_FIELDS, seenPart, settingsStaleText, staleCurrent, useFreshSettings } from '../settingsSeen'
import { useSaving } from '../useSaving'
import DraftActions from '../components/DraftActions'
import { FieldMessage } from '../components/Field'
import { effectiveLandlord, footerLine, formerRecipientLines, letterhead, addressCheck, recipientLines, returnLine } from '../landlord'
import { entranceOf, premisesOf } from '../../../shared/landlord.ts'
import { localToday } from '../periodForm'
import { landlordReasonText } from '../landlordReasons'
import { deviationView } from '../deviation'
import { reopenQuestion } from '../closedStand'
import { settlementDispatch, tenantDispatchLine } from '../dispatchView'
import DispatchDrawer from '../components/DispatchDrawer'
import { ObjectionDrawer, ObjectionsCard } from '../components/ObjectionsCard'
import { asObjections, NO_OBJECTIONS } from '../objectionView'
import { tenantSentAt } from '../../../shared/sentAt.ts'
import { deadlineView, historyView, type HistoryEntry } from '../settlementHistory'
import { sentAtChangeQuestion, sentAtRefusal } from '../sentAtStep'
import { costBasisText, personsText } from '../statementView'
import { legalBasisLines, noticesOf, noticeTarget, type NoticeTab } from '../notices'
import { CalcNotice, CalcNoticeGroup, NoticeBox, NoticeGroup, OpenNotice } from '../components/Notice'
import { groupNotices, noticePeople } from '../noticeGroups'
import PrintDrawer, { type PrintScope } from '../components/PrintDrawer'
import { ADJUSTMENT_NOTE, withheldLetterNote, alreadyAppliesNote, announcedAdjustment, checkList, endsBeforeNote, checkZones, hintSummary, neighbors, prepaymentBasisNote, tenantResult, tenantRows, carryParts } from '../settlementOverview'
import { settlementTotals } from '../../../shared/settlementTotals.ts'
import CarryNote, { NoteText } from '../components/CarryNote'
import { undistributedDeadlineNotice, undistributedOf } from '../undistributed'
import { addressFieldNotice, addressPageNotice, backPaymentDebitNotice, creditMovedOutNotice, ibanNotice, letterLongNotice, logoSpaceNotice, paperBrowserNotice, returnLineNotice, senderNotice, takenConflictPageNotice } from '../pageNotices'
import PageHeader from '../components/PageHeader'
import EmptyState from '../components/EmptyState'
import { emptySettlement, startStep } from '../emptyStock'
import { closeSettlementTitle } from '../propertyView'
import SupplementCard from '../components/SupplementCard'
import { REOPEN_WITH_SUPPLEMENT } from '../../../shared/supplement.ts'
import { NO_SUPPLEMENTS } from '../supplementView'
import ReservationField from '../components/ReservationField'
import Term from '../components/Term'
import CalcSteps from '../components/CalcSteps'
import DisclosureButton from '../components/DisclosureButton'
import { totalColumnLabel, totalNote } from '../calcSteps'
import { softBreak } from '../softBreak'
import { keepUnitsTogether } from '../keepUnits'
import { useToast, useConfirm } from '../components/feedback'
import Table from '../components/Table'
import Co2Block from '../components/Co2Block'
import SelfHeatingBlock from '../components/SelfHeatingBlock'
import HeatingInfoBlock from '../components/HeatingInfoBlock'
import StockBlock from '../components/StockBlock'
import { showsStock, stockBlock } from '../stockView'
import FuelBlock from '../components/FuelBlock'
import { fuelBlock } from '../fuelView'
import { closeWithQuestions } from '../fuelClose'
import InvoicePending, { InvoiceDownload } from '../components/InvoicePending'
import { invoiceRows, storeInvoicePdfs } from '../invoiceIssue'
import { choosePrepayments } from '../prepaymentChoice'
import { closeErrorsQuestion, closeMessage, closeWarnings, creditArrearsQuestion, completenessQuestion, decidedArrears, DRAFT_MARK, exportQuestion, printQuestion, sameErrors, showsDraftMark, transferLead, type ErrorsQuestion } from '../despiteErrors'
import { co2Block } from '../co2View'
import { categoryLabelOf } from '../../../shared/includesWater.ts'
import { calendarPeriod } from '../../../shared/period.ts'
import { offsetOffer, offsetYearEndHint } from '../letterForm'
import { adjustFromFor, backPaymentTextUnused, creditTextUnused, debitDateOf, letterPrintDays, mergeLetterTexts, printFieldValues, printsLetter, renderLetterText, invoiceColumns, invoiceFooter, invoiceMark, invoiceNotes, invoiceSummary, INVOICE_COLUMN_LABELS, letterVatFieldsFor } from '../../../shared/letter.ts'
import Card from '../components/Card'
import type { NavTarget } from '../nav'
import MoreRow from '../components/MoreRow'
import { TenantName } from '../tenancyFileContext'
import { isArchived } from '../../../shared/archive.ts'
import ControlView from '../components/ControlView'
import Letter, { PrintPages, StatementHead } from '../components/Letter'
import LetterDesignDrawer, { designSummary, sendLetterDesign } from '../components/LetterDesignDrawer'
import { PAPER_PAGE_CSS, asLetterDesigns, canPagePaper, designKey, paperVars, printDesign, printedDesign, type LoadedDesign } from '../letterDesignView'
import { designImage } from '../letterPaper'
import type { LetterDesigns } from '../../../shared/types.ts'
import { LegacyHead, legacyHeadLine, legacyReceiptsText, LegacyResult } from '../components/LegacyStatement'
import { PAYMENT_QR_LINES, SETTLEMENT_WORD, currentPrepaymentAt, currentSplitAt, exceedsOnePage, prepaymentBeforeAt, printedLegacyWording, printedSettlementTitle, printedSettlementWord } from '../../../shared/letter.ts'
import PaymentQr from '../components/PaymentQr'
import { paymentQrOf, paymentQrReason } from '../paymentQr'
import { suggestionWithoutHeating } from '../heatingSettlementView'
import LetterDrawer, { type LetterSave } from '../components/LetterDrawer'
import { DEFAULT_ADJUST_RULES, effectiveAdjustRules, steppedSuggestion, withheldBy, withheldText } from '../../../shared/adjustRules.ts'
import { effectiveLetterDates } from '../../../shared/letterDates.ts'
import { adjustFromSource } from '../letterDatesForm'
import PrepaymentStepsCard from '../components/PrepaymentStepsCard'
import { announcedBefore, sentMonthLines } from '../prepaymentSteps'
import { daysText } from '../monthText'
import { asTemplates, balanceLabel, correctionLine, footnoteText, letterDateOf, infoRows, labor35aTable, labor35aKindMissing, labor35aNotApplicable, letterOf, letterParagraphs, resultRows, statementParagraphs, returnLineTooLong, ibanMissing, senderMissing, statementHeadRows, printsAsInvoice, payOnOf, tenantNumberShown } from '../letterView'

type Props = {
  settings: Settings | null
  units: Unit[]
  tenancies: Tenancy[]
  reload: () => Promise<void>
  // Für „Hier beheben →“ an einem Hinweis (#112), mit dem betroffenen Eintrag (#142) oder Formular und Karte (#554)
  onNavigate?: (tab: NavTarget, focus?: JumpTarget) => void
  // Sichtprüfung E45: aus dem Cockpit eine Heizkostenabrechnung („Anlage|Heizperiode“) vorwählen; seit #554 auch die
  // Karte „Zu prüfen“ oder das Feld „versendet am“.
  focus?: JumpTarget | null
  onFocusDone?: () => void
}

// Der Satz neben einem geänderten Druck-Häkchen (Durchsicht zu #309, KANN 9).
export const PRINT_DRAFT_NOTE = 'Gilt schon für diese Vorschau und den Druck; mit „Speichern“ für künftige Abrechnungen gemerkt.'
// Teil 2 von #415: „Anschreiben mitdrucken“ gilt hier nur für diesen Druck.
export const LETTER_CHOICE_NOTE = 'Anschreiben: gilt nur für diesen Druck. Die Vorgabe ändern Sie mit „Vorlage für dieses Objekt bearbeiten“ oder in den Einstellungen.'

// Warnungen der Seite vor dem Druck (#415), am Brief des Mieters und in „Zu prüfen“ mit demselben Wortlaut.
// Druck in Safari (#286): WebKit nimmt die Ränder der ersten Seite für alle Seiten (letterDesignView.ts, `canPagePaper`).
// Eine Liste für „keine gebuchten Belege“, damit die Memos daran nicht bei jedem Rendern neu rechnen (#470).
const NO_BOOKED_FILES: BookedFiles = new Map()

// Die Karten der Seite, zu denen ein Sprung führen kann (#554)
const ABRECHNUNG_SECTIONS = ['checks', 'hints', 'sentAt', 'dispatch', 'supplement', 'objections', 'prepaymentSteps'] as const

// #967: die Abrechnung, die gerade als PDF geschrieben wird
const pdfSheet = () => document.querySelector('.card.statement.print-target')

export default function Abrechnung({ settings, units, tenancies, reload, onNavigate, focus, onFocusDone }: Props) {
  const { key, label, param, calendar, period, rules } = usePeriod()
  const { properties, property } = useProperty()
  const propertyId = property?.id
  // Vermieter, IBAN und Frist: am Objekt abweichend, sonst aus den Einstellungen (#92).
  const landlord = settings ? effectiveLandlord(property, settings) : null
  const toast = useToast()
  const confirm = useConfirm()
  const [data, setData] = useState<Settlement | null>(null)
  // Zu welcher Abrechnung `data` gehört: Beim Wechsel stehen die alten Zahlen bis zur Antwort noch da.
  const [loadedPath, setLoadedPath] = useState('')
  const [error, setError] = useState('')
  const [printId, setPrintId] = useState<string | null>(null)
  // Druck aller Mieter (Fenster „Drucken“, „Alle Mieter“), ohne Seitenzahl im Rand (#415, Teil 2).
  const [printingAll, setPrintingAll] = useState(false)
  // #967: Speichern als PDF im Programmfenster. Der Mieter, dessen Abrechnung gerade in eine Datei geht, der Stand des
  // Laufs für den Fortschritt im Fenster „Drucken“ und der Wunsch, abzubrechen (wirkt vor der nächsten Datei).
  const [pdfTarget, setPdfTarget] = useState<string | null>(null)
  const [pdfProgress, setPdfProgress] = useState<{ done: number; total: number } | null>(null)
  const pdfCancel = useRef(false)
  const pdfPageStyle = useRef<HTMLStyleElement | null>(null)
  // Die Vorschau eines Mieters über die ganze Breite (Kennung des Mietverhältnisses), sonst die Übersicht.
  const [previewId, setPreviewId] = useState<string | null>(null)
  const [showSteps, setShowSteps] = useState(false)
  const previewHeading = useRef<HTMLHeadingElement>(null)
  const previewIds = useId()
  // Wohin der Fokus nach „Zurück zur Übersicht“ geht: der „Ansehen“-Knopf des zuletzt gezeigten Mieters.
  const returnTo = useRef<string | null>(null)
  // „Mehr“ in der Kopfzeile: Anschreiben und Briefpapier des Objekts, Export.
  const [moreOpen, setMoreOpen] = useState(false)
  const moreId = useId()
  const checksId = useId()
  // Das Fenster „Drucken“ und der Stand der Häkchen beim Öffnen, den „Abbrechen“ wiederherstellt.
  const [printDrawer, setPrintDrawer] = useState<{ scope: PrintScope } | null>(null)
  const printBefore = useRef<{ letterChoice: boolean | null, settings: { printFoldMarks: boolean, printAttachments: boolean, printFooter: boolean, printPaymentQr: boolean, printTenantNumber: boolean }, dirty: boolean } | null>(null)
  // `error` ist die Meldung am Feld (UI-Durchsicht H4): Eine ungültige Eingabe wurde vorher stumm verworfen.
  const [ppEdit, setPpEdit] = useState<{ tenancyId: string; value: string; error?: string } | null>(null)
  const ppErrorId = useId()
  // Die Korrektur der gezahlten Vorauszahlung hängt an einem Mietverhältnis dieses Objekts (#145).
  useOpenForm(ppEdit !== null)
  const [costItems, setCostItems] = useState<CostItem[]>([])
  // Belege, die über gebuchte Zeilen an einer Position hängen (#470). `null`, solange die Liste unterwegs ist; bis
  // dahin wartet der Druck mit Belegkopien. Scheitert sie, bleibt sie leer und die Seite druckt die Belege aus `invoiceFile`.
  const [bookedList, setBookedList] = useState<BookedFiles | null>(null)
  const bookedFiles = bookedList ?? NO_BOOKED_FILES
  // Für die Belegkopien einer Position über 0 €: zu welcher Abrechnung sie gehört (Durchsicht N3).
  const [plants, setPlants] = useState<PlantPeriods[]>([])
  useEffect(() => {
    api<PlantPeriods[]>(withProperty('/api/heating-plants', property?.id)).then(setPlants).catch(() => setPlants([]))
  }, [property?.id])
  const [history, setHistory] = useState<HistoryEntry[]>([])
  const [attachmentPages, setAttachmentPages] = useState<Record<string, string[]>>({})
  const [attachmentsLoading, setAttachmentsLoading] = useState(false)
  // Heizung PR 5: die Heizkostenabrechnungen nach Weg d, deren Heizperiode in diesem Zeitraum endet.
  // Gewählt ist entweder die Betriebskostenabrechnung (`null`) oder eine von ihnen.
  const [heatingList, setHeatingList] = useState<HeatingSettlementInfo[]>([])
  const [target, setTarget] = useState<{ plantId: string; period: PeriodKey } | null>(null)
  const paths = settlementPaths(param, target)
  const choices = heatingChoices(heatingList, period)
  // Ein anderer Zeitraum oder ein anderes Objekt: wieder die Betriebskostenabrechnung.
  useEffect(() => { setTarget(null); setPreviewId(null) }, [param, propertyId])
  // Das Ziel aus dem Cockpit, sobald die Liste da ist und es darin steht (E45).
  useFocusTarget(focus, 'heatingSettlement', heatingList, (h) => `${h.plantId}|${h.period.key}`, (h) => setTarget({ plantId: h.plantId, period: h.period.key }), onFocusDone)
  // #1016: ebenso, und danach weiter zur Karte „Einwendungen“; das Ziel ist erst mit ihr erreicht (`atHeating`).
  useFocusTarget(focus, 'heatingObjections', heatingList, (h) => `${h.plantId}|${h.period.key}`, (h) => setTarget({ plantId: h.plantId, period: h.period.key }), undefined)
  // #1233: ebenso zum Versand
  useFocusTarget(focus, 'heatingDispatch', heatingList, (h) => `${h.plantId}|${h.period.key}`, (h) => setTarget({ plantId: h.plantId, period: h.period.key }), undefined)
  // „Abrechnung ansehen“, „Als versendet markieren“ aus dem Cockpit (#554): zur Karte, sobald die Abrechnung geladen ist.

  // Export der Abrechnung als Daten (#415, Teil 3): Der Server baut die Datei, hier wird sie nur gespeichert.
  async function exportData(format: 'json' | 'csv') {
    const q = data ? exportQuestion(noticesOf(data), !!data.closed) : null
    if (q && !(await askDespiteErrors(q))) return
    try {
      const res = await appFetch(withProperty(`${paths.load}/export?format=${format}`, propertyId))
      if (!res.ok) throw new Error(((await res.json().catch(() => null)) as { error?: string } | null)?.error ?? `Der Export ist fehlgeschlagen (${res.status}).`)
      const name = /filename\*=UTF-8''([^;]+)/.exec(res.headers.get('content-disposition') ?? '')?.[1]
      const url = URL.createObjectURL(await res.blob())
      const a = document.createElement('a')
      a.href = url
      a.download = name ? decodeURIComponent(name) : `abrechnung.${format}`
      document.body.appendChild(a)
      a.click()
      a.remove()
      setTimeout(() => URL.revokeObjectURL(url), 10000)
    } catch (e) {
      toast(errorText(e), 'error')
    }
  }

  // Die beiden Häkchen zum Druck sind Einstellungen und deshalb ein Entwurf mit einem „Speichern“ für
  // beide (#309). Die Seite zeigt den Entwurf schon an, Vorschau und Druck folgen dem Häkchen; gemerkt
  // für das nächste Öffnen wird er erst mit „Speichern“. Den Vorschlag zur Vorauszahlung wählt seit #415
  // das Anschreiben je Mieter (Vorgabe in den Einstellungen); hier stehen Belegkopien und Falzmarken.
  const printDraft = useDraft({
    printFoldMarks: settings?.printFoldMarks === true, // Standard: aus
    printAttachments: settings?.printAttachments === true, // Standard: aus
    printFooter: settings?.printFooter === true, // Teil 2: Fußzeile mit Kontakt und Bank, Standard: aus
    printPaymentQr: settings?.printPaymentQr === true, // #624: QR-Code zum Bezahlen bei Nachzahlung, Standard: aus
    printTenantNumber: settings?.printTenantNumber === true, // #1011: Mieternummer auf Brief und Aufstellung, Standard: aus
  })
  const printFoldMarks = printDraft.value.printFoldMarks
  const printAttachments = printDraft.value.printAttachments
  const printFooter = printDraft.value.printFooter
  const printPaymentQr = printDraft.value.printPaymentQr
  const printTenantNumber = printDraft.value.printTenantNumber
  // Das Anschreiben (#415): die Vorlagen der Ebenen und die Anpassungen je Mieter, zum Bearbeiten. Was
  // gedruckt wird, liefert der Server mit der Abrechnung (`letters`).
  const [templates, setTemplates] = useState<LetterTemplates | null>(null)
  const [tenancyLetters, setTenancyLetters] = useState<Record<string, TenancyLetter>>({})
  // #699: „Versand …“ eines Mieters
  const [dispatchFor, setDispatchFor] = useState<{ tenancyId: string; tenantName: string } | null>(null)
  // #1016: Einwendungen gegen diese Abrechnung und das Fenster dazu (`'new'`: eine neue eintragen)
  const [objections, setObjections] = useState<SettlementObjections>(NO_OBJECTIONS)
  // #1021: Nachberechnungen, nur bei einer Abrechnung mit Vorbehalt abgefragt
  const [supplements, setSupplements] = useState<SupplementsAnswer>(NO_SUPPLEMENTS)
  const [objectionFor, setObjectionFor] = useState<SettlementObjection | 'new' | null>(null)
  const [letterEdit, setLetterEdit] = useState<{ kind: 'property' } | { kind: 'tenancy', tenancyId: string } | null>(null)
  // Teil 2b: Logo und Briefpapier (Vorgabe der Einstellungen, je Objekt eine eigene). Nur Druck, friert nicht ein.
  const [designs, setDesigns] = useState<LetterDesigns | null>(null)
  const [designEdit, setDesignEdit] = useState(false)
  const [loadedDesign, setLoadedDesign] = useState<LoadedDesign | null>(null)
  // Teil 2: Anschreiben mitdrucken. Die Vorgabe steht am Objekt bzw. in den Einstellungen (geladen mit den Vorlagen);
  // hier lässt sie sich für diesen Druck umschalten, gespeichert wird dabei nichts. `null` heißt „die Vorgabe gilt“.
  const letterDefault = printsLetter(templates ? { printLetter: templates.propertyPrintLetter ?? null } : null, { printLetter: templates?.printLetter })
  const [letterChoice, setLetterChoice] = useState<boolean | null>(null)
  useEffect(() => { setLetterChoice(null) }, [param, propertyId])
  const withLetter = letterChoice ?? letterDefault
  // Der Stand der Druckeinstellungen, auf dem der Entwurf steht, als `ifUnchanged` beim Speichern (settingsSeen.ts): wie
  // der Server ihn geliefert hat, gemerkt, solange kein Entwurf offen ist (die Einstellungen der App laden zwischendurch neu).
  // Beim Öffnen des Fensters „Drucken“ fragt die Seite den Stand von jetzt (ein Tab im Hintergrund kennt einen alten);
  // weicht er ab, lädt die App neu, und ohne offenen Entwurf zeigen die Häkchen ihn.
  useFreshSettings(settings, PRINT_KEYS, reload, printDrawer !== null)
  const seenPrint = useRef(seenPart(settings, PRINT_KEYS))
  if (!printDraft.dirty) seenPrint.current = seenPart(settings, PRINT_KEYS)
  async function savePrint(value: typeof printDraft.value) {
    try {
      await api('/api/settings', { method: 'PUT', body: JSON.stringify({ ...value, ...ifUnchanged(settings ? seenPrint.current : null) }) })
    } catch (e) {
      const refused = settingsStaleText(e, seenPrint.current, PRINT_STALE_FIELDS, 'Die Häkchen zeigen jetzt diesen Stand; was Sie hier selbst geändert haben, steht weiter da. Bitte prüfen Sie die Angaben und speichern Sie erneut.')
      if (refused === null) throw e
      // Wie bei der KI-Karte (Durchsicht K3): Die eigenen Häkchen bleiben, die übrigen zeigen den Stand von jetzt, und
      // der gilt als gesehen; wer nach dem Prüfen erneut speichert, speichert bewusst und wird nicht noch einmal
      // abgelehnt. Die App lädt die Einstellungen neu.
      const now = staleCurrent(e)
      if (now) {
        const seen = seenPrint.current
        const merged = { ...value }
        for (const key of PRINT_KEYS) if (value[key] === (seen[key] === true)) merged[key] = now[key] === true
        seenPrint.current = seenPart(now, PRINT_KEYS)
        printDraft.set(merged)
      }
      await reload().catch(() => { /* die Meldung steht gleich */ })
      throw new Error(refused)
    }
    await reload()
  }
  async function saveLetter(save: LetterSave) {
    if (!letterEdit) return
    if (letterEdit.kind === 'property') {
      if (!propertyId) return
      await api(`/api/properties/${propertyId}/letter-texts`, { method: 'PUT', body: JSON.stringify({ texts: save.texts, ...(save.printLetter !== undefined ? { printLetter: save.printLetter } : {}), ...(save.rules ? { adjustRules: save.rules } : {}), ...(save.dates ? { letterDates: save.dates } : {}) }) })
    } else {
      await api(withProperty(`${paths.load}/letters/${letterEdit.tenancyId}`, propertyId), {
        method: 'PUT',
        body: JSON.stringify({ texts: save.texts, ...(save.adjust !== undefined ? { adjustment: save.adjust } : {}), ...(save.offset !== undefined ? { offset: save.offset } : {}), ...(save.offset === true ? { offsetBenefitsConfirmed: true } : {}) }),
      })
    }
    // „mitdrucken“ steht am Objekt: Die Objekte der App laden mit, sonst kennte „Objekt bearbeiten“ einen älteren Stand.
    const atProperty = letterEdit.kind === 'property'
    setLetterEdit(null)
    await Promise.all([load(), ...(atProperty ? [reload()] : [])])
    toast('Anschreiben gespeichert.')
  }

  // `fetchPrimary` wirft bei einem Fehler (useLoad, #758); `load` nach dem Speichern zeigt ihn als Satz über der Seite.
  const fetchPrimary = useCallback((signal: AbortSignal) => {
    return Promise.all([
      api<Settlement>(withProperty(paths.load, propertyId), { signal }),
      api<CostItem[]>(withProperty('/api/costItems', propertyId), { signal }),
      // Frühere Abschlüsse (#56). Fehlt die Route (älterer Server), bleibt die Liste leer.
      // Nur ein älterer Server ohne die Route (404) heißt „keine“; jeder andere Fehler wird gezeigt.
      api<HistoryEntry[]>(withProperty(paths.history, propertyId), { signal }).catch((e: unknown) => {
        if (e instanceof ApiError && e.status === 404) return []
        throw e
      }),
      // Mit dem Wesentlichen, denn das Cockpit springt zur Karte; ein älterer Server ohne die Route: keine
      api<SettlementObjections>(withProperty(`${paths.load}/objections`, propertyId), { signal }).catch((e: unknown) => {
        if (e instanceof ApiError && e.status === 404) return NO_OBJECTIONS
        throw e
      }),
    ])
      .then(async ([d, c, h, o]) => {
        const s = (d.reservations ?? []).length > 0 ? await api<SupplementsAnswer>(withProperty(`${paths.load}/supplements`, propertyId), { signal }) : NO_SUPPLEMENTS
        return [d, c, h, o, s] as const
      })
      .then(([d, c, h, o, s]) => { if (signal.aborted) return; setSupplements(s); setObjections(asObjections(o)); setData(d); setLoadedPath(paths.load); setCostItems(c); setHistory(h); setError('') })
  }, [paths.load, paths.history, propertyId])
  // Anschreiben, Briefpapier und Heizkostenliste: jede mit eigenem Ersatz, wenn der Abruf scheitert; die Seite wartet nicht darauf.
  const fetchSecondary = useCallback((signal: AbortSignal) => Promise.all([
    api<unknown>(withProperty('/api/letter-texts', propertyId), { signal }).then((t) => { if (!signal.aborted) setTemplates(asTemplates(t)) }).catch(() => { if (!signal.aborted) setTemplates(null) }),
    api<Record<string, TenancyLetter>>(withProperty(`${paths.load}/letters`, propertyId), { signal }).then((l) => { if (!signal.aborted) setTenancyLetters(l) }).catch(() => { if (!signal.aborted) setTenancyLetters({}) }),
    // Ein älterer Server ohne die Route: ohne Logo und Briefpapier.
    api<unknown>(withProperty('/api/letter-design', propertyId), { signal }).then((d) => { if (!signal.aborted) setDesigns(asLetterDesigns(d)) }).catch(() => { if (!signal.aborted) setDesigns(null) }),
  ]).then(() => api<HeatingSettlementInfo[]>(withProperty('/api/heating-settlements', propertyId), { signal }).then((l) => { if (!signal.aborted) setHeatingList(l) }).catch(() => { if (!signal.aborted) setHeatingList([]) })), [paths.load, propertyId])
  // Die Seite ist geladen, sobald das Wesentliche da ist; der überholte Abruf macht nicht weiter (sein Signal gilt nicht mehr)
  // Nach dem ersten Laden (und beim Neuladen nach dem Speichern) wartet der Abruf auch auf Anschreiben und Briefpapier
  const shown = useRef(false)
  const loadPage = useCallback((signal: AbortSignal) => fetchPrimary(signal).then(() => {
    if (signal.aborted) return
    const secondary = fetchSecondary(signal)
    return shown.current ? secondary : undefined
  }), [fetchPrimary, fetchSecondary])
  const { state: loadState, retry, reload: reloadPage } = useLoad(loadPage)
  shown.current = loadState.phase === 'ready'
  // Nach dem Speichern: dieselbe Auswahl neu, der Fehler steht als Satz über der Seite; das Signal gilt auch hier nur für den letzten Abruf
  const load = useCallback(() => reloadPage().catch((e: unknown) => setError(loadErrorText(e))), [reloadPage])
  // Nicht in `load()`: Die Heizkostenliste wartet nicht darauf, und Speichern lädt sie nicht neu. Nur die Belege des Objekts
  // (#1079): Gefragt wird nach den gebuchten Belegen seiner Positionen.
  useEffect(() => {
    api<UploadEntry[]>(withProperty('/api/uploads', propertyId)).then((list) => setBookedList(filesByItem(list))).catch(() => setBookedList(NO_BOOKED_FILES))
  }, [propertyId])

  // Ein Speichern, das der Server ablehnt (#146), meldet sich oben auf der Seite, statt nur in
  // der Konsole zu stehen. Ergibt true, wenn es geklappt hat.
  async function attempt(request: () => Promise<unknown>): Promise<boolean> {
    try {
      await request()
      setError('')
      return true
    } catch (e) {
      setError(errorText(e))
      return false
    }
  }

  // Beleg-Dateien der gezeigten Abrechnung (in Erfassungsreihenfolge, ohne Duplikate), auch die der
  // Heizperiode, die darin abgerechnet wird
  const invoiceFiles = useMemo(() => (data ? settledInvoiceFiles(data, costItems, rules, plants, bookedFiles) : []), [data, costItems, rules, plants, bookedFiles])

  // Sprechende Anlagen-Beschriftung aus den verknüpften Kostenpositionen
  // (Rechnungssteller + Kostenarten) statt des technischen Dateinamens.
  function fileLabel(f: string): string {
    const linked = invoiceFiles.includes(f) ? itemsOfFile(f, costItems, bookedFiles) : []
    const vendor = linked.find((c) => c.vendor)?.vendor
    const cats = [...new Set(linked.map((c) => c.category))].join(', ')
    if (vendor && cats) return `${vendor} - ${cats}`
    return vendor || cats || invoiceLabel(f)
  }

  // Belegseiten vorab rendern, sobald der Andruck aktiviert ist - der Druckdialog
  // wartet nicht auf asynchrones Rendering.
  useEffect(() => {
    if (!printAttachments) return
    const missing = invoiceFiles.filter((f) => !attachmentPages[f])
    if (missing.length === 0) return
    let alive = true
    setAttachmentsLoading(true)
    void (async () => {
      for (const f of missing) {
        const pages = await renderInvoicePages(f).catch(() => [])
        if (!alive) return
        setAttachmentPages((prev) => ({ ...prev, [f]: pages }))
      }
    })().finally(() => { if (alive) setAttachmentsLoading(false) })
    return () => { alive = false }
  }, [printAttachments, invoiceFiles, attachmentPages])

  // Was abgeschlossen oder wieder geöffnet wird: bei gewählter Heizkostenabrechnung sie selbst, nicht
  // „Abrechnung <Jahr>“ (Sichtprüfung E45).
  const docLabel = target !== null && data?.scope?.kind === 'heating' ? `Heizkostenabrechnung ${data.period.label}` : `Abrechnung ${label}`

  // Die Fehler einer Rückfrage mit „Hier beheben →“ (#319); `onFix` bekommt das Ziel und schließt die Rückfrage.
  const errorList = (errors: readonly Notice[], onFix: (target: { tab: NoticeTab, focus: NoticeSubject }) => void) => (
    <ul className="close-errors">
      {errors.map((n, i) => {
        const target = noticeTarget(n.subject, n.code)
        return (
          <li key={i}>
            {/* Mehrere Fehler können zum selben Ziel führen; der Titel unterscheidet die Knöpfe (#319, K1). */}
            <strong id={`close-error-${i}`}>{n.title || n.text}</strong>
            {/* #1014: gegliedert und ganz offen (in der Rückfrage wird nichts eingeklappt) */}
            {n.title && <OpenNotice notice={n} />}
            {target && onNavigate && (
              <div><button type="button" className="btn secondary notice-action" aria-describedby={`close-error-${i}`} onClick={() => onFix(target)}>{target.label}</button></div>
            )}
          </li>
        )
      })}
    </ul>
  )

  // Eine Rückfrage mit der Liste der Fehler und „Hier beheben →“ (UI-Durchsicht H6, #341). `true` heißt
  // weitermachen; Vorgabe ist, es zu lassen.
  // `extra`: was die Rückfrage dazu fragt (beim Abschließen der Vorbehalt, #1021)
  async function askDespiteErrors(q: ErrorsQuestion, extra: ReactNode = null): Promise<boolean> {
    // Ein Behälter statt `let`: Der Übersetzer sähe die Zuweisung im Knopf nicht und hielte das Ziel für null.
    const picked: { target: { tab: NoticeTab, focus: NoticeSubject } | null } = { target: null }
    const ok = await confirm({
      title: q.title,
      message: (dismiss) => (
        <>
          <p>{q.message}</p>
          {errorList(q.errors, (target) => { picked.target = target; dismiss() })}
          {extra}
        </>
      ),
      cancelLabel: q.cancelLabel,
      confirmLabel: q.confirmLabel,
      defaultChoice: 'cancel',
    })
    if (picked.target && onNavigate) onNavigate(picked.target.tab, picked.target.focus)
    return ok
  }
  // Vor dem Drucken einer offenen Abrechnung mit Fehlern; eine abgeschlossene fragt nicht (Durchsicht S6).
  async function goOnPrinting(scope: PrintScope): Promise<boolean> {
    const q = data ? printQuestion(noticesOf(data), !!data.closed, undistributedOf(data)) : null
    if (q && !(await askDespiteErrors(q))) return false
    // #763: Guthaben im Brief trotz offener Vorauszahlungen der gewählten Mieter
    // Auch abgeschlossen, solange kein Versanddatum gesetzt ist (Durchsicht M2).
    // #790: Nach einem Abschluss mit der Wahl zu den Vorauszahlungen ist für diese Mieter entschieden (`decided`).
    const credit = data ? creditArrearsQuestion(noticesOf(data), data.statements.filter((st) => !sentAtOf(st.tenancyId)), false, scope, data.closed ? decidedArrears(data) : []) : null
    if (credit && !(await askDespiteErrors(credit))) return false
    // #317, Durchsicht S1: Der Monat der Anpassung im eingefrorenen Anschreiben gegen den Tag des Versands.
    return data?.closed && data.letters ? askSentMonth((id) => (scope === 'all' || scope === id ? sentAtOf(id) ?? localToday() : null), 'Trotzdem drucken') : true
  }
  // #699: der Tag, an dem dieser Mieter die Abrechnung bekam; ohne Abweichung das gemeinsame Versanddatum
  function sentAtOf(tenancyId: string): string | null {
    return data?.closed ? tenantSentAt(data.closed, tenancyId) : null
  }
  async function askSentMonth(sentOn: string | ((tenancyId: string) => string | null), confirmLabel: string): Promise<boolean> {
    const lines = data?.letters ? sentMonthLines(data.letters, data.statements, sentOn, announcedBefore(history)) : []
    if (lines.length === 0) return true
    return confirm({
      title: 'Monat der Anpassung prüfen',
      message: <ul className="m-0">{lines.map((l, i) => <li key={i}>{l}</li>)}</ul>,
      confirmLabel,
      defaultChoice: 'cancel',
    })
  }

  // Abrechnung abschließen / wieder öffnen / Versanddatum festhalten
  async function closeSettlement() {
    // Bei mehreren Objekten mit Objekt (#157): Eingefroren wird nur die Abrechnung dieses Objekts.
    const title = closeSettlementTitle(label, properties, property, docLabel)
    // Der Zeitraum der Rückfrage (#409): bei der getrennten Heizkostenabrechnung ihre Heizperiode, wie in `docLabel`.
    const heating = target !== null && data?.scope?.kind === 'heating'
    const closeLabel = heating && data ? data.period.label : label
    // Zeigt die Seite schon Fehler, nennt die erste Rückfrage sie (Durchsicht S2 zu #341); die Rückfrage des
    // Servers zu denselben Fehlern ist dann schon beantwortet.
    // #762: mit den Warnungen der Berechnung und der Seite (Absender, Bankverbindung …), wie „Zu prüfen“ sie zeigt
    const seen = data ? [...noticesOf(data), ...ownChecks] : []
    // gezählt wie „Zu prüfen“ (Durchsicht K4): gleiche Hinweise mehrerer Mieter als einer
    const groups = groupNotices(checks.warnings, people).length
    const lead = transferLead(seen, property, closeLabel)
    const withErrors = data ? closeErrorsQuestion(title, seen, lead + completenessQuestion(closeLabel, property?.kind, heating), undistributedOf(data), groups) : null
    // #316 (S1-6a.3): Steuersperre; kein Abschluss, „Zur ersten Angabe“ springt zu ihr.
    if (withErrors?.blocked) {
      if (await askDespiteErrors(withErrors)) {
        const first = withErrors.errors.map((n) => noticeTarget(n.subject, n.code)).find((x) => x !== null)
        if (first && onNavigate) onNavigate(first.tab, first.focus)
      }
      return
    }
    const warned = closeWarnings(seen) !== null
    // #1021: Kostenarten unter Vorbehalt; die getrennte Heizkostenabrechnung kennt keinen
    let reservations: string[] = []
    const reservationField = target === null ? <ReservationField onChange={(c) => { reservations = c }} /> : null
    const ok = withErrors ? await askDespiteErrors(withErrors, reservationField) : await confirm({
      title,
      message: <><p>{lead + closeMessage(closeLabel, property?.kind, heating, seen, groups)}</p>{reservationField}</>,
      confirmLabel: warned ? 'Trotzdem abschließen' : 'Abschließen',
      ...(warned ? { cancelLabel: 'Nicht abschließen', defaultChoice: 'cancel' as const } : {}),
    })
    if (!ok) return
    // #790: Die frühere Rückfrage „Guthaben trotz offener Vorauszahlungen“ beim Abschließen (#763) geht in der Wahl je
    // Mieter auf, die der Server verlangt (gezahlte oder vereinbarte Vorauszahlungen, bei Guthaben und Nachzahlung).
    const confirmed = withErrors?.errors ?? []
    // Bei einer Lücke ohne Rechnung fragt der Server nach (Heizung PR 7, Entwurf 8.2), ebenso bei Fehlern
    // der Abrechnung (#319); beides steht dann in einem Dialog. Vorgabe ist, nicht abzuschließen.
    let closed = false
    if (!(await attempt(async () => {
      closed = await closeWithQuestions(
        (body) => api(withProperty(paths.close, propertyId), { method: 'POST', body: JSON.stringify(body) }),
        // Bis zu drei Wege; Abwarten bzw. Nicht abschließen ist die Vorgabe (Enter, Fokus).
        (q) => new Promise((resolve) => {
          if (!q.fuel && sameErrors(confirmed, q.errors)) { resolve('despite'); return }
          let without = false
          let fix: { tab: NoticeTab, focus: NoticeSubject } | null = null
          const message = q.errors.length === 0 ? q.message : (dismiss: () => void) => (
            <>
              <p>{q.message}</p>
              {errorList(q.errors, (target) => { fix = target; dismiss() })}
            </>
          )
          void confirm({
            title: q.title, message, confirmLabel: q.confirmLabel, cancelLabel: q.cancelLabel, defaultChoice: 'cancel',
            ...(q.alternativeLabel ? { alternativeLabel: q.alternativeLabel, onAlternative: () => { without = true } } : {}),
          }).then((ok) => {
            if (fix && onNavigate) onNavigate(fix.tab, fix.focus)
            resolve(ok ? (q.fuel ? 'estimate' : 'despite') : without ? 'none' : 'wait')
          })
        }),
        // #790: je Mieter mit Rückstand bei den Vorauszahlungen; Vorgabe ist, nicht abzuschließen.
        (list) => choosePrepayments(list, closeLabel, (q) => new Promise((resolve) => {
          let agreed = false
          void confirm({
            title: q.title, message: q.message, confirmLabel: q.confirmLabel, cancelLabel: q.cancelLabel, defaultChoice: 'cancel',
            ...(q.alternativeLabel ? { alternativeLabel: q.alternativeLabel, onAlternative: () => { agreed = true } } : {}),
          }).then((ok) => resolve(ok ? 'paid' : agreed ? 'agreed' : null))
        })),
        reservations.length > 0 ? { reservations } : {},
      )
    }))) return
    if (!closed) return
    await load()
    toast(`${docLabel} abgeschlossen.`)
  }
  async function reopenSettlement() {
    if (supplements.supplements.length > 0) { toast(REOPEN_WITH_SUPPLEMENT, 'error'); return }
    // #762: vorher sagen, was es bedeutet (versendet heißt Berichtigung gegenüber den Mietern, Frist nach § 556 Abs. 3 BGB,
    // Unterschied je Mieter); Vorgabe bei einer versendeten ist, nicht zu öffnen.
    const q = data?.closed ? reopenQuestion(docLabel, data.closed, data.deadline, localToday(), data.deviation, data.statements) : null
    const ok = await confirm({
      title: q?.title ?? `${docLabel} wieder öffnen?`,
      message: q?.message ?? 'Es gilt wieder die laufende Berechnung. Der bisherige Stand bleibt unter „Frühere Abschlüsse“ erhalten.',
      confirmLabel: 'Wieder öffnen',
      ...(q?.sent ? { cancelLabel: 'Nicht öffnen', defaultChoice: 'cancel' as const } : {}),
    })
    if (!ok) return
    if (!(await attempt(() => api(withProperty(paths.close, propertyId), { method: 'DELETE' })))) return
    await load()
    toast(`${docLabel} wieder geöffnet.`)
  }
  // Das Versanddatum ist ein Entwurf, bis „Speichern“ es schickt (#309): Es setzt die Frist des § 556
  // Abs. 3 BGB, und ein verklicktes Datum im Kalender stand vorher sofort fest. Ein Fehler bleibt am
  // Feld stehen, der Entwurf mit ihm. Er gehört zu diesem Abschluss der gewählten Abrechnung: Eine
  // andere Abrechnung oder „Wieder öffnen“ verwirft ihn, sonst zählte er unsichtbar als offenes
  // Formular weiter und tauchte beim nächsten Abschluss wieder auf.
  const sentAtScope = `${propertyId ?? ''}|${paths.close}|${data?.closed?.closedAt ?? ''}`
  const sentAt = useDraft(data?.closed?.sentAt ?? '', { scope: sentAtScope })
  // „Als versendet markieren“ ist ein Schritt (#337, Durchsicht): Das Feld bleibt stehen, bis „Verwerfen“ oder
  // „Speichern“ ihn beendet, auch wenn das Datum geleert ist und der Entwurf dann dem Gespeicherten gleicht. Er gehört
  // zum scope des Entwurfs; eine andere Abrechnung oder „Wieder öffnen“ beendet ihn.
  const [markingScope, setMarkingScope] = useState<string | null>(null)
  const marking = markingScope === sentAtScope
  useOpenForm(marking)
  // Nach „Speichern“, „Abbrechen“ der Rückfrage und „Verwerfen“ zurück ins Feld bzw. auf „Als versendet markieren“
  // (Browserprüfung 0.16.0, S1); die Knöpfe sind dann weg oder waren beim Schließen der Rückfrage gesperrt.
  const { ref: sentAtCard, refocus: refocusSentAt } = useRefocus<HTMLDivElement>()
  const sentAtDraft = {
    ...sentAt,
    discard: () => { sentAt.discard(); setMarkingScope(null); refocusSentAt() },
    save: async (fn: (value: string) => Promise<unknown>) => { const saved = await sentAt.save(fn); refocusSentAt(); return saved },
  }
  // #337: Ein Datum nach heute oder vor dem Ende des Zeitraums wird nicht gespeichert (der Grund steht am Feld), und ein
  // gespeichertes ändert sich nur nach einer Rückfrage.
  async function saveSentAt(value: string) {
    const refusal = data ? sentAtRefusal(value, data.period.to, localToday()) : null
    if (refusal) throw new Error(refusal)
    const change = sentAtChangeQuestion(data?.closed?.sentAt ?? '', value)
    if (change && !(await confirm({ ...change, defaultChoice: 'cancel' }))) return keepDraft
    // Ein Mieter mit eigenem Datum (#699) folgt dem gemeinsamen nicht.
    const ownDate = new Set((data?.closed?.dispatches ?? []).filter((d) => d.ownDate).map((d) => d.tenancyId))
    if (value && !(await askSentMonth((id) => (ownDate.has(id) ? null : value), 'Versanddatum speichern'))) return keepDraft
    const put = (extra: object) => api(withProperty(paths.close, propertyId), { method: 'PUT', body: JSON.stringify({ sentAt: value || null, ...extra }) })
    try {
      await put({})
    } catch (e) {
      // #1013: Grundmiete, gegen die das Anschreiben aufrechnet, ist seitdem bezahlt; gebucht wird nur noch das Offene.
      if (!(e instanceof ApiError && e.status === 409 && Array.isArray(e.data.offsetChanged))) throw e
      const ok = await confirm({ title: 'Offene Miete hat sich geändert', message: e.message, confirmLabel: 'Nur das Offene aufrechnen', defaultChoice: 'cancel' })
      if (!ok) return keepDraft
      await put({ confirmOffset: true })
    }
    setMarkingScope(null)
    await load()
    // Das Datum setzt die Frist (§ 556 Abs. 3 BGB): wie Abschließen und Wieder öffnen mit Rückmeldung (Bedienwege #991)
    toast(value ? `Versanddatum ${fmtDate(value)} gespeichert.` : 'Versanddatum entfernt.')
    // Durchsicht S4b: Brief zwischen dem 20. und 31. Dezember mit Aufrechnung
    const yearEnd = offsetYearEndHint(value, Object.entries(data?.letters ?? {}).some(([id, l]) => !!l.offset && !ownDate.has(id)))
    if (yearEnd) toast(yearEnd)
  }
  const isClosed = !!data?.closed
  // #316 (S1-7.1): Rechnungen der abgeschlossenen Abrechnung, auch der getrennten Heizkostenabrechnung (S1-7.3); die lesbare Fassung (PDF) setzt der
  // Browser aus der zurückgelesenen XML und legt sie einmal ab (invoiceIssue.ts). Je Nummer einmal je Sitzung der Seite.
  const invoiceNumbers = isClosed ? (data?.statements ?? []).flatMap((st) => (st.invoice ? [st.invoice.number] : [])) : []
  const invoiceKey = invoiceNumbers.join('|')
  const storedInvoices = useRef(new Set<string>())
  useEffect(() => {
    const todo = invoiceKey === '' ? [] : invoiceKey.split('|').filter((n) => !storedInvoices.current.has(n))
    if (todo.length === 0) return
    for (const n of todo) storedInvoices.current.add(n)
    void storeInvoicePdfs(todo).then((failed) => {
      for (const n of failed) storedInvoices.current.delete(n)
      if (failed.length > 0) toast(`Die lesbare Fassung der Rechnung ${failed.join(', ')} ließ sich nicht ablegen. Öffnen Sie die Seite später erneut.`, 'error')
    })
  }, [invoiceKey, toast])
  async function issueInvoices() {
    if (!(await attempt(() => api(withProperty(`${paths.load}/invoices`, propertyId), { method: 'POST' })))) return
    await load()
  }
  // Der Reiter zwischen Betriebs- und Heizkostenabrechnung wechselt den scope des Versanddatums; ein
  // ungespeichertes Datum fragt deshalb vorher nach (Durchsicht zu #333).
  const confirmDiscard = useConfirmDiscard()
  async function switchTarget(next: typeof target) {
    if (next?.plantId === target?.plantId && next?.period === target?.period) return
    if (await confirmDiscard([sentAt])) { setTarget(next); setPreviewId(null) }
  }

  // Die Eingabe aus „✎ anpassen“: gültig gespeichert, ungültig mit Meldung am Feld und ohne Speichern.
  function submitPpEdit(tenancyId: string) {
    if (!ppEdit) return
    const cents = parseEuro(ppEdit.value)
    if (cents === null || cents < 0) {
      setPpEdit({ ...ppEdit, error: 'Bitte einen Betrag in Euro eintragen, etwa 1.200,00 (nicht negativ).' })
      return
    }
    void savePpOverride(tenancyId, cents)
  }

  // Tatsächlich gezahlte Vorauszahlungen für ein Jahr festhalten (Korrektur) bzw. zurücksetzen
  async function savePpOverride(tenancyId: string, cents: number | null) {
    const ten = tenancies.find((t) => t.id === tenancyId)
    // Die Korrektur steht unter dem Zeitraum (#208). Bei einem Kalenderobjekt nennt der Server sie
    // nach Jahreszahl, für Tabs von vor dem Update; geschickt werden hier nur Zeiträume, sonst gälten
    // die Jahreszahlen als vollständiger Stand und die neue Korrektur fiele weg.
    const overrides: Record<string, number> = Object.fromEntries(Object.entries(ten?.prepaymentOverrides ?? {})
      .map(([schluessel, betrag]) => [/^\d{4}$/.test(schluessel) ? calendarPeriod(Number(schluessel)) : schluessel, betrag]))
    if (cents === null) delete overrides[key]
    else overrides[key] = cents
    // In der Heizkostenabrechnung ist „✎ anpassen“ die endgültige Heizkorrektur der Heizperiode (D2, Heizung PR 5).
    const body = target
      ? { heatingPrepaymentOverrides: heatingOverridesWith(ten ?? {}, target.plantId, target.period, cents) }
      : { prepaymentOverrides: overrides }
    // Lehnt der Server ab, steht sein Satz am Feld und nicht oben auf der Seite (#346, Schritt 3).
    try {
      await api(withProperty(`/api/tenancies/${tenancyId}`, propertyId), { method: 'PUT', body: JSON.stringify(body) })
    } catch (e) {
      if (cents === null) toast(errorText(e), 'error')
      else setPpEdit((p) => (p ? { ...p, error: errorText(e) } : p))
      return
    }
    // Wie vorher über `attempt`: Ein Erfolg nimmt einen alten Fehler oben auf der Seite weg.
    setError('')
    setPpEdit(null)
    await Promise.all([load(), reload()])
    toast(cents === null ? 'Vorauszahlung zurückgesetzt.' : 'Gezahlte Vorauszahlung gespeichert.')
  }

  // Daten und Jahr über eine Referenz: Der Druck hängt nur an printId, sonst öffnete ein Neuladen
  // der Daten, während auf die nächste Bedienung gewartet wird, den Druckdialog ein zweites Mal
  const printSource = useRef({ data, label })
  printSource.current = { data, label }
  // Druck (#415): ob die Seitenzahl in den Rand kommt, gesetzt, sobald die Gestaltung feststeht (unten).
  const pageNumbers = useRef(true)
  useEffect(() => {
    if (!printId) return
    document.body.classList.add('print-one')
    // Der Seitentitel wird zum Dateinamen beim „Als PDF speichern“. Aufgeräumt wird erst bei der
    // nächsten Bedienung, nicht schon bei `afterprint` (Safari, siehe printJob.ts).
    const { data, label } = printSource.current
    const st = data?.statements.find((s) => s.tenancyId === printId)
    const job = startPrint({
      title: st ? `${data ? printedSettlementTitle(data, st.tenancyId) : `${SETTLEMENT_WORD} ${label}`} ${st.unitName} ${st.tenantName}` : document.title,
      // „Seite x von y“ nur beim Druck dieser einen Abrechnung (#415, Teil 2); der Fußvermerk steht im Fluss (Letter.tsx).
      pageNumbers: pageNumbers.current,
      onDone: () => {
        document.body.classList.remove('print-one')
        setPrintId(null)
      },
    })
    return () => {
      job.cancel()
      document.body.classList.remove('print-one')
    }
  }, [printId])

  // Alle Mieter drucken: wie Strg+P, mit dem Titel der Abrechnung als Dateiname.
  useEffect(() => {
    if (!printingAll) return
    const { data, label } = printSource.current
    const job = startPrint({
      title: data ? printedSettlementTitle(data) : `${SETTLEMENT_WORD} ${label}`,
      onDone: () => setPrintingAll(false),
    })
    return () => job.cancel()
  }, [printingAll])

  // #967: je Mieter die Auswahl des Drucks setzen, wie beim Druck einer Abrechnung (`print-one`, „Seite x von y“ ohne
  // Briefpapier, jede Datei zählt für sich), und warten, bis gezeichnet ist; dann schreibt das Fenster. `null` räumt auf.
  const showForPdf = useCallback(async (id: string | null) => {
    flushSync(() => setPdfTarget(id))
    pdfPageStyle.current?.remove()
    pdfPageStyle.current = null
    if (id === null) {
      document.body.classList.remove('print-one')
      return
    }
    document.body.classList.add('print-one')
    if (pageNumbers.current) {
      const style = document.createElement('style')
      style.dataset.pageNumbers = ''
      style.textContent = PAGE_NUMBER_CSS
      document.head.append(style)
      pdfPageStyle.current = style
    }
    await waitForPrintRender(pdfSheet() ?? document)
    // Die Notbremse (#647) wie bei `beforeprint`; sie darf das Speichern nie verhindern
    try {
      fitForPrint(window)
    } catch (e) {
      console.error('Druck: Notbremse gegen Verkleinern gescheitert (#647)', e)
    }
  }, [])
  // Verlässt jemand die Seite mitten im Lauf: abbrechen und die Druckauswahl wegnehmen
  useEffect(() => () => {
    pdfCancel.current = true
    if (pdfPageStyle.current) {
      pdfPageStyle.current.remove()
      document.body.classList.remove('print-one')
    }
  }, [])

  // Vorschau öffnen und schließen: der Fokus auf die Überschrift der Vorschau, beim Zurück auf „Ansehen“ des Mieters.
  function openPreview(id: string) {
    returnTo.current = id
    setPreviewId(id)
  }
  function closePreview() {
    setPreviewId(null)
  }
  // Aus der Vorschau zu „Zu prüfen“ (Durchsicht K4): der Fokus auf die Karte statt auf „Ansehen“.
  const CHECKS = '\u0000checks'
  function backToChecks() {
    returnTo.current = CHECKS
    setPreviewId(null)
  }
  useEffect(() => {
    if (previewId) {
      previewHeading.current?.focus()
      return
    }
    const back = returnTo.current
    returnTo.current = null
    if (back === CHECKS) document.getElementById(checksId)?.focus()
    else if (back) document.getElementById(`${previewIds}-${back}`)?.focus()
  }, [previewId, previewIds, checksId])

  // Das Fenster „Drucken“: merkt sich die Häkchen, damit „Abbrechen“ sie wiederherstellt.
  function openPrint(scope: PrintScope) {
    printBefore.current = { letterChoice, settings: printDraft.value, dirty: printDraft.dirty }
    setPrintDrawer({ scope })
  }
  // Gespeichert im Fenster (Durchsicht K2): Der gespeicherte Stand ist der neue Stand von vorher, und das Fenster
  // vergleicht ab jetzt mit ihm (neu eingehängt über `key`); „Abbrechen“ fragt dann nicht und stellt nichts Altes her.
  const [printSaves, setPrintSaves] = useState(0)
  async function savePrintInDrawer(value: typeof printDraft.value) {
    await savePrint(value)
    printBefore.current = { letterChoice, settings: value, dirty: false }
    setPrintSaves((n) => n + 1)
  }
  function cancelPrint() {
    const before = printBefore.current
    if (before) {
      setLetterChoice(before.letterChoice)
      if (before.dirty) printDraft.set(before.settings)
      else printDraft.discard()
    }
    printBefore.current = null
    setPrintDrawer(null)
  }
  const { busy: printBusy, run: runPrint } = useSaving()
  function printNow() {
    const scope = printDrawer?.scope
    if (!scope) return
    void runPrint(async () => {
      if (!(await goOnPrinting(scope))) return
      printBefore.current = null
      setPrintDrawer(null)
      if (scope === 'all') setPrintingAll(true)
      else setPrintId(scope)
    })
  }
  // #967: „Alle als PDF speichern …“ (Ordner, eine Datei je Mieter) bzw. „Als PDF speichern …“ (der gewählte Mieter,
  // Speichern-Dialog). Dieselben Rückfragen wie vor dem Druck; nach dem Speichern schließt das Fenster wie nach dem Druck,
  // nach dem Abbrechen bleibt es offen.
  const pdf = pdfBridge()
  function saveAsPdf(mode: PdfMode) {
    const scope = mode === 'folder' ? 'all' : printDrawer?.scope
    if (!scope || !pdf || !data) return
    const period = data.period
    void runPrint(async () => {
      if (!(await goOnPrinting(scope))) return
      const chosen = scope === 'all' ? views : views.filter((v) => v.st.tenancyId === scope)
      const items = chosen.map((v) => ({ id: v.st.tenancyId, name: pdfFileName(period, v.st.unitName, v.st.tenantName, data.scope?.kind === 'heating') }))
      pdfCancel.current = false
      const pageTitle = document.title
      try {
        const result = await runPdfExport({
          bridge: pdf, mode, items, sheet: pdfSheet, cancelled: () => pdfCancel.current,
          show: async (id) => {
            // Der Titel steht in den Angaben der PDF; je Datei ihr Name, wie bei den Schreiben (printJob.ts)
            const name = items.find((i) => i.id === id)?.name
            document.title = name ? name.replace(/\.pdf$/i, '') : pageTitle
            await showForPdf(id)
          },
          onProgress: (done, total) => setPdfProgress({ done, total }),
        })
        if (!result) return
        toast(pdfDoneText(result))
        if (!result.cancelled) {
          printBefore.current = null
          setPrintDrawer(null)
        }
      } catch (e) {
        toast(pdfFailedText(e), 'error')
      } finally {
        document.title = pageTitle
        setPdfProgress(null)
      }
    })
  }

  // #760: Kosten des Zeitraums wie im Brief, Mieter und Vermieter ohne die Gegenbuchungen der Überträge.
  const kpi = data ? settlementTotals(data) : null
  // Ein Zeitraum ohne Abrechnung, Pauschale und Kosten: kein Entwurf, keine Kennzahlen, nur der erste Schritt (N12).
  // Abgeschlossen bleibt die Karte zum Wiederöffnen (Durchsicht K1).
  const empty = data ? emptySettlement(data) && !data.closed : false
  const start = startStep(units, tenancies, label, calendar, property)

  // §556 Abs. 3 BGB: Die Abrechnung muss dem Mieter binnen 12 Monaten nach Ende des
  // Abrechnungszeitraums zugehen, sonst sind Nachforderungen ausgeschlossen. Nach dem
  // Wiederöffnen zählt der frühere Versand weiter (#142, siehe deadlineView). Bezeichnung und Frist
  // vom Server (#208).
  // Teil 2b: Vor #415 abgeschlossen druckt die ganze Abrechnung wie damals, ohne Logo und Briefpapier.
  // Druck in Safari (#286): Briefpapier nur, wo der Browser die Ränder je Druckseite wiederholen kann (`canPagePaper`).
  const planned = printDesign(designs, { legacy: !!data?.closed && !data?.letters, pagedPaper: canPagePaper() })
  // Erst geladen, dann gedruckt: Eine PDF als Briefpapier rendert pdf.js vorab zu einem Bild, wie die Belegkopien; bis
  // dahin wartet „Drucken“. Fehlt eine Datei, druckt die Seite ohne sie (Durchsicht M2, `printedDesign`).
  const design = printedDesign(planned, loadedDesign)
  const plannedKey = designKey(planned)
  useEffect(() => {
    let alive = true
    const load = (f: typeof planned.logo, label: string, failed: string[]) => (f ? designImage(f).catch(() => { failed.push(label); return null }) : Promise.resolve(null))
    const failed: string[] = []
    void Promise.all([load(planned.logo, 'Logo', failed), load(planned.paper, 'Briefpapier', failed), load(planned.follow, planned.follow?.file === planned.paper?.file ? 'Briefpapier' : 'Briefpapier der Folgeseiten', failed)])
      .then(([logo, paper, follow]) => { if (alive) setLoadedDesign({ key: plannedKey, logo, paper, follow, failed: [...new Set(failed)] }) })
    return () => { alive = false }
  }, [plannedKey])
  const missingDesign = [...new Set([...(designs?.missing ?? []), ...design.failed])]
  const deadlineInfo = data ? deadlineView(data.period.label, data.deadline, data.closed?.sentAt ?? null, history, new Date(), data.period.to, data.nonResidential === true, settlementDispatch(data)) : null

  // Alles, was eine Mieterabrechnung zum Drucken braucht, einmal je Mieter: für die Abrechnung selbst, für das Fenster
  // „Drucken“ (was vor dem Druck zu prüfen ist) und für „Zu prüfen“.
  function viewOf(data: Settlement, st: Statement) {
              const draftMark = showsDraftMark(noticesOf(data), !!data.closed)
              // #760: Kosten, die ein Fehler aus der Verteilung nimmt; dann druckt der Brief den vorläufigen Stand.
              const undistributed = undistributedOf(data, st.tenancyId)
              // Vor #415 abgeschlossen: kein eingefrorenes Anschreiben, gedruckt wird der bisherige Aufbau (Durchsicht S1).
              const legacy = !!data.closed && !data.letters
              const tenancy = tenancies.find((t) => t.id === st.tenancyId)
              // Belege, die in dieser Abrechnung tatsächlich vorkommen (für die Anlage)
              const stFiles = printAttachments ? statementInvoiceFiles(st.rows, costItems, bookedFiles) : []
              const attachmentsReady = stFiles.every((f) => attachmentPages[f])
              // Positionen nach Kostenart gruppieren - mit Zwischensumme, sobald eine
              // Kostenart mehrere Positionen hat (erleichtert den Abgleich mit dem Bescheid).
              // #704: Gruppiert wird nach der Bezeichnung (`categoryLabelOf`): Ein Sammelbetrag des Messdienstes mit Wasser
              // heißt anders als „Heizung und Warmwasser“ allein und bekommt keine gemeinsame Zwischensumme damit. Ohne die
              // Angabe ist die Bezeichnung die Kostenart, die Gruppen also dieselben wie zuvor.
              // #946: Mit „Positionen gleicher Kostenart zusammenfassen“ am Objekt zeigt die Aufstellung die Zeilen aus
              // `combinedRows` (vom Server, beim Abschluss eingefroren); Rechenweg und alles andere bleiben je Position.
              const groups: { category: string; rows: SettlementRow[] }[] = []
              for (const r of st.combinedRows ?? st.rows) {
                const g = groups.find((x) => x.category === categoryLabelOf(r))
                if (g) g.rows.push(r)
                else groups.push({ category: categoryLabelOf(r), rows: [r] })
              }
              const letter = legacy ? null : letterOf(data, st, { settings, property, tenancies })
              // Durchsicht F3: mit Absatz zur Berichtigung nie vor dem Tag der K.
              const letterDate = letterDateOf(sentAtOf(st.tenancyId), letter, localToday())
              const attachmentCount = printAttachments ? stFiles.length : 0
              const paragraphs = letter ? letterParagraphs(letter, st.balanceCents, { date: letterDate, attachments: attachmentCount }, undistributed) : []
              // Abgeschlossen gilt die eingefrorene Frist, nicht die heutige Einstellung (Durchsicht S2).
              const frozenDays = Number(letter?.values.Zahlungsfrist)
              const paymentDays = data.closed && Number.isFinite(frozenDays) && frozenDays > 0 ? frozenDays : landlord?.paymentDeadlineDays
              const lockedId = `letter-locked-${st.tenancyId}`
              // Teil 2: mit oder ohne Anschreiben; Kopf, Fußzeile und Fußvermerk aus dem Anschreiben, abgeschlossen also
              // eingefroren. Ein Abschluss aus Teil 1 kennt Anschrift und Fußzeile des Vermieters nicht: keine Anschrift
              // im Kopf (die Rücksendeangabe ist eingefroren) und keine Fußzeile.
              const showLetter = letter !== null && withLetter
              const print = { date: letterDate, attachments: attachmentCount }
              // Ein Abschluss ohne eingefrorene Fußzeile (zwischen #421 und Teil 2) druckt keine, statt Kontakt und Bank von heute
              // (Durchsicht zu PR #427, K3).
              const footerText = printFooter && letter && !design.paper ? (letter.sender ? (letter.sender.footer ?? '') : (landlord ? footerLine(landlord) : '')) || null : null
              const head = letter ? {
                sender: letter.sender?.name ?? landlord?.landlordName ?? '',
                senderAddress: letter.sender ? (letter.sender.address ?? '') : (landlord?.landlordAddress ?? ''),
                returnLine: letter.sender?.returnLine ?? (landlord ? returnLine(landlord, property) : letterhead('', property)),
                // Ohne eingefrorene Anschrift (Abschluss aus der ersten Fassung von #415) wie damals mit der Wohnung als Zeile.
                recipient: letter.recipient ?? (data.closed ? formerRecipientLines(st.tenantName, st.unitName, tenancy, property) : recipientLines(st.tenantName, tenancy, premisesOf(entranceOf(units.find((u) => u.id === tenancy?.unitId), units), property))),
                // Informationsblock nach DIN 5008 (Druck, #415): Ansprechpartner, Kontakt, Ort und Datum.
                info: infoRows(letter.sender ?? { name: landlord?.landlordName ?? '', returnLine: '' }, fmtDate(letterDate), tenantNumberShown(letter, tenancy, printTenantNumber, !!data?.closed)),
                foldMarks: printFoldMarks,
                draftMark: draftMark ? DRAFT_MARK : null,
                // Teil 2b: Logo oben rechts; mit Briefpapier entfällt der Absender von Mietfuchs (Letter.tsx).
                logo: design.logo,
                paper: design.paper,
              } : null
              const subject = letter && !showLetter ? renderLetterText(letter.texts.subject, print) : ''
              const underTable = letter && !showLetter ? statementParagraphs(letter, st.balanceCents, print, undistributed) : []
              // #624: der Zahlungs-QR-Code aus dem Anschreiben (abgeschlossen eingefroren), nur bei Nachzahlung und Schalter an;
              // er steht direkt nach dem Satz zur Nachzahlung und entfällt mit ihm (Durchsicht Befund 4/5).
              const sentenceShown = (showLetter ? paragraphs : underTable).some((p) => p.block === 'backPayment')
              const paymentQr = sentenceShown ? paymentQrOf(letter, st.balanceCents, print, printPaymentQr) : null
              const qrReason = printPaymentQr ? paymentQrReason(letter, st.balanceCents, sentenceShown) : null
              // Druck (#415): je Seite Abrechnung, Objekt und Wohnung; Kontakt und Bank stehen auf der Briefseite, nicht auf jeder.
              const footnote = letter ? footnoteText(letter) : null
              // #229: fehlt nach dem Auszug die neue Anschrift, oder hat sie sich nach dem Abschluss geändert? Verglichen wird
              // mit dem, was gedruckt würde (abgeschlossen also eingefroren).
              const addressState = addressCheck(st, tenancy, head?.recipient, property, localToday(), sentAtOf(st.tenancyId), entranceOf(units.find((u) => u.id === tenancy?.unitId), units))
    return { st, letterDate, draftMark, undistributed, legacy, tenancy, stFiles, attachmentsReady, groups, letter, attachmentCount, paragraphs, paymentDays, lockedId, showLetter, print, footerText, head, subject, underTable, footnote, addressState, paymentQr, qrReason }
  }
  const views = data ? data.statements.map((st) => viewOf(data, st)) : []
  // Mit Briefpapier hat die Seite keinen Rand und damit keine Randfelder.
  pageNumbers.current = !design.paper
  const preview = views.find((v) => v.st.tenancyId === previewId) ?? null
  const around = neighbors(views.map((v) => v.st.tenancyId), previewId ?? '')
  const nameOf = (id: string | null) => views.find((v) => v.st.tenancyId === id)?.st.tenantName ?? ''
  const prevName = nameOf(around.prev)
  const nextName = nameOf(around.next)
  const rows = data ? tenantRows(data) : []

  // Was die Seite selbst vor dem Versand prüft (Anschrift, Länge von Anschreiben und Anschrift, #229, #415), als Hinweise
  // derselben Gestalt wie die der Berechnung; in „Zu prüfen“, im Fenster „Drucken“ und weiter in der Vorschau.
  function pageChecks(v: ReturnType<typeof viewOf>): Notice[] {
    const out: Notice[] = []
    const who = `${v.st.tenantName}, ${v.st.unitName}`
    // #1014: gegliedert wie die Hinweise der Berechnung (pageNotices.ts)
    if (v.addressState) out.push(addressPageNotice(v.addressState, v.st.tenantName, v.st.unitName, v.st.tenancyId))
    if (v.showLetter && exceedsOnePage(v.paragraphs.map((p) => p.text), v.paymentQr ? PAYMENT_QR_LINES : 0)) out.push(letterLongNotice(who))
    if (v.head && returnLineTooLong(v.head.returnLine)) out.push(returnLineNotice(v.head.returnLine))
    const field = v.head ? addressFieldNotice(who, v.head.recipient) : null
    if (field) out.push(field)
    // Absender fehlt (Praxistest) bis zum Versand. Abgeschlossen ist der Absender eingefroren, dann hilft nur Wiederöffnen
    // (Durchsicht). Je Abrechnung einmal (uniqueChecks), denn der Absender ist bei allen Mietern derselbe. Solange das
    // Briefpapier noch lädt, gilt es als da (Durchsicht: sonst blinkte der Hinweis kurz auf).
    const signature = v.showLetter ? v.paragraphs.find((p) => p.block === 'signature')?.text ?? '' : ''
    const paper = !!v.head?.paper || (!design.ready && !!planned.paper)
    if (!sentAtOf(v.st.tenancyId) && v.head && senderMissing({ sender: v.head.sender, signature, paper })) {
      out.push(senderNotice(!!data?.closed))
    }
    // Systemprüfung: Der Satz zur Nachzahlung bittet um Überweisung, aber das Anschreiben trägt keine IBAN (abgeschlossen die
    // eingefrorene). Nur bei den Mietern mit Nachzahlung, bis zum Versand, nicht mit Briefpapier; ein Hinweis, keine Sperre
    // (letterView.ts).
    const backPayment = (v.showLetter ? v.paragraphs : v.underTable).find((p) => p.block === 'backPayment')?.text
    if (!sentAtOf(v.st.tenancyId) && v.letter && ibanMissing({ balanceCents: v.st.balanceCents, iban: v.letter.values?.IBAN, sentence: backPayment, paper })) {
      out.push(ibanNotice(!!data?.closed))
    }
    // #762, Durchsicht M1: Der Brief kündigt etwas anderes an als die schon übernommene Stufe; er nennt dann einen neuen Monat.
    const conflict = data?.closed ? undefined : data?.takenConflicts?.find((c) => c.tenancyId === v.st.tenancyId)
    if (conflict) out.push(takenConflictPageNotice(conflict))
    // Rechtliche Ergänzung (#762): Beim vorläufigen Stand die Abrechnungsfrist, für alle betroffenen Mieter derselbe Text
    // (die ganze Abrechnung, `uniqueChecks` nennt ihn einmal).
    const deadlineNotice = v.undistributed && data ? undistributedDeadlineNotice(undistributedOf(data) ?? v.undistributed) : null
    if (deadlineNotice) out.push(deadlineNotice)
    // #691, Durchsicht: Ein eigener Text zum Guthaben in Vorlage oder Objekt gilt nach dem Auszug nicht; ruhig genannt,
    // solange die Abrechnung offen ist (danach ist der Text eingefroren).
    if (!data?.closed && v.letter?.ended && v.st.balanceCents > 0
      && creditTextUnused({ installation: templates?.installation, property: templates?.property, own: tenancyLetters[v.st.tenancyId]?.texts })) {
      out.push(creditMovedOutNotice(who))
    }
    // #945, Durchsicht: Ebenso ein eigener Text zur Nachzahlung bei Lastschrift (auch der des Mieters, er wird nicht übertragen).
    if (!data?.closed && v.letter?.debit && v.st.balanceCents < 0
      && backPaymentTextUnused({ installation: templates?.installation, property: templates?.property, own: tenancyLetters[v.st.tenancyId]?.texts })) {
      out.push(backPaymentDebitNotice(who))
    }
    return out
  }
  // Je Hinweis einmal (die Rücksendeangabe ist bei allen Mietern dieselbe).
  const uniqueChecks = (list: Notice[]) => list.filter((n, i) => list.findIndex((m) => m.title === n.title && m.text === n.text) === i)
  const ownChecks = uniqueChecks(views.flatMap(pageChecks))
  const checks = checkList(data ? [...noticesOf(data), ...ownChecks] : [])
  const people = noticePeople(data?.statements ?? [])
  // Je Mieter die Titel der eigenen Prüfungen, als Merker in der Tabelle der Übersicht.
  const checksByTenancy = new Map(views.map((v) => [v.st.tenancyId, pageChecks(v).map((n) => (n.code === 'page.address' ? 'Anschrift prüfen' : n.title.replace(/ \(.*\)$/, '')))]))
  // Vor dem Abschluss: was der Brief je Mieter an neuer Vorauszahlung ankündigt (abgeschlossen zeigt es die Karte zu #317).
  // Gilt der gewählte Betrag schon, sagt die Zeile das (Durchsicht S1), mit derselben Regel wie `lettersOf`.
  const announced = new Map(data && !data.closed ? views.map((v) => {
    const own = tenancyLetters[v.st.tenancyId]?.adjustment
    const from = own?.from ?? adjustFromFor(localToday(), data.period.to, templates?.letterDates?.effective.adjustFromMonths)
    // #947: der Vorschlag, wie der Brief ihn nennt: auf den Schritt der Vorlage gerundet (`steppedSuggestion` gegen das „bisher“)
    const suggested = steppedSuggestion(v.st.suggestedMonthlyCents, templates?.adjustRules?.effective.stepCents ?? DEFAULT_ADJUST_RULES.stepCents, prepaymentBeforeAt(data, v.st, v.tenancy, from, null)?.cents ?? null)
    const chosen = v.letter?.adjustment.mode === 'custom' ? own?.cents ?? null : suggested > 0 ? suggested : null
    // #762, Durchsicht M1: Gilt der gewählte Betrag bis zum Ende des Zeitraums durchgehend, gilt er ebenso schon.
    const current = currentPrepaymentAt(data, v.st, v.tenancy, from) ?? (chosen !== null && prepaymentBeforeAt(data, v.st, v.tenancy, from, { cents: chosen, heatingCents: null })?.differs === false ? chosen : null)
    // #760: Ein vorläufiger Brief kündigt nichts an; dann nennt die Zeile weder den Auszug noch „gilt schon“ als Grund.
    return [v.st.tenancyId, announcedAdjustment(v.letter, v.st.balanceCents, v.undistributed) ?? endsBeforeNote(v.letter, chosen, v.tenancy?.end, from, v.undistributed) ?? alreadyAppliesNote(v.letter, chosen, current, v.undistributed) ?? withheldLetterNote(v.letter, v.undistributed)]
  }) : [])
  const anyAnnounced = [...announced.values()].some((t) => t !== null)
  const basisNote = data ? prepaymentBasisNote(data) : null
  const fixOf = (n: Notice) => {
    // Absender fehlt: zum Namen des Vermieters, in die Stammdaten, wenn das Objekt einen eigenen Namen führt (gespeichert
    // nur als leerer Text aus älteren Daten oder über die API; das Formular speichert dann `null`). Abgeschlossen kein
    // Knopf: Der Absender ist eingefroren, der Text nennt „wieder öffnen“.
    // Bankverbindung fehlt: ebenso, zur IBAN in derselben Karte.
    if (n.code === 'page.sender' || n.code === 'page.iban') {
      if (data?.closed || !onNavigate) return null
      const fix = senderFix(n.code === 'page.iban' ? property?.iban != null : property?.landlordName != null)
      return { label: fix.label, onClick: () => onNavigate(fix.tab, fix.focus) }
    }
    const t = noticeTarget(n.subject, n.code)
    return t && onNavigate ? { label: t.label, onClick: () => onNavigate(t.tab, t.focus) } : null
  }
  const deviation = data?.closed ? deviationView(data.deviation, { sent: !!data.closed.sentAt, supplemented: supplements.supplements.length > 0 }) : null
  const zones = checkZones(checks, deviation?.level === 'warning', deviation?.level === 'hint')
  // #765: „Hinweise“ trägt das Ziel `checks`, wenn oben nichts steht; ein Sprung zu „Hinweise“ geht dann dorthin, und
  // ohne Hinweise nach oben. Erst hier, denn welche Karte da ist, steht erst mit der Abrechnung fest.
  const hintsElsewhere = focus?.kind === 'section' && focus.section === 'hints' && !(zones.top && zones.bottom)
  // Erst wenn der Inhalt bedienbar ist: Solange er `inert` ist, nimmt die Karte den Fokus nicht an.
  const atHeating = (focus?.kind === 'heatingObjections' || focus?.kind === 'heatingDispatch') && target !== null && focus.id === `${target.plantId}|${target.period}` && loadedPath === paths.load && isFresh(loadState)
  const sectionFocus = useMemo<JumpTarget | null | undefined>(() => (hintsElsewhere ? CHECKS_TARGET : !atHeating ? focus : focus?.kind === 'heatingDispatch' ? { kind: 'section', section: focus.section } : OBJECTIONS_TARGET), [hintsElsewhere, atHeating, focus])
  const jumpAt = useSectionJump(sectionFocus, ABRECHNUNG_SECTIONS, !!data, onFocusDone)

  // Die Aktionen unter „Mehr“: Anschreiben und Briefpapier des Objekts, Export.
  const letterMore = !!data && !empty && data.statements.length > 0 && ((!!propertyId && !!templates) || (!!designs && !!propertyId))
  const exportMore = !!data && !empty && !target
  // Praxistest 0.22: die ausgestellten Rechnungen (E-Rechnung mit lesbarer Fassung) auch hier, nicht nur in der Vorschau.
  const invoicesMore = invoiceRows(data?.statements ?? [], !!data?.closed)
  // #1016: Den Einstieg gibt es, sobald ein Mieter die Abrechnung bekommen hat; mit Eintrag steht er an der Karte.
  const objectionMore = !!data && objections.objections.length === 0 && objections.tenants.length > 0
  const moreItems = letterMore || exportMore || objectionMore || invoicesMore.length > 0

  // Was gedruckt würde und ob es schon geht.
  const printViews = printDrawer ? (printDrawer.scope === 'all' ? views : views.filter((v) => v.st.tenancyId === printDrawer.scope)) : []
  const printBlocked = printAttachments && (bookedList === null || !printViews.every((v) => v.attachmentsReady))
    ? 'Belegkopien werden noch vorbereitet …'
    : !design.ready ? 'Logo und Briefpapier werden noch vorbereitet …' : null
  const printWarnings = uniqueChecks(printViews.flatMap(pageChecks))
  if (planned.paperSkipped) printWarnings.push(paperBrowserNotice())
  // #691: Logo auf Briefpapier ohne oder mit wenig Platz; wer die Einstellung schon hat, erfährt es hier.
  const logoNote = logoSpaceNotice(planned.logoSpace)
  if (logoNote) printWarnings.push(logoNote)

  const stateActions = data && (
            <div ref={sentAtCard} {...jumpAt('sentAt', 'flex flex-wrap items-end justify-end gap-2')}>
              {isClosed ? (
                // Der Versand ist ein eigener Schritt nach dem Abschluss (#337): erst „Als versendet markieren“, dann das
                // Datum (Vorgabe heute) mit „Speichern“. Ein gespeichertes Datum steht im Feld.
                !data.closed?.sentAt && !marking && !sentAt.dirty && !sentAt.error ? (
                  <button type="button" className="btn" data-jump-focus onClick={() => { setMarkingScope(sentAtScope); sentAt.set(localToday()) }}>
                    Als versendet markieren
                  </button>
                ) : (
                  <>
                    <label className="field" title="Datum, an dem die Abrechnung an die Mieter ging - maßgeblich für die §556-Frist">
                      versendet am
                      <input
                        type="date"
                        data-jump-focus
                        autoFocus={!data.closed?.sentAt}
                        value={sentAt.value}
                        disabled={sentAt.saving}
                        onChange={(e) => sentAt.set(e.target.value)}
                      />
                    </label>
                    <DraftActions draft={sentAtDraft} onSave={saveSentAt} what="Versanddatum" />
                    {/* Geleert gleicht der Entwurf dem Gespeicherten, „Verwerfen“ beendet den Schritt dann trotzdem. */}
                    {marking && !sentAt.dirty && (
                      <button type="button" className="btn small secondary" onClick={sentAtDraft.discard}>
                        Verwerfen{' '}<span className="sr-only">(Versanddatum)</span>
                      </button>
                    )}
                  </>
                )
              ) : (
                <>
                  <button className="btn" disabled={!data || data.totalCostsCents === 0} aria-describedby={data.totalCostsCents === 0 ? 'close-none' : undefined} onClick={() => void closeSettlement()}>
                    🔒 {docLabel} abschließen
                  </button>
                  {data.totalCostsCents === 0 && <span id="close-none" className="muted">Noch keine Kosten erfasst, nichts abzuschließen.</span>}
                </>
              )}
              {data.statements.length > 0 && (
                <button className="btn secondary" onClick={() => openPrint('all')}>🖨 Drucken / PDF</button>
              )}
              {moreItems && (
                <DisclosureButton open={moreOpen} onToggle={() => setMoreOpen((o) => !o)} closedLabel="Mehr" openLabel="Weniger" controls={moreId} className="btn secondary" />
              )}
              {/* Mit Abstand zu „Speichern“ des Versanddatums, rot beim Überfahren und „…“, weil eine Rückfrage folgt (#346 Schritt 7, M19). */}
              {isClosed && <button className="btn ghost danger-ghost ml-auto" onClick={() => void reopenSettlement()}>Wieder öffnen …</button>}
            </div>
  )

  // „Ergebnis je Mieter“ und „Ergebnis aller Objekte“ sind seit #1128 Berichte der Seite „Berichte“; die Knöpfe hier führen
  // hinein. „Alle Objekte“ erst ab zwei nicht archivierten, wie die Kachel.
  const allResults = onNavigate && properties.filter((p) => !isArchived(p)).length >= 2
    ? <button type="button" className="btn secondary" onClick={() => onNavigate('berichte:tenantResultsAll')}>Ergebnis aller Objekte ansehen</button>
    : null
  return (
    <>
      <div className="no-print">
        {/* Die Knöpfe der Seite stehen oben rechts wie überall (#991, ein Ort je Aktion): der eine Primärknopf des Zustands
            (abschließen, als versendet markieren, dort dann das Datum), „Drucken“, „Mehr“, „Wieder öffnen …“. Im leeren
            Zeitraum gibt es sie nicht; in der Vorschau eines Mieters stehen dort Drucken und sein Anschreiben. */}
        <PageHeader title="Abrechnung" subtitle={'Die fertige Betriebskostenabrechnung pro Mieter - als PDF speichern über „Drucken“.'}
          actions={preview
            ? (
              // In der Vorschau eines Mieters: Drucken dieses Mieters und sein Anschreiben, oben rechts wie in der Übersicht
              // (#991, Durchsicht der Einheitlichkeit); der Grund einer Sperre steht dahinter.
              <>
                <button className="btn secondary" onClick={() => openPrint(preview.st.tenancyId)}>
                  🖨 Drucken / PDF{' '}<span className="sr-only">{`(${preview.st.tenantName})`}</span>
                </button>
                <button
                  className="btn secondary"
                  disabled={isClosed || !templates}
                  aria-describedby={isClosed ? preview.lockedId : undefined}
                  onClick={() => setLetterEdit({ kind: 'tenancy', tenancyId: preview.st.tenancyId })}
                >
                  Anschreiben bearbeiten
                </button>
                {isClosed && <span id={preview.lockedId} className="muted">{preview.legacy ? 'Vor dem Anschreiben abgeschlossen; gedruckt wird wie bisher.' : 'Abgeschlossen; das Anschreiben ist eingefroren.'}</span>}
              </>
            )
            : data && !empty && loadState.phase === 'ready' ? stateActions : undefined} />
      </div>
      {/* „Mehr“ geht direkt unter dem Seitenkopf auf, dessen Knopf es öffnet */}
      {moreItems && moreOpen && (
        // Direkt unter der Knopfzeile, vor den Hinweisen (#991, Rückmeldung nach Schritt 7). Reihenfolge nach Gebrauch: das
        // Ergebnis ansehen, dann wie der Brief aussieht, Rechnungen, zuletzt die Daten. Jede Zeile ist eine `MoreRow`.
        <div id={moreId} className="more-panel no-print">
          {exportMore && allResults && (
            <MoreRow title="Ergebnis aller Objekte" text="Guthaben, Nachzahlung und neue Vorauszahlung aller Mieter aller Objekte, zum Ansehen, Drucken und als Tabelle.">
              {allResults}
            </MoreRow>
          )}
          {objectionMore && (
            <MoreRow title="Einwendung eines Mieters" text="Hat ein Mieter der Abrechnung widersprochen? Halten Sie fest, wann und ob es geklärt ist; das Cockpit erinnert, solange es offen ist.">
              <button type="button" className="btn secondary" onClick={() => setObjectionFor('new')}>Einwendung eintragen</button>
            </MoreRow>
          )}
          {letterMore && (
            <MoreRow title="Anschreiben" text={<>
              {withLetter ? 'Die Vorlage aller Objekte steht in den Einstellungen; hier weichen Sie für dieses Objekt ab, je Mieter mit „Anschreiben bearbeiten“ in seiner Vorschau.' : 'Ohne Anschreiben stehen Ergebnis, Anpassung und Belegeinsicht unter der Tabelle; ob es mitgedruckt wird, steht in der Vorlage, für alle Objekte in den Einstellungen.'}
              {isClosed ? ' Abgeschlossen: Das Anschreiben ist eingefroren.' : ''}
            </>}>
              {propertyId && templates && (
                <button className="btn secondary" onClick={() => setLetterEdit({ kind: 'property' })}>Vorlage für dieses Objekt bearbeiten</button>
              )}
            </MoreRow>
          )}
          {/* Teil 2b: Logo und Briefpapier, die Vorgabe aus den Einstellungen oder eine eigene für dieses Objekt. */}
          {letterMore && designs && propertyId && (
            <MoreRow title="Logo und Briefpapier" text={`${designSummary(designs.property ?? designs.installation)}${designs.property ? ' (eigene für dieses Objekt)' : ' (wie in den Einstellungen)'}`}>
              <button className="btn secondary" onClick={() => setDesignEdit(true)}>Logo und Briefpapier für dieses Objekt</button>
            </MoreRow>
          )}
          {invoicesMore.length > 0 && (
            <MoreRow title="Rechnungen" text="Je Mieter als ZIP: die E-Rechnung (maßgeblich) und die lesbare PDF, soweit vorhanden.">
              <div className="grid gap-2">
                {invoicesMore.map((r) => (
                  <div key={r.tenancyId} className="flex flex-wrap items-center gap-2">
                    <span>{`${r.tenantName}, Nr. ${r.number}`}</span>
                    <InvoiceDownload number={r.number} onError={(t) => toast(t, 'error')} />
                  </div>
                ))}
              </div>
            </MoreRow>
          )}
          {exportMore && (
            <MoreRow title="Daten exportieren" text="Die Zahlen dieser Abrechnung, etwa für ein eigenes Layout (Beträge in JSON in Cent).">
              <button className="btn secondary" onClick={() => void exportData('json')}>Als JSON exportieren</button>
              <button className="btn secondary" onClick={() => void exportData('csv')}>Als CSV exportieren</button>
            </MoreRow>
          )}
        </div>
      )}
      {error && loadState.phase === 'ready' && <NoticeBox level="error" action={error} />}
      {/* Teil 2b: Mit Briefpapier ohne Seitenrand, das Papier der Folgeseiten einmal für alle Druckseiten. */}
      {design.paper && <style>{PAPER_PAGE_CSS}</style>}
      {/* Auch für Strg+P und das Menü des Browsers, nicht nur im Fenster „Drucken“ (Durchsicht K2 zu PR #443). */}
      {planned.paperSkipped && <CalcNotice className="no-print" notice={paperBrowserNotice()} />}
      {missingDesign.length > 0 && (
        <NoticeBox
          level="warning"
          className="no-print"
          title="Logo oder Briefpapier fehlt"
          action={`${missingDesign.join(', ')}: Die Datei fehlt im Datenordner (etwa nach der Rückkehr zu einer früheren Sicherung). Gedruckt wird ohne; wählen Sie die Datei unter „Logo und Briefpapier“ neu.`}
        />
      )}

      {/* Die Wahl „Welche Abrechnung?“ steht vor dem Gate und bleibt bedienbar, während die andere lädt (#758) */}
      {!preview && data && choices.length > 0 && (
        <div className="card no-print">
        {choices.length > 0 && (
          // Sichtprüfung S7/E44: ein Umschalter, dessen gewählter Teil hervorgehoben ist
          <div className="segmented no-print" role="group" aria-label="Welche Abrechnung?">
            <button type="button" aria-pressed={target === null} onClick={() => void switchTarget(null)}>{`Betriebskosten ${label}`}</button>
            {choices.map((h) => (
              <button type="button" key={`${h.plantId}|${h.period.key}`} aria-pressed={target?.plantId === h.plantId && target.period === h.period.key} onClick={() => void switchTarget({ plantId: h.plantId, period: h.period.key })}>
                {`Heizkosten ${h.period.label}${h.plantName && choices.some((c) => c.plantId !== h.plantId) ? `, ${h.plantName}` : ''} (eigene Abrechnung, Frist ${fmtDate(h.deadline)})`}
              </button>
            ))}
          </div>
        )}
        </div>
      )}
      <LoadGate state={loadState} retry={retry} what="die Abrechnung">
      {/* Zone 1, die Kopfzeile: welche Abrechnung, ihr Stand und die Frist, rechts der eine Primärknopf des Zustands,
          „Drucken“ und „Mehr“. Im leeren Zeitraum gibt es nichts zu drucken (N12); den Umschalter zur
          Heizkostenabrechnung gibt es trotzdem. In der Vorschau eines Mieters steht statt ihrer die Leiste der Vorschau. */}
      {!preview && data && (!empty || choices.length > 0) && (
      <div className="card no-print">
        {data.separateHeating && data.separateHeating.length > 0 && target === null && (
          <div className="info no-print">{`Die Heizkosten ${data.separateHeating.map((h) => h.period.label).join(', ')} rechnen Sie getrennt ab; sie stehen nicht in dieser Abrechnung.`}</div>
        )}
        {!empty && (
          <div className="flex flex-wrap items-center gap-3">
            {/* Mindestbreite für Stand und Frist: Reicht der Platz nicht, rutschen die Knöpfe darunter, statt den Text zu einer schmalen Spalte zu quetschen. */}
            <div className="min-w-0 flex-1 basis-80">
              {isClosed ? (
                <>
                  {/* Neutral, keine Erfolgsmeldung (#337): Nach dem Abschluss steht der Versand noch aus. */}
                  <span className="badge">abgeschlossen</span>{' '}
                  <span className="muted">
                    am {fmtDate(dayOfStamp(data.closed!.closedAt))} eingefroren - Änderungen an Kosten/Stammdaten wirken sich nicht mehr aus.
                  </span>
                </>
              ) : (
                <>
                  <span className="badge gray">Entwurf</span>{' '}
                  <span className="muted">Die Abrechnung wird laufend neu berechnet. Vor dem Versand abschließen, damit sich der Stand nicht mehr ändert; den Versand halten Sie danach fest.</span>
                </>
              )}
              {/* Die Frist (§ 556 Abs. 3 BGB) in derselben Zeile; läuft sie bald ab oder ist sie abgelaufen, steht sie darunter als Hinweis. */}
              {deadlineInfo && data.totalCostsCents > 0 && deadlineInfo.level === 'ok' && <div className="muted">{deadlineInfo.text}</div>}
            </div>
          </div>
        )}
        {data && deadlineInfo && data.totalCostsCents > 0 && deadlineInfo.level !== 'ok' && (
          <NoticeBox level={deadlineInfo.level === 'error' ? 'error' : 'warning'} action={deadlineInfo.text} />
        )}
        {data && <InvoicePending pending={data.invoicePending ?? []} open={!isClosed} onIssue={issueInvoices}
          fixesOf={onNavigate && ((n) => n.code !== 'vat.invoice-data-missing' ? [] : invoiceDataFixes(n.text, { ownVat: property?.ownVatEntity === true, ownLandlord: property?.landlordName != null })
            .map((f) => ({ label: f.label, onClick: () => onNavigate(f.tab, f.focus) })))} />}
        {/* Geänderte Druckeinstellungen nach dem Schließen des Fensters „Drucken“: hier speichern oder verwerfen (#309). */}
        {!printDrawer && printDraft.dirty && (
          <div className="flex flex-wrap items-center gap-2">
            <span>Druckeinstellungen geändert.</span>
            <DraftActions draft={printDraft} onSave={savePrint} what="Druckeinstellungen" />
            <span className="muted">{PRINT_DRAFT_NOTE}</span>
          </div>
        )}
        {!printDrawer && letterChoice !== null && letterChoice !== letterDefault && <p className="muted m-0">{LETTER_CHOICE_NOTE}</p>}
      </div>
      )}
      {/* Frühere Abschlüsse (#56), auch ohne Kopfzeile, etwa im leeren Zeitraum (Durchsicht K5). */}
      {!preview && (
        <>
          {history.length > 0 && (
          <details className="settlement-history no-print">
            <summary>Frühere Abschlüsse dieses Jahres ({history.length})</summary>
            <div className="muted">Beim Wiederöffnen bleibt der bisherige Stand erhalten; hier stehen die früheren, der zuletzt wiedergeöffnete zuerst.</div>
            {historyView(history).map((h) => (
              <div key={h.id} className="settlement-history-entry">
                <strong>{h.head}</strong>
                <ul>{h.lines.map((l, i) => <li key={i}>{l}</li>)}</ul>
              </div>
            ))}
          </details>
          )}
        </>
      )}

      {/* Zone 2, „Zu prüfen“: Fehler und Warnungen stehen offen wie im Baustein Notice (eingeklappt nur „Mehr dazu“),
          „Hier beheben →“ ohne Aufklappen (Durchsicht M1, K3). Die Hinweise stehen seit #765 unter der Übersicht
          (`checkZones`). Der Wortlaut der Hinweise bleibt unverändert. */}
      {!preview && data && zones.top && (
        <Card id={checksId} tabIndex={-1} title="Zu prüfen" {...jumpAt('checks', 'no-print')}>
          {deviation?.level === 'warning' && (
            // Abgeschlossenes Jahr gegen die heutige Berechnung (#56): erklären, nicht drängen.
            <NoticeBox level="warning" title={deviation.title}>
              <div>{deviation.intro}</div>
              {supplements.open.length > 0 && data.deviation?.cause !== 'calculation' && <div>Für die vorbehaltenen Kostenarten legen Sie eine Nachberechnung an, sobald die Rechnung erfasst ist (Karte „Nachberechnung“ weiter unten).</div>}
              {deviation.lines.length > 0 && <ul className="deviation-list">{deviation.lines.map((l) => <li key={l.id}>{l.text}</li>)}</ul>}
            </NoticeBox>
          )}
          <div className="notice-list">
            {/* Gleiche Hinweise mehrerer Mieter stehen in einem Kasten, wörtlich und mit jedem Betrag (noticeGroups.ts). */}
            {[...groupNotices(checks.errors, people), ...groupNotices(checks.warnings, people)].map((it, i) => (
              it.kind === 'group'
                ? <CalcNoticeGroup key={`g${i}`} item={it} fixOf={fixOf} />
                : <CalcNotice key={`n${i}`} notice={it.notice} fix={fixOf(it.notice)} />
            ))}
          </div>
        </Card>
      )}

      {data && (
        <>
          {/* Zone 3, „Übersicht“: die Kennzahlen und eine Zeile je Mieter, mit „Ansehen“ zur Vorschau. */}
          {!preview && !empty && (
            <div className="kpis no-print">
              <div className="kpi">
                <div className="v">{fmtEuro(kpi?.totalCents ?? 0)}</div>
                <div className="l">Gesamtkosten {data.period.label}</div>
                <CarryNote totals={kpi} />
              </div>
              <div className="kpi">
                <div className="v">{fmtEuro(kpi?.tenantsCents ?? 0)}</div>
                <div className="l">auf Mieter umgelegt</div>
              </div>
              <div className="kpi">
                <div className="v">{fmtEuro(kpi?.landlordCents ?? 0)}</div>
                <div className="l">Vermieteranteil</div>
              </div>
              {/* #316 (S1-6b): nur, wenn ein Mieter Umsatzsteuer trägt. Bei „zuzüglich“ kommt sie zu „auf Mieter umgelegt“
                  hinzu; bei „enthalten“ steckt sie schon darin (herausgerechnet, E21), die Kachel nennt dann nur ihren Teil. */}
              {kpi?.vatCents !== undefined && (
                <div className="kpi">
                  <div className="v">{fmtEuro(kpi.vatCents)}</div>
                  <div className="l">Umsatzsteuer berechnet</div>
                </div>
              )}
            </div>
          )}

          {/* Leerzustand (#346, Schritt 10, N12): die fehlende Voraussetzung mit dem Knopf dorthin. */}
          {!preview && data.statements.length === 0 && (data.notSettled ?? []).length === 0 && (
            <div className="card no-print">
              {empty ? (
                <>
                  <EmptyState action={onNavigate ? { label: start.label, onClick: () => onNavigate(start.tab, start.focus ?? undefined) } : null}>{start.text}</EmptyState>
                  {allResults && <div className="mt-3">{allResults}</div>}
                </>
              ) : (
                <EmptyState action={onNavigate ? { label: 'Mietverhältnis anlegen', onClick: () => onNavigate('stammdaten', NEW_TENANCY_TARGET) } : null}>
                  {`Für ${calendar ? 'das Jahr' : 'den Zeitraum'} ${label} sind Kosten erfasst, aber es gibt kein Mietverhältnis, auf das sie verteilt werden. Legen Sie eines an, oder prüfen Sie Beginn und Ende der Mietverhältnisse.`}
                </EmptyState>
              )}
            </div>
          )}

          {/* Mietverhältnisse mit Pauschale oder Inklusivmiete bekommen keine Abrechnung (#93); sie stehen als Zeile
              „Ohne Abrechnung“ mit ihrem Grund in derselben Tabelle, statt still zu fehlen. */}
          {!preview && rows.length > 0 && (
            <Card title="Abrechnungen je Mieter" tabIndex={-1} {...jumpAt('dispatch', 'no-print')} aside={onNavigate && <button type="button" className="btn small secondary" onClick={() => onNavigate('berichte:tenantResults')}>Ergebnis je Mieter ansehen</button>}>
              <Table className="stacked" aria-label="Abrechnungen je Mieter">
                <thead>
                  <tr>
                    <th scope="col">Mieter</th>
                    <th scope="col">Wohnung</th>
                    <th scope="col">Zeitraum</th>
                    <th scope="col" className="num">Kosten</th>
                    <th scope="col" className="num">Vorauszahlungen</th>
                    <th scope="col">Ergebnis</th>
                    <th scope="col"><span className="sr-only">Aktion</span></th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.tenancyId}>
                      <td data-label="Mieter">
                        <TenantName tenancyId={r.tenancyId} name={r.tenantName} />
                        {tenantDispatchLine(data.closed, r.tenancyId) && <div className="muted">{tenantDispatchLine(data.closed, r.tenancyId)}</div>}
                        {(checksByTenancy.get(r.tenancyId) ?? []).map((t) => <div key={t} className="muted">{`⚠︎ ${t}`}</div>)}
                      </td>
                      <td data-label="Wohnung">{r.unitName}</td>
                      {r.settled ? (
                        <>
                          <td data-label="Zeitraum">{r.period}<div className="muted">{daysText(r.days)}</div></td>
                          <td data-label="Kosten" className="num">{fmtEuro(r.costsCents)}</td>
                          <td data-label="Vorauszahlungen" className="num">{fmtEuro(r.prepaymentCents)}</td>
                          <td data-label="Ergebnis">
                            <strong>{tenantResult(r.balanceCents, undistributedOf(data, r.tenancyId)).main}</strong>
                            {tenantResult(r.balanceCents, undistributedOf(data, r.tenancyId)).note && <div className="muted">{tenantResult(r.balanceCents, undistributedOf(data, r.tenancyId)).note}</div>}
                            {announced.get(r.tenancyId) && <div className="muted">{announced.get(r.tenancyId)}</div>}
                          </td>
                          <td className="actions"><div className="flex justify-end gap-2 max-sm:flex-col max-sm:items-end">
                            <button id={`${previewIds}-${r.tenancyId}`} className="btn small secondary" onClick={() => openPreview(r.tenancyId)}>
                              Ansehen{' '}<span className="sr-only">{`(${r.tenantName}, ${r.unitName})`}</span>
                            </button>
                            {/* #699: nur nach dem Abschluss und nur für Abweichungen; das gemeinsame Datum steht oben. */}
                            {data.closed && (
                              <button className="btn small secondary" onClick={() => setDispatchFor({ tenancyId: r.tenancyId, tenantName: r.tenantName })}>
                                Versand …{' '}<span className="sr-only">{`(${r.tenantName}, ${r.unitName})`}</span>
                              </button>
                            )}
                          </div></td>
                        </>
                      ) : (
                        <>
                          <td data-label="Ergebnis" colSpan={4}>{`Ohne Abrechnung: ${r.reason}`}</td>
                          <td className="actions" />
                        </>
                      )}
                    </tr>
                  ))}
                </tbody>
              </Table>
              {anyAnnounced && <p className="muted">{ADJUSTMENT_NOTE}</p>}
              {basisNote && <p className="muted">{basisNote}</p>}
              {(data.notSettled ?? []).some((n) => !n.usageConflict) && (
                <p className="muted">
                  Bei Pauschale oder Inklusivmiete bleibt der Anteil des Mietverhältnisses an den Kosten beim Vermieter und zählt
                  als Werbungskosten.
                </p>
              )}
              {(data.notSettled ?? []).some((n) => n.usageConflict) && (
                <p className="muted">
                  Ein Mietverhältnis, das ganz in einer Zeit liegt, in der die Einheit laut ihrer Nutzung nicht vermietet
                  ist, bekommt keine Abrechnung. Bitte prüfen Sie in den Stammdaten Ein- und Auszug, den Nutzungswechsel und ob die
                  Betriebskosten überhaupt abgerechnet werden.
                </p>
              )}
            </Card>
          )}

          {/* #1021: nur an einer Abrechnung, die mit Vorbehalt abgeschlossen ist */}
          {!preview && data.closed && supplements.reservations.length > 0 && (
            <SupplementCard path={paths.load} propertyId={propertyId ?? null} answer={supplements} periodTo={data.period.to} jump={jumpAt('supplement', 'no-print')} onSaved={() => load()} />
          )}

          {!preview && data && objections.objections.length > 0 && (
            <ObjectionsCard list={objections} jump={jumpAt('objections', 'no-print')} onEdit={setObjectionFor} onAdd={() => setObjectionFor('new')} />
          )}

          {/* #317: was das abgeschlossene Anschreiben an neuer Vorauszahlung ankündigt, in die Staffel übernehmen. Eine
              eigene Karte unter der Tabelle, denn Stand, Warnung und Monat je Mieter wären als Spalte zu eng. */}
          {!preview && data.closed && data.letters && (
            // #762 (K4): Sprungziel „Vorauszahlung übernehmen“ aus dem Cockpit
            <div {...jumpAt('prepaymentSteps', 'no-print')}>
              <PrepaymentStepsCard key={`${paths.load}|${data.closed.closedAt}|${data.closed.sentAt ?? ''}|${JSON.stringify(data.closed.dispatches ?? [])}`} path={paths.load} propertyId={propertyId ?? null} onSaved={reload} />
            </div>
          )}

          {/* #765: die Hinweise der Stufe Hinweis nach dem Ergebnis je Mieter, in derselben Gestalt wie vorher in „Zu prüfen“
              (ganzer Text, Begriffe, „Hier beheben →“); die stillen stehen wie vorher zusammen in einer Zeile. Gibt es oben
              nichts, trägt diese Karte das Sprungziel „Zu prüfen“, sonst `hints`. */}
          {!preview && zones.bottom && (
            <Card id={zones.top ? undefined : checksId} tabIndex={zones.top ? undefined : -1} title="Hinweise" {...jumpAt(zones.top ? 'hints' : 'checks', 'no-print')}>
              <div className="notice-list">
                {deviation?.level === 'hint' && <NoticeBox level="hint" title={deviation.title} action={deviation.intro} />}
                {groupNotices(checks.hints, people).map((it, i) => (
                  it.kind === 'group'
                    ? <CalcNoticeGroup key={`g${i}`} item={it} fixOf={fixOf} />
                    : <CalcNotice key={`n${i}`} notice={it.notice} fix={fixOf(it.notice)} />
                ))}
                {checks.quiet.length > 0 && (
                  <NoticeGroup level="hint" summary={hintSummary(checks.quiet)}>
                    {groupNotices(checks.quiet, people).map((it, i) => (
                      it.kind === 'group'
                        ? <CalcNoticeGroup key={`g${i}`} item={it} fixOf={fixOf} />
                        : <CalcNotice key={`q${i}`} notice={it.notice} fix={fixOf(it.notice)} />
                    ))}
                  </NoticeGroup>
                )}
              </div>
            </Card>
          )}

          {/* Die Vorschau eines Mieters über die ganze Breite: Brief und Aufstellung, wie sie gedruckt werden. */}
          {preview && (
            <div className="card no-print grid gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <button className="btn secondary" onClick={closePreview}>‹ Zurück zur Übersicht</button>
                <span className="grow" />
                <button className="btn secondary" disabled={!around.prev} onClick={() => around.prev && openPreview(around.prev)}>
                  ‹ Vorheriger Mieter{prevName && <>{' '}<span className="sr-only">{`(${prevName})`}</span></>}
                </button>
                <span className="muted">{`${around.index + 1} von ${around.count}`}</span>
                <button className="btn secondary" disabled={!around.next} onClick={() => around.next && openPreview(around.next)}>
                  Nächster Mieter ›{nextName && <>{' '}<span className="sr-only">{`(${nextName})`}</span></>}
                </button>
              </div>
              <h2 ref={previewHeading} tabIndex={-1} className="m-0">{`Vorschau: ${preview.st.tenantName} · ${preview.st.unitName}`}</h2>
              {/* Durchsicht K4: Fehler der Abrechnung stehen in „Zu prüfen“; die Vorschau sagt, dass es sie gibt. */}
              {checks.errors.length > 0 && (
                <NoticeBox
                  level="error"
                  action={`Diese Abrechnung hat ${checks.errors.length} Fehler; sie stehen unter „Zu prüfen“.`}
                  fix={{ label: 'Zurück zu „Zu prüfen“', onClick: backToChecks }}
                />
              )}
              <div className="flex flex-wrap items-center gap-3">
                <label className="checkline">
                  <input type="checkbox" checked={showSteps} onChange={(e) => setShowSteps(e.target.checked)} />
                  <span>Rechenweg zeigen</span>
                </label>
              </div>
            </div>
          )}

          {views.map((v) => {
            const { st, letterDate, draftMark, undistributed, legacy, tenancy, stFiles, groups, letter, attachmentCount, paragraphs, paymentDays, showLetter, footerText, head, subject, underTable, footnote, addressState, paymentQr } = v
            // Auf dem Bildschirm steht nur die Abrechnung der Vorschau; gedruckt werden sie alle bzw. die gewählte.
            const hidden = preview?.st.tenancyId !== st.tenancyId
            // #316 (S1-6b): die Aufstellung eines Mieters mit Umsatzsteuer ist eine Rechnung (Zusammenfassung, bei „zuzüglich“
            // zwei Spalten mehr, `invoiceColumns`). Mit nicht verteilten Kosten (vorläufig, #760) steht die Aufstellung wie
            // bisher ohne Ergebnis; dieselbe Bedingung wie der Ergebniskasten (`printsAsInvoice`, Durchsicht S3).
            const vatInvoice = printsAsInvoice(st, undistributed, legacy)
            const vatColumns = vatInvoice && invoiceColumns(st)
            const span = vatColumns ? 5 : 3
            const fieldNotice = head ? addressFieldNotice(null, head.recipient) : null
            return (
            <div key={st.tenancyId} className={`card statement ${printId === st.tenancyId || pdfTarget === st.tenancyId ? 'print-target' : ''}${design.paper ? ' paper-print' : ''}${hidden ? ' statement-hidden' : ''}`} style={design.margins ? paperVars(design.margins) : undefined}>
              {/* #1014: dieselben gegliederten Hinweise wie in „Zu prüfen“ (pageNotices.ts) */}
              {addressState && (
                <CalcNotice
                  className="no-print"
                  notice={addressPageNotice(addressState, st.tenantName, st.unitName, st.tenancyId)}
                  fix={onNavigate && addressState === 'former' ? { label: 'Hier beheben → Stammdaten', onClick: () => onNavigate('stammdaten', { kind: 'tenancy', id: st.tenancyId }) } : null}
                />
              )}
              {/* Seite 1: das Anschreiben (#415). Datum ist der Versand, sonst der Tag des Drucks. Absender und Anschrift
                  aus dem Anschreiben, abgeschlossen also eingefroren (Durchsicht S2). */}
              {showLetter && head ? (
                <>
                  <Letter {...head} paragraphs={paragraphs} footer={footerText} paymentQr={paymentQr} />
                  {exceedsOnePage(paragraphs.map((p) => p.text), paymentQr ? PAYMENT_QR_LINES : 0) && (
                    <CalcNotice className="no-print" notice={letterLongNotice(null)} />
                  )}
                </>
              ) : head ? (
                <StatementHead {...head} paperFromFollow={!!head.paper && !!design.follow && planned.follow?.file === planned.paper?.file} />
              ) : (
                <LegacyHead sender={letterhead(landlord?.landlordName, property)} date={letterDate} recipient={formerRecipientLines(st.tenantName, st.unitName, tenancy, property)} />
              )}
              {head && returnLineTooLong(head.returnLine) && (
                <CalcNotice className="no-print" notice={returnLineNotice(head.returnLine)} />
              )}
              {/* Durchsicht: auch in der Vorschau des Mieters, wo „Zu prüfen“ nicht steht. */}
              {pageChecks(v).filter((n) => n.code === 'page.sender' || n.code === 'page.iban').map((n) => (
                <CalcNotice key={n.code} className="no-print" notice={n} fix={fixOf(n)} />
              ))}
              {fieldNotice && <CalcNotice className="no-print" notice={fieldNotice} />}
              <PrintPages footnote={footnote} paper={!!design.paper} follow={design.follow}>
              {/* Nur im Druck, solange Fehler offen sind; deckt auch Strg+P ab (Durchsicht S2 zu #341). Ohne Anschreiben
                  steht der Vermerk schon im Kopf. */}
              {draftMark && (showLetter || !letter) && <div className="print-only draft-mark">{DRAFT_MARK}</div>}
              <div className="statement-head">
                <div className="stack tight">
                  {/* Ohne Anschreiben ist der Betreff die Überschrift der Aufstellung (Teil 2). */}
                  <h2>{subject || (data ? printedSettlementTitle(data, st.tenancyId) : `${SETTLEMENT_WORD} ${label}`)}</h2>
                  {/* Druck (#415): Mieter, Mietobjekt, Wohnung, Wohnfläche, Zeitraum und Personen als Kopf der Aufstellung; den
                      Zeitraum nennt nur noch er. */}
                  {legacy ? (
                    <div className="muted">{legacyHeadLine(st, personsText(st, tenancy))}</div>
                  ) : (
                    <dl className="statement-facts">
                      {statementHeadRows(st, letter, { period: data?.period ?? { from: st.periodStart, to: st.periodEnd }, persons: personsText(st, tenancy), tenantNumber: tenantNumberShown(letter, tenancy, printTenantNumber, !!data?.closed) }).map((r) => (
                        <Fragment key={r.label}>
                          <dt>{r.label}</dt>
                          <dd>{r.value}</dd>
                        </Fragment>
                      ))}
                    </dl>
                  )}
                  {/* #316 (S1-6b): offen ist die Abrechnung eines Mieters mit Umsatzsteuer keine Rechnung (die Nummer entsteht
                      beim Abschluss); der Vermerk steht auch im Druck. */}
                  {invoiceMark(st, isClosed) && <p><strong>{invoiceMark(st, isClosed)}</strong></p>}
                  {/* #316 (S1-7.2): Bei einer Berichtigung die berichtigte Rechnung und was sich am Ergebnis ändert. */}
                  {correctionLine(letter, st.balanceCents) && <p>{correctionLine(letter, st.balanceCents)}</p>}
                  {heatingOnlyNote(st) && <p>{heatingOnlyNote(st)}</p>}
                  {recommendedDeadlineText(st) && <p className="muted no-print">{recommendedDeadlineText(st)}</p>}
                  {st.prepaymentNote && <p className="muted">{st.prepaymentNote}</p>}
                </div>
              </div>
              {!legacy && (
                <dl className="result-box">
                  {resultRows(st, paymentDays, undistributed, letter?.debit ? debitDateOf(letterDate, letter.dates?.debitDays ?? paymentDays) : null, payOnOf(letter, letterDate, paymentDays)).map((r) => (
                    <Fragment key={r.label}>
                      <dt className={r.strong ? 'result-strong' : undefined}>{r.label}</dt>
                      <dd className={r.strong ? 'result-strong' : undefined}>{r.value}</dd>
                    </Fragment>
                  ))}
                </dl>
              )}

              {st.rows.length === 0 ? (
                // #760 (Durchsicht K4): Sind Kosten erfasst, aber keine auf diesen Mieter verteilt, sagt der Satz das.
                <div className="empty">{undistributed ? 'Noch keine Kosten auf Sie verteilt: Diese Abrechnung ist vorläufig.' : data.totalCostsCents !== 0 ? `Auf Sie entfallen für ${label} keine Kosten.` : `Keine Kostenpositionen für ${label} erfasst.`}</div>
              ) : (
                // #316 (Durchsicht von S1-6b): Mit den zwei Spalten der Vorsteuer sind es sechs; im Druck schmaler (`print-compact`),
                // sonst brach die Notbremse lange Kostenarten mitten im Wort.
                <Table className={vatColumns ? 'sticky-first print-compact' : 'sticky-first'}>
                  <thead>
                    <tr>
                      <th>Kostenart</th>
                      <th className="num">{totalColumnLabel(st.rows)}</th>
                      <th>Verteilung</th>
                      <th className="num">Ihr Anteil</th>
                      {vatColumns && <th className="num">{INVOICE_COLUMN_LABELS.vat}</th>}
                      {vatColumns && <th className="num">{INVOICE_COLUMN_LABELS.net}</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {groups.map((g) => (
                      <Fragment key={g.category}>
                        {g.rows.map((r) => (
                          <CalcSteps key={r.costItemId} row={r} colSpan={vatColumns ? 6 : 4} open={showSteps} parts={r.combines ? st.rows.filter((p) => r.combines?.includes(p.costItemId)) : undefined}>
                            {(toggle) => (
                              <tr>
                                <td>
                                  {softBreak(categoryLabelOf(r))}
                                  {r.description !== r.category && <div className="muted">{softBreak(r.description)}</div>}
                                </td>
                                <td className="num wraps">
                                  {fmtEuro(r.totalCents)}
                                  {totalNote(r) && <div className="muted">{totalNote(r)}</div>}
                                </td>
                                <td>
                                  {softBreak(r.keyLabel)}
                                  {r.basisText && <div className="muted">{softBreak(keepUnitsTogether(r.basisText))}</div>}
                                  {toggle}
                                </td>
                                <td className="num">{fmtEuro(r.shareCents)}</td>
                                {vatColumns && <td className="num">{fmtEuro(r.inputVatCents ?? 0)}</td>}
                                {vatColumns && <td className="num">{fmtEuro(r.shareCents - (r.inputVatCents ?? 0))}</td>}
                              </tr>
                            )}
                          </CalcSteps>
                        ))}
                        {g.rows.length > 1 && (
                          <tr className="subtotal">
                            <td>Summe {softBreak(g.category)}</td>
                            <td className="num">{fmtEuro(g.rows.reduce((a, r) => a + r.totalCents, 0))}</td>
                            <td />
                            <td className="num">{fmtEuro(g.rows.reduce((a, r) => a + r.shareCents, 0))}</td>
                            {vatColumns && <td className="num">{fmtEuro(g.rows.reduce((a, r) => a + (r.inputVatCents ?? 0), 0))}</td>}
                            {vatColumns && <td className="num">{fmtEuro(g.rows.reduce((a, r) => a + r.shareCents - (r.inputVatCents ?? 0), 0))}</td>}
                          </tr>
                        )}
                      </Fragment>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr>
                      <td colSpan={3}>{totalLabel(st)}</td>
                      <td className="num">{fmtEuro(st.totalShareCents)}</td>
                      {vatColumns && <td className="num">{fmtEuro(st.rows.reduce((a, r) => a + (r.inputVatCents ?? 0), 0))}</td>}
                      {vatColumns && <td className="num">{fmtEuro(st.rows.reduce((a, r) => a + r.shareCents - (r.inputVatCents ?? 0), 0))}</td>}
                    </tr>
                    {/* #316 (S1-6b): die Abrechnung als Rechnung (Spezifikation Abschnitt 4): netto, Steuer je Satz, brutto,
                        Vorauszahlungen und Ergebnis aus `charge`, statt der Zeilen darunter. */}
                    {/* Nachprüfung: Die erste Zeile der Kosten brutto entfällt, wenn sie nur die Summe darüber wiederholt; abgezogene
                        und hinzugezählte Zeilen tragen ihr Zeichen vor dem Betrag (Rechenweg mit Richtung). */}
                    {vatInvoice && invoiceSummary(st).filter((line) => !(line.costs && line.cents === st.totalShareCents)).map((line) => (
                      <tr key={line.label}>
                        <td colSpan={span} style={line.strong ? undefined : { fontWeight: 400 }}>{line.label}</td>
                        <td className="num" style={line.strong ? undefined : { fontWeight: 400 }}>{line.sign ? `${line.sign} ${fmtEuro(line.cents)}` : fmtEuro(line.cents)}</td>
                      </tr>
                    ))}
                    <tr className={vatInvoice ? 'no-print' : undefined}>
                      <td colSpan={span} style={{ fontWeight: 400 }}>
                        {prepaymentEditRow(st, vatInvoice).label}
                        {/* Ein Vermerk für den Vermieter, nicht für den Mieter (#142): nur am Bildschirm. */}
                        {st.prepaymentOverridden && <span className="muted no-print"> (manuell angepasst)</span>}
                        {!isClosed && <span className="no-print">
                          {' '}
                          {ppEdit?.tenancyId === st.tenancyId ? (
                            <>
                              {/* Esc verwirft, Enter speichert (#142); „Speichern“ und „Verwerfen“ wie jeder Entwurf am Feld (#346 Schritt 7, N3). */}
                              <input
                                aria-label="Gezahlte Vorauszahlung €"
                                value={ppEdit.value}
                                onChange={(e) => setPpEdit({ tenancyId: st.tenancyId, value: e.target.value })}
                                aria-invalid={ppEdit.error ? true : undefined}
                                aria-describedby={ppEdit.error ? ppErrorId : undefined}
                                onKeyDown={(e) => {
                                  if (e.key === 'Escape') { e.preventDefault(); setPpEdit(null) }
                                  else if (e.key === 'Enter') { e.preventDefault(); submitPpEdit(st.tenancyId) }
                                }}
                                className="input-num"
                                autoFocus
                              />{' '}
                              <button className="btn small" onClick={() => submitPpEdit(st.tenancyId)}>Speichern</button>{' '}
                              <button className="btn small secondary" onClick={() => setPpEdit(null)}>Verwerfen</button>
                              {ppEdit.error && <FieldMessage id={ppErrorId} error={ppEdit.error} announce className="inline-message" />}
                            </>
                          ) : (
                            <>
                              <button
                                className="btn small secondary"
                                title="Tatsächlich gezahlten Betrag eintragen (z. B. bei ausgefallenen Zahlungen)"
                                onClick={() => setPpEdit({ tenancyId: st.tenancyId, value: (st.prepaymentCents / 100).toLocaleString('de-DE', { minimumFractionDigits: 2 }) })}
                              >
                                ✎ anpassen<span className="sr-only">{`: Vorauszahlung ${st.tenantName}`}</span>
                              </button>
                              {st.prepaymentOverridden && (
                                <button className="btn small secondary" onClick={() => void savePpOverride(st.tenancyId, null)}>zurücksetzen<span className="sr-only">{`: Vorauszahlung ${st.tenantName}`}</span></button>
                              )}
                            </>
                          )}
                        </span>}
                      </td>
                      <td className="num" style={{ fontWeight: 400 }}>{prepaymentEditRow(st, vatInvoice).amount}</td>
                    </tr>
                    {!vatInvoice && prepaymentSplit(st).map((line) => (
                      <tr key={line.label}>
                        <td colSpan={3} className="muted">{line.label}</td>
                        <td className="num muted">{fmtEuro(line.cents)}</td>
                      </tr>
                    ))}
                    {!vatInvoice && <tr>
                      <td colSpan={3}>
                        {balanceLabel(st.balanceCents, legacy, undistributed)}
                      </td>
                      <td className="num">
                        {/* Neutral fett, auch die Nachzahlung: In Rot las sie sich wie eine Mahnung (#415). Vor #415
                            abgeschlossen bleibt es, wie es gedruckt wurde (Durchsicht S1). */}
                        {/* #760 (Durchsicht K3): vorläufig ohne Betrag, sonst läse er sich wie ein Guthaben. */}
                        {undistributed ? null : legacy ? (
                          <span className="saldo" style={{ color: st.balanceCents >= 0 ? 'var(--green)' : 'var(--red)' }}>{fmtEuro(Math.abs(st.balanceCents))}</span>
                        ) : (
                          <span className="saldo">{fmtEuro(Math.abs(st.balanceCents))}</span>
                        )}
                      </td>
                    </tr>}
                  </tfoot>
                </Table>
              )}
              {/* #316 (S1-6b, Durchsicht S1, M3): Sätze zum steuerfreien Teil und zu offenen Vorauszahlungen. */}
              {vatInvoice && st.rows.length > 0 && invoiceNotes(st).map((t) => <p key={t} className="statement-letter-text">{t}</p>)}
              {/* #316 (S1-6b): Fußsatz der Rechnung, wörtlich aus Abschnitt 4; erst mit Rechnungsnummer (ab S1-7). */}
              {invoiceFooter(st, st.invoice?.eInvoiceFile != null) && <p className="statement-letter-text">{invoiceFooter(st, st.invoice?.eInvoiceFile != null)}</p>}
              {/* #316 (S1-7.1, Restpunkt): XML und lesbare Fassung der ausgestellten Rechnung, nur am Bildschirm. */}
              {isClosed && st.invoice && <InvoiceDownload number={st.invoice.number} onError={(t) => toast(t, 'error')} />}
              {/* Der Ausweis nach § 7 Abs. 3 CO2KostAufG (Heizung PR 6) wird mitgedruckt. */}
              {/* Heizung PR 10: der Ausweis der eigenen Heizkostenabrechnung, vor dem CO₂-Block. */}
              {(data?.heating ?? []).map((h) => (h.self ? <SelfHeatingBlock key={`self:${h.plantId}:${h.period}`} self={h.self} tenancyId={st.tenancyId} plantName={h.plantName} /> : null))}
              {/* Heizung PR 14: die Informationen nach § 6a, nur mit dem Vergleich dieses Mieters. */}
              {(data?.heating ?? []).map((h) => (h.info && (h.info.tenancyIds ?? []).includes(st.tenancyId) ? <HeatingInfoBlock key={`info:${h.plantId}:${h.period}`} info={h.info} tenancyId={st.tenancyId} plantName={h.plantName} /> : null))}
              {(data?.heating ?? []).map((h) => <Co2Block key={`${h.plantId}:${h.period}`} view={co2Block(h, st.tenancyId)} />)}
              {(data?.heating ?? []).filter((h) => showsStock(h, st)).map((h) => <StockBlock key={`stock:${h.plantId}:${h.period}`} view={stockBlock(h)} />)}
              {(data?.heating ?? []).map((h) => <FuelBlock key={`fuel:${h.plantId}:${h.period}`} view={fuelBlock(h)} />)}
              {/* Ohne Anschreiben: Ergebnis, Anpassung und Belegeinsicht mit den Texten des Anschreibens (Teil 2). */}
              {underTable.map((p) => (
                <Fragment key={p.block}>
                  <p className="statement-letter-text">{p.text}</p>
                  {p.block === 'backPayment' && paymentQr && <PaymentQr data={paymentQr} />}
                </Fragment>
              ))}
              {st.rows.length > 0 && (
                <>
                  {legacy && (
                    <LegacyResult st={st} landlord={landlord} adjust={settings?.printAdjustSuggestion !== false} separate={suggestionWithoutHeating(data, target, choices.length)} daysInYear={data.daysInYear} legacyWording={printedLegacyWording(data)} />
                  )}
                  {labor35aNotApplicable(st) !== null && <p className="muted">{labor35aNotApplicable(st)}</p>}
                  {st.total35aCents > 0 && labor35aNotApplicable(st) === null && (legacy ? (
                    <div className="stack tight">
                      <strong>Bescheinigung nach § 35a EStG</strong>
                      <p className="muted">
                        In Ihrem Kostenanteil sind folgende Arbeitskosten für haushaltsnahe
                        Dienstleistungen/Handwerkerleistungen enthalten, die Sie ggf. steuerlich
                        geltend machen können:
                      </p>
                      <Table>
                        <tbody>
                          {st.rows.filter((r) => (r.labor35aCents ?? 0) > 0).map((r, i) => (
                            <tr key={i}>
                              <td>{softBreak(`${categoryLabelOf(r)} - ${r.description}`)}</td>
                              <td className="num">{fmtEuro(r.labor35aCents!)}</td>
                            </tr>
                          ))}
                          <tr>
                            <td style={{ fontWeight: 700 }}>Summe §35a-Arbeitskosten (Ihr Anteil)</td>
                            <td className="num" style={{ fontWeight: 700 }}>{fmtEuro(st.total35aCents)}</td>
                          </tr>
                        </tbody>
                      </Table>
                    </div>
                  ) : (
                    // Druck (#415): eine Tabelle je Position mit Rechnungsbetrag, Lohnanteil der Rechnung und dem Anteil des
                    // Mieters daran, beide eingefroren im Anschreiben. Ein vorher eingefrorenes Anschreiben kennt sie nicht; dann
                    // nur Leistung und Ihr Anteil (Durchsicht K2). Vor #415 abgeschlossen bleibt die Liste von damals (oben).
                    (() => {
                      const labor = labor35aTable(st, letter)
                      return (
                        <div className="stack tight labor-35a">
                          <h3 id={`labor35a-${st.tenancyId}`}>Bescheinigung nach § 35a EStG</h3>
                          <p className="muted">
                            In Ihrem Kostenanteil sind folgende Arbeitskosten für haushaltsnahe{' '}
                            {st.total35aByKind?.beschaeftigung ? 'Beschäftigungen, Dienstleistungen' : 'Dienstleistungen'} und
                            Handwerkerleistungen enthalten, die Sie gegebenenfalls steuerlich geltend machen können.
                          </p>
                          {/* `stacked`: am Handy stehen Zwischensumme und Anteil im Bild statt rechts außerhalb. */}
                          <Table className="stacked" aria-labelledby={`labor35a-${st.tenancyId}`}>
                            <thead>
                              <tr>
                                <th>Leistung</th>
                                {labor.full && <th className="num">Gesamtbetrag</th>}
                                {labor.full && <th className="num">Lohnanteil</th>}
                                <th className="num">Ihr Anteil</th>
                              </tr>
                            </thead>
                            {/* #698: je Art eine Gruppe mit Zwischensumme; ohne Angabe zur Art eine Liste wie zuvor. */}
                            {(labor.groups.length > 0 ? labor.groups : [{ group: 'all', heading: null, rows: labor.rows, subtotal: '' }]).map((g) => (
                              <tbody key={g.group}>
                                {g.heading !== null && <tr className="group-head"><th scope="rowgroup" colSpan={labor.full ? 4 : 2}>{g.heading}</th></tr>}
                                {g.rows.map((r, i) => (
                                  <tr key={i}>
                                    <td>{softBreak(r.service)}</td>
                                    {labor.full && <td className="num" data-label="Gesamtbetrag">{r.total}</td>}
                                    {labor.full && <td className="num" data-label="Lohnanteil">{r.labor}</td>}
                                    <td className="num" data-label="Ihr Anteil">{r.share}</td>
                                  </tr>
                                ))}
                                {g.heading !== null && (
                                  <tr className="subtotal">
                                    <td colSpan={labor.full ? 3 : 1}>Zwischensumme</td>
                                    <td className="num">{g.subtotal}</td>
                                  </tr>
                                )}
                              </tbody>
                            ))}
                            <tfoot>
                              <tr>
                                <td colSpan={labor.full ? 3 : 1}>Summe Ihres Anteils an den Arbeitskosten</td>
                                <td className="num">{fmtEuro(st.total35aCents)}</td>
                              </tr>
                            </tfoot>
                          </Table>
                          {data.closed === null && labor35aKindMissing(st) !== null && <p className="muted no-print">{labor35aKindMissing(st)}</p>}
                        </div>
                      )
                    })()
                  ))}
                </>
              )}
              {/* Belegeinsicht und beigefügte Belege stehen seit #415 im Anschreiben. */}
              {/* Vor #415 abgeschlossen wie damals; sonst nennt der Kopf der Aufstellung den Abrechnungszeitraum (Druck, #415). */}
              {legacy && <p className="muted">{costBasisText(label, calendar)}{legacyReceiptsText(attachmentCount)}</p>}
              {printAttachments && stFiles.length > 0 && (
                <div className="muted no-print">
                  Anlage beim Druck: {stFiles.map(fileLabel).join(' · ')}
                </div>
              )}
              </PrintPages>
              {/* Auch die Belegkopien tragen den Fußvermerk (Durchsicht zu PR #427, K2), in einer eigenen Hülle: Unter fremden
                  Rechnungen liegt kein Briefpapier (Durchsicht S2 zu PR #432), die Ränder bleiben. */}
              {printAttachments && stFiles.length > 0 && (
                <PrintPages footnote={footnote} paper={!!design.paper} newPage>
                  <div className="print-only attachments">
                    {stFiles.map((f, idx) => (
                      <div key={f} className="attachment">
                        <div className="attachment-caption">
                          Anlage {idx + 1} zur {data ? printedSettlementWord(data) : SETTLEMENT_WORD} {data?.period.label ?? label}: {fileLabel(f)}
                        </div>
                        {(attachmentPages[f] ?? []).map((src, i) => (
                          <img key={i} src={src} alt={`${fileLabel(f)} - Seite ${i + 1}`} />
                        ))}
                      </div>
                    ))}
                  </div>
                </PrintPages>
              )}
            </div>
            )
          })}

          {/* Zone „Kontrolle“: Kontrollansicht (#321), Vermieteranteil und Rechtsstand, je ein Abschnitt zum Aufklappen. */}
          {!preview && (!empty || data.landlord.rows.length > 0) && (
            <Card title="Kontrolle" className="no-print">
              <ControlView data={data} embedded />
              {data.landlord.rows.length > 0 && (
                <details>
                  <summary>{`Vermieteranteil (nicht umgelegt) · ${fmtEuro(kpi?.landlordCents ?? data.landlord.totalCents)}`}</summary>
                  <Table className="sticky-first" aria-label="Vermieteranteil (nicht umgelegt)">
                    <thead>
                      <tr>
                        <th>Kostenart</th>
                        <th className="num">Gesamtkosten</th>
                        <th>Grund</th>
                        <th className="num">Ihr Anteil</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.landlord.rows.map((r, i) => (
                        <tr key={i}>
                          <td>{categoryLabelOf(r)}<div className="muted">{r.description}</div></td>
                          <td className="num">{fmtEuro(r.totalCents)}</td>
                          <td className="muted">{landlordReasonText(r)}</td>
                          <td className="num">{fmtEuro(r.shareCents)}</td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      {/* #760 (Durchsicht A2): Mit Übertrag geht die Summe der Zeilen in Vermieteranteil (wie die Kachel) und
                          die Gegenbuchungen der Überträge auseinander, jede als eigene Zeile. */}
                      {kpi && kpi.landlordCents !== data.landlord.totalCents ? (
                        <>
                          <tr>
                            <td colSpan={3}>Summe der Zeilen</td>
                            <td className="num">{fmtEuro(data.landlord.totalCents)}</td>
                          </tr>
                          <tr>
                            <td colSpan={3} className="muted">davon Gegenbuchung der Überträge, keine Kosten dieses Zeitraums. Die Kachel „Gesamtkosten“ zählt deshalb: Rechnungen {fmtEuro(kpi.invoicesCents)}, <NoteText parts={carryParts(kpi)} /></td>
                            <td className="num muted">{fmtEuro(data.landlord.totalCents - kpi.landlordCents)}</td>
                          </tr>
                          <tr>
                            <td colSpan={3}>Vermieteranteil</td>
                            <td className="num">{fmtEuro(kpi.landlordCents)}</td>
                          </tr>
                        </>
                      ) : (
                        <tr>
                          <td colSpan={3}>Summe Vermieteranteil</td>
                          <td className="num">{fmtEuro(data.landlord.totalCents)}</td>
                        </tr>
                      )}
                      {data.selfUsedShareCents !== 0 && (
                        <tr>
                          <td colSpan={3} className="muted">davon <Term id="ownShare">Eigenanteil</Term> selbstgenutzter Wohnungen (steuerlich privat)</td>
                          <td className="num muted">{fmtEuro(data.selfUsedShareCents)}</td>
                        </tr>
                      )}
                    </tfoot>
                  </Table>
                </details>
              )}
              {!empty && (() => {
                const basis = legalBasisLines(data.legalBasis)
                return (
                  <details className="legal-basis">
                    <summary>Angewandte Regeln und Rechtswerte · {basis.head}</summary>
                    {basis.rules.length > 0 ? (
                      <ul>{basis.rules.map((r) => <li key={r}>{r}</li>)}</ul>
                    ) : (
                      data.legalBasis && <p>Für dieses Jahr wendet Mietfuchs keine besondere Rechtsregel an.</p>
                    )}
                    {basis.values.length > 0 && (
                      <>
                        <p>Angewandte Rechtswerte:</p>
                        <ul>{basis.values.map((v) => <li key={v}>{v}</li>)}</ul>
                      </>
                    )}
                    {basis.valuesNote && <p>{basis.valuesNote}</p>}
                  </details>
                )
              })()}
            </Card>
          )}
        </>
      )}
      </LoadGate>

      {printDrawer && data && (
        <PrintDrawer
          key={printSaves}
          scope={printDrawer.scope}
          onScope={(scope) => setPrintDrawer({ scope })}
          tenants={data.statements.map((st) => ({ id: st.tenancyId, label: `${st.tenantName} (${st.unitName})` }))}
          withLetter={withLetter}
          onLetter={setLetterChoice}
          letterNote={letterChoice !== null && letterChoice !== letterDefault ? LETTER_CHOICE_NOTE : null}
          draft={printDraft}
          onSaveDraft={savePrintInDrawer}
          draftNote={PRINT_DRAFT_NOTE}
          attachmentsLoading={attachmentsLoading}
          paper={!!design.paper}
          qrBlocked={[...new Set(views.filter((v) => printDrawer.scope === 'all' || v.st.tenancyId === printDrawer.scope).flatMap((v) => (v.qrReason ? [v.qrReason] : [])))].join(' ') || null}
          blocked={printBlocked}
          warnings={printWarnings.length > 0 ? (
            <div className="notice-list">
              {printWarnings.map((n, i) => <CalcNotice key={i} notice={n} />)}
            </div>
          ) : null}
          busy={printBusy}
          settlementWord={data.scope?.kind === 'heating' ? 'Heizkostenabrechnung' : undefined}
          // #967, #1017: nur im Programmfenster, auch für die getrennte Heizkostenabrechnung
          pdf={pdf ? {
            onAll: () => saveAsPdf('folder'),
            onOne: () => saveAsPdf('file'),
            progress: pdfProgress,
            onCancel: () => { pdfCancel.current = true },
          } : null}
          onPrint={printNow}
          onClose={cancelPrint}
        />
      )}
      {designs && propertyId && (
        <LetterDesignDrawer
          open={designEdit}
          level="property"
          title={`Logo und Briefpapier für „${property?.name || 'dieses Objekt'}“`}
          stored={designs.property}
          installation={designs.installation}
          onClose={() => setDesignEdit(false)}
          onSave={async (payload) => {
            await sendLetterDesign(`/api/properties/${propertyId}/letter-design`, payload)
            setDesignEdit(false)
            await load()
            toast('Logo und Briefpapier gespeichert.')
          }}
        />
      )}
      {objectionFor && (
        <ObjectionDrawer key={objectionFor === 'new' ? 'new' : objectionFor.id} path={paths.load} propertyId={propertyId ?? null} objection={objectionFor === 'new' ? null : objectionFor} list={objections}
          onSaved={async () => { await load(); setObjectionFor(null) }} onClose={() => setObjectionFor(null)} />
      )}
      {dispatchFor && data?.closed && (
        <DispatchDrawer key={dispatchFor.tenancyId} path={paths.load} propertyId={propertyId ?? null} tenant={dispatchFor} closed={data.closed} periodTo={data.period.to}
          confirmMonth={(sentOn) => askSentMonth((id) => (id === dispatchFor.tenancyId ? sentOn : null), 'Versand speichern')}
          onSaved={async () => { await load(); setDispatchFor(null) }} onClose={() => setDispatchFor(null)} />
      )}
      {(() => {
        if (!letterEdit || !templates || !data) return null
        // Druck (#415): Ist beim Mietverhältnis eine Anrede eingetragen? Sonst sagt das Fenster, wo sie hingehört.
        const ownSalutation = (id: string) => (tenancies.find((t) => t.id === id)?.letterSalutation ?? '').trim() !== ''
        if (letterEdit.kind === 'property') {
          const first = data.statements[0]
          return (
            <LetterDrawer
              open
              level="property"
              title={`Vorlage für „${property?.name || 'dieses Objekt'}“ bearbeiten`}
              intro="Gilt für alle Mieter dieses Objekts, solange Sie für einen Mieter nichts anderes festlegen. Ohne eigenen Text gilt die Vorlage aus den Einstellungen."
              base={mergeLetterTexts(templates.installation)}
              own={templates.property ?? {}}
              printLetter={{ value: templates.propertyPrintLetter ?? null, base: templates.printLetter ?? true }}
              rules={{ own: templates.adjustRules?.property ?? {}, inherited: effectiveAdjustRules(templates.adjustRules?.installation, null) }}
              dates={{ own: templates.letterDates?.property ?? {}, inherited: effectiveLetterDates(templates.letterDates?.installation, null) }}
              values={first ? letterOf(data, first, { settings, property, tenancies }).values : {}}
              vatFields={letterVatFieldsFor(tenancies)}
              salutations={{ names: data.statements.filter((x) => !ownSalutation(x.tenancyId)).map((x) => x.tenantName), total: data.statements.length }}
              onClose={() => setLetterEdit(null)}
              onSave={saveLetter}
            />
          )
        }
        const st: Statement | undefined = data.statements.find((x) => x.tenancyId === letterEdit.tenancyId)
        if (!st) return null
        const letter = letterOf(data, st, { settings, property, tenancies })
        const own = tenancyLetters[st.tenancyId]
        // #947: der Vorschlag auf den Schritt der Vorlage gerundet. Ob die Vorgabe ihn zurückhält, entscheidet der Server
        // (`letter.adjustment.withheld`, Durchsicht K2: mit übernommener Stufe, Heizteil und Monat). Nur wenn am Mieter eine
        // eigene Wahl gilt, sagt der Brief es nicht; dann rechnet das Fenster für „Auf Vorgabe zurücksetzen“ nach.
        const tenancy = tenancies.find((t) => t.id === st.tenancyId)
        const rules = templates.adjustRules?.effective ?? DEFAULT_ADJUST_RULES
        const defaultFrom = adjustFromFor(localToday(), data.period.to, templates.letterDates?.effective.adjustFromMonths)
        const stepped = steppedSuggestion(st.suggestedMonthlyCents, rules.stepCents, prepaymentBeforeAt(data, st, tenancy, defaultFrom, null)?.cents ?? null)
        const served = own?.adjustment ? null : letter.adjustment.withheld ?? null
        const beforeDefault = own?.adjustment && templates.adjustDefault === 'suggestion' && stepped > 0 ? prepaymentBeforeAt(data, st, tenancy, defaultFrom, { cents: stepped, heatingCents: null }) : null
        const withheldDefault = served !== null || (beforeDefault?.differs === true && withheldBy(rules, stepped, beforeDefault.cents) !== null)
        return (
          <LetterDrawer
            open
            key={st.tenancyId}
            level="tenancy"
            title={`Anschreiben bearbeiten: ${st.tenantName}`}
            intro={`Gilt nur für diese Abrechnung von ${st.tenantName}. Mit dem Abschluss friert der Text ein; eine spätere Änderung der Vorlage ändert dann nicht mehr, was zugestellt wurde.`}
            base={mergeLetterTexts(templates.installation, templates.property)}
            own={own?.texts ?? {}}
            ended={!!letter.ended}
            offset={offsetOffer({ balanceCents: st.balanceCents, heating: target !== null, closed: !!data.closed, inArrears: (data.prepaymentArrears ?? []).some((a) => a.tenancyId === st.tenancyId), chosen: own?.offset === true, active: !!letter.offset, openCents: data.offsetOpen?.[st.tenancyId] ?? 0 })}
            vatFields={letterVatFieldsFor(tenancies)}
            values={{ ...letter.values, ...printFieldValues(letterDateOf(sentAtOf(st.tenancyId), letter, localToday()), letterPrintDays(letter)) }}
            adjust={{ mode: own?.adjustment?.mode ?? letter.adjustment.mode, cents: own?.adjustment?.cents ?? null, suggestedCents: stepped, own: !!own?.adjustment, defaultMode: withheldDefault ? 'none' : templates.adjustDefault, withheld: served ? withheldText(served) : null, from: own?.adjustment?.from ?? null, defaultFrom, currentAt: (month) => currentPrepaymentAt(data, st, tenancies.find((t) => t.id === st.tenancyId), month), beforeAt: (month, target) => prepaymentBeforeAt(data, st, tenancies.find((t) => t.id === st.tenancyId), month, target), end: tenancies.find((t) => t.id === st.tenancyId)?.end ?? null, periodTo: data.period.to, ...(data.nextPeriodTo ? { nextPeriodTo: data.nextPeriodTo } : {}), fromRule: adjustFromSource(templates.letterDates), split: { suggestedHeatingCents: st.suggestedHeatingMonthlyCents ?? null, heatingCents: own?.adjustment?.heatingCents ?? null, coversWater: st.secondPrepaymentCoversWater === true, at: (month) => currentSplitAt(data, st, tenancies.find((t) => t.id === st.tenancyId), month) } }}
            shown={letterParagraphs(letter, st.balanceCents, { date: localToday(), attachments: 0 }).flatMap((p) => (p.block === 'provisional' || p.block === 'correction' || p.block === 'reservation' ? [] : [p.block]))}
            salutations={{
              names: ownSalutation(st.tenancyId) ? [] : [st.tenantName],
              total: 1,
              fix: onNavigate ? { label: 'Hier beheben → Stammdaten', onClick: () => { setLetterEdit(null); onNavigate('stammdaten', { kind: 'tenancy', id: st.tenancyId }) } } : null,
            }}
            onClose={() => setLetterEdit(null)}
            onSave={saveLetter}
          />
        )
      })()}
    </>
  )
}
