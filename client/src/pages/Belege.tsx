// Die Belege in einer der beiden Ansichten (#490, #802): der Eingang (Ablage und Arbeitsliste, BelegeEingang.tsx; die
// Seite „Eingang“, Eingang.tsx) oder der Ordner (Register je Kostenart, Suche, Belegabdeckung, Mappen, BelegeOrdner.tsx;
// die Ansicht „Nach Kostenart“ der Unterlagen). Bis #802 war das eine Seite „Belege“ mit zwei Reitern; seither zeigt sie
// genau eine Ansicht (`view`). Gemeinsam bleibt, wohin ein Sprung zu einem Beleg geht: Gehört er in die andere Ansicht,
// geht er über `onElsewhere` an App.tsx.
import { useEffect, useMemo, useRef, useState } from 'react'
import type { JumpTarget } from '../focus'
import type { CostItem, Settings, Unit } from '../types'
import type { BelegeView, NavTarget } from '../nav'
import { receiptCards, receiptName } from '../receipts'
import { periodKeyOfYear, placeOf } from '../belegeView'
import { useProperty } from '../property'
import { useOptionalPeriod, usePeriod, useSwitchTo } from '../period'
import { pageContextLine } from '../propertyView'
import { rulesOf } from '../../../shared/period.ts'
import { inboxPeriodKey } from '../inboxPeriod'
import { NoticeBox } from '../components/Notice'
import { useReceiptStock } from '../receiptStock'
import { renderThumbnail } from '../pdfPreview'
import type { TenantFolderPlan } from '../tenantFolder'
import { EvaluationQueueProvider, useEvaluationQueueStore } from '../evaluationQueue'
import BelegeEingang from './BelegeEingang'
import type { ReceiptStart } from '../receiptForm'
import BelegeOrdner, { type FolderMeta } from './BelegeOrdner'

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
  // Die gezeigte Ansicht
  view: BelegeView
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
  // Ein Beleg, der in die andere Ansicht gehört: App.tsx wechselt die Seite und springt weiter
  onElsewhere?: (view: BelegeView, file: string) => void
  // Die Belegmappe für Mieter aufklappen („Mappe für die Abrechnung“ in den Unterlagen, Entwurf 5.5); danach `onPackOpened`
  openPack?: boolean
  onPackOpened?: () => void
}

// Eingang und Ordner teilen eine Warteschlange: In App.tsx liegt sie darüber; ohne sie (Tests einzelner Seiten) stellt die
// Seite eine eigene bereit, damit beide Ansichten dieselbe sehen.
export default function Belege(props: Props) {
  const shared = useEvaluationQueueStore()
  return shared ? <BelegePage {...props} /> : <EvaluationQueueProvider><BelegePage {...props} /></EvaluationQueueProvider>
}

function BelegePage({ units, settings, onNavigate, onOpenItem, onOpenAiSettings, onOpenMeters, onNewCostItem, view, focusFile, onOpenReceipt, onFocusDone, focusAssessment, onOpenAssessment, incoming, onIncomingDone, renderThumb, makeTenantFolder, onElsewhere, openPack, onPackOpened }: Props) {
  const stock = useReceiptStock()

  // Wohin ein Sprung zu einem Beleg geht: ein Beleg ohne Position in den Eingang, sonst in den Ordner. Gehört ein Beleg ohne
  // Position einem anderen Objekt oder Jahr, wird erst dorthin gewechselt, mit der Rückfrage bei offener Eingabe (Durchsicht
  // M1); in App.tsx stellt das die Seite neu auf, und der Sprung (`focusFile`) geht danach weiter. Geht es nicht, sagt es die
  // Seite, statt still nichts zu tun. Ein Sprung aus der eigenen Suche („Im Eingang zeigen“) geht über `onOpenReceipt`,
  // damit er den Wechsel überlebt; ohne (Tests) hält die Seite ihn selbst.
  const { property, properties } = useProperty()
  const { year, key: periodKeyNow, rules: periodRulesNow } = usePeriod()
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
      // Bei abweichendem Rhythmus zählt der Zeitraum des Belegs (#1029)
      const there = placeOf(card.upload, { propertyId: properties.length > 1 ? property?.id ?? null : null, year, period: { key: periodKeyNow, rules: periodRulesNow } })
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
        void switchTo(there.propertyId ?? undefined, inboxPeriodKey(rulesOf(dest), card.upload) ?? periodKeyOfYear(rulesOf(dest), there.year ?? year)).then((ok) => {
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
    if (to !== view) {
      // In die andere Seite (#802); der Sprung bleibt in App.tsx stehen und geht dort weiter
      if (onElsewhere) onElsewhere(to, target)
      else focusDone()
      return
    }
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
    if (view === 'ordner') { recallDone(); return }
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

  return (
    <>
      {view === 'ordner' && (
        // In den Unterlagen (Seite ohne Objekt und Zeitraum im Kopf) nennt der Ordner beides selbst: Er zeigt sie wie bisher.
        <p className="page-context" data-testid="belege-context">{`${pageContextLine('period', property, period) ?? ''} · aus der Seitenleiste`}</p>
      )}
      {notice && <NoticeBox level="error" action={notice} />}
      {view === 'eingang' && <div id="belege-eingang" data-view="eingang">
        <BelegeEingang stock={stock} units={units} settings={settings} onNavigate={onNavigate} onOpenItem={onOpenItem}
          onOpenAiSettings={onOpenAiSettings} onOpenMeters={onOpenMeters} onNewCostItem={onNewCostItem} renderThumb={renderThumb}
          focusFile={focus?.view === 'eingang' ? focus.file : null} onFocusDone={focusDone}
          recallAssessment={recall} onRecallDone={recallDone} incoming={incoming} onIncomingDone={onIncomingDone} />
      </div>}
      {view === 'ordner' && <div id="belege-ordner" data-view="ordner">
        <BelegeOrdner stock={stock} renderThumb={renderThumb} onOpenItem={onOpenItem} makeTenantFolder={makeTenantFolder} openPack={openPack} onPackOpened={onPackOpened}
          focusFile={focus?.view === 'ordner' ? focus.file : null} onFocusDone={focusDone}
          onShowInInbox={showInInbox} onShowAssessment={showAssessment} />
      </div>}
    </>
  )
}
