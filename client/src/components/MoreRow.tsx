// Eine Zeile unter „Mehr“ der Seite Abrechnung (#991, Rückmeldung nach Schritt 7): Überschrift, eine Zeile Erklärung,
// rechts die Knöpfe. Jede Zeile gleich gebaut, damit die Knöpfe untereinander stehen (tw.css `.more-row`).
import type { ReactNode } from 'react'

export default function MoreRow({ title, text, children }: { title: string; text: ReactNode; children?: ReactNode }) {
  return (
    <section className="more-row">
      <div className="more-row-text">
        <h3>{title}</h3>
        <p className="muted">{text}</p>
      </div>
      {children && <div className="more-row-actions">{children}</div>}
    </section>
  )
}
