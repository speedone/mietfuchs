// Druck freier Briefe (#1226, #1227): einer oder mehrere, jeder ab einer neuen Seite, mit Briefkopf, Logo und Briefpapier
// seines Objekts wie die übrigen Schreiben (`RentLetterSheet`). Im Programmfenster je Brief eine Datei. Das Fenster lädt
// Logo und Briefpapier vorher (`useLetterPrintDesigns`) und sagt, was davon nicht gedruckt wird.
import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { createPortal, flushSync } from 'react-dom'
import type { FreeLetterContent } from '../../../shared/types.ts'
import { logoPrintNote, PAPER_PAGE_CSS, paperVars, type PrintedDesign } from '../letterDesignView'
import { LETTER_PDF, pdfBridge, type PdfProgressState } from '../pdfExport'
import { startPrint, type PrintOutput } from '../printJob'
import { groupDesignProblems, groupPrintDesigns } from '../rentIncreaseGroupForm'
import { PAPER_BROWSER_NOTE } from '../rentIncreaseLetterForm'
import { useToast } from './feedback'
import { NoticeBox } from './Notice'
import { LetterDesignLoader, type LetterDesignState } from './RentIncreaseLetter'
import { RentLetterSheet } from './RentLetter'

export type LetterToPrint = { id: string; propertyId: string | null; content: FreeLetterContent; pdfName: string }

const MIXED_PAPER = 'Die Objekte dieser Briefe haben verschiedenes Briefpapier oder nur teils eines. In einem Druck geht nur ein Briefpapier, deshalb druckt Mietfuchs alle ohne, mit Absender; das Logo bleibt je Objekt.'

export type LetterPrintDesigns = {
  ready: boolean
  // Ob jeder Brief auf Briefpapier geht (dann nennt es den Absender)
  paper: boolean
  loaded: Readonly<Record<string, LetterDesignState>>
  plan: ReturnType<typeof groupPrintDesigns>
  loaders: ReactNode
  notices: ReactNode
}
export function useLetterPrintDesigns(propertyIds: readonly (string | null)[], nameOf: (propertyId: string) => string): LetterPrintDesigns {
  const ids = [...new Set(propertyIds)]
  const [all, setAll] = useState<Record<string, LetterDesignState>>({})
  const [round, setRound] = useState(0)
  const onLoaded = useCallback((id: string, d: LetterDesignState) => setAll((old) => ({ ...old, [id]: d })), [])
  // Nur, was gerade gedruckt würde: Ein abgewähltes Objekt hat sein Briefpapier nicht mehr im Spiel
  const loaded = Object.fromEntries(ids.flatMap((id) => { const d = all[id ?? '']; return d ? [[id ?? '', d] as const] : [] }))
  const plan = groupPrintDesigns(loaded)
  const problems = groupDesignProblems(loaded, nameOf)
  const logo = plan.paper ? logoPrintNote(Object.values(loaded).find((d) => d.logoSpace !== null)?.logoSpace ?? null) : null
  return {
    ready: ids.every((id) => loaded[id ?? '']?.ready === true), paper: ids.length > 0 && plan.paper, loaded, plan,
    loaders: ids.map((id) => <LetterDesignLoader key={`${id ?? ''}:${round}`} propertyId={id} onLoaded={onLoaded} />),
    notices: (
      <>
        {plan.mixedPaper && <NoticeBox level="info" title="Ohne Briefpapier gedruckt">{MIXED_PAPER}{pdfBridge() && ' Als PDF gespeichert behält jeder Brief das Briefpapier seines Objekts.'}</NoticeBox>}
        {!plan.mixedPaper && Object.values(loaded).some((d) => d.paperSkipped) && <NoticeBox level="info" title="Briefpapier druckt dieser Browser nicht">{PAPER_BROWSER_NOTE}</NoticeBox>}
        {logo && <NoticeBox level="info" title={logo.title} action={logo.text} />}
        {problems.length > 0 && (
          <NoticeBox level="warning" title="Logo oder Briefpapier fehlt" action={`${problems.join('; ')}. Gedruckt wird ohne.`}
            fix={{ label: 'Erneut laden', onClick: () => { setAll({}); setRound((n) => n + 1) } }} />
        )}
      </>
    ),
  }
}

export default function FreeLetterPrint({ letters, designs, output, title, onProgress, cancelled, onDone }: {
  letters: readonly LetterToPrint[]
  designs: Pick<LetterPrintDesigns, 'loaded' | 'plan'>
  output: PrintOutput
  title: string
  onProgress?: (p: PdfProgressState) => void
  cancelled?: () => boolean
  onDone: () => void
}) {
  const toast = useToast()
  const bridge = output === 'pdf' ? pdfBridge() : null
  const [current, setCurrent] = useState<string | null>(null)
  // Als Datei steht immer nur ein Brief auf dem Blatt, mit dem Briefpapier seines Objekts
  const shown = bridge ? letters.filter((l) => l.id === current) : letters
  const designOf = (l: LetterToPrint): PrintedDesign | null => (bridge ? designs.loaded : designs.plan.designs)[l.propertyId ?? ''] ?? null
  const first = shown[0] ? designOf(shown[0]) : null
  const paper = bridge ? !!first?.paper : designs.plan.paper
  useEffect(() => {
    document.body.classList.add('print-rent-letter')
    const clear = () => document.body.classList.remove('print-rent-letter')
    const job = startPrint({
      title,
      pdf: bridge && {
        bridge, noun: LETTER_PDF, mode: letters.length === 1 ? 'file' : 'folder', items: letters.map((l) => ({ id: l.id, name: l.pdfName })),
        sheet: () => document.querySelector('body > .rent-letter-print'), show: (id) => flushSync(() => setCurrent(id)),
        onProgress: (done, total) => onProgress?.({ done, total }), cancelled: () => cancelled?.() ?? false,
        onEnd: (text, ok) => toast(text, ok ? 'ok' : 'error'),
      },
      onDone: () => { clear(); onDone() },
    })
    return () => { job.cancel(); clear() }
  }, [])
  return createPortal(
    <div className={paper ? 'rent-letter-print paper-print' : 'rent-letter-print'} style={paper && first?.margins ? paperVars(first.margins) : undefined}>
      {paper && <style>{PAPER_PAGE_CSS}</style>}
      {shown.map((l) => <div key={l.id} className="rent-letter-print-item"><RentLetterSheet view={{ kind: 'free', letter: l.content }} design={designOf(l)} /></div>)}
    </div>,
    document.body,
  )
}
