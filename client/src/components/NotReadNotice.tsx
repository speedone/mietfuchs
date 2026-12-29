// Nach dem Einlesen einer Tabelle (#1024): was eingelesen ist, wie man es zurücknimmt (#1525), und welche Zeilen warum fehlen. Bleibt
// stehen, bis es jemand ausblendet; die Meldung mit dem Ergebnis verschwindet von selbst.
import { NoticeBox } from './Notice'

export type NotRead = { done: string; missing: string }
export const notReadOf = (done: string, missing: string | null): NotRead | null => (missing === null ? null : { done, missing })

export default function NotReadNotice({ notRead, onHide }: { notRead: NotRead; onHide: () => void }) {
  return (
    <NoticeBox level="warning" title="Nicht alles eingelesen" className="no-print">
      <div>{notRead.done}</div>
      <div>{notRead.missing}</div>
      <div><button type="button" className="btn small secondary" onClick={onHide}>Ausblenden</button></div>
    </NoticeBox>
  )
}
