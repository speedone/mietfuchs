// Der Abschnitt eines Objekts in einem gruppierten Bericht (#1144). Ab `FOLD_FROM` Objekten steht er zugeklappt mit seiner Summe und der
// Zahl seiner Hinweise in der Zeile und wird erst beim Öffnen gezeichnet, wie die Gruppen unter „Wartung & Prüfungen“: Dreißig Objekte
// wären sonst eine Seite ohne Ende. `ReportSections` um alle herum öffnet und schließt sie zusammen, mit den Knöpfen des Mietkontos.
// Blatt und CSV enthalten immer alle.
import { createContext, useContext, useState, type ReactNode } from 'react'

export const FOLD_FROM = 5

// `turn` zählt die Klicks auf „Alle …“: Eine eigene Wahl gilt bis zum nächsten
const AllSections = createContext({ open: false, turn: 0 })

export function ReportSections({ count, children }: { count: number; children: ReactNode }) {
  const [all, setAll] = useState({ open: false, turn: 0 })
  if (count < FOLD_FROM) return <>{children}</>
  const set = (open: boolean) => setAll((a) => ({ open, turn: a.turn + 1 }))
  return (
    <AllSections value={all}>
      <div className="row center no-print">
        <button type="button" className="btn small ghost" onClick={() => set(true)}>Alle öffnen</button>
        <button type="button" className="btn small ghost" onClick={() => set(false)}>Alle schließen</button>
      </div>
      {children}
    </AllSections>
  )
}

export default function ReportSection({ name, sum, hints = 0, count, className, children }: { name: string; sum: string; hints?: number; count: number; className: string; children: ReactNode }) {
  const all = useContext(AllSections)
  const [own, setOwn] = useState(all)
  const open = own.turn === all.turn ? own.open : all.open
  if (count < FOLD_FROM) return <section aria-label={name} className={className}><h3 className="m-0 wrap-anywhere">{name}</h3>{children}</section>
  const more = [sum, hints > 0 ? `${hints} ${hints === 1 ? 'Hinweis' : 'Hinweise'}` : ''].filter((t) => t !== '')
  return (
    <details open={open} onToggle={(e) => setOwn({ open: e.currentTarget.open, turn: all.turn })}>
      <summary><h3 className="m-0 inline wrap-anywhere">{name}</h3>{more.length > 0 && <span className="muted">{more.map((t) => ` · ${t}`).join('')}</span>}</summary>
      {open && <section aria-label={name} className={`${className} mt-2`}>{children}</section>}
    </details>
  )
}
