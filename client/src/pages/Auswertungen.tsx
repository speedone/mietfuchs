// Seite „Auswertungen“ (#1099, Entwurf docs/superpowers/specs/2026-12-21-auswertungen-design.md): die vorhandenen
// Ansichten als Kacheln nach Fragen, jede mit einem Satz und einem Knopf, der ihren Ort nennt und dorthin springt (Seite, Reiter
// oder Fenster). Die Seite rechnet und lädt nichts; was sie zeigt, steht in reports.ts. Eine neue Auswertung (Art
// `report`) öffnet ihren Baustein aus reportViews.tsx.
import { useState } from 'react'
import PageHeader from '../components/PageHeader'
import Card from '../components/Card'
import { useProperty } from '../property'
import { isArchived } from '../../../shared/archive.ts'
import { reportSections, whereOf, type ReportEntry, type ReportViewId } from '../reports'
import { reportView } from '../reportViews'
import type { NavTarget } from '../nav'
import type { JumpTarget } from '../focus'
import type { Tenancy, Unit } from '../types'

type Props = {
  units: readonly Unit[]
  tenancies: readonly Tenancy[]
  onNavigate: (target: NavTarget, focus?: JumpTarget) => void
}

export default function Auswertungen({ units, tenancies, onNavigate }: Props) {
  const { properties } = useProperty()
  const [open, setOpen] = useState<ReportViewId | null>(null)
  const sections = reportSections({ activeProperties: properties.filter((p) => !isArchived(p)).length, units: units.length, tenancies: tenancies.length })
  const View = open === null ? null : reportView(open)
  return (
    <>
      <PageHeader title="Auswertungen" subtitle="Die vorhandenen Auswertungen nach Fragen geordnet. Jeder Knopf führt dorthin, wo die Ansicht liegt." />
      {sections.map((s) => (
        <section key={s.id} aria-labelledby={`auswertungen-${s.id}`}>
          <h2 id={`auswertungen-${s.id}`} className="help-section">{s.title}</h2>
          <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3 list-none m-0 p-0">
            {s.tiles.map(({ entry, reason }) => (
              <li key={entry.id} className="flex">
                <Card level={3} title={entry.title} className="flex flex-1 flex-col gap-2 m-0">
                  <p className="muted m-0">{entry.text}</p>
                  <div className="mt-auto pt-1">
                    {reason !== null ? <p className="text-s m-0">{reason}</p> : <TileButton entry={entry} onNavigate={onNavigate} onOpen={setOpen} />}
                  </div>
                </Card>
              </li>
            ))}
          </ul>
        </section>
      ))}
      {View && <View onClose={() => setOpen(null)} onNavigate={onNavigate} />}
    </>
  )
}

// Der Knopf beginnt mit dem sichtbaren Wort, der Titel der Kachel steht für Vorleser dahinter (WCAG 2.5.3): Zwei Kacheln
// können an denselben Ort führen (Belegung und Müllmeldung).
function TileButton({ entry, onNavigate, onOpen }: { entry: ReportEntry; onNavigate: Props['onNavigate']; onOpen: (view: ReportViewId) => void }) {
  if (entry.kind === 'report') {
    return <button type="button" className="btn small secondary" onClick={() => onOpen(entry.view)}>Ansehen{' '}<span className="sr-only">({entry.title})</span></button>
  }
  return (
    <button type="button" className="btn small secondary" onClick={() => onNavigate(entry.target, entry.focus)}>
      Zu {whereOf(entry)} →{' '}<span className="sr-only">({entry.title})</span>
    </button>
  )
}
