// Der Rahmen eines Berichts auf der Seite „Berichte“ (#1128, Schritt 2; vorher ein Seitenfenster je Bericht): über die
// ganze Breite der Seite, oben „← Alle Berichte“, dann Titel und Satz, darunter der Inhalt in einer Karte, zuerst die
// Leiste mit Filter, Drucken und CSV (ReportBar). Beim Öffnen bekommt der Titel den Fokus, wie die Überschrift eines Fensters. Ein Bericht speichert nichts,
// deshalb fragt „Alle Berichte“ nie nach Änderungen. Gedruckt wird wie vorher über das Blatt des Berichts (Portal an
// `body`), nicht die Seite.
import { useEffect, useId, useRef, type ReactNode } from 'react'

type Props = {
  title: string
  subtitle?: ReactNode
  /** Zurück zu den Kacheln. */
  onClose: () => void
  children: ReactNode
}

export default function ReportFrame({ title, subtitle, onClose, children }: Props) {
  const titleId = useId()
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    heading.current?.focus()
  }, [])
  return (
    <section aria-labelledby={titleId} className="stack">
      <div className="no-print">
        <button type="button" className="btn ghost small" onClick={onClose}>← Alle Berichte</button>
      </div>
      <div className="min-w-0">
        <h2 id={titleId} ref={heading} tabIndex={-1} className="m-0" data-report-title>{title}</h2>
        {subtitle && <p className="muted m-0">{subtitle}</p>}
      </div>
      <div className="card report-card">{children}</div>
    </section>
  )
}
