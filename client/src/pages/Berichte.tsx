// Seite „Berichte“ (#1099, Entwurf docs/superpowers/specs/2026-12-21-auswertungen-design.md; bis #1128 „Auswertungen“): die
// Berichte als Kacheln nach Fragen, jede mit einem Satz und einem Knopf, der ihren Ort nennt und dorthin springt (Seite, Reiter
// oder Fenster). Die Seite rechnet und lädt nichts; was sie zeigt, steht in reports.ts. Ein Bericht mit eigenem Baustein
// (Art `report`, reportViews.tsx) steht seit #1128 in der Seite statt der Kacheln, über die ganze Breite (seine Tabellen
// sind bis 1180 px breit, neben einer Liste wären sie zu eng); `berichte:<Kennung>` springt hinein (`useViewJump`).
import { useEffect, useRef, useState } from 'react'
import PageHeader from '../components/PageHeader'
import Card from '../components/Card'
import { useProperty } from '../property'
import { isArchived } from '../../../shared/archive.ts'
import { reportSections, whereOf, type ReportEntry, type ReportViewId } from '../reports'
import { reportView } from '../reportViews'
import type { NavTarget } from '../nav'
import { focusPageTitle, type JumpTarget } from '../focus'
import { useViewJump } from '../viewJump'
import { PAGE_VIEWS } from '../nav'
import type { Tenancy, Unit } from '../types'

const REPORT_STORAGE_KEY = 'mietfuchs.berichte.bericht'
function storedReport(): ReportViewId | null {
  try {
    const v = sessionStorage.getItem(REPORT_STORAGE_KEY)
    return v !== null && Object.hasOwn(PAGE_VIEWS.berichte, v) ? (v as ReportViewId) : null
  } catch {
    return null
  }
}

type Props = {
  units: readonly Unit[]
  tenancies: readonly Tenancy[]
  onNavigate: (target: NavTarget, focus?: JumpTarget) => void
}

export default function Berichte({ units, tenancies, onNavigate }: Props) {
  const { properties } = useProperty()
  // Der offene Bericht übersteht das neue Einhängen bei einem Wechsel von Objekt oder Zeitraum (Durchsicht M1), je
  // Sitzung gemerkt wie die Reiter (`useStoredTab`); „← Alle Berichte“ vergisst ihn.
  const [open, setOpenState] = useState<ReportViewId | null>(storedReport)
  const setOpen = (view: ReportViewId | null) => {
    try {
      if (view === null) sessionStorage.removeItem(REPORT_STORAGE_KEY)
      else sessionStorage.setItem(REPORT_STORAGE_KEY, view)
    } catch { /* ohne Speicher bleibt es bei der Wahl dieser Seite */ }
    setOpenState(view)
  }
  // Nach „Alle Berichte“ der Fokus auf den Knopf der Kachel, von der man kam
  const back = useRef<ReportViewId | null>(null)
  const jump = useViewJump('berichte')
  const jumpSeq = jump?.seq
  useEffect(() => {
    if (!jump) return
    if (Object.hasOwn(PAGE_VIEWS.berichte, jump.view)) {
      setOpen(jump.view as ReportViewId)
      // Schon offen: Der Rahmen hängt nicht neu ein, also den Fokus selbst auf seinen Titel (Durchsicht N4)
      if (jump.view === open) document.querySelector<HTMLElement>('[data-report-title]')?.focus()
    }
    jump.done()
    // Nur ein neuer Sprung (Folgenummer) öffnet; `jump` selbst ist bei jedem Rendern ein neues Objekt
  }, [jumpSeq])
  useEffect(() => {
    if (open !== null || back.current === null) return
    // Zeigt die Kachel statt des Knopfs einen Grund (geöffnet per Sprung), den Seitentitel (Durchsicht N2)
    const button = document.querySelector<HTMLElement>(`[data-report-view="${back.current}"]`)
    if (button) button.focus()
    else focusPageTitle()
    back.current = null
  }, [open])
  const close = () => {
    back.current = open
    setOpen(null)
  }
  const sections = reportSections({ activeProperties: properties.filter((p) => !isArchived(p)).length, units: units.length, tenancies: tenancies.length })
  const View = open === null ? null : reportView(open)
  return (
    <>
      <PageHeader title="Berichte" subtitle="Die Berichte nach Fragen geordnet. Jeder Knopf öffnet den Bericht oder führt dorthin, wo er liegt." />
      {View ? <View onClose={close} onNavigate={onNavigate} /> : sections.map((s) => (
        <section key={s.id} aria-labelledby={`berichte-${s.id}`}>
          <h2 id={`berichte-${s.id}`} className="help-section">{s.title}</h2>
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
    </>
  )
}

// Der Knopf beginnt mit dem sichtbaren Wort, der Titel der Kachel steht für Vorleser dahinter (WCAG 2.5.3): Zwei Kacheln
// können an denselben Ort führen (Belegung und Müllmeldung).
function TileButton({ entry, onNavigate, onOpen }: { entry: ReportEntry; onNavigate: Props['onNavigate']; onOpen: (view: ReportViewId) => void }) {
  if (entry.kind === 'report') {
    return <button type="button" className="btn small secondary" data-report-view={entry.view} onClick={() => onOpen(entry.view)}>Ansehen{' '}<span className="sr-only">({entry.title})</span></button>
  }
  return (
    <button type="button" className="btn small secondary" onClick={() => onNavigate(entry.target, entry.focus)}>
      Zu {whereOf(entry)} →{' '}<span className="sr-only">({entry.title})</span>
    </button>
  )
}
