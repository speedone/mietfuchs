// Die Ansicht „Eingang“ der Seite Belege (#490): Ablage und Arbeitsliste in einem, vorher Schnellerfassung und
// Posteingang des Belegordners. Oben die Ablage für Rechnungen und Zählerfotos (mit KI wertet sie aus, wahlweise „Nur
// ablegen“; ohne erreichbare KI speichert sie nur), die Ampelzählung und „Alle grünen übernehmen“; darunter „Wird
// ausgewertet“, „Zu prüfen“ (Auswertungen mit dem Beleg daneben, Zählerstände) und „Ohne Position“ (gespeicherte
// Belege: Objekt und Jahr, Zuordnen mit „Betrag prüfen“, „Per KI auswerten“, „Weiter prüfen“, Löschen). Ohne Filter:
// Der Eingang zeigt alles Offene des gewählten Objekts und Jahres samt Belegen ohne Zuordnung; was anderswo offen ist,
// nennt je eine Zeile mit dem Sprung dorthin. Unter „Ohne Position“ lassen sich mehrere Belege auswählen und gemeinsam
// auswerten, als Dokument bestätigen oder löschen (#974, inboxSelection.ts, components/InboxBulk.tsx).
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { JumpTarget } from '../focus'
import type { AiStatus, AssessmentView, CostItem, Equipment, LineDecision, PeriodKey, PeriodRules, Reading, Settings, Tenancy, Unit, UploadInfo, Meter } from '../types'
import { costDeviceKinds } from '../deviceKeyForm'
import type { DocumentArchiveResult } from '../../../shared/types.ts'
import { calendarPeriod, isCalendarRules, periodContaining, periodContext, periodLabel, periodOfKey, rulesOf, startYearOf } from '../../../shared/period.ts'
import { attachPeriods, inboxPeriodLabel } from '../inboxPeriod'
import { useLoad, combineLoads, isFresh } from '../useLoad'
import { inboxOpen } from '../inboxReferral'
import { useInboxCountsContext } from '../useInboxCounts'
import LoadGate from '../components/LoadGate'
import { api, errorText, fmtEuro, loadErrorText } from '../api'
import { appFetch } from '../access'
import { aiSummary } from '../aiForm'
import { costMeterTypes, type KeyContext } from '../costForm'
import { keepDraft } from '../useDraft'
import { bookDecisions, dismissOpenLines, greenDecisions, loadOpenAssessments, openBadgeClass, planDecisions } from '../assessment'
import { assessmentOf, belongsTo, isBusy, storedNote, useEvaluationQueue, waitingLabel, type QueueEntry, type QueueTarget, type StoredPlaces } from '../evaluationQueue'
import { candidateTariffs, initialCandidate, readingBody, scoreCandidate, type ReadingCandidate } from '../readingCandidate'
import AssessmentReview from '../components/AssessmentReview'
import DisclosureButton from '../components/DisclosureButton'
import { usePeriod, useSwitchTo } from '../period'
import { useProperty, withProperty } from '../property'
import { AiProgressBadge } from '../components/AiProgress'
import { countOf, plural } from '../../../shared/wording.ts'
import { NoticeBox } from '../components/Notice'
import { KeptReceipt } from '../components/KeptReceipt'
import { TakenOff } from '../components/TakenOff'
import { ReadingReview } from '../components/ReadingReview'
import { OtherQueueEntries } from '../components/OtherQueueEntries'
import { useRetryFocus } from '../retryFocus'
import { useConfirm, useToast } from '../components/feedback'
import { renderThumbnail } from '../pdfPreview'
import { useFocusFirstNew } from '../focusNew'
import { attachChoices, duplicateHints, inboxFilter, inboxOf, inboxPage, INBOX_STEP, receiptCards, receiptName, type FolderFilter, type ReceiptCard, type ReceiptUpload } from '../receipts'
import { aiMode, BANK_FILE_NAME, discardOnlyQuestion, discardQuestion, elsewhereGroups, periodKeyOfYear, type ElsewhereGroup, RECEIPT_ACCEPT, splitFiles, splitForStore, withoutPosition, isBankFileError, skippedText } from '../belegeView'
import { hasEInvoice } from '../pdfIntake'
import type { ReceiptStock } from '../receiptStock'
import type { NavTarget } from '../nav'
import type { ReceiptStart } from '../receiptForm'
import { AmountCheckBox, AttachPicker, InboxPlacement, PLACEMENT_FIRST, type PlacementChanges, ReceiptItem, useAttach, useDeleteReceipt, useHighlight } from '../components/ReceiptParts'
import { receiptHref } from '../eInvoiceView'
import { classifyIntake, placeKeyOf, type IntakeTenancy } from '../intakeClassify'
import { titleFromFileName } from '../documentForm'
import { KEPT_TITLE } from '../aiFailure'
import { labelOfKey, localToday } from '../periodForm'
import { TabActions, useTabSlot } from '../components/TabActions'
import IntakeDocuments, { type IntakeDocRow } from '../components/IntakeDocuments'
import { BatchNotice, BulkBar, SelectAllRow } from '../components/InboxBulk'
import TableTools, { groupedCards } from '../components/TableTools'
import { useTableView } from '../useTableView'
import ArchiveResult from '../components/ArchiveResult'
import { resultText, runningText } from '../documentArchiveView'
import { useDocumentArchive } from '../useDocumentArchive'
import { INBOX_SEARCH_IN, inboxListSpec } from '../inboxTable'
import {
  batchDone, batchStatus, bulkPlan, deleteQuestion, deleteResultText, keepPresent, selectionState, skipText, toggleAll, toggleFile, unsavedText,
  type BatchStatus, type DeleteResult,
} from '../inboxSelection'

type Props = {
  stock: ReceiptStock
  units: Unit[]
  settings: Settings | null
  // Mit Ziel: die Position auf der Seite öffnen, etwa zum Pflegen im Formular
  onNavigate: (tab: NavTarget, focus?: JumpTarget) => void
  // Eine Position im Formular der Seite Kosten öffnen („Betrag prüfen“), auch in einem anderen Objekt
  onOpenItem?: (item: CostItem) => void
  // Fehler mit Ausweg (#487): die KI-Einstellungen öffnen; bei einem Zählerfoto, dessen Ablesen gescheitert ist, die
  // Seite Zähler (Ablesung von Hand)
  onOpenAiSettings?: () => void
  onOpenMeters?: () => void
  // Von Hand erfassen (#490 PR 3, #487 Teil 2): ein Beleg ohne Position ins Kostenformular der Seite Kosten
  onNewCostItem?: (upload: ReceiptStart) => void
  // Ein Beleg, zu dem die Ansicht springen soll (ein Beleg ohne Position, etwa aus „Im Eingang zeigen“)
  focusFile?: string | null
  onFocusDone?: () => void
  // Eine Auswertung, die der Eingang wieder zeigen soll, auch wenn sie fertig gebucht ist („Auswertung zeigen“ am Beleg
  // im Ordner): Er lädt sie nach, stellt sie unter „Zu prüfen“ und springt zu ihr.
  recallAssessment?: string | null
  onRecallDone?: () => void
  // Auf die Seite Kosten gezogene Dateien (#765, Punkt 5): abgelegt wie über die Ablage, je `seq` einmal
  incoming?: { files: File[]; seq: number } | null
  onIncomingDone?: () => void
  // Für Tests: ohne pdf.js
  renderThumb?: typeof renderThumbnail
}

// Eine Gruppe des Eingangs mit Überschrift (für Vorleser und als Sprungmarke)
function Group({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section className="no-print" aria-labelledby={`eingang-${id}`} data-group={id}>
      {/* tabIndex -1: Ziel des Fokus, wenn eine Aktion für mehrere Belege den Knopf mit dem Fokus mitnimmt (#974) */}
      <h2 id={`eingang-${id}`} tabIndex={-1} className="text-l font-strong mt-8 mb-3">{title}</h2>
      {children}
    </section>
  )
}

