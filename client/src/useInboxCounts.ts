// Was im Eingang für ein Objekt und einen Zeitraum ansteht (#765, Punkt 5; #991, Schritt 5): dieselbe Zahl wie am Eingang
// selbst (`inboxOpen`), aus der Warteschlange der App, den offenen Auswertungen des Servers und dem Bestand der Belege.
// Die Seite Kosten nennt sie im Verweis auf den Eingang, die Seitenleiste am Eintrag „Eingang“. Neu gefragt, sobald ein
// Eintrag der Warteschlange fertig ist und wenn der Aufrufer `stamp` ändert (die Seitenleiste bei jedem Seitenwechsel:
// Belege ändern sich auf den Seiten). Eine Zahl gibt es nur, wenn alles zur Auswahl passt (`fresh`); sonst nennt der
// Aufrufer keine.
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import type { AssessmentView } from './types'
import { loadOpenAssessments } from './assessment'
import { useEvaluationQueue } from './evaluationQueue'
import { inboxOpen, type InboxCounts } from './inboxReferral'
import { useProperty } from './property'
import { useInboxStock } from './receiptStock'
import { inboxFilter, type FolderFilter } from './receipts'
import { parsePeriodKey, rulesOf } from '../../shared/period.ts'
import { isFresh, useLoad } from './useLoad'

export function useInboxCounts(propertyId: string | undefined, year: number, periodKey: string | undefined, stamp: unknown = null): { counts: InboxCounts; fresh: boolean } {
  const { queue } = useEvaluationQueue()
  const [openAssessments, setOpenAssessments] = useState<AssessmentView[]>([])
  const settledKey = queue.filter((x) => x.status !== 'wartend' && x.status !== 'läuft').map((x) => `${x.id}:${x.status}`).join('|')
  // Die offenen Auswertungen des Objekts über das Lademuster (#758): mit Signal, die letzte Antwort zählt
  const fetchOpenAssessments = useCallback(async (signal: AbortSignal) => {
    const open = await loadOpenAssessments(propertyId, signal)
    if (signal.aborted) return
    setOpenAssessments(open)
  }, [propertyId])
  const { state: openState, reload: reloadOpen } = useLoad(fetchOpenAssessments)
  // Belege ohne Position zählen mit, wie am Eingang: nur sie, vom Server ausgewählt, bei mehreren Objekten nur die, die
  // im Eingang dieses Objekts stehen können (#1079, receiptStock.ts; dieselbe Regel wie `inboxFilter`)
  const { properties } = useProperty()
  const stock = useInboxStock(properties.length > 1 ? propertyId : undefined)
  const stockReload = stock.reload
  const refreshKey = `${settledKey}#${String(stamp)}`
  const [seenKey, setSeenKey] = useState(refreshKey)
  useEffect(() => {
    if (refreshKey === seenKey) return
    setSeenKey(refreshKey)
    reloadOpen().catch(() => { /* dann ohne Zahl */ })
    void stockReload()
  }, [refreshKey, seenKey, reloadOpen, stockReload])
  const cards = stock.cards
  // Bei abweichendem Rhythmus nach dem Zeitraum, wie am Eingang (#1029, `inboxFilter`)
  const filter: FolderFilter = useMemo(() => {
    const key = parsePeriodKey(periodKey)
    const rules = rulesOf(properties.find((p) => p.id === propertyId) ?? null)
    return key === null ? { propertyId: properties.length > 1 && propertyId ? propertyId : 'all', year }
      : inboxFilter({ many: properties.length > 1, propertyId, year, key, rules })
  }, [properties, propertyId, year, periodKey])
  const fresh = isFresh(openState) && isFresh(stock.state) && openState.phase === 'ready' && openState.error === null
  const counts = inboxOpen({ queue, open: openAssessments, cards, filter, propertyId, period: periodKey })
  return useMemo(() => ({ counts, fresh }), [counts.busy, counts.total, fresh])
}

// Eine Quelle für die ganze App (Durchsicht Schritt 5, S1 und S2): Die Schale (App.tsx) rechnet die Zahl einmal und reicht
// sie weiter; die Seite Kosten liest sie hier, statt den Bestand der Belege ein zweites Mal zu laden. Die Seite Eingang
// rechnet dieselbe Zahl aus dem, was sie zeigt, und meldet sie (`report`), solange sie offen ist: Was dort gebucht,
// zugeordnet oder gelöscht wird, ändert nicht immer die Warteschlange, und die Zahl daneben blieb sonst stehen.
export type SharedInboxCounts = { counts: InboxCounts; fresh: boolean; report: (total: number | null) => void }
export const InboxCountsContext = createContext<SharedInboxCounts | null>(null)

export function useSharedInboxCounts(propertyId: string | undefined, year: number, periodKey: string | undefined, stamp: unknown): SharedInboxCounts {
  const own = useInboxCounts(propertyId, year, periodKey, stamp)
  const [reported, report] = useState<number | null>(null)
  return useMemo(() => (reported === null ? { ...own, report } : { counts: { ...own.counts, total: reported }, fresh: true, report }), [own, reported])
}

export const useInboxCountsContext = (): SharedInboxCounts | null => useContext(InboxCountsContext)
