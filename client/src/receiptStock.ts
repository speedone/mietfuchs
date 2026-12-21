// Der Bestand der Seite „Belege“ (#490): alle Belege und die Positionen aller Objekte, einmal geladen für Eingang und
// Ordner. Beide Ansichten zeigen dieselben Daten; was die eine zuordnet, steht in der anderen gleich richtig.
import { useCallback, useMemo, useState } from 'react'
import type { CostItem, Property, UploadEntry } from './types'
import { api, loadErrorText } from './api'
import { useLoad, type LoadState } from './useLoad'
import { useProperty, withProperty } from './property'
import { filedUnderSettlement, type PlantPeriods } from './costPeriods'
import { receiptCards, type ReceiptCard } from './receipts'
import { rulesOf } from '../../shared/period.ts'

export type ReceiptStock = {
  uploads: UploadEntry[]
  // Die Positionen, wie der Server sie liefert (geschrieben wird nur mit der Kennung)
  loadedItems: CostItem[]
  // Dieselben mit dem Schlüssel ihrer Abrechnung (E32): Register, Belegabdeckung und Zuordnen ordnen danach
  costItems: CostItem[]
  plantsBy: Map<string, PlantPeriods[]>
  // Ob die Liste einmal geladen ist (für den Sprung zu einem Beleg, #487)
  loadedOnce: boolean
  error: string
  reload: () => Promise<void>
  // Der Zustand des ersten Ladens (#758, useLoad) und der Weg, es noch einmal zu versuchen
  state: LoadState
  retry: () => void
}

export function useReceiptStock(): ReceiptStock {
  const { properties } = useProperty()
  const [uploads, setUploads] = useState<UploadEntry[]>([])
  const [loadedItems, setLoadedItems] = useState<CostItem[]>([])
  const [loadedOnce, setLoadedOnce] = useState(false)
  const [plantsBy, setPlantsBy] = useState<Map<string, PlantPeriods[]>>(new Map())
  const [error, setError] = useState('')

  // `fetchStock` wirft bei einem Fehler (useLoad, #758); `reload` nach einer Änderung zeigt ihn als Satz.
  const fetchStock = useCallback((signal: AbortSignal) => {
    // Die Belege gelten für die ganze Installation (#92). Welche Belege an einer Kostenposition
    // hängen, wird deshalb über alle Objekte gefragt, je Objekt einzeln: Die Routen grenzen immer
    // auf ein Objekt ein, eine zweite Regel „alle“ gibt es dort bewusst nicht.
    // Dazu die Heizanlagen: Eine Heizposition mit eigener Heizperiode gehört in das Jahr, in dem
    // diese endet (E32). Fehlen sie, bleibt jede Position bei ihrem Schlüssel.
    const allItems = () =>
      api<Property[]>('/api/properties', { signal })
        .then((list) => Promise.all(list.map((p) => Promise.all([
          api<CostItem[]>(withProperty('/api/costItems', p.id), { signal }),
          api<PlantPeriods[]>(withProperty('/api/heating-plants', p.id), { signal }).catch((e: unknown) => { if (signal.aborted) throw e; return [] }),
        ]).then(([items, plants]) => ({ id: p.id, items, plants })))))
    return Promise.all([api<UploadEntry[]>('/api/uploads', { signal }), allItems()])
      .then(([u, c]) => {
        if (signal.aborted) return
        setUploads(u.sort((a, b) => b.uploadedAt.localeCompare(a.uploadedAt)))
        setLoadedItems(c.flatMap((x) => x.items))
        setPlantsBy(new Map(c.map((x) => [x.id, x.plants])))
        setError('')
        setLoadedOnce(true)
      })
  }, [])
  const { state, retry, reload: refetch } = useLoad(fetchStock)
  const reload = useCallback(() => refetch().catch((e: unknown) => setError(loadErrorText(e))), [refetch])

  const costItems = useMemo(
    () => filedUnderSettlement(loadedItems, (id) => rulesOf(properties.find((p) => p.id === id)), (id) => plantsBy.get(id) ?? []),
    [loadedItems, properties, plantsBy],
  )
  return { uploads, loadedItems, costItems, plantsBy, loadedOnce, error, reload, state, retry }
}

// Nur die Belege ohne Position (#1079), für die Zahl am Eingang (Seitenleiste, Seite Kosten, Übersicht aller Objekte).
// Mehr braucht `inboxOpen` nicht: Es zählt nur Karten ohne Position. Welche das sind, entscheidet der Server nach der
// Regel von `receiptCards` (server/src/uploadScope.ts); die Karten tragen deshalb keine Positionen. Vorher lud jede
// Seite dafür alle Belege und die Positionen aller Objekte, bei 50 Objekten rund 17 MB je Seitenwechsel.
export type InboxStock = { cards: ReceiptCard[]; state: LoadState; retry: () => void; reload: () => Promise<void> }

// `propertyId`: nur die Belege, die im Eingang dieses Objekts stehen können (ihm oder keinem zugedacht); ohne alle.
export function useInboxStock(propertyId?: string): InboxStock {
  const [uploads, setUploads] = useState<UploadEntry[]>([])
  const fetchStock = useCallback(async (signal: AbortSignal) => {
    const list = await api<UploadEntry[]>(withProperty('/api/uploads?unlinked=1', propertyId), { signal })
    if (signal.aborted) return
    setUploads(list)
  }, [propertyId])
  const { state, retry, reload: refetch } = useLoad(fetchStock)
  const reload = useCallback(() => refetch().catch(() => { /* dann ohne Zahl, wie beim ersten Laden */ }), [refetch])
  const cards = useMemo(() => receiptCards(uploads, []), [uploads])
  return { cards, state, retry, reload }
}
