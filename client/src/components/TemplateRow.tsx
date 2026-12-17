// Eine Zeile der Liste „Vorlagen für Schreiben“ in den Einstellungen (#991, Schritt 2): Name, Stand in einem Satz und
// „Bearbeiten“. Was die Vorlage ist und wofür sie gilt, sagt das Fenster, das der Knopf öffnet (Text-Regel „am Ort der
// Entscheidung“), nicht ein Absatz davor.
import type { ReactNode } from 'react'
import { NoticeBox } from './Notice'

export default function TemplateRow({ title, status, error, onEdit, children }: {
  title: string
  // Der Stand; `null`, solange er lädt
  status: ReactNode | null
  // Ladefehler (Satz ohne Punkt am Anfang), sonst leer
  error: string
  // Ohne geladenen Stand kein Knopf: Das Fenster braucht ihn.
  onEdit: (() => void) | null
  // Das Fenster selbst
  children?: ReactNode
}) {
  return (
    <li className="flex flex-wrap items-start justify-between gap-3 py-3 border-0 border-b border-solid border-line last:border-b-0">
      <div className="min-w-0">
        <strong>{title}</strong>
        {status !== null && <p className="muted m-0">{status}</p>}
        {error && <NoticeBox level="error" action={`Die Vorlage ließ sich nicht laden. ${error}`} />}
      </div>
      {onEdit && (
        <button type="button" className="btn secondary small" onClick={onEdit}>
          ✎ Bearbeiten<span className="sr-only">: {title}</span>
        </button>
      )}
      {children}
    </li>
  )
}
