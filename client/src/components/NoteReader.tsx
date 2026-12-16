// Eine Notiz zum Lesen (#886): Titel, Bezug und Text ohne Formular, „Bearbeiten“ als eigener Knopf. Für Notizen der
// Unterlagen und die Notiz am Mietverhältnis; „Bearbeiten“ schließt das Fenster und öffnet das Formular des Aufrufers.
import Drawer from './Drawer'

export default function NoteReader({ title, subtitle, text, onEdit, onClose }: {
  title: string
  subtitle?: string
  text: string
  onEdit: () => void
  onClose: () => void
}) {
  return (
    <Drawer open title={title} subtitle={subtitle} hint="Esc schließt" cancelLabel="Schließen" width={520} onClose={onClose} value={text}
      actions={<button type="button" className="btn secondary" onClick={onEdit}>✎ Bearbeiten</button>}>
      <p className="m-0 whitespace-pre-wrap">{text}</p>
    </Drawer>
  )
}
