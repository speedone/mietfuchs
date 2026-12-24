// Ein abgelegter freier Brief (#1226) aus den Unterlagen: so, wie er gedruckt wurde, zum Lesen und noch einmal Drucken. Logo
// und Briefpapier sind die von heute.
import { useCallback, useState } from 'react'
import type { FreeLetterContent, StoredDocument } from '../../../shared/types.ts'
import { api, fmtDate } from '../api'
import { letterPdfName } from '../pdfExport'
import type { PrintOutput } from '../printJob'
import { useLoad } from '../useLoad'
import Drawer from './Drawer'
import FreeLetterPrint, { useLetterPrintDesigns } from './FreeLetterPrint'
import LoadGate from './LoadGate'
import PrintButtons from './PrintButtons'
import { RentLetterBody } from './RentLetter'

export default function FiledLetterDrawer({ doc, onClose }: { doc: Pick<StoredDocument, 'id' | 'title' | 'date' | 'propertyId'>; onClose: () => void }) {
  const [content, setContent] = useState<FreeLetterContent | null>(null)
  const loader = useCallback(async (signal: AbortSignal) => {
    const c = await api<FreeLetterContent>(`/api/documents/${encodeURIComponent(doc.id)}/letter`, { signal })
    if (!signal.aborted) setContent(c)
  }, [doc.id])
  const { state, retry } = useLoad(loader)
  const designs = useLetterPrintDesigns([doc.propertyId], () => 'Objekt')
  const [output, setOutput] = useState<PrintOutput | null>(null)
  const disabled = content === null || !designs.ready || output === 'pdf'
  return (
    <Drawer open title={doc.title} subtitle={`Abgelegt am ${fmtDate(doc.date)}`} width={680} cancelLabel="Schließen" onClose={onClose} value={doc.id} busy={output === 'pdf'}
      actions={<PrintButtons className="btn" disabled={disabled} onPrint={setOutput} />}>
      {designs.loaders}
      <LoadGate state={state} retry={retry} what="den Brief">
        <div className="stack">
          {content && (<>
            <p className="muted">So wurde der Brief gedruckt. Ändern lässt er sich nicht; als Ausgangstext wählen Sie ihn in „Brief schreiben“ unter „Womit beginnen?“.</p>
            {designs.notices}
            <address className="not-italic mb-4">{content.head.recipient.map((l, i) => <div key={i}>{l}</div>)}</address>
            <div className="letter-body"><RentLetterBody view={{ kind: 'free', letter: content }} /></div>
          </>)}
        </div>
      </LoadGate>
      {output && content && (
        <FreeLetterPrint key={output} designs={designs} output={output} title={doc.title} onDone={() => setOutput(null)}
          letters={[{ id: doc.id, propertyId: doc.propertyId, content, pdfName: letterPdfName({ when: doc.date, what: 'Brief', unit: undefined, tenant: content.head.recipient[0] ?? '' }) }]} />
      )}
    </Drawer>
  )
}
