// Der Abschnitt eines Objekts in einem gruppierten Bericht (#1144). Ab `FOLD_FROM` Objekten steht er zugeklappt mit seiner Summe in
// der Zeile und wird erst beim Öffnen gezeichnet, wie die Gruppen unter „Wartung & Prüfungen“: Dreißig Objekte wären sonst eine
// Seite ohne Ende. Blatt und CSV enthalten immer alle.
import { useState, type ReactNode } from 'react'

export const FOLD_FROM = 5

export default function ReportSection({ name, sum, count, className, children }: { name: string; sum: string; count: number; className: string; children: ReactNode }) {
  const [open, setOpen] = useState(false)
  if (count < FOLD_FROM) return <section aria-label={name} className={className}><h3 className="m-0">{name}</h3>{children}</section>
  return (
    <details open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary><h3 className="m-0 inline">{name}</h3>{sum !== '' && <span className="muted">{` · ${sum}`}</span>}</summary>
      {open && <section aria-label={name} className={`${className} mt-2`}>{children}</section>}
    </details>
  )
}
