// „Fehlende Anschriften mit KI lesen“ (#1277): für angekreuzte Namen ohne Anschrift deren jüngste Rechnung, eine nach der
// anderen und nur auf Knopfdruck. Was gelesen ist, steht danach als Vorschlag im Feld; gespeichert wird hier nichts. Ohne
// erreichbare KI bleibt der Weg sichtbar und nennt die Einrichtung (Muster ReadingImportDrawer.tsx).
import { useCallback, useEffect, useRef, useState } from 'react'
import type { FoundAddress } from '../../../shared/contractorAddress.ts'
import { failureSentence, offersAiSettings, reasonOf } from '../aiFailure'
import { aiRequest, progressText, type AiProgress } from '../aiRequest'
import { asStored } from '../aiUpload'
import { api, errorText } from '../api'
import { aiMode } from '../belegeView'
import { buildUpload } from '../pdfIntake'
import type { AiFailureReason, AiStatus, Settings } from '../types'
import { storedFile } from '../useInvoiceAddresses'
import { NoticeBox } from './Notice'

export type AiTarget = { key: string; name: string; file: string; mimeType: string; date: string | null }
export type AiFound = FoundAddress & { issuer: string | null; image: boolean }
// Daran scheiterte jeder weitere Beleg genauso. Alles andere (kein Bildverständnis, Dienst für Bilder nicht bestätigt, Zeitlimit)
// kann am einzelnen Beleg liegen: Der Grund steht dann in der Zeile, und es geht weiter
const STOPS: readonly AiFailureReason[] = ['unreachable', 'address', 'key', 'quota']
type Answer = { address: string | null; issuer: string | null; image: boolean; reason: string | null }

export default function AddressAiReader({ targets, disabled, onBusy, onFound, onOpenAiSettings }: {
  targets: readonly AiTarget[]
  disabled: boolean
  onBusy: (busy: boolean) => void
  // Ein Vorschlag, oder der Grund, warum es keinen gibt
  onFound: (key: string, result: AiFound | string) => void
  onOpenAiSettings?: () => void
}) {
  const [settings, setSettings] = useState<Settings | null>(null)
  const [status, setStatus] = useState<AiStatus | null>(null)
  const [run, setRun] = useState<{ at: number; of: number; name: string; progress: AiProgress | null } | null>(null)
  const [failure, setFailure] = useState<{ text: string; more: string; settings: boolean } | null>(null)
  const abort = useRef<AbortController | null>(null)
  const external = !!settings?.aiExternal?.text || !!settings?.aiExternal?.images
  useEffect(() => {
    let live = true
    api<Settings>('/api/settings').then((s) => { if (live) setSettings(s) }).catch(() => {})
    return () => { live = false; abort.current?.abort() }
  }, [])
  const checkAi = useCallback(async () => {
    if (settings === null || external) return
    try { setStatus(await api<AiStatus>('/api/ai/status')) } catch { /* ohne Antwort: lesen wie sonst */ }
  }, [settings, external])
  useEffect(() => { void checkAi() }, [checkAi])
  const withoutAi = aiMode(status, external, run !== null) === 'ohne'

  async function read() {
    const mine = new AbortController()
    abort.current = mine
    onBusy(true)
    setFailure(null)
    let unread = 0
    let settingsHelp = false
    try {
      for (const [i, t] of targets.entries()) {
        setRun({ at: i + 1, of: targets.length, name: t.name, progress: null })
        let body: FormData
        try {
          body = asStored(await buildUpload(await storedFile(t.file, t.mimeType, mine.signal), undefined, settings?.ai?.pageImageEdge ?? undefined), t.file)
        } catch (e) {
          if (mine.signal.aborted) return
          // Eine unlesbare Rechnung hält die übrigen nicht auf
          onFound(t.key, errorText(e))
          continue
        }
        body.delete('eInvoiceXml')
        let answer: Answer
        try {
          answer = await aiRequest<Answer>('/api/contractors/read-address', body, { onProgress: (progress) => setRun((now) => now && { ...now, progress }), signal: mine.signal })
        } catch (e) {
          if (mine.signal.aborted) return
          const reason = reasonOf(e)
          const help = reason !== null && offersAiSettings(reason.reason)
          if (reason && STOPS.includes(reason.reason)) {
            setFailure({ text: `Bei „${t.name}“ abgebrochen: ${failureSentence(reason)}${help ? ' Das ändern Sie in den Einstellungen unter „KI-Belegauswertung“.' : ''}`, more: errorText(e), settings: help })
            return
          }
          unread++
          settingsHelp ||= help
          onFound(t.key, reason ? failureSentence(reason) : errorText(e))
          continue
        }
        if (mine.signal.aborted) return
        onFound(t.key, answer.address === null ? answer.reason ?? 'Die KI hat keine Anschrift gefunden.' : { address: answer.address, date: t.date, file: t.file, issuer: answer.issuer, image: answer.image })
      }
      if (unread > 0) setFailure({ text: `${unread === 1 ? 'Eine Rechnung konnte' : `${unread.toLocaleString('de-DE')} Rechnungen konnte`} die KI nicht lesen. Der Grund steht jeweils unter der Anschrift.`, more: '', settings: settingsHelp })
    } finally {
      if (abort.current === mine) { abort.current = null; setRun(null); onBusy(false) }
    }
  }

  return (
    <section aria-labelledby="address-ai-title" className="stack">
      <h3 id="address-ai-title" className="m-0">Anschriften mit KI lesen</h3>
      <p className="muted m-0">
        Für angekreuzte Namen ohne Anschrift liest die KI die jüngste Rechnung. Die Rechnung geht an die KI, die Sie in den Einstellungen
        gewählt haben; ein Dienst im Internet bekommt sie erst, wenn Sie die Übermittlung dort bestätigt haben.
      </p>
      {run ? (
        <p role="status" className="m-0">
          {`Rechnung ${run.at} von ${run.of}, ${run.name}: ${run.progress ? progressText(run.progress) : 'wird vorbereitet …'} `}
          <button type="button" className="btn small secondary" onClick={() => abort.current?.abort()}>Lesen abbrechen</button>
        </p>
      ) : (
        <div className="row center">
          <button type="button" className="btn small secondary" disabled={disabled || withoutAi || targets.length === 0} aria-describedby={withoutAi || targets.length === 0 ? 'address-ai-why' : undefined} onClick={() => void read()}>
            {targets.length > 0 ? `Fehlende Anschriften mit KI lesen (${targets.length.toLocaleString('de-DE')})` : 'Fehlende Anschriften mit KI lesen'}
          </button>
          {withoutAi
            ? <><span id="address-ai-why" className="muted">Eine KI ist nicht eingerichtet oder antwortet gerade nicht. Sie richten sie in den Einstellungen unter „KI-Belegauswertung“ ein.</span> {onOpenAiSettings && <button type="button" className="btn small ghost" onClick={onOpenAiSettings}>KI-Einstellungen öffnen</button>} <button type="button" className="btn small ghost" onClick={() => void checkAi()}>Erneut prüfen</button></>
            : targets.length === 0 && <span id="address-ai-why" className="muted">Kreuzen Sie zuerst einen Namen ohne Anschrift an, zu dem es eine Rechnung als PDF oder Bild gibt.</span>}
        </div>
      )}
      {failure && (
        <NoticeBox level="error" action={failure.text} more={failure.more ? <p className="muted">{failure.more}</p> : null}>
          {failure.settings && onOpenAiSettings && <button type="button" className="btn small ghost" onClick={onOpenAiSettings}>KI-Einstellungen öffnen</button>}
        </NoticeBox>
      )}
    </section>
  )
}
