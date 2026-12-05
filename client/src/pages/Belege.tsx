// Die Seite „Belege“ (#490): zwei Ansichten über dieselben Daten, „Eingang“ (Ablage und Arbeitsliste, BelegeEingang.tsx)
// und „Ordner“ (Register je Kostenart, Suche, Belegabdeckung, Mappen, BelegeOrdner.tsx). Sie ersetzt Schnellerfassung und
// Belegordner. Beide Ansichten bleiben eingehängt, die andere ist nur verborgen: Ein Wechsel verliert nichts, weder
// Zuordnung, Objekt und Jahr eines Belegs, „Betrag prüfen“, geänderte Zeilen einer Auswertung noch das Jahr der Buchung
// (Regel 2). Welche Ansicht offen ist, hält App.tsx (gemerkt je Sitzung, belegeView.ts).
// Seit #802 (Entwurf 2026-12-05, Abschnitt 4) zeigt die App beide Ansichten getrennt (`only`): die Seite Belege nur den
// Eingang, die Seite „Unterlagen“ den Ordner als Ansicht „Nach Kostenart“. Ein Sprung, der in die andere Ansicht gehört,
// geht dann über `onElsewhere` an App.tsx. Ohne `only` (Tests) bleibt alles wie vorher.
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { flushSync } from 'react-dom'
import type { JumpTarget } from '../focus'
import type { CostItem, Settings, Unit } from '../types'
import { BELEGE_VIEWS, type BelegeView, type NavTarget } from '../nav'
import { receiptCards, receiptName } from '../receipts'
import { periodKeyOfYear, placeOf } from '../belegeView'
import { useProperty } from '../property'
import { useOptionalPeriod, usePeriod, useSwitchTo } from '../period'
import { pageContextLine } from '../propertyView'
import { rulesOf } from '../../../shared/period.ts'
import { NoticeBox } from '../components/Notice'
import { useReceiptStock } from '../receiptStock'
import { renderThumbnail } from '../pdfPreview'
import type { TenantFolderPlan } from '../tenantFolder'
import PageHeader from '../components/PageHeader'
import { EvaluationQueueProvider, useEvaluationQueueStore } from '../evaluationQueue'
import BelegeEingang from './BelegeEingang'
import type { ReceiptStart } from '../receiptForm'
import BelegeOrdner, { type FolderMeta } from './BelegeOrdner'
import { showAmountCheck } from '../components/ReceiptParts'

type Props = {
  units: Unit[]
  settings: Settings | null
  // Mit Ziel: die Position auf der Seite öffnen, etwa zum Pflegen im Formular
  onNavigate: (tab: NavTarget, focus?: JumpTarget) => void
  // Eine Position im Formular der Seite Kosten öffnen, auch in einem anderen Objekt (App.tsx schaltet dann um)
  onOpenItem?: (item: CostItem) => void
  onOpenAiSettings?: () => void
  onOpenMeters?: () => void
  // Von Hand erfassen (#490 PR 3): ein Beleg ohne Position ins Kostenformular (App.tsx `openNewCostItem`)
  onNewCostItem?: (upload: ReceiptStart) => void
  // Die offene Ansicht; ohne Angabe (Tests) hält die Seite sie selbst und beginnt mit dem Eingang
  view?: BelegeView
  onViewChange?: (view: BelegeView) => void
  // Ein Beleg, zu dem die Seite springen soll (Fehler mit Ausweg, #487). Ein Beleg ohne Position steht im Eingang, einer
  // an Positionen und ein Zählerfoto im Ordner.
  focusFile?: string | null
  // Einen Beleg zeigen (App.tsx `openReceipt`): ein Sprung, der einen Wechsel von Objekt oder Jahr überlebt
  onOpenReceipt?: (file: string) => void
  onFocusDone?: () => void
  // Die Auswertung eines Belegs im Eingang zeigen, auch eine fertig gebuchte („Auswertung zeigen“ im Ordner): der Beleg,
  // und der Weg, auf dem der Sprung einen Wechsel des Objekts überlebt (App.tsx); ohne (Tests) hält die Seite ihn selbst.
  focusAssessment?: string | null
  onOpenAssessment?: (file: string) => void
  // Auf die Seite Kosten gezogene Dateien, die der Eingang ablegen soll (#765, Punkt 5, App.tsx `dropToInbox`)
  incoming?: { files: File[]; seq: number } | null
  onIncomingDone?: () => void
  // Für Tests: ohne pdf.js und ohne Download
  renderThumb?: typeof renderThumbnail
  makeTenantFolder?: (plan: TenantFolderPlan, meta: FolderMeta) => Promise<string[] | void>
  // Nur diese Ansicht, ohne Reiter (#802); der Ordner dann ohne Seitenkopf, er steht in den Unterlagen
  only?: BelegeView
  // Ein Beleg, der in die andere Ansicht gehört (nur mit `only`): App.tsx wechselt die Seite und springt weiter
  onElsewhere?: (view: BelegeView, file: string) => void
  // Die Belegmappe für Mieter aufklappen („Mappe für die Abrechnung“ in den Unterlagen, Entwurf 5.5); danach `onPackOpened`
  openPack?: boolean
  onPackOpened?: () => void
}