export default function BelegeEingang({ stock, units, settings, onNavigate, onOpenItem, onOpenAiSettings, onOpenMeters, onNewCostItem, focusFile, onFocusDone, recallAssessment, onRecallDone, incoming, onIncomingDone, renderThumb = renderThumbnail }: Props) {
  // Wohin die Belege zur Auswertung gehen (siehe aiForm.ts)
  const ai = aiSummary(settings)
  // Das Kalenderjahr, in dem der gewählte Zeitraum beginnt (#208): Ein Beleg ohne erkanntes Jahr
  // bekommt es, und die Belegbuchung leitet daraus den Zeitraum ab.
  const { year, key, rules, calendar, calendarYearOptions } = usePeriod()
  const { property, properties } = useProperty()
  const propertyId = property?.id
  const toast = useToast()
  const confirm = useConfirm()
  const switchTo = useSwitchTo()
  const [existingItems, setExistingItems] = useState<CostItem[]>([])
  const [meters, setMeters] = useState<Meter[]>([])
  // Die Ausstattung des Objekts (#801), für „nach Anzahl der Geräte“ in der Zeile; ohne sie fehlt nur der Schlüssel.
  const [equipment, setEquipment] = useState<Equipment[]>([])
  const [readings, setReadings] = useState<Reading[]>([])
  // Ob Zähler und Ablesungen geantwortet haben: Erst dann steht der Vorschlag zu einem Zählerfoto da, und nur mit
  // ihnen ('ok') wird er festgehalten.
  const [meterData, setMeterData] = useState<'loading' | 'ok' | 'failed'>('loading')
  const [dragOver, setDragOver] = useState(false)
  const [error, setError] = useState('')
  // Was nach „Alle grünen übernehmen“ noch zu prüfen bleibt (#139)
  const [pending, setPending] = useState('')
  const fileInputRef = useRef<HTMLInputElement>(null)
  // Platz im Seitenkopf der Seite Eingang (Eingang.tsx); fehlt er (Seitentests ohne Eingang), steht kein Knopf oben.
  const headSlot = useTabSlot()
  const folderInputRef = useRef<HTMLInputElement>(null)

  // ---------- Dokumente (#802, Entwurf 8, 14.3) ----------
  // Was der Eingang am Namen, Typ oder Pfad als Dokument erkennt, wird nur gespeichert und steht unter „Dokumente
  // bestätigen“; es geht nie an eine KI. Mietverhältnisse des Objekts für den Platz (Mietername im Namen oder Pfad).
  const [docRows, setDocRows] = useState<IntakeDocRow[]>([])
  const [adoptFolders, setAdoptFolders] = useState(false)
  const [intakeTenancies, setIntakeTenancies] = useState<IntakeTenancy[]>([])
  useEffect(() => {
    const ctl = new AbortController()
    const signal = ctl.signal
    api<Tenancy[]>(withProperty('/api/tenancies', propertyId), { signal })
      .then((list) => { if (!signal.aborted) setIntakeTenancies(list) })
      .catch(() => { if (!signal.aborted) setIntakeTenancies([]) })
    return () => ctl.abort()
  }, [propertyId])
  const intakeGuess = (f: { name: string; type: string; relativePath?: string }) =>
    classifyIntake(f, { units, tenancies: intakeTenancies, today: localToday() })
  const relativePathOf = (f: File): string | undefined => f.webkitRelativePath || undefined
  const docRowOf = (file: string, f: { name: string; type: string; relativePath?: string }): IntakeDocRow => {
    const guess = intakeGuess(f)
    return {
      file, name: f.name, kind: guess.kind, date: guess.date ?? localToday(),
      title: titleFromFileName(f.name), place: placeKeyOf(guess.place), folders: guess.folders, error: '', busy: false,
    }
  }
  // Dokumente speichern (wie „Nur ablegen“, Objekt und Jahr der Auswahl), dann zur Bestätigung stellen
  // Jede Art von Datei (Word, Tabelle …), nur kein Kontoauszug (dafür der Reiter „Kontoauszug“); der Server lehnt ab, was
  // Skript tragen kann.
  async function storeDocuments(files: File[]) {
    for (const f of files) {
      setUploading((n) => n + 1)
      const fd = new FormData()
      fd.append('file', f)
      if (propertyId) fd.append('propertyId', propertyId)
      fd.append('year', String(year))
      // Der Zeitraum der Seite (#1029): Rumpf und neuer Zeitraum können im selben Jahr beginnen; beim Kalenderobjekt
      // ist er das Jahr (Durchsicht K1)
      if (!calendar) fd.append('period', key)
      try {
        const { file } = await api<{ file: string }>('/api/upload', { method: 'POST', body: fd })
        setDocRows((rows) => [...rows, docRowOf(file, { name: f.name, type: f.type, relativePath: relativePathOf(f) })])
      } catch (e) {
        setError(`„${f.name}“ wurde nicht hochgeladen: ${errorText(e)}`)
      } finally {
        setUploading((n) => Math.max(0, n - 1))
      }
    }
    await stock.reload()
  }
  // „Ist keine Rechnung“ an einem Beleg ohne Position: zur Bestätigung als Dokument
  const asDocument = (u: UploadInfo) => {
    setDocRows((rows) => (rows.some((r) => r.file === u.file) ? rows : [...rows, docRowOf(u.file, { name: u.originalName || u.file, type: u.mimeType })]))
  }
  const docFiles = useMemo(() => new Set(docRows.map((r) => r.file)), [docRows])
  // Ein gespeicherter, nicht ausgewerteter Beleg, der gelöscht oder zugeordnet ist: sein Eintrag ist erledigt (Durchsicht S3)
  // Gelöscht, zugeordnet oder in ein anderes Objekt verschoben: Was die Schlange zu diesem Beleg zeigt, ist erledigt
  // (Durchsicht S3, Nachdurchsicht S-A); sonst stünde es als „übernommen“ oder mit „Erneut versuchen“ da.
  const forgetKept = (file: string) => forgetFile(file)
  const attach = useAttach(stock, properties, setError, forgetKept)
  // Belege aus Paperless-ngx (#1246): der Knopf nur, wenn es verbunden und ein Schlagwort gewählt ist. Ausgewertet wird
  // nichts von selbst; Geholtes steht unter „Ohne Position“ wie ein nur abgelegter Beleg.
  const [archiveResult, setArchiveResult] = useState<DocumentArchiveResult | null>(null)
  const archive = useDocumentArchive((result) => {
    setArchiveResult(result)
    const text = resultText(result)
    if (text) toast(text)
    void stock.reload()
  })
  const toArchiveCard = { label: 'Zur Verbindung → Einstellungen', onClick: () => onNavigate('einstellungen:daten', { kind: 'section', section: 'documentArchive' }) }
  const archiveReady = archive.view?.connected === true && archive.view.tagId !== null ? archive.view : null

  // Gespeicherte Auswertungen dieses Objekts (#170): die offenen vom Server, dazu die in dieser
  // Sitzung gebuchten, damit „✓ übernommen“ stehen bleibt.
  const [assessments, setAssessments] = useState<AssessmentView[]>([])
  const upsert = (v: AssessmentView) =>
    setAssessments((list) => (list.some((x) => x.id === v.id) ? list.map((x) => (x.id === v.id ? v : x)) : [...list, v]))

  // Die eine Warteschlange der App (#490): Sie läuft weiter, wenn man die Seite, das Objekt oder den Zeitraum wechselt.
  // Der Eingang zeigt die Einträge seines Objekts und Zeitraums, die übrigen nennt eine Zeile (OtherQueueEntries).
  const { queue: all, patchEntry, addFiles, addStored, addStoredNames, remove, cancel, retry, takeOff, asInvoice, sweep, forgetFile } = useEvaluationQueue()
  const allRef = useRef(all)
  allRef.current = all
  // Wer die Seite verlässt, sieht Erledigtes beim nächsten Mal nicht wieder (übernommen, abgebrochen, abgelegt).
  useEffect(() => () => sweep(), [sweep])
  // Objekt und Jahr für die Auswertung (#170); ein neuer Beleg steht damit im Eingang dieses Objekts, falls er
  // ungebucht bleibt.
  const target: QueueTarget = { propertyId, year, period: key, storePeriod: calendar ? undefined : key, pageImageEdge: settings?.ai?.pageImageEdge ?? undefined }
  const queue = useMemo(() => all.filter((x) => belongsTo(x, propertyId, key)), [all, propertyId, key])
  const isReading = (x: QueueEntry) => x.status === 'fertig' && x.result?.kind === 'zaehler'
  const isInvoice = (x: QueueEntry) => x.result?.kind === 'rechnung'

  // Ob die Ablage auswertet (belegeView.ts, `aiMode`): Gefragt wird erst mit den Einstellungen, ein Dienst im Internet nie;
  // beim Ablegen und mit „Erneut prüfen“ noch einmal. Läuft eine Auswertung, ist die KI erreichbar.
  const external = !!settings?.aiExternal?.text
  const askable = settings !== null && !external
  const [status, setStatus] = useState<AiStatus | null>(null)
  // Nur die jüngste Frage zählt: Eine ältere Antwort, die später ankommt, überschreibt sie nicht (Nachdurchsicht K4).
  const asked = useRef(0)
  const [checking, setChecking] = useState(false)
  const checkAi = useCallback(async (): Promise<AiStatus | null> => {
    if (!askable) return null
    const seq = ++asked.current
    setChecking(true)
    try {
      const s = await api<AiStatus>('/api/ai/status')
      if (seq !== asked.current) return null
      setStatus(s)
      return s
    } catch {
      return null // ohne Antwort wie vorher: auswerten
    } finally {
      if (seq === asked.current) setChecking(false)
    }
  }, [askable])
  useEffect(() => { void checkAi() }, [checkAi])
  const busy = all.some(isBusy)
  const mode = aiMode(status, external, busy)

  // Eine Auswertung, die der Server nicht mehr als offen führt, ist gebucht, auch wenn das anderswo geschah (in
  // einem anderen Jahr, auf der Seite Kosten): Ihr Eintrag gilt dann als übernommen.
  const settleBooked = (open: AssessmentView[]) => {
    for (const x of allRef.current) {
      const v = assessmentOf(x)
      if (!isInvoice(x) || x.status !== 'fertig' || !v || (v.propertyId ?? x.propertyId) !== propertyId) continue
      if (!open.some((o) => o.id === v.id)) patchEntry(x.id, { status: 'übernommen' })
    }
  }

  const loadData = (signal: AbortSignal) => Promise.all([
    api<CostItem[]>(withProperty('/api/costItems', propertyId), { signal }).then((list) => { if (!signal.aborted) setExistingItems(list) }),
    Promise.all([api<Meter[]>(withProperty('/api/meters', propertyId), { signal }), api<Reading[]>(withProperty('/api/readings', propertyId), { signal })])
      // Fehlen die Zähler, bleibt der Eingang bedienbar (`meterData`: Vorschläge ohne Zuordnung); der Satz steht über der Seite,
      // und nur der übrige Bestand hängt am Gate (#758).
      .then(([m, r]) => { if (!signal.aborted) { setMeters(m); setReadings(r); setMeterData('ok') } }, (e: unknown) => { if (!signal.aborted) { setMeterData('failed'); setError(loadErrorText(e)) } }),
    api<Equipment[]>(withProperty('/api/equipment', propertyId), { signal }).then((e) => { if (!signal.aborted) setEquipment(e) }, () => { if (!signal.aborted) setEquipment([]) }),
    loadOpenAssessments(propertyId, signal).then((open) => {
      if (signal.aborted) return
      setAssessments((list) => [...list.filter((x) => !x.open && !open.some((o) => o.id === x.id)), ...open])
      settleBooked(open)
    }),
  ])
  // Mit dem Bestand der Seite: Was hier gebucht oder zugeordnet wird, steht danach im Ordner richtig.
  const reloadAll = () => Promise.all([inboxLoad.reload(), stock.reload()])
  // Neu laden, wenn das Objekt wechselt (#92); der Zustand zählt mit dem des Bestands der Seite (#758, useLoad).
  const loadForProperty = useCallback((signal: AbortSignal) => loadData(signal), [propertyId])
  const inboxLoad = useLoad(loadForProperty)
  const loadState = combineLoads(inboxLoad.state, stock.state)
  const retryLoad = () => { inboxLoad.retry(); stock.retry() }

  // Kommt eine Antwort der Warteschlange (ausgewertet, gespeichert, gescheitert), steht der Beleg danach in der Ablage
  // und gegebenenfalls unter „Ohne Position“: einmal je Eintrag und Zustand den Bestand neu laden.
  const settledSeen = useRef(new Map<number, string>())
  const settledKey = queue.filter((x) => x.status !== 'wartend' && x.status !== 'läuft').map((x) => `${x.id}:${x.status}`).join('|')
  useEffect(() => {
    let changed = false
    for (const x of queue) {
      if (x.status === 'wartend' || x.status === 'läuft') continue
      if (settledSeen.current.get(x.id) !== x.status) { settledSeen.current.set(x.id, x.status); changed = true }
    }
    if (changed) void stock.reload()
  }, [settledKey])

  // Der Zählerstand eines Eintrags: nach der ersten Eingabe der eigene, sonst der Vorschlag aus der Antwort mit den
  // Zählern dieses Objekts (gezeigt, sobald sie geantwortet haben, auch mit einem Fehler).
  const readingOf = (x: QueueEntry): ReadingCandidate | null =>
    x.data.reading ?? (x.result?.kind === 'zaehler' && meterData !== 'loading' ? initialCandidate(x.result.reading, x.exifDate ?? null, meters, readings) : null)
  const focusAfterRetry = useRetryFocus(queue)
  // Der Vorschlag gilt ab dem Augenblick, in dem er entsteht (wie vor #490 mit der Antwort): Er bleibt am Eintrag, auch
  // wenn neue Ablesungen die Ampel ändern, und die andere Seite zeigt denselben. Erst mit den Zählern, sonst bliebe
  // ein Vorschlag ohne Zuordnung stehen.
  useEffect(() => {
    if (meterData !== 'ok') return
    for (const x of queue) {
      if (x.data.reading || x.result?.kind !== 'zaehler') continue
      const r = readingOf(x)
      if (r) patchEntry(x.id, { data: { reading: r } })
    }
  })

  // Ausgewertete Rechnungen kommen zu den Auswertungen der Seite, auch wenn die Antwort kam, während die Seite
  // nicht offen war. Je Eintrag einmal; danach gilt, was die Seite daraus macht (Buchen). Gebuchtes nicht.
  const absorbed = useRef(new Set<number>())
  useEffect(() => {
    for (const x of queue) {
      const v = assessmentOf(x)
      if (!isInvoice(x) || x.status !== 'fertig' || !v || absorbed.current.has(x.id)) continue
      absorbed.current.add(x.id)
      upsert(v)
    }
  }, [queue])

  // Nach einer Buchung steht die neue Fassung auch am Eintrag, in der ganzen Schlange: Der Beleg kann in einem
  // anderen Jahr hochgeladen sein, und die Seite Kosten zeigt dann dasselbe.
  const keepInQueue = (next: AssessmentView) => {
    for (const x of allRef.current) if (assessmentOf(x)?.id === next.id) patchEntry(x.id, { status: next.open ? 'fertig' : 'übernommen', data: { assessment: next } })
  }

  // Woraus eine Position ihren Schlüssel vorgeschlagen bekommt (#141), je Jahr des Belegs.
  // Der Vorschlag des Schlüssels sieht in den Zeitraum, in den gebucht wird (#208, `bookingPeriod`).
  const keyCtx = (v: AssessmentView): KeyContext => {
    const at = periodOfKey(rules, v.targetPeriod ?? calendarPeriod(v.year))
    return at ? { items: existingItems, year: v.year, at: periodContext(rules, at), propertyKind: property?.kind ?? null } : { items: existingItems, year: v.year, propertyKind: property?.kind ?? null }
  }

  function updateReading(entry: QueueEntry, patch: Partial<ReadingCandidate>) {
    const reading = readingOf(entry)
    if (reading) patchEntry(entry.id, { data: { reading: { ...reading, ...patch } } })
  }

  // ---------- Live-Bewertung der Zählerstände (re-scort bei jeder Eingabe) ----------
  const readingScores = useMemo(() => {
    const map = new Map<number, ReturnType<typeof scoreCandidate>>()
    for (const entry of queue) {
      const r = isReading(entry) ? readingOf(entry) : null
      if (r) map.set(entry.id, scoreCandidate(r, readings, candidateTariffs(r, meters, readings)))
    }
    return map
  }, [queue, readings, meters, meterData])

  // Ampel-Zählung: offene Zeilen der Auswertungen (Vorschlag des Servers) und Zählerstände
  const tally = useMemo(() => {
    const t = { gruen: 0, gelb: 0, rot: 0 }
    for (const v of assessments) for (const l of v.lines) if (l.state === 'open' && l.suggestion) t[l.suggestion.level]++
    for (const rs of readingScores.values()) t[rs.level]++
    return t
  }, [assessments, readingScores])
  const totalRecognized = tally.gruen + tally.gelb + tally.rot
  // Grün im Sinne von „Alle grünen übernehmen“: dieselbe Bedingung für die Zählung und die
  // Übernahme, damit nie mehr angeboten wird, als gebucht würde.
  const readingReady = (entry: QueueEntry): boolean =>
    isReading(entry) && !!readingOf(entry)?.checked && readingScores.get(entry.id)?.level === 'gruen'
  // Auswertungen, deren Jahr der Buchung einen ungespeicherten Entwurf hat (Durchsicht zu #309, MUSS 1) oder deren grüne
  // Zeile geändert ist (Durchsicht zu #795, S2). Ihre Karte zeigt etwas anderes, als gebucht würde; „Alle grünen übernehmen“ lässt sie deshalb aus, bis das Jahr
  // gespeichert oder verworfen ist. Gesperrt wird nicht der ganze Knopf, damit die übrigen Belege weiterlaufen.
  const [yearDrafts, setYearDrafts] = useState<ReadonlySet<string>>(new Set())
  const onYearDraft = useCallback((id: string, dirty: boolean) => setYearDrafts((s) => {
    if (s.has(id) === dirty) return s
    const next = new Set(s)
    if (dirty) next.add(id)
    else next.delete(id)
    return next
  }), [])
  const greenOf = (v: AssessmentView) => (yearDrafts.has(v.id) ? [] : greenDecisions(v))
  // Die laufende Übernahme fragt je Beleg neu nach (Nachprüfung A2): Wer währenddessen an einem späteren
  // Beleg das Jahr ändert, dessen Beleg bleibt außen vor.
  const yearDraftsNow = useRef(yearDrafts)
  yearDraftsNow.current = yearDrafts
  const heldBack = assessments.filter((v) => yearDrafts.has(v.id) && greenDecisions(v).length > 0).length
  const greenReady = assessments.reduce((n, v) => n + greenOf(v).length, 0) + queue.filter(readingReady).length

  // Während eine Übernahme läuft, startet keine zweite: Ein Doppelklick legte sonst eine Ablesung
  // zweimal an (Rechnungen schützt zusätzlich der Server). Der Verweis gilt sofort, der Zustand
  // sperrt die Knöpfe.
  const adoptingRef = useRef(false)
  const [adopting, setAdopting] = useState(false)
  async function exclusively(work: () => Promise<void>) {
    if (adoptingRef.current) return
    adoptingRef.current = true
    setAdopting(true)
    try {
      await work()
    } finally {
      adoptingRef.current = false
      setAdopting(false)
    }
  }

  // ---------- Übernehmen ----------
  async function postReading(entry: QueueEntry) {
    const r = readingOf(entry)
    const body = r ? readingBody(r, candidateTariffs(r, meters, readings)) : null
    if (!body) return false
    await api(withProperty('/api/readings', propertyId), { method: 'POST', body: JSON.stringify(body) })
    return true
  }

  // Übernimmt den Zählerstand eines Eintrags auf ausdrücklichen Klick. Als übernommen gilt er
  // erst, wenn er gesendet ist. Rechnungen bucht „Auswertung prüfen“.
  const adoptReading = (entry: QueueEntry) => exclusively(async () => {
    setError('')
    setPending('')
    try {
      if (!(await postReading(entry))) {
        setError('Nicht übernommen: Bitte ordnen Sie einen Zähler zu und geben Sie den Stand an, bei zwei Tarifen HT und NT, beim Zählerwechsel auch den Endstand des alten Zählers.')
        return
      }
    } catch (e) {
      setError(`Nicht übernommen: ${errorText(e)}`)
      await inboxLoad.reload()
      return
    }
    patchEntry(entry.id, { status: 'übernommen' })
    await inboxLoad.reload()
  })

  // Übernimmt alle grünen Vorschläge: je Auswertung Vorschau und Buchung auf dem Server, dann
  // die grünen Zählerstände. Nacheinander, damit der zweite Beleg derselben Kostenart die eben
  // angelegte Position als Kandidaten sieht und stehen bleibt, statt still doppelt angelegt zu werden.
  const adoptAllGreen = () => exclusively(async () => {
    setError('')
    setPending('')
    const left: string[] = []
    const named = (v: AssessmentView, idx: number) => `„${v.lines.find((l) => l.idx === idx)?.description ?? ''}“`
    for (const v of assessments) {
      const decisions = yearDraftsNow.current.has(v.id) ? [] : greenDecisions(v)
      if (decisions.length === 0) continue
      try {
        const preview = await planDecisions(v.id, decisions)
        if (preview.errors.length > 0 || preview.confirm.length > 0) {
          left.push(...decisions.map((d) => named(v, d.idx)))
          continue
        }
        const result = await bookDecisions(v.id, decisions, preview.token)
        if (result.kind === 'done' || result.kind === 'conflict') upsert(result.assessment)
        if (result.kind !== 'done') left.push(...decisions.map((d) => named(v, d.idx)))
      } catch (e) {
        setError(`Nicht übernommen: ${errorText(e)}`)
        await reloadAll()
        return
      }
    }
    for (const entry of queue) {
      if (!readingReady(entry)) continue
      try {
        if (await postReading(entry)) patchEntry(entry.id, { status: 'übernommen' })
      } catch (e) {
        setError(`Nicht übernommen: ${errorText(e)}`)
        break
      }
    }
    if (left.length > 0) setPending(`Übernommen ist, was grün war. Noch zu prüfen: ${left.join(', ')}. Bitte ansehen, „Vorschau“ und dann „Buchen“.`)
    await reloadAll()
  })

  const hasAdopted = queue.some((x) => x.status === 'übernommen') || assessments.some((v) => v.lines.some((l) => l.state === 'created' || l.state === 'linked'))

  // ---------- Ablage ----------

  // Nur ablegen, ohne Auswertung (und ohne erreichbare KI immer): Die Belege bekommen Objekt und Jahr der Auswahl mit
  // und stehen danach unter „Ohne Position“. Nacheinander hochgeladen.
  const [uploading, setUploading] = useState(0)
  // `skippedNote`: der Satz zu schon vorher übergangenen Dateien (Ablage ohne KI mit E-Rechnungen, #189), damit er bleibt
  async function storeOnly(files: File[], skippedNote = '') {
    const { ok } = splitFiles(files)
    setError(skippedNote || skippedText(files))
    let done = 0
    for (const f of ok) {
      setUploading(ok.length - done)
      const fd = new FormData()
      fd.append('file', f)
      if (propertyId) fd.append('propertyId', propertyId)
      fd.append('year', String(year))
      // Der Zeitraum der Seite (#1029): Rumpf und neuer Zeitraum können im selben Jahr beginnen; beim Kalenderobjekt
      // ist er das Jahr (Durchsicht K1)
      if (!calendar) fd.append('period', key)
      try {
        await api('/api/upload', { method: 'POST', body: fd })
        done++
      } catch (e) {
        // Ein Kontoauszug bekommt den Satz mit Knopf zum Reiter „Kontoauszug“ (Klicktest B1).
        setError(isBankFileError(errorText(e)) ? errorText(e) : `„${f.name}“ wurde nicht hochgeladen: ${errorText(e)}`)
      }
    }
    setUploading(0)
    await stock.reload()
    if (done > 0) toast(done === 1 ? 'Ein Beleg ist gespeichert und steht unter „Ohne Position“.' : `${done} Belege sind gespeichert und stehen unter „Ohne Position“.`)
  }
  // Die Ablage: mit KI auswerten, sonst nur speichern. `fresh`: eine eben gefragte Antwort zur KI (Dateien von der Seite
  // Kosten kommen an, bevor die erste Frage der Seite beantwortet ist).
  async function drop(files: Iterable<File>, fresh?: AiStatus | null) {
    const all = [...files]
    if (all.length === 0) return
    // Erst örtlich unterscheiden (Entwurf 14.3): Dokumente nur speichern, nie an die KI
    const docs = all.filter((f) => !BANK_FILE_NAME.test(f.name) && intakeGuess({ name: f.name, type: f.type, relativePath: relativePathOf(f) }).as === 'document')
    const list = all.filter((f) => !docs.includes(f))
    if (docs.length > 0) void storeDocuments(docs)
    if (list.length === 0) { setError(''); return }
    const now = fresh === undefined ? mode : aiMode(fresh, external, busy)
    // Ohne KI erst noch einmal fragen: Läuft sie inzwischen, wird ausgewertet
    if (now === 'ohne' && aiMode(await checkAi(), external, busy) === 'ohne') {
      // E-Rechnungen wertet der Server auch ohne KI aus (#189); nur die übrigen werden abgelegt.
      const { ok } = splitFiles(list)
      const { evaluate, store } = await splitForStore(ok, (f) => hasEInvoice(f))
      if (evaluate.length === 0) { void storeOnly(list); return }
      addFiles(evaluate, target)
      // Danach nichts mehr setzen: storeOnly meldet ein gescheitertes Hochladen selbst (Durchsicht PR 2).
      if (store.length > 0) void storeOnly(store, skippedText(list))
      else setError(skippedText(list))
      return
    }
    addFiles(list, target)
    setError(skippedText(list))
  }

  // Dateien, die man auf die Seite Kosten gezogen hat (#765, Punkt 5): erst die KI fragen, dann ablegen wie hier
  const takenIncoming = useRef(0)
  useEffect(() => {
    if (!incoming || takenIncoming.current === incoming.seq) return
    takenIncoming.current = incoming.seq
    const files = incoming.files
    onIncomingDone?.()
    void checkAi().then((s) => drop(files, s))
  }, [incoming])

  // ---------- Ohne Position ----------

  const allCards = useMemo(() => receiptCards(stock.uploads, stock.costItems), [stock.uploads, stock.costItems])
  const hints = useMemo(() => duplicateHints(allCards), [allCards])
  // Bei abweichendem Rhythmus nach dem Zeitraum (#1029, `inboxFilter`), beim Kalenderobjekt nach dem Jahr
  const filter: FolderFilter = useMemo(() => inboxFilter({ many: properties.length > 1, propertyId, year, key, rules }), [properties.length, propertyId, year, key, rules])
  // Die Regeln eines Objekts; ohne Objekt die der Seite
  const rulesFor = useCallback((pid: string | null): PeriodRules => rulesOf(properties.find((p) => p.id === (pid ?? propertyId)) ?? null), [properties, propertyId])
  const inbox = useMemo(() => inboxOf(allCards, filter), [allCards, filter])
  const shownAssessments = useMemo(() => new Set(assessments.filter((v) => v.open).map((v) => v.id)), [assessments])
  const { cards: freeAll, kept } = useMemo(() => withoutPosition(inbox.here, all, shownAssessments), [inbox.here, all, shownAssessments])
  // Was gerade als Dokument zur Bestätigung steht, steht nicht zugleich unter „Ohne Position“
  const freeCards = useMemo(() => freeAll.filter((c) => !docFiles.has(c.upload.file)), [freeAll, docFiles])
  // Belege, deren Objekt oder Jahr an der Karte ungespeichert ist (`InboxPlacement.onDirty`): Auswerten übergeht sie, und
  // sie bleiben zu sehen, auch wenn Suche oder Filter sie ausblendeten (`keep`, wie ein Entwurf bei den Zahlungen).
  const [unsavedFiles, setUnsavedFiles] = useState<ReadonlySet<string>>(new Set())
  // #1051 Schritt 3: Suche, Sortierung und Chips nach Dateiart über den Baustein der Tabellen, ab zehn Belegen, gemerkt
  // wie die übrigen Listen. Gezeigt, gezählt und ausgewählt wird, was passt; „Ältere anzeigen“ blättert darin.
  const inboxSpec = useMemo(() => inboxListSpec((c) => [
    kept.get(c.upload.file)?.failure ? `${KEPT_TITLE}.` : null, c.upload.assessment?.open ? 'Auswertung noch zu prüfen.' : null, hints.get(c.upload.file),
    properties.length > 1 && c.upload.propertyId === null ? 'Ohne Objekt.' : null, unsavedFiles.has(c.upload.file) ? 'Objekt oder Jahr noch nicht gespeichert.' : null,
  ].filter(Boolean).join(' ') || null), [kept, hints, properties.length, unsavedFiles])
  const inboxView = useTableView({ id: 'eingang', rows: freeCards, spec: inboxSpec, keep: unsavedFiles })
  const { rows: inboxRows, isShown: inboxIsShown, groups: inboxGroups } = inboxView
  // In der Reihenfolge der Seite: gruppiert steht jede Gruppe zusammen, und „Ältere anzeigen“ blättert durch die Gruppen.
  const visibleCards = useMemo(() => {
    const visible = inboxRows.filter((c) => inboxIsShown(c.upload.file))
    return inboxGroups(visible)?.flatMap((g) => g.rows) ?? visible
  }, [inboxRows, inboxIsShown, inboxGroups])
  const elsewhere = useMemo(() => elsewhereGroups(allCards, filter, shownAssessments, rulesFor), [allCards, filter, shownAssessments, rulesFor])
  // Die Zahl in der Seitenleiste folgt dieser Seite, solange sie offen ist (Durchsicht Schritt 5, S1): dieselbe Rechnung
  // (`inboxOpen`) aus dem, was hier steht; ohne frische Daten keine.
  const reportCount = useInboxCountsContext()?.report
  const pageCount = loadState.phase === 'ready' && isFresh(loadState)
    ? inboxOpen({ queue: all, open: assessments, cards: allCards, filter, propertyId, period: key }).total
    : null
  useEffect(() => { reportCount?.(pageCount) }, [reportCount, pageCount])
  useEffect(() => () => reportCount?.(null), [reportCount])
  // Die neuesten 20, darunter „Ältere anzeigen (N)“; ein anderes Objekt oder Jahr beginnt wieder bei 20.
  const inboxScope = `${filter.propertyId}|${filter.year}|${filter.period?.key ?? ''}`
  const [inboxCount, setInboxCount] = useState({ scope: inboxScope, count: INBOX_STEP })
  const inboxShown = inboxPage(visibleCards, inboxCount.scope === inboxScope ? inboxCount.count : INBOX_STEP)
  // Nach „Ältere anzeigen“ der Fokus auf die erste neu gezeigte Karte (Durchsicht von PR #449, K3)
  const inboxList = useRef<HTMLUListElement>(null)
  const inboxFocus = useFocusFirstNew(inboxList, ':scope > li:not(.card-group)', '.receipt-title a')
  const present = useMemo(() => new Set(stock.uploads.map((u) => u.file)), [stock.uploads])
  const yearOptions = useMemo(
    () => [...new Set([...calendarYearOptions, year, ...stock.costItems.map((c) => startYearOf(c.period))])].sort((a, b) => b - a),
    [stock.costItems, year, calendarYearOptions],
  )
  const propertyName = (id: string) => properties.find((p) => p.id === id)?.name || 'Ohne Namen'

  // Die Positionen, denen ein Beleg zugeordnet werden kann: die ohne Beleg im Objekt und Jahr, denen er zugedacht ist,
  // sonst in denen der Auswahl. Zugedacht ist, was die Karte gerade zeigt, auch ein noch nicht gespeicherter Entwurf
  // (#309). Bei abweichendem Rhythmus zählt der Zeitraum (#1030): ungeändert die Zeiträume des Belegs (`attachPeriods`:
  // Rechnungsdatum, Ziel der Auswertung, gewählter Zeitraum, Teile eines Leistungszeitraums), im Entwurf der gewählte.
  const candidatesFor = (u: ReceiptUpload, placement: { propertyId: string | null; year: number | null; period: PeriodKey | null; dirty: boolean }): CostItem[] => {
    const pid = placement.propertyId ?? (filter.propertyId === 'all' ? null : filter.propertyId)
    const y = placement.year ?? year
    const r = rulesFor(pid)
    const byPeriod = !isCalendarRules(r)
    const own = placement.dirty ? [] : attachPeriods(r, u)
    const periods = new Set<PeriodKey>(own.length > 0 ? own : [placement.period ?? (placement.year === null && (pid ?? propertyId) === propertyId ? key : periodKeyOfYear(r, y))])
    return stock.costItems
      .filter((c) => (pid === null || c.propertyId === pid) && (byPeriod ? periods.has(c.period) : startYearOf(c.period) === y))
      .filter((c) => !c.invoiceFile || !present.has(c.invoiceFile))
      .sort((a, b) => startYearOf(b.period) - startYearOf(a.period) || a.category.localeCompare(b.category, 'de') || a.description.localeCompare(b.description, 'de'))
  }

  // Der Zeitraum einer Position in der Auswahl: beim Kalenderobjekt das Jahr wie bisher, sonst „2025/2026“ (#1030)
  const periodText = (c: CostItem): string => {
    const r = rulesFor(c.propertyId)
    return isCalendarRules(r) ? String(startYearOf(c.period)) : labelOfKey(r, c.period)
  }

  async function place(u: UploadInfo, changes: PlacementChanges) {
    await api(`/api/uploads/${encodeURIComponent(u.file)}`, { method: 'PUT', body: JSON.stringify(changes) })
    // In ein anderes Objekt verschoben: Die Auswertung geht mit, hier ist sie erledigt (nicht „übernommen“)
    if (changes.propertyId !== undefined && changes.propertyId !== null && changes.propertyId !== propertyId) forgetFile(u.file)
    await reloadAll()
  }

  // „Per KI auswerten“ direkt am Beleg (#490, vorher ein Sprung in die Schnellerfassung). Der Browser holt die Datei
  // aus der Ablage, denn ein PDF liest er vor der Auswertung selbst (pdfIntake.ts); an den Server geht danach nur ihr
  // Name, sonst läge der Beleg danach doppelt da.
  async function evaluate(u: UploadInfo) {
    setError('')
    try {
      const res = await appFetch(`/uploads/${encodeURIComponent(u.file)}`)
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const blob = await res.blob()
      addStored([{ file: new File([blob], u.originalName || u.file, { type: u.mimeType || blob.type }), stored: u.file }], target)
    } catch (e) {
      setError(`„${receiptName(u)}“ ließ sich nicht aus der Ablage der Belege holen: ${errorText(e)}`)
    }
  }

  // „Weiter prüfen“: zur Auswertung unter „Zu prüfen“, hervorgehoben. Hat sie noch kein Objekt (der Beleg kam ohne
  // Zuordnung), bekommt sie erst das gewählte; das geht, solange nichts gebucht ist. Scheitert es, bleibt alles, wie es
  // war, mit einer Meldung.
  const [jumpTo, setJumpTo] = useState<string | null>(null)
  const [highlighted, setHighlighted] = useHighlight()
  async function continueChecking(u: ReceiptUpload) {
    const current = u.assessment
    if (!current) return
    if (current.propertyId === null && property) {
      try {
        await api(`/api/assessments/${encodeURIComponent(current.id)}`, { method: 'PUT', body: JSON.stringify({ propertyId: property.id }) })
      } catch (e) {
        setError(`Die Auswertung wurde nicht dem Objekt zugeordnet: ${errorText(e)}`)
        return
      }
      await reloadAll()
    } else if (current.propertyId && current.propertyId !== propertyId) {
      // Die Auswertung gehört einem anderen Objekt: dorthin wechseln, wie vorher beim Sprung in die Schnellerfassung
      await switchTo(current.propertyId, undefined)
      return
    }
    setJumpTo(current.id)
  }
  useEffect(() => {
    if (!jumpTo) return
    const card = [...document.querySelectorAll<HTMLElement>('[data-assessment]')].find((el) => el.dataset.assessment === jumpTo)
    if (!card) return
    setJumpTo(null)
    card.scrollIntoView?.({ block: 'start' })
    card.focus()
    setHighlighted(`a:${jumpTo}`)
  })

  // „Auswertung zeigen“ aus dem Ordner: Der Eingang lädt nur offene Auswertungen (und behält die in dieser Sitzung
  // gebuchten, bis die Seite verlassen wird). Eine fertig gebuchte holt er auf Wunsch einzeln zurück; sie steht dann wie
  // eine eben gebuchte unter „Zu prüfen“, und eine verknüpfte Zeile lässt sich dort lösen.
  const recalled = useRef<string | null>(null)
  const recallDone = useRef(onRecallDone)
  recallDone.current = onRecallDone
  useEffect(() => {
    if (!recallAssessment) { recalled.current = null; return }
    if (recalled.current === recallAssessment) return
    recalled.current = recallAssessment
    api<AssessmentView>(`/api/assessments/${encodeURIComponent(recallAssessment)}`)
      .then((v) => { upsert(v); setJumpTo(v.id) }, (e: unknown) => setError(`Die Auswertung ließ sich nicht laden: ${errorText(e)}`))
      .finally(() => recallDone.current?.())
  }, [recallAssessment])

  // Ein angesprungener Beleg ohne Position (etwa „Im Eingang zeigen“ aus der Suche des Ordners): erst wenn die Liste da
  // ist; steht er hinter „Ältere anzeigen“, wird die Liste bis zu ihm aufgeklappt.
  const focusedFile = useRef<string | null>(null)
  useEffect(() => {
    if (!focusFile || !stock.loadedOnce || focusedFile.current === focusFile) return
    const card = [...document.querySelectorAll<HTMLElement>('[data-view="eingang"] [data-file]')].find((el) => el.dataset.file === focusFile)
    // Blenden Suche oder Filter ihn aus, nehmen sie sich zurück und halten ihn fest (#1051, wie die Sprünge der Tabellen)
    if (!card && !inboxIsShown(focusFile) && freeCards.some((c) => c.upload.file === focusFile)) {
      inboxView.show(focusFile)
      return
    }
    const at = visibleCards.findIndex((c) => c.upload.file === focusFile)
    if (!card && at >= inboxShown.shown.length) {
      setInboxCount({ scope: inboxScope, count: at + 1 })
      return
    }
    focusedFile.current = focusFile
    if (card) {
      card.scrollIntoView?.({ block: 'center' })
      ;(card.querySelector<HTMLElement>('a') ?? card).focus()
      setHighlighted(`f:${focusFile}`)
    } else setError('Dieser Beleg steht nicht mehr im Eingang; vielleicht hängt er inzwischen an einer Position (Seite „Unterlagen“, Ansicht „Nach Kostenart“).')
    onFocusDone?.()
  })

  // „Beleg zeigen“ an einem aus der Liste genommenen Eintrag: wie ein Sprung, also erst Suche und Filter zurück und bis zur
  // Karte blättern (Durchsicht S2 zu #1051: unter einer gemerkten Sortierung kann sie hinter „Ältere anzeigen“ stehen).
  const [showFile, setShowFile] = useState<string | null>(null)
  useEffect(() => {
    if (!showFile) return
    const card = [...document.querySelectorAll<HTMLElement>('[data-view="eingang"] li.receipt-card')].find((el) => el.dataset.file === showFile)
    if (!card) {
      if (!freeCards.some((c) => c.upload.file === showFile)) { setShowFile(null); return }
      if (!inboxIsShown(showFile)) { inboxView.show(showFile); return }
      const at = visibleCards.findIndex((c) => c.upload.file === showFile)
      if (at >= inboxShown.shown.length) setInboxCount({ scope: inboxScope, count: at + 1 })
      return
    }
    setShowFile(null)
    card.scrollIntoView?.({ block: 'center' })
    card.querySelector<HTMLElement>('a')?.focus()
    setHighlighted(`f:${showFile}`)
  })

  const deleteFile = useDeleteReceipt(async (file) => { forgetKept(file); await reloadAll() }, setError)

  // ---------- Mehrere Belege auf einmal (#974) ----------
  // Ausgewählt werden Belege unter „Ohne Position“; was dort nicht mehr steht (gelöscht, zugeordnet, wird ausgewertet,
  // anderes Objekt oder Jahr), fällt aus der Auswahl. „Alle auswählen“ nimmt alle, auch die hinter „Ältere anzeigen“.
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set())
  // Auswählbar ist nur, was zu sehen ist (#1051, wie auf der Seite Kosten); was Suche oder Filter ausblenden, fällt heraus.
  const freeFileList = useMemo(() => visibleCards.map((c) => c.upload.file), [visibleCards])
  const chosen = keepPresent(selected, freeFileList)
  // Was eine Aktion übergangen hat, als Satz neben „Alle auswählen“, bis zur nächsten Auswahl
  const [bulkNote, setBulkNote] = useState('')
  useEffect(() => {
    if (chosen === selected) return
    // Fällt einer heraus, weil er nicht zur Suche passt (nicht, weil er weg ist), sagt es ein Satz.
    const gone = [...selected].filter((f) => !chosen.has(f) && freeCards.some((c) => c.upload.file === f)).length
    setSelected(chosen)
    if (gone > 0) setBulkNote(`${gone === 1 ? '1 ausgewählter Beleg passt' : `${gone} ausgewählte Belege passen`} nicht zu Suche oder Filter und ${gone === 1 ? 'ist' : 'sind'} nicht mehr ausgewählt.`)
  }, [chosen, selected, freeCards])
  const markUnsaved = (file: string, dirty: boolean) => setUnsavedFiles((set) => {
    if (set.has(file) === dirty) return set
    const next = new Set(set)
    if (dirty) next.add(file)
    else next.delete(file)
    return next
  })
  const plan = bulkPlan(freeCards, chosen, unsavedFiles)
  const [bulkBusy, setBulkBusy] = useState(false)
  const choose = (next: ReadonlySet<string>) => { setSelected(next); setBulkNote('') }
  // Nach einer Aktion verschwindet die Leiste samt dem Knopf mit dem Fokus: Er geht auf den Stand der Auswertung, nach
  // „Ist keine Rechnung“ auf „Dokumente bestätigen“, sonst auf „Alle auswählen“. Steht das nicht mehr da (alle gelöscht),
  // auf die erste Überschrift einer Gruppe, sonst auf das erste Bedienelement des Eingangs, damit Tastatur und
  // Vorleser nicht am Anfang der Seite landen.
  const focusAfterBulk = (where: 'select' | 'batch' | 'document') => setTimeout(() => {
    const view = document.querySelector('[data-view="eingang"]') ?? document
    const first = where === 'batch' ? '[data-batch]' : where === 'document' ? '[data-group="dokumente"] > h2' : null
    const target = (first ? view.querySelector<HTMLElement>(first) : null)
      ?? view.querySelector<HTMLElement>('[data-select-all]')
      ?? view.querySelector<HTMLElement>('[data-group] > h2')
      ?? view.querySelector<HTMLElement>('button:not([disabled]), input:not([disabled]), a[href]')
    target?.focus()
  }, 0)

  // „Per KI auswerten“ für die Auswahl: alle in die eine Warteschlange der App, die nacheinander auswertet; der Eingang
  // führt die Kennungen für Fortschritt, Abbruch und den Satz am Ende (`final`, festgehalten, sobald alles erledigt ist).
  const [batch, setBatch] = useState<{ ids: number[]; final: BatchStatus | null } | null>(null)
  const liveBatch = batch ? batchStatus(batch.ids, all) : null
  const shownBatch = batch?.final ?? liveBatch
  const evaluateSelected = () => {
    const list = plan.evaluate
    setBulkNote([skipText(plan.chosen.length - list.length - plan.unsaved.length), unsavedText(plan.unsaved.length)].filter(Boolean).join(' '))
    setSelected(new Set())
    if (list.length === 0) return
    setError('')
    const ids = addStoredNames(list.map((u) => ({ stored: u.file, fileName: receiptName(u), ...(u.mimeType ? { mimeType: u.mimeType } : {}) })), target)
    setBatch((b) => (b && !b.final ? { ids: [...b.ids, ...ids], final: null } : { ids, final: null }))
    focusAfterBulk('batch')
  }
  const stopBatch = (s: BatchStatus) => {
    for (const id of s.waiting) remove(id)
    for (const id of s.running) cancel(id)
  }
  useEffect(() => {
    // Scheitert es an der KI selbst, hält die Schlange den Rest an (`stopsBatch`); die Seite liest nur den Stand.
    if (!batch || batch.final || !liveBatch || !batchDone(liveBatch)) return
    setBatch({ ...batch, final: liveBatch })
    // Abgebrochene stehen wieder unter „Ohne Position“; ihr Eintrag in der Schlange ist erledigt.
    for (const x of all) if (batch.ids.includes(x.id) && x.status === 'abgebrochen' && x.file) forgetFile(x.file)
  })

  // „Ist keine Rechnung“ für die Auswahl: wie am einzelnen Beleg zur Bestätigung als Dokument
  const documentSelected = () => {
    for (const u of plan.document) {
      asDocument(u)
      forgetKept(u.file)
    }
    setBulkNote(skipText(plan.chosen.length - plan.document.length))
    setSelected(new Set())
    focusAfterBulk(plan.document.length > 0 ? 'document' : 'select')
  }

  // Löschen mit einer Rückfrage für alle, in einem Schritt (ein Eintrag im Verlauf, `POST /api/uploads/delete`)
  async function deleteSelected() {
    const files = plan.chosen.map((u) => u.file)
    if (files.length === 0) return
    const ok = await confirm({ ...deleteQuestion(files.length), confirmLabel: 'Löschen', danger: true })
    if (!ok) return
    setBulkBusy(true)
    try {
      const result = await api<DeleteResult>('/api/uploads/delete', { method: 'POST', body: JSON.stringify({ files }) })
      for (const f of result.deleted) forgetKept(f)
      setSelected(new Set())
      setBulkNote('')
      await reloadAll()
      const nameOf = (f: string) => receiptName(stock.uploads.find((u) => u.file === f) ?? { file: f, originalName: '' })
      toast(deleteResultText(result, nameOf), result.inUse.length > 0 || result.missing.length > 0 ? 'error' : undefined)
      focusAfterBulk('select')
    } catch (e) {
      setError(errorText(e))
    } finally {
      setBulkBusy(false)
    }
  }

  // „Von Hand erfassen“ (#490 PR 3): ins Kostenformular mit dem Beleg (App.tsx). Ohne diesen Weg (Tests der Seite allein)
  // zu Zuordnen, Objekt und Jahr seiner Karte, wie vor PR 3. Ein Beleg, den die Ablage noch nicht kennt (eben gespeichert),
  // geht mit dem Namen aus der Warteschlange und dem gewählten Objekt und Jahr.
  const manual = (file: string, fileName?: string) => {
    if (!onNewCostItem) { focusControls(file); return }
    const u = stock.uploads.find((x) => x.file === file)
    onNewCostItem(u ?? { file, originalName: fileName ?? '', mimeType: '', propertyId: propertyId ?? null, year, invoiceDate: null })
  }
  const focusControls = (file: string) => {
    const card = [...document.querySelectorAll<HTMLElement>('[data-view="eingang"] li.receipt-card')].find((el) => el.dataset.file === file)
    if (!card) return
    card.scrollIntoView?.({ block: 'center' })
    card.querySelector<HTMLElement>('.receipt-inbox-controls select, .receipt-inbox-controls button')?.focus()
    setHighlighted(`f:${file}`)
  }

  // Zuordnen an der Karte einer offenen Auswertung (Nachdurchsicht K1): Die Vorschläge der KI zu diesem Beleg würden
  // sonst neben der Zuordnung weiter angeboten und mit „Buchen“ oder „Alle grünen übernehmen“ ein zweites Mal gebucht.
  // Nach der Rückfrage werden die offenen Zeilen verworfen (wie „Verwerfen“ in der Prüfung), dann wird zugeordnet.
  async function attachInstead(v: AssessmentView, itemId: string): Promise<unknown> {
    const ok = await confirm({
      ...discardQuestion(v.source),
      // Zwölfte Durchsicht (#991): Der Knopf nennt beides, was er tut
      confirmLabel: 'Verwerfen und zuordnen',
      cancelLabel: 'Abbrechen',
    })
    if (!ok) return keepDraft
    await dismissOpenLines(v)
    await attach.attachById(itemId, v.file)
    setAssessments((list) => list.filter((x) => x.id !== v.id))
    forgetFile(v.file)
    return undefined
  }

  // „Vorschläge verwerfen“ (#1106): an einer offenen Auswertung, deren Beleg schon an einer Position hängt (von Hand
  // zugeordnet, etwa im Ordner, oder alle Zeilen von ihrer Position gelöst; „lösen“ lässt den Beleg an der Position,
  // bookingPlan.ts). Eine Karte zum Löschen gibt es dort nicht; hinaus ging es nur über „Verwerfen“ je Zeile, „Vorschau“
  // und „Buchen“, und das fand kaum jemand. Der Beleg bleibt, wo er ist.
  async function discardOnly(v: AssessmentView, holders: readonly string[]): Promise<void> {
    const ok = await confirm({ ...discardOnlyQuestion(v.source, holders), confirmLabel: 'Vorschläge verwerfen', cancelLabel: 'Abbrechen' })
    if (!ok) return
    setError('')
    try {
      await dismissOpenLines(v)
      setAssessments((list) => list.filter((x) => x.id !== v.id))
      forgetFile(v.file)
      toast(`Die Vorschläge zu „${v.originalName}“ sind verworfen.`)
      void reloadAll()
    } catch (e) {
      setError(`Die Vorschläge wurden nicht verworfen: ${errorText(e)}`)
      // Kam eine andere Sitzung zuvor (Stand geändert, Zeilen schon entschieden), zeigt die Karte sonst den alten Stand
      void reloadAll()
    }
  }

  // `review`: die Karte steht an ihrer Auswertung unter „Zu prüfen“; dort braucht es weder „Weiter prüfen“ noch „Per KI
  // auswerten“, nur ein Jahr (das der Buchung), und Zuordnen verwirft die Vorschläge (Nachdurchsicht K1, K2).
  const renderInbox = (card: ReceiptCard, review: AssessmentView | null = null) => {
    const { upload } = card
    const keptEntry = kept.get(upload.file)
    return (
      <ReceiptItem key={upload.file} card={card} renderThumb={renderThumb} jumped={highlighted === `f:${upload.file}`} hint={hints.get(upload.file)}
        place={properties.length > 1 && upload.propertyId === null ? 'ohne Objekt' : undefined}
        selection={review ? undefined : { checked: chosen.has(upload.file), onToggle: () => choose(toggleFile(chosen, upload.file)) }}
        onDelete={() => void deleteFile(upload)} entryId={keptEntry?.id}>
        {/* Gespeichert, aber nicht ausgewertet (#487): der Grund und „Erneut versuchen“ an der Karte des Belegs */}
        {keptEntry?.failure && (
          <KeptReceipt failure={keptEntry.failure} onManual={() => manual(upload.file)}
            onRetry={() => { focusAfterRetry(keptEntry.id); retry(keptEntry.id) }} onOpenSettings={onOpenAiSettings} />
        )}
        <div className="receipt-inbox-controls">
          <InboxPlacement upload={upload} properties={properties} yearOptions={yearOptions} rulesFor={rulesFor} hideYear={review !== null} onSave={(changes) => place(upload, changes)}
            onDirty={review ? undefined : (dirty) => markUnsaved(upload.file, dirty)}>
            {(placement) => (
              <>
                {candidatesFor(upload, placement).length > 0 && (() => {
                  // Passt die Kostenart, die der Name des Belegs nennt, stehen diese Positionen oben
                  // (shared/duplicates.ts); sonst die Liste wie gehabt.
                  const choices = attachChoices(upload, candidatesFor(upload, placement))
                  const option = (c: CostItem) => <option key={c.id} value={c.id}>{periodText(c)} · {c.category} · {c.description} · {fmtEuro(c.amountCents)}</option>
                  return (
                    <AttachPicker label={`${receiptName(upload)} einer Position zuordnen`} what={`Position für ${receiptName(upload)}`}
                      placeholder="Position wählen …" scope={upload.file} values={candidatesFor(upload, placement).map((c) => c.id)}
                      onSave={(id) => (review ? attachInstead(review, id) : attach.attachById(id, upload.file))}>
                      {choices.likely.length > 0 ? (
                        <>
                          <optgroup label={`Passend zu „${choices.category}“`}>{choices.likely.map(option)}</optgroup>
                          {choices.rest.length > 0 && <optgroup label="Weitere Positionen ohne Beleg">{choices.rest.map(option)}</optgroup>}
                        </>
                      ) : choices.rest.map(option)}
                    </AttachPicker>
                  )
                })()}
                {/* Auswerten nimmt Objekt und Jahr, wie sie gespeichert sind; mit einem Entwurf daran vorbei landete
                    die Auswertung in einem anderen Objekt (Durchsicht zu #309, SOLLTE 3). */}
                {review ? null : upload.assessment?.open ? (
                  <button className="btn secondary" aria-label={`${receiptName(upload)} weiter prüfen`} disabled={placement.dirty} onClick={() => void continueChecking(upload)}>Weiter prüfen</button>
                ) : !keptEntry && (
                  <>
                    {/* Immer, auch ohne Positionen und ohne KI (#487 Teil 2); ohne KI der erste Weg */}
                    {onNewCostItem && (
                      <button className="btn secondary" aria-label={`${receiptName(upload)} von Hand erfassen`} disabled={placement.dirty}
                        onClick={() => onNewCostItem(upload)}>Von Hand erfassen</button>
                    )}
                    <button className="btn secondary" aria-label={`${receiptName(upload)} per KI auswerten`} disabled={placement.dirty} onClick={() => void evaluate(upload)}>Per KI auswerten</button>
                    {upload.kind !== 'meterPhoto' && (
                      <button className="btn ghost" aria-label={`${receiptName(upload)} ist keine Rechnung`} onClick={() => asDocument(upload)}>Ist keine Rechnung</button>
                    )}
                  </>
                )}
                {placement.dirty && !review && <span className="muted">{PLACEMENT_FIRST}</span>}
              </>
            )}
          </InboxPlacement>
        </div>
      </ReceiptItem>
    )
  }

  // ---------- Gruppen ----------

  const running = queue.filter((x) => x.status === 'wartend' || x.status === 'läuft')
  // Einträge, die als Karte der Warteschlange stehen: Zählerstände, Fehler, Abgebrochenes, ein gespeichertes Zählerfoto
  // und ein gespeicherter Beleg, dessen Karte (noch) nicht unter „Ohne Position“ steht.
  const freeFiles = new Set(freeCards.map((c) => c.upload.file))
  // Wo der Beleg eines abgebrochenen oder gescheiterten Eintrags liegt, sagt der Bestand: unter „Ohne Position“ oder,
  // schon als Zählerfoto erkannt, im Ordner (`storedNote`)
  const places: StoredPlaces = { free: freeFiles, photos: new Set(allCards.filter((c) => c.upload.kind === 'meterPhoto' && c.items.length === 0).map((c) => c.upload.file)) }
  const entryCards = queue.filter((x) => {
    if (x.status === 'wartend' || x.status === 'läuft' || x.status === 'abgelegt') return false
    if (isInvoice(x) && (x.status === 'fertig' || x.status === 'übernommen')) return false
    if (x.status === 'gespeichert' && x.failure && !x.failure.meterPhoto && freeFiles.has(x.failure.file)) return false
    return true
  })
  const takenOff = queue.filter((x) => x.status === 'abgelegt')

  // Der Sprung zu Belegen ohne Position eines anderen Objekts oder Jahres: dort der Zeitraum, der im Jahr des Belegs
  // beginnt
  const jumpElsewhere = (g: ElsewhereGroup) => {
    const there = g.propertyId ? properties.find((p) => p.id === g.propertyId) ?? property : property
    const y = g.year ?? year
    // Immer mit Zeitraum, auch beim Wechsel nur des Objekts (Nachdurchsicht S-B); bei abweichendem Rhythmus der des
    // Belegs (#1029)
    void switchTo(g.propertyId ?? undefined, g.period ?? periodKeyOfYear(rulesOf(there ?? null), y))
  }
  // Wo die Zeile „Ohne Position an anderer Stelle“ hinführt: der Zeitraum in Worten, sonst das Jahr
  const elsewhereWhen = (g: ElsewhereGroup): string | number | null => {
    if (g.period === null) return g.year
    return inboxPeriodLabel(rulesFor(g.propertyId), g.period)
  }

  // Eine Karte der Warteschlange: wartend, laufend, ein erkannter Zählerstand, ein Fehler, ein gespeicherter Beleg
  const renderEntry = (entry: QueueEntry) => {
    const meter = entry.result?.kind === 'zaehler'
    const reading = isReading(entry) ? readingOf(entry) : null
    return (
      <div className="card no-print" key={entry.id} data-queue-entry={entry.id} data-file={entry.file} tabIndex={-1}>
        <div className="row center">
          <strong>{meter ? '🔢 ' : '🧾 '}{entry.fileName}</strong>
          {entry.status === 'wartend' && <span className="badge gray">{waitingLabel(entry)}</span>}
          {entry.status === 'läuft' && (
            <AiProgressBadge
              progress={entry.progress ?? null}
              startedAt={entry.startedAt ?? Date.now()}
              onCancel={() => cancel(entry.id)}
            />
          )}
          {isReading(entry) && <span className="badge green">Zählerstand erkannt</span>}
          {entry.status === 'übernommen' && <span className="badge green">✓ übernommen</span>}
          {entry.status === 'fehler' && <span className="badge red">Fehler</span>}
          {entry.status === 'gespeichert' && <span className="badge amber">gespeichert</span>}
          {entry.status === 'abgebrochen' && <span className="badge gray">abgebrochen</span>}
          <div className="grow" />
          {entry.status !== 'läuft' && (
            entry.status === 'gespeichert'
              ? <button className="btn small ghost" onClick={() => takeOff(entry.id)}>Aus der Liste nehmen{' '}<span className="sr-only">({entry.fileName})</span></button>
              : <>
                {/* Hat das Modell eine Rechnung für ein Zählerfoto gehalten (#490) */}
                {isReading(entry) && <button className="btn small ghost" onClick={() => asInvoice(entry.id)}>Als Rechnung auswerten</button>}
                <button className="btn small ghost" onClick={() => remove(entry.id)}>Aus der Liste nehmen{' '}<span className="sr-only">({entry.fileName})</span></button>
              </>
          )}
        </div>

        {entry.status === 'fehler' && (isBankFileError(entry.error)
          ? <NoticeBox level="error" action={entry.error}><button type="button" className="btn small secondary" onClick={() => onNavigate('mietkonto:kontoauszug')}>Zum Kontoauszug</button></NoticeBox>
          : <NoticeBox level="error" action={entry.error} />)}
        {/* Abgebrochen oder gescheitert, der Beleg liegt aber in der Ablage: sagen, wo */}
        {storedNote(entry, places) && <p className="muted" role="status">{storedNote(entry, places)}</p>}
        {entry.status === 'gespeichert' && entry.failure && (
          <KeptReceipt failure={entry.failure} onManual={entry.failure.meterPhoto ? (onOpenMeters && (() => onOpenMeters())) : (file) => manual(file, entry.fileName)}
            onRetry={() => { focusAfterRetry(entry.id); retry(entry.id) }} onOpenSettings={onOpenAiSettings} />
        )}

        {reading && (
          <ReadingReview reading={reading} serverFile={entry.result?.file} score={readingScores.get(entry.id)} meters={meters} units={units} tariffs={candidateTariffs(reading, meters, readings)}
            adopting={adopting} onChange={(patch) => updateReading(entry, patch)} onAdopt={() => void adoptReading(entry)} />
        )}
      </div>
    )
  }

  // Eine Auswertung mit dem Beleg daneben (#490), damit man vergleichen kann. Auf Wunsch: Daneben stehend ließe der Beleg
  // der Tabelle bei 1440 px zu wenig Platz, sie müsste seitlich rollen (M10 aus #341). Am schmalen Bildschirm steht er
  // darunter.
  const [beside, setBeside] = useState<ReadonlySet<string>>(new Set())
  const toggleBeside = (id: string) => setBeside((s) => { const next = new Set(s); if (next.has(id)) next.delete(id); else next.add(id); return next })
  // Die Bedienung des Belegs an einer Auswertung steht zugeklappt (am Handy wurde der Eingang sonst sehr lang); nach einem
  // Sprung zu diesem Beleg steht sie offen.
  const [placing, setPlacing] = useState<ReadonlySet<string>>(new Set())
  const togglePlacing = (id: string) => setPlacing((s) => { const next = new Set(s); if (next.has(id)) next.delete(id); else next.add(id); return next })
  // „Position öffnen“ aus einer Auswertung: über den Weg der Seite, der vorher in Objekt und Zeitraum der Position
  // wechselt (App.tsx `openCostItem`). Der Eingang zeigt Auswertungen aller Jahre, und eine zurückgeholte gehört oft
  // nicht zum gewählten; der bloße Seitenwechsel öffnete das Fenster dann über einer Liste ohne die Position.
  const openItemById = (id: string) => {
    const item = stock.costItems.find((c) => c.id === id)
    if (item && onOpenItem) onOpenItem(item)
    else onNavigate('kosten', { kind: 'costItem', id })
  }
  const renderAssessment = (v: AssessmentView) => {
    const shown = beside.has(v.id) && v.open
    const jumpedHere = highlighted === `a:${v.id}` || highlighted === `f:${v.file}`
    const placingOpen = placing.has(v.id) || highlighted === `f:${v.file}`
    // Der Beleg selbst, solange er an keiner Position hängt: löschen, Objekt und Jahr, zuordnen (Durchsicht M2)
    const own = v.open ? allCards.find((c) => c.upload.file === v.file && c.items.length === 0 && c.upload.kind !== 'meterPhoto') : undefined
    // Hängt der Beleg schon an einer Position (#1106), gibt es keine Karte zum Löschen; dann „Vorschläge verwerfen“
    const holders = v.open && !own ? allCards.find((c) => c.upload.file === v.file)?.items.map((i) => i.description) ?? [] : []
    return (
      <div className={`card no-print${jumpedHere ? ' bg-accent-soft border-accent' : ''}`} key={v.id} data-assessment={v.id} data-file={own ? v.file : undefined} tabIndex={-1}>
        <div className="row center" data-assessment-head>
          <strong>🧾 {v.vendor || v.originalName}</strong>
          {/* Zwei Belege desselben Rechnungsstellers wären sonst nur über „Beleg daneben zeigen“ zu unterscheiden */}
          {v.vendor && v.originalName && <span className="muted break-words min-w-0">{v.originalName}</span>}
          {v.open
            ? <span className={openBadgeClass(v)}>{v.lines.filter((l) => l.state === 'open').length} offen - bitte prüfen</span>
            : <span className="badge green">✓ übernommen</span>}
          {/* Das Jahr, in das gebucht wird (nach einer Änderung von Hand nicht mehr das des Belegs) */}
          {(v.targetPeriod ?? calendarPeriod(v.year)) !== key && <span className="badge gray">{calendar ? `Jahr ${v.targetLabel ?? v.year}` : v.targetLabel ?? `Jahr ${v.year}`}</span>}
        </div>
        {/* Beide Aufklapper in einer Zeile: Am Handy kostete jeder sonst eine eigene (Nachdurchsicht, Fotos vom Handy) */}
        {v.open && (
          <div className="flex flex-wrap items-center gap-2">
            <DisclosureButton open={shown} onToggle={() => toggleBeside(v.id)} closedLabel="Beleg daneben zeigen" openLabel="Beleg ausblenden"
              controls={`beleg-${v.id}`} className="btn small ghost" />
            {own && (
              <DisclosureButton open={placingOpen} onToggle={() => togglePlacing(v.id)} closedLabel="Beleg einordnen oder löschen" openLabel="Einordnen schließen"
                controls={`einordnen-${v.id}`} className="btn small ghost" />
            )}
            {!own && (
              <button type="button" className="btn small ghost" onClick={() => void discardOnly(v, holders)}>Vorschläge verwerfen{' '}<span className="sr-only">({v.originalName})</span></button>
            )}
          </div>
        )}
        {own && placingOpen && <ul id={`einordnen-${v.id}`} className="receipt-list">{renderInbox(own, v)}</ul>}
        <div className={shown ? 'flex flex-col xl:flex-row-reverse xl:items-start gap-4' : undefined}>
          {shown && (
            // Ein Bild abgeschottet (#517). Ein PDF nicht: In einem Rahmen mit `sandbox` zeigen die Betrachter von Chromium,
            // dem Programmfenster und Firefox nichts an (nachgemessen). Ein PDF führt kein Skript mit Zugriff auf die
            // Seite aus und schickt keine Formulare ab (nachgemessen, server/src/uploads.ts). Eine E-Rechnung als XML-Datei
            // (#189) zeigt die Rechnungsansicht der App (`receiptHref`), also eigener Code, der laufen muss.
            <iframe id={`beleg-${v.id}`} className="w-full xl:w-96 h-112 shrink-0 border border-line bg-card"
              src={receiptHref(v.file)} title={`Beleg ${v.originalName}`} sandbox={/\.(pdf|xml)$/i.test(v.file) ? undefined : ''} />
          )}
          <div className="min-w-0 flex-1">
            <AssessmentReview assessment={v} units={units} keyContext={keyCtx(v)} meterTypes={v.propertyId === propertyId && meterData === 'ok' ? costMeterTypes(meters) : []} deviceKinds={v.propertyId === propertyId ? costDeviceKinds(equipment) : []}
              onChange={(next) => { upsert(next); keepInQueue(next); void reloadAll() }}
              onOpenItem={openItemById} onYearDraft={onYearDraft} periodLabelAt={(day) => periodLabel(periodContaining(rulesFor(v.propertyId), day))}
              onOpenSettlement={(pid, periodKey) => void switchTo(pid, periodKey).then((ok) => { if (ok) onNavigate('abrechnung') })} />
          </div>
        </div>
      </div>
    )
  }

  const filed = (rows: IntakeDocRow[]) => {
    void stock.reload()
    toast(rows.length === 1 ? `„${rows[0]?.name ?? ''}“ liegt jetzt in den Unterlagen.` : `${rows.length} Dokumente liegen jetzt in den Unterlagen.`)
  }
  const backToInvoice = (row: IntakeDocRow) => {
    setDocRows((rows) => rows.filter((r) => r.file !== row.file))
    const upload = stock.uploads.find((u) => u.file === row.file)
    if (upload && mode !== 'ohne') void evaluate(upload)
  }
  const empty = docRows.length === 0 && running.length === 0 && entryCards.length === 0 && assessments.length === 0 && freeCards.length === 0 && takenOff.length === 0

  return (
    <>
      {(error || (stock.error && loadState.phase === 'ready')) && (isBankFileError(error)
        ? <NoticeBox level="error" action={error}><button type="button" className="btn small secondary" onClick={() => onNavigate('mietkonto:kontoauszug')}>Zum Kontoauszug</button></NoticeBox>
        : <NoticeBox level="error" action={error || stock.error} />)}
      {pending && <div className="warn">{pending}</div>}
      {archiveReady?.running && (
        <p className="no-print" role="status"><span className="spinner" />{runningText(archiveReady.running)}</p>
      )}
      {archive.error && <NoticeBox level="error" title="Paperless-ngx" action={archive.error} fix={toArchiveCard} className="no-print" />}
      {archiveResult && <ArchiveResult result={archiveResult} fix={toArchiveCard} />}
      <AmountCheckBox attach={attach} properties={properties} onOpenItem={onOpenItem} />

      <div className="card no-print">
        {totalRecognized > 0 && (
          <div className="row center">
            <div className="grow" />
            <div className="muted align-right">
              {/* #791: Die Zahl trägt ihr Wort, der Punkt ist nur Schmuck. */}
              {countOf(totalRecognized, 'Vorschlag', 'Vorschläge')} erkannt: <span className="ampel gruen" aria-hidden="true" /> {tally.gruen} grün · <span className="ampel gelb" aria-hidden="true" /> {tally.gelb} gelb · <span className="ampel rot" aria-hidden="true" /> {tally.rot} rot
            </div>
          </div>
        )}

        {headSlot && (
          <TabActions slot={headSlot}>
            <button type="button" className="btn" onClick={() => fileInputRef.current?.click()}>Dateien ablegen …</button>
            <button type="button" className="btn secondary" onClick={() => folderInputRef.current?.click()}>Ordner einlesen …</button>
            {archiveReady && (
              <button type="button" className="btn secondary" disabled={archive.running || archive.asking} onClick={() => { setArchiveResult(null); void archive.fetchNow() }}>Aus Paperless-ngx holen</button>
            )}
          </TabActions>
        )}
        <div
          className={`dropzone ${dragOver ? 'over' : ''}`}
          onClick={() => fileInputRef.current?.click()}
          onDragOver={(e) => { e.preventDefault(); setDragOver(true) }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(e) => { e.preventDefault(); setDragOver(false); void drop(e.dataTransfer.files) }}
        >
          <strong>Dateien hierher ziehen</strong> oder klicken, auch den ganzen Stapel gemischt: Rechnungen, Zählerfotos, Verträge, Protokolle, Fotos.
          <div className="muted">
            {mode === 'ohne'
              ? 'Mietfuchs speichert jeden Beleg; danach erfassen Sie ihn von Hand oder ordnen ihn einer Position zu.'
              : 'Mietfuchs speichert jeden Beleg, der Reihe nach, und wertet ihn danach aus, einen nach dem anderen (je Beleg 1–2 Min.). Steht an einem Beleg „gespeichert“, können Sie die Seite verlassen; ohne Auswertung steht er unter „Ohne Position“.'}
            {' '}Verträge, Protokolle und Fotos erkennt Mietfuchs am Namen; sie gehen an keine KI und kommen mit „Passt“ in die Unterlagen.
            {' '}{ai.notice ?? 'Alles bleibt lokal.'}
          </div>
          <input
            ref={fileInputRef}
            type="file"
            multiple
            aria-label="Dateien auswählen"
            className="sr-only"
            onChange={(e) => { if (e.target.files) void drop([...e.target.files]); e.target.value = '' }}
          />
        </div>
        {/* Ordner einlesen (Entwurf 8): Unterordner sind ein Hinweis für den Platz; eigene Ordner nur mit „Ordner übernehmen“ */}
        <div className="row center">
          {/* Oben rechts neben „Dateien ablegen …“ (#991, ein Ort je Aktion); ohne Seitenkopf (Seitentests) hier */}
          {!headSlot && <button type="button" className="btn secondary" onClick={() => folderInputRef.current?.click()}>Ordner einlesen …</button>}
          <input ref={folderInputRef} type="file" multiple className="sr-only" aria-label="Ordner einlesen" tabIndex={-1}
            {...{ webkitdirectory: '' }}
            onChange={(e) => { const files = [...(e.target.files ?? [])]; e.target.value = ''; if (files.length) void drop(files) }} />
          <label className="row center">
            <input type="checkbox" checked={adoptFolders} onChange={(e) => setAdoptFolders(e.target.checked)} />
            Ordner übernehmen (Unterordner als eigene Ordner in den Unterlagen anlegen)
          </label>
        </div>
        <div className="row center">
          {mode !== 'ohne' ? (
            // Auch per Hineinziehen: Belege, die auf diesem Knopf landen, werden nur gespeichert
            <label className="btn secondary" onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => { e.preventDefault(); const files = [...e.dataTransfer.files]; if (files.length) void storeOnly(files) }}>
              {uploading > 0 ? `Wird gespeichert … (${uploading})` : 'Nur ablegen, ohne Auswertung'}
              <input type="file" multiple className="sr-only" accept={RECEIPT_ACCEPT} aria-label="Belege nur ablegen, ohne Auswertung" disabled={uploading > 0}
                onChange={(e) => { const files = [...(e.target.files ?? [])]; e.target.value = ''; if (files.length) void storeOnly(files) }} />
            </label>
          ) : (
            <>
              {/* Ob nie eine KI eingerichtet war oder die eingerichtete gerade nicht antwortet, weiß der Server nicht (es
                  gibt immer eine Voreinstellung): Der Satz nennt deshalb beides und beschreibt den Weg ohne KI als normalen. */}
              <span className="muted">Ohne KI-Auswertung: Mietfuchs speichert die Belege; Rechnungen erfassen Sie danach mit „Von Hand erfassen“, Kosten ohne Beleg auf der Seite Kosten mit „+ Kostenposition anlegen“. Eine KI ist nicht eingerichtet oder antwortet gerade nicht.</span>
              <button type="button" className="btn small ghost" onClick={() => onNavigate('kosten')}>Zur Seite Kosten</button>
              <button type="button" className="btn small ghost" onClick={() => void checkAi()}>Erneut prüfen</button>
              {checking && <span className="muted" role="status">Mietfuchs fragt die KI …</span>}
              {uploading > 0 && <span className="muted">Wird gespeichert … ({uploading})</span>}
              {onOpenAiSettings && <button type="button" className="btn small ghost" onClick={onOpenAiSettings}>KI-Einstellungen öffnen</button>}
            </>
          )}
        </div>

        {/* Die Leiste steht auch, wenn nur zurückgehaltene Belege da sind, damit der Satz erklärt, warum
            nichts angeboten wird (Nachprüfung A1). */}
        {(greenReady > 0 || heldBack > 0) && (
          <div className="sticky-bar">
            {greenReady > 0 && <><strong>{greenReady}</strong> {plural(greenReady, 'grüner Vorschlag', 'grüne Vorschläge')} bereit.</>}
            {heldBack > 0 && <span className="muted"> {heldBack === 1 ? '1 Beleg mit ungespeichertem Jahr oder geänderter Zeile bleibt außen vor; buchen Sie ihn mit „Vorschau“ und „Buchen“.' : `${heldBack} Belege mit ungespeichertem Jahr oder geänderter Zeile bleiben außen vor; buchen Sie sie mit „Vorschau“ und „Buchen“.`}</span>}
            <div className="grow" />
            {/* Wie „Alle grünen übernehmen (n)“ der offenen Umsätze: klein und sekundär, mit Zahl; der Primärknopf der Seite steht oben rechts (#991) */}
            {greenReady > 0 && <button className="btn small secondary" disabled={adopting} onClick={() => void adoptAllGreen()}>{`Alle grünen übernehmen (${greenReady})`}</button>}
          </div>
        )}
      </div>

      <LoadGate state={loadState} retry={retryLoad} what="den Eingang und Ihre Belege">
      {/* Eine offene Auswertung steht hier ohnehin als Karte (alle Jahre des Objekts) */}
      <OtherQueueEntries queue={all} propertyId={propertyId} period={key}
        shown={(x) => x.status === 'fertig' && isInvoice(x) && assessments.some((v) => v.id === assessmentOf(x)?.id)} />
      {elsewhere.length > 0 && (
        <div className="row center no-print" role="group" aria-label="Belege ohne Position in anderen Objekten und Jahren">
          <span className="muted">Ohne Position an anderer Stelle:</span>
          {elsewhere.map((g) => (
            <button key={`${g.propertyId ?? ''}:${g.year ?? ''}:${g.period ?? ''}`} type="button" className="btn small ghost" onClick={() => jumpElsewhere(g)}>
              {g.count} {plural(g.count, 'Beleg', 'Belege')} bei {[g.propertyId ? `„${propertyName(g.propertyId)}“` : null, elsewhereWhen(g)].filter(Boolean).join(', ')} →
            </button>
          ))}
        </div>
      )}

      {docRows.length > 0 && (
        <Group id="dokumente" title={`Dokumente bestätigen (${docRows.length})`}>
          <IntakeDocuments rows={docRows} onRows={setDocRows} units={units} tenancies={intakeTenancies} propertyId={propertyId ?? null}
            adoptFolders={adoptFolders} onFiled={filed} onInvoice={backToInvoice} />
        </Group>
      )}

      {shownBatch && (
        <BatchNotice status={shownBatch} onCancel={() => { if (liveBatch) stopBatch(liveBatch) }} onClose={() => { setBatch(null); focusAfterBulk('select') }} />
      )}

      {running.length > 0 && <Group id="laeuft" title="Wird ausgewertet">{running.map(renderEntry)}</Group>}

      {(entryCards.length > 0 || assessments.length > 0) && (
        <Group id="pruefen" title="Zu prüfen">
          {entryCards.map(renderEntry)}
          {assessments.map(renderAssessment)}
        </Group>
      )}

      {(freeCards.length > 0 || takenOff.length > 0) && (
        <Group id="ohne" title={`Ohne Position (${freeCards.length})`}>
          {takenOff.map((x) => {
            const file = x.failure?.file ?? x.file
            return <TakenOff key={x.id} fileName={x.fileName} onShow={file && freeFiles.has(file) ? () => {
              setShowFile(file)
            } : undefined} />
          })}
          {freeCards.length > 0 && (
            <p className="muted">Gespeicherte Belege, die an keiner Kostenposition hängen. Erfassen Sie jeden von Hand, ordnen Sie ihn einer Position zu oder lassen Sie ihn per KI auswerten. Mehrere auf einmal: Wählen Sie sie aus, die Aktionen stehen dann in einer Leiste.</p>
          )}
          {freeCards.length > 0 && (
            <TableTools view={inboxView} noun={{ one: 'Beleg', many: 'Belege', of: 'Belegen', none: 'Kein Beleg' }} searchIn={INBOX_SEARCH_IN} sortAlways
              list={{ title: 'Belege ohne Position', context: [{ label: calendar ? 'Jahr' : 'Zeitraum', value: calendar ? String(year) : labelOfKey(rules, key) }], tag: String(year), wait: isFresh(loadState) ? null : 'Drucken und CSV gibt es, sobald der Eingang geladen ist.' }} />
          )}
          {visibleCards.length > 0 && (
            <SelectAllRow count={visibleCards.length} state={selectionState(chosen, freeFileList)} selected={chosen.size} note={bulkNote}
              onToggle={() => choose(toggleAll(chosen, freeFileList))} />
          )}
          {chosen.size > 0 && (
            <BulkBar count={chosen.size} aiBlocked={mode === 'ohne'} busy={bulkBusy} onEvaluate={evaluateSelected} onDocument={documentSelected}
              onDelete={() => void deleteSelected()} onClear={() => { choose(new Set()); focusAfterBulk('select') }} />
          )}
          {inboxShown.shown.length > 0 && <ul ref={inboxList} className="receipt-list">{groupedCards(inboxView, (c) => renderInbox(c), { rows: visibleCards, page: inboxShown.shown, item: true })}</ul>}
          {inboxShown.hidden > 0 && (
            <div className="row">
              <button type="button" className="btn secondary"
                onClick={() => { inboxFocus.expect(inboxShown.shown.length); setInboxCount({ scope: inboxScope, count: inboxShown.shown.length + INBOX_STEP }) }}>
                {/* Sortiert oder gruppiert, holt der Knopf die nächsten, nicht die älteren (Durchsicht Schritt 3 zu #1051) */}
                {inboxView.state.sort === null && inboxView.state.group === undefined ? 'Ältere anzeigen' : 'Weitere anzeigen'} ({inboxShown.hidden})
              </button>
            </div>
          )}
        </Group>
      )}

      {empty && stock.loadedOnce && (
        <div className="card"><div className="empty">Alles erledigt. Neue Belege legen Sie oben ab oder wählen sie oben rechts mit „Dateien ablegen …“; erfasste finden Sie auf der Seite „Unterlagen“, Ansicht „Nach Kostenart“.</div></div>
      )}
      </LoadGate>

      {hasAdopted && (
        <div className="card no-print">
          <div className="row center">
            <span>✓ Übernommen. Weiter geht's auf der Abrechnung oder bei den Kosten.</span>
            <div className="grow" />
            <button className="btn secondary" onClick={() => onNavigate('kosten')}>→ Kosten ansehen</button>
            <button className="btn secondary" onClick={() => onNavigate('abrechnung')}>→ Zur Abrechnung</button>
          </div>
        </div>
      )}
    </>
  )
}
