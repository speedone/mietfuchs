// Seite „Berichte“ (#1099, Entwurf docs/superpowers/specs/2026-12-21-auswertungen-design.md; bis #1128 „Auswertungen“): die
// Berichte als Kacheln nach Fragen, jede mit einem Satz und „Ansehen“. Ein Bericht (Art `report`, reportViews.tsx) steht
// seit #1128 in der Seite statt der Kacheln, über die ganze Breite (seine Tabellen sind bis 1180 px breit, neben einer
// Liste wären sie zu eng); `berichte:<Kennung>` springt hinein (`useViewJump`). Zahlen, die in einer Arbeitsseite stehen,
// weil man dort mit ihnen arbeitet (Art `link`), stehen darunter als kurze Liste „Zahlen in den Arbeitsseiten“ mit einem
// Knopf zu ihrem Ort. Die Seite selbst rechnet und lädt nichts; was sie zeigt, steht in reports.ts.
import { useEffect, useRef, useState } from 'react'
import PageHeader from '../components/PageHeader'
import Card from '../components/Card'
import { useProperty } from '../property'
import { isArchived } from '../../../shared/archive.ts'
import { REPORTS, reportSections, whereOf, type ReportLink, type ReportView, type ReportViewId } from '../reports'
import { reportView } from '../reportViews'
import type { NavTarget } from '../nav'
import { focusPageTitle, type JumpTarget } from '../focus'
import { useViewJump } from '../viewJump'
import { PAGE_VIEWS } from '../nav'
import type { Settings, Tenancy, Unit } from '../types'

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
  settings?: Settings | null
  onNavigate: (target: NavTarget, focus?: JumpTarget) => void
}

export default function Berichte({ units, tenancies, settings = null, onNavigate }: Props) {
  const { properties } = useProperty()
  // Der offene Bericht übersteht das neue Einhängen bei einem Wechsel von Objekt oder Zeitraum (Durchsicht M1), je
  // Sitzung gemerkt wie die Reiter (`useStoredTab`); „← Alle Berichte“ vergisst ihn.
  // Ein gemerkter Bericht, dessen Kachel zum Bestand jetzt einen Grund zeigt (etwa ein Objekt ohne Wohnung), öffnet nicht
  // von selbst (Durchsicht #1128 Schritt 3); ein Sprung öffnet ihn weiter. Die Seite hängt erst mit geladenem Bestand ein.
  const stock = { activeProperties: properties.filter((p) => !isArchived(p)).length, units: units.length, tenancies: tenancies.length }
  const [open, setOpenState] = useState<ReportViewId | null>(() => {
    const stored = storedReport()
    const entry = REPORTS.find((e): e is ReportView => e.kind === 'report' && e.view === stored)
    return stored !== null && (entry?.fits?.(stock) ?? 'show') === 'show' ? stored : null
  })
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
  const sections = reportSections(stock, REPORTS.filter((e): e is ReportView => e.kind === 'report'))
  const links = reportSections(stock, REPORTS.filter((e): e is ReportLink => e.kind === 'link')).flatMap((s) => s.tiles)
  const View = open === null ? null : reportView(open)
  return (
    <>
      {/* „Kosten je Wohnung“ zählt das Jahr der Zahlung wie die Steuer; die Kontextzeile nennt dann das Kalenderjahr (wie
          vorher der Reiter der Kosten, Durchsicht #1010 S2) */}
      <PageHeader context={open === 'costsByUnit' ? 'calendar' : 'period'} title="Berichte"
        subtitle="Die Berichte nach Fragen geordnet, darunter, wo weitere Zahlen in den Arbeitsseiten stehen." />
      {View ? <View onClose={close} onNavigate={onNavigate} settings={settings} /> : <>{sections.map((s) => (
        <section key={s.id} aria-labelledby={`berichte-${s.id}`}>
          <h2 id={`berichte-${s.id}`} className="help-section">{s.title}</h2>
          <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3 list-none m-0 p-0">
            {s.tiles.map(({ entry, reason }) => (
              <li key={entry.id} className="flex">
                <Card level={3} title={entry.title} className="flex flex-1 flex-col gap-2 m-0">
                  <p className="muted m-0">{entry.text}</p>
                  <div className="mt-auto pt-1">
                    {reason !== null
                      ? <p className="text-s m-0">{reason}</p>
                      : <button type="button" className="btn small secondary" data-report-view={entry.view} onClick={() => setOpen(entry.view)}>Ansehen{' '}<span className="sr-only">({entry.title})</span></button>}
                  </div>
                </Card>
              </li>
            ))}
          </ul>
        </section>
      ))}
      {links.length > 0 && (
        <section aria-labelledby="berichte-links">
          <h2 id="berichte-links" className="help-section">Zahlen in den Arbeitsseiten</h2>
          <ul className="card list-none m-0 grid gap-3">
            {links.map(({ entry, reason }) => (
              <li key={entry.id} className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <div className="min-w-0 flex-1">
                  <strong>{entry.title}</strong>
                  <p className="muted text-s m-0">{entry.text}</p>
                </div>
                {reason !== null ? <p className="text-s m-0">{reason}</p> : <LinkButton entry={entry} onNavigate={onNavigate} />}
              </li>
            ))}
          </ul>
        </section>
      )}
      </>}
    </>
  )
}

// Der Knopf beginnt mit dem sichtbaren Wort, der Titel steht für Vorleser dahinter (WCAG 2.5.3): Zwei Zeilen können an
// denselben Ort führen (Zahlungen je Monat und Nachzahlungen und Guthaben aus Abrechnungen).
function LinkButton({ entry, onNavigate }: { entry: ReportLink; onNavigate: Props['onNavigate'] }) {
  return (
    <button type="button" className="btn small secondary" onClick={() => onNavigate(entry.target, entry.focus)}>
      Zu {whereOf(entry)} →{' '}<span className="sr-only">({entry.title})</span>
    </button>
  )
}