const LABELS: Record<BelegeView, string> = { eingang: 'Eingang', ordner: 'Ordner' }

// Eingang und Ordner teilen eine Warteschlange: In App.tsx liegt sie darüber; ohne sie (Tests einzelner Seiten) stellt die
// Seite eine eigene bereit, damit beide Ansichten dieselbe sehen.
export default function Belege(props: Props) {
  const shared = useEvaluationQueueStore()
  return shared ? <BelegePage {...props} /> : <EvaluationQueueProvider><BelegePage {...props} /></EvaluationQueueProvider>
}

function BelegePage({ units, settings, onNavigate, onOpenItem, onOpenAiSettings, onOpenMeters, onNewCostItem, view, onViewChange, focusFile, onOpenReceipt, onFocusDone, focusAssessment, onOpenAssessment, incoming, onIncomingDone, renderThumb, makeTenantFolder, only, onElsewhere, openPack, onPackOpened }: Props) {
  const stock = useReceiptStock()
  const [own, setOwn] = useState<BelegeView>(only ?? view ?? 'eingang')
  useEffect(() => { if (view && !only) setOwn(view) }, [view, only])
  const shown = own
  const choose = (v: BelegeView) => { setOwn(v); onViewChange?.(v) }
  const [count, setCount] = useState(0)

  // Wohin ein Sprung zu einem Beleg geht: ein Beleg ohne Position in den Eingang, sonst in den Ordner. Gehört ein Beleg ohne
  // Position einem anderen Objekt oder Jahr, wird erst dorthin gewechselt, mit der Rückfrage bei offener Eingabe (Durchsicht
  // M1); in App.tsx stellt das die Seite neu auf, und der Sprung (`focusFile`) geht danach weiter. Geht es nicht, sagt es die
  // Seite, statt still nichts zu tun. Ein Sprung aus der eigenen Suche („Im Eingang zeigen“) geht über `onOpenReceipt`,
  // damit er den Wechsel überlebt; ohne (Tests) hält die Seite ihn selbst.
  const { property, properties } = useProperty()
  const { year } = usePeriod()
  const period = useOptionalPeriod()
  const switchTo = useSwitchTo()
  const [ownFile, setOwnFile] = useState<string | null>(null)
  const target = focusFile ?? ownFile
  const [focus, setFocus] = useState<{ view: BelegeView; file: string } | null>(null)
  const [notice, setNotice] = useState('')
  const cards = useMemo(() => receiptCards(stock.uploads, stock.costItems), [stock.uploads, stock.costItems])
  const routed = useRef<string | null>(null)
  const switched = useRef<string | null>(null)
  const [, setAgain] = useState(0)
  useEffect(() => {
    if (!target) { routed.current = null; switched.current = null; return }
    if (!stock.loadedOnce || routed.current === target) return
    routed.current = target
    const card = cards.find((c) => c.upload.file === target)
    if (!card) {
      setNotice('Diesen Beleg gibt es nicht mehr. Wurde er gelöscht, holt ihn der Verlauf aus dem Papierkorb zurück.')
      focusDone()
      return
    }
    const free = card.items.length === 0 && card.upload.kind !== 'meterPhoto'
    if (free && switched.current !== target) {
      const there = placeOf(card.upload, { propertyId: properties.length > 1 ? property?.id ?? null : null, year })
      if (there) {
        switched.current = target
        const dest = properties.find((p) => p.id === (there.propertyId ?? property?.id))
        if (!dest) {
          setNotice(`„${receiptName(card.upload)}“ gehört zu einem Objekt, das es nicht mehr gibt. Ordnen Sie ihn auf der Seite „Unterlagen“, Ansicht „Nach Kostenart“, über die Suche einem Objekt zu.`)
          focusDone()
          return
        }
        // Immer mit Zeitraum, auch wenn nur das Objekt wechselt: Bei einem anderen Rhythmus (Mai bis April) gälte sonst der
        // Zeitraum um den bisherigen Anker, und das Jahr des Belegs wäre ein anderes (Nachdurchsicht S-B).
        void switchTo(there.propertyId ?? undefined, periodKeyOfYear(rulesOf(dest), there.year ?? year)).then((ok) => {
          // Nach dem Wechsel noch einmal leiten (in App.tsx ist die Seite dann neu aufgestellt)
          if (ok) { routed.current = null; setAgain((n) => n + 1); return }
          setNotice(`„${receiptName(card.upload)}“ gehört zu einem anderen Objekt oder Jahr; gewechselt wurde nicht.`)
          focusDone()
        })
        return
      }
    }
    setNotice('')
    const to: BelegeView = free ? 'eingang' : 'ordner'
    if (only && to !== only) {
      // In die andere Seite (#802); der Sprung bleibt in App.tsx stehen und geht dort weiter
      if (onElsewhere) onElsewhere(to, target)
      else focusDone()
      return
    }
    choose(to)
    setFocus({ view: to, file: target })
  })
  function focusDone() {
    setFocus(null)
    setOwnFile(null)
    onFocusDone?.()
  }
  const showInInbox = (file: string) => {
    if (onOpenReceipt) onOpenReceipt(file)
    else { routed.current = null; switched.current = null; setOwnFile(file) }
  }

  // „Auswertung zeigen“ am Beleg im Ordner: Der Eingang lädt nur offene Auswertungen, eine fertig gebuchte stünde nach
  // dem Seitenwechsel nirgends mehr, und ihre verknüpften Zeilen ließen sich nicht lösen. Auf Wunsch holt der Eingang
  // sie zurück (`recall`). Gehört sie einem anderen Objekt, wird erst dorthin gewechselt, wie bei „Weiter prüfen“.
  const [ownAssessment, setOwnAssessment] = useState<string | null>(null)
  const assessmentTarget = focusAssessment ?? ownAssessment
  const [recall, setRecall] = useState<string | null>(null)
  const recallRouted = useRef<string | null>(null)
  useEffect(() => {
    if (!assessmentTarget) { recallRouted.current = null; return }
    if (!stock.loadedOnce || recallRouted.current === assessmentTarget) return
    recallRouted.current = assessmentTarget
    const card = cards.find((c) => c.upload.file === assessmentTarget)
    const found = card?.upload.assessment
    if (!card || !found) {
      setNotice('Zu diesem Beleg gibt es keine Auswertung (mehr).')
      recallDone()
      return
    }
    if (found.propertyId && properties.length > 1 && found.propertyId !== property?.id) {
      void switchTo(found.propertyId, undefined).then((ok) => {
        if (ok) { recallRouted.current = null; setAgain((n) => n + 1); return }
        setNotice(`Die Auswertung zu „${receiptName(card.upload)}“ gehört zu einem anderen Objekt; gewechselt wurde nicht.`)
        recallDone()
      })
      return
    }
    setNotice('')
    if (only === 'ordner') { recallDone(); return }
    choose('eingang')
    setRecall(found.id)
  })
  function recallDone() {
    setRecall(null)
    setOwnAssessment(null)
    onFocusDone?.()
  }
  const showAssessment = (file: string) => {
    if (onOpenAssessment) onOpenAssessment(file)
    else { recallRouted.current = null; setOwnAssessment(file) }
  }

  // „Betrag prüfen“ steht in der Ansicht, in der zugeordnet wurde. Wer danach die Ansicht wechselt, sähe ihn nicht mehr,
  // und trotzdem fragte jeder Seitenwechsel nach ungespeicherten Änderungen: Die Seite nennt ihn dann und führt hin.
  const [checks, setChecks] = useState<Record<BelegeView, CostItem | null>>({ eingang: null, ordner: null })
  const checkInInbox = useCallback((item: CostItem | null) => setChecks((c) => (c.eingang === item ? c : { ...c, eingang: item })), [])
  const checkInFolder = useCallback((item: CostItem | null) => setChecks((c) => (c.ordner === item ? c : { ...c, ordner: item })), [])
  const hiddenView: BelegeView = shown === 'eingang' ? 'ordner' : 'eingang'
  const hiddenCheck = only ? null : checks[hiddenView]
  const toAmountCheck = () => {
    flushSync(() => choose(hiddenView))
    showAmountCheck(document.querySelector<HTMLElement>(`[data-view="${hiddenView}"] [data-amount-check]`))
  }

  // Reiter nach dem Muster der WAI-ARIA: Pfeiltasten wechseln, Tab geht in die Ansicht
  const tabs = useRef<Record<BelegeView, HTMLButtonElement | null>>({ eingang: null, ordner: null })
  const onKey = (e: KeyboardEvent) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight' && e.key !== 'Home' && e.key !== 'End') return
    e.preventDefault()
    const at = BELEGE_VIEWS.indexOf(shown)
    const next = e.key === 'Home' ? BELEGE_VIEWS[0] : e.key === 'End' ? BELEGE_VIEWS[BELEGE_VIEWS.length - 1]
      : BELEGE_VIEWS[(at + (e.key === 'ArrowRight' ? 1 : BELEGE_VIEWS.length - 1)) % BELEGE_VIEWS.length]
    if (!next) return
    setNotice('')
    choose(next)
    tabs.current[next]?.focus()
  }

  return (
    <>
      {only !== 'ordner' && (
        <PageHeader
          title="Belege"
          subtitle={only === 'eingang'
            ? 'Neue Belege legen Sie im Eingang ab, Rechnungen und Zählerfotos gemischt. Erfasste stehen in den Unterlagen, Ansicht „Nach Kostenart“, je Objekt und Jahr mit einem Register je Kostenart.'
            : 'Neue Belege legen Sie im Eingang ab, Rechnungen und Zählerfotos gemischt. Erfasste stehen im Ordner, je Objekt und Jahr mit einem Register je Kostenart.'}
        />
      )}
      {only === 'ordner' && (
        // In den Unterlagen (Seite ohne Objekt und Zeitraum im Kopf) nennt der Ordner beides selbst: Er zeigt sie wie bisher.
        <p className="page-context" data-testid="belege-context">{`${pageContextLine('period', property, period) ?? ''} · aus der Seitenleiste`}</p>
      )}
      {notice && <NoticeBox level="error" action={notice} />}
      {hiddenCheck && (
        <NoticeBox level="warning" className="no-print" action={`In der Ansicht „${LABELS[hiddenView]}“ ist noch „Betrag prüfen“ offen, zur Position „${hiddenCheck.description}“.`}>
          <button type="button" className="btn small secondary" onClick={toAmountCheck}>Zu „Betrag prüfen“</button>
        </NoticeBox>
      )}
      {!only && <div role="tablist" aria-label="Ansicht der Belege" className="flex gap-1 border-b border-line mb-4 no-print" onKeyDown={onKey}>
        {BELEGE_VIEWS.map((v) => (
          <button key={v} ref={(el) => { tabs.current[v] = el }} type="button" role="tab" id={`belege-tab-${v}`} aria-controls={`belege-${v}`}
            aria-selected={shown === v} tabIndex={shown === v ? 0 : -1} onClick={() => { setNotice(''); choose(v) }}
            className="min-h-9 px-4 py-2 -mb-px cursor-pointer border-0 border-b-2 border-solid border-transparent bg-transparent text-m text-muted font-medium hover:text-text aria-selected:border-accent aria-selected:text-text aria-selected:font-strong">
            {LABELS[v]}
            {v === 'eingang' && count > 0 && <> <span className="badge gray">{count}<span className="sr-only"> offen</span></span></>}
          </button>
        ))}
      </div>}
      {only !== 'ordner' && <div role={only ? undefined : 'tabpanel'} id="belege-eingang" aria-labelledby={only ? undefined : "belege-tab-eingang"} data-view="eingang" hidden={shown !== 'eingang'} tabIndex={only ? undefined : 0}>
        <BelegeEingang stock={stock} units={units} settings={settings} onNavigate={onNavigate} onOpenItem={onOpenItem}
          onOpenAiSettings={onOpenAiSettings} onOpenMeters={onOpenMeters} onNewCostItem={onNewCostItem} onCount={setCount} renderThumb={renderThumb}
          focusFile={focus?.view === 'eingang' ? focus.file : null} onFocusDone={focusDone}
          recallAssessment={recall} onRecallDone={recallDone} onAmountCheck={checkInInbox} incoming={incoming} onIncomingDone={onIncomingDone} />
      </div>}
      {only !== 'eingang' && <div role={only ? undefined : 'tabpanel'} id="belege-ordner" aria-labelledby={only ? undefined : "belege-tab-ordner"} data-view="ordner" hidden={shown !== 'ordner'} tabIndex={only ? undefined : 0}>
        <BelegeOrdner stock={stock} renderThumb={renderThumb} onOpenItem={onOpenItem} makeTenantFolder={makeTenantFolder} openPack={openPack} onPackOpened={onPackOpened}
          focusFile={focus?.view === 'ordner' ? focus.file : null} onFocusDone={focusDone}
          onShowInInbox={showInInbox} onShowAssessment={showAssessment} onAmountCheck={checkInFolder} />
      </div>}
    </>
  )
}
