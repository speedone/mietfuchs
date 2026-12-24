// Was beim Holen aus Paperless-ngx nicht glattging (#1246): Fehler, Hinweise und was Mietfuchs nicht übernimmt.
import type { DocumentArchiveResult } from '../../../shared/types.ts'
import { NoticeBox } from './Notice'

export default function ArchiveResult({ result, fix }: { result: Pick<DocumentArchiveResult, 'error' | 'refused' | 'notes'>; fix?: { label: string; onClick: () => void } | null }) {
  return (
    <>
      {result.error && <NoticeBox level="error" title="Paperless-ngx" action={result.error} fix={fix} />}
      {result.refused.length > 0 && (
        <NoticeBox level="warning" title="Nicht übernommen" action="Diese Dokumente holt Mietfuchs nicht noch einmal. Nehmen Sie ihnen in Paperless-ngx das Schlagwort, verschwindet dieser Hinweis nach dem nächsten Holen.">
          <ul>{result.refused.map((r, i) => <li key={i}>{r.title}: {r.reason}</li>)}</ul>
        </NoticeBox>
      )}
      {result.notes.map((note) => <NoticeBox key={note} level="hint" action={note} />)}
    </>
  )
}
