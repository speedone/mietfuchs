// Erklärung hinter ⓘ (#991, Konzept Abschnitt 7: Regeln für Texte). Für einen Satz, den man zum Handeln nicht braucht,
// aber nachlesen können soll: was eine Angabe bringt, wofür sie gut ist. Was man zum Handeln wissen muss, steht offen
// am Ort; ein Begriff des Lexikons nimmt `Term`. Ein echter `<button>` mit Namen für Vorleser (`label`), dahinter ein
// Popover wie die Begriffe (usePopover, am Handy als Blatt unten), nie ein `title`.
import { useId, type ReactNode } from 'react'
import { usePopover } from './popover'

export default function InfoTip({ label, children }: { label: string; children: ReactNode }) {
  const pop = usePopover()
  const titleId = useId()
  return (
    <>
      <button type="button" className="btn ghost small" aria-label={label} aria-haspopup="dialog" {...pop.trigger}>
        <span aria-hidden="true">ⓘ</span>
      </button>
      {pop.render({
        className: 'term-pop',
        labelledBy: titleId,
        children: (
          <>
            <strong id={titleId}>{label}</strong>
            <div>{children}</div>
          </>
        ),
      })}
    </>
  )
}
