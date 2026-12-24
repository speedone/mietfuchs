// Der Stand der Verbindung zu Paperless-ngx (#1246) und das Holen, für die Karte in den Einstellungen und den Eingang. Der
// Lauf gehört dem Server und läuft weiter, wenn man die Seite verlässt; hier wird nur nachgefragt, solange er läuft.
import { useCallback, useEffect, useRef, useState } from 'react'
import type { DocumentArchiveResult, DocumentArchiveView } from '../../shared/types.ts'
import { api, errorText } from './api'
import { useConfirm } from './components/feedback'
import { ASK_FROM, fetchQuestion } from './documentArchiveView'
import { useLoad } from './useLoad'

const POLL_MS = 1000

export function useDocumentArchive(onDone?: (result: DocumentArchiveResult) => void) {
  const confirm = useConfirm()
  const [view, setView] = useState<DocumentArchiveView | null>(null)
  const [asking, setAsking] = useState(false)
  const [error, setError] = useState('')
  const busy = useRef(false)
  const done = useRef(onDone)
  done.current = onDone
  const { state, retry } = useLoad(useCallback(async (signal: AbortSignal) => {
    const next = await api<DocumentArchiveView>('/api/document-archive', { signal })
    if (!signal.aborted) setView(next)
  }, []))

  const running = view?.connected === true && view.running !== null
  useEffect(() => {
    if (!running) return
    let stopped = false
    const timer = setInterval(() => {
      api<DocumentArchiveView>('/api/document-archive').then((next) => {
        if (stopped) return
        setView(next)
        if (next.connected && !next.running && next.last) {
          stopped = true
          done.current?.(next.last)
        }
      }, () => { /* Mietfuchs antwortet gerade nicht: beim nächsten Mal */ })
    }, POLL_MS)
    return () => { stopped = true; clearInterval(timer) }
  }, [running])

  async function fetchNow(again = false): Promise<void> {
    if (busy.current) return
    busy.current = true
    setAsking(true)
    setError('')
    try {
      const { count } = await api<{ count: number }>(`/api/document-archive/waiting${again ? '?again=1' : ''}`)
      if (count >= ASK_FROM && !(await confirm(fetchQuestion(count)))) return
      setView(await api<DocumentArchiveView>('/api/document-archive/fetch', { method: 'POST', body: JSON.stringify({ again }) }))
    } catch (e) {
      setError(errorText(e))
    } finally {
      busy.current = false
      setAsking(false)
    }
  }
  const cancel = async (): Promise<void> => {
    try {
      setView(await api<DocumentArchiveView>('/api/document-archive/fetch', { method: 'DELETE' }))
    } catch (e) {
      setError(errorText(e))
    }
  }
  return { view, setView, state, retry, running, asking, error, fetchNow, cancel }
}
