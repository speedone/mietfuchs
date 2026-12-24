// Nach dem Einlesen einer Tabelle (#1024): welche Zeilen fehlen und warum. Bleibt stehen, bis es jemand ausblendet; die Meldung mit
// dem Ergebnis verschwindet von selbst.
import { NoticeBox } from './Notice'

export default function NotReadNotice({ text, onHide }: { text: string; onHide: () => void }) {
  return (
    <NoticeBox level="warning" title="Nicht alles eingelesen" action={text} className="no-print">
      <div><button type="button" className="btn small secondary" onClick={onHide}>Ausblenden</button></div>
    </NoticeBox>
  )
}
