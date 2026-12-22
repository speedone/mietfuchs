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
import { andList } from '../../../shared/wording.ts'
import { REPORTS, reportSections, whereOf, type ReportLink, type ReportView, type ReportViewId } from '../reports'
import { REPORT_VIEWS, reportView } from '../reportViews'
import type { NavTarget } from '../nav'
import { focusPageTitle, type JumpTarget } from '../focus'
import { useViewJump } from '../viewJump'
import { FilterMarks, useFilterPanel } from '../components/FilterTools'
import { currentIfNone, fromFilterValue, EMPTY_REPORT_FILTER, placeText, spanText, reportMarks, reportReach, resetReportFilter, toFilterValue, type ReportFilter } from '../reportFilter'
import { ReportFilterProvider, selectionOf, useStoredReportFilter, type ReportFilterState } from '../reportFilterState'
import { REPORT_SOURCES } from '../reportSources'
import { useOptionalPeriod } from '../period'
import { localToday } from '../periodForm'
import { PAGE_VIEWS } from '../nav'
import type { Settings, Tenancy, Unit } from '../types'

const REPORT_STORAGE_KEY = 'mietfuchs.berichte.bericht'
function storedReport(): ReportViewId | null {
  try {
    const v = sessionStorage.getItem(REPORT_STORAGE_KEY)
    return v !== null && Object.hasOwn(REPORT_VIEWS, v) ? (v as ReportViewId) : null
  } catch {
    return null
  }
}

// „Ergebnis aller Objekte ansehen“ (Abrechnung) öffnet „Ergebnis je Mieter“ mit allen Objekten; jeder andere Sprung fragt nach
// dem gewählten Objekt
const ALL_RESULTS = 'tenantResultsAll'
const jumpFilter = (view: string): ReportFilter => (view === ALL_RESULTS ? { ...EMPTY_REPORT_FILTER, properties: { kind: 'all' } } : EMPTY_REPORT_FILTER)

type Props = {
  units: readonly Unit[]
  tenancies: readonly Tenancy[]
  settings?: Settings | null
  onNavigate: (target: NavTarget, focus?: JumpTarget) => void
}

export default function Berichte({ units, tenancies, settings = null, onNavigate }: Props) {
  const { properties, property } = useProperty()
  const period = useOptionalPeriod()
  // Der offene Bericht übersteht das neue Einhängen bei einem Wechsel von Objekt oder Zeitraum (Durchsicht M1), je
  // Sitzung gemerkt wie die Reiter (`useStoredTab`); „← Alle Berichte“ vergisst ihn. Gemerkt wird nur, was die Kachel
  // geöffnet hat: Ein Bericht aus einem Sprung (Knopf am alten Ort, Suche) bliebe sonst stehen, und ein späterer Klick
  // auf „Berichte“ in der Seitenleiste landete in ihm statt bei den Kacheln (Integrationsdurchsicht #1128).
  // Ein Bericht, dessen Kachel zum Bestand einen Grund zeigt oder fehlt (etwa ein Objekt ohne Wohnung, „alle Objekte“ bei
  // einem), öffnet weder gemerkt noch per Sprung (Durchsicht #1128 Schritt 3, Integrationsdurchsicht); die Kacheln nennen
  // den Grund. Die Seite hängt erst mit geladenem Bestand ein.
  const stock = { activeProperties: properties.filter((p) => !isArchived(p)).length, units: units.length, tenancies: tenancies.length }
  const fitsStock = (view: ReportViewId) =>
    (REPORTS.find((e): e is ReportView => e.kind === 'report' && e.view === view)?.fits?.(stock) ?? 'show') === 'show'
  const [open, setOpenState] = useState<ReportViewId | null>(() => {
    const stored = storedReport()
    return stored !== null && fitsStock(stored) ? stored : null
  })
  const setOpen = (view: ReportViewId | null, remember = true) => {
    try {
      if (view === null || !remember) sessionStorage.removeItem(REPORT_STORAGE_KEY)
      else sessionStorage.setItem(REPORT_STORAGE_KEY, view)
    } catch { /* ohne Speicher bleibt es bei der Wahl dieser Seite */ }
    setOpenState(view)
  }
  // Nach „Alle Berichte“ der Fokus auf den Knopf der Kachel, von der man kam
  const back = useRef<ReportViewId | null>(null)
  const jump = useViewJump('berichte')
  const jumpSeq = jump?.seq
  // Der gemeinsame Filter der Berichte (#1144); ein Sprung von außen fragt nach dem gewählten Objekt und setzt ihn zurück
  const shared = useStoredReportFilter(jump === null ? null : jumpFilter(jump.view))
  useEffect(() => {
    if (!jump) return
    shared.setFilter(jumpFilter(jump.view))
    if (Object.hasOwn(PAGE_VIEWS.berichte, jump.view)) {
      const view = jump.view === ALL_RESULTS ? 'tenantResults' : jump.view as ReportViewId
      setOpen(fitsStock(view) ? view : null, false)
      // Schon offen: Der Rahmen hängt nicht neu ein, also den Fokus selbst auf seinen Titel (Durchsicht N4)
      if (view === open && fitsStock(view)) document.querySelector<HTMLElement>('[data-report-title]')?.focus()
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
  // Die Kontextzeile folgt der Wahl im Bericht
  const scope = open === null ? undefined : REPORT_SOURCES[open]
  const sel = open !== null && scope ? selectionOf(open, scope, shared, properties, property, period) : null
  const place = sel && shared.filter.properties.kind !== 'current' ? placeText(shared.filter, sel.chosen) : undefined
  // Ein Bericht nach Kalenderjahr sagt es immer, auch wo Kalender- und Abrechnungsjahr zusammenfallen (wie sein Feld)
  // Nach Abrechnungszeitraum: der der Seitenleiste, solange weder Objekt noch Jahr gewählt sind, sonst das Jahr, in dem er beginnt
  const chosenPeriod = sel?.scope.counts === 'period' && (shared.filter.properties.kind !== 'current' || shared.filter.time.kind !== 'default')
  // Über mehrere Jahre die gewählten, benannt nach der Zählweise
  const yearWord = sel ? { calendar: 'Kalenderjahr', period: 'Abrechnungsjahr', day: 'Jahr' }[sel.scope.counts] : ''
  const years = sel?.scope.time === 'years' ? (sel.range ? `${yearWord}${sel.range.from === sel.range.to ? '' : 'e'} ${spanText(sel.range)}` : `Alle ${yearWord}e`) : null
  const span = years !== null ? years : sel?.scope.counts === 'calendar' ? `Kalenderjahr ${sel.year}` : sel && chosenPeriod ? `Abrechnungsjahr ${sel.year}` : undefined
  return (
    <>
      {/* „Kosten je Wohnung“ zählt das Jahr der Zahlung wie die Steuer; die Kontextzeile nennt dann das Kalenderjahr (wie
          vorher der Reiter der Kosten, Durchsicht #1010 S2) */}
      <PageHeader context={sel?.scope.counts === 'day' ? 'property' : 'period'} place={place} span={span} own={open !== null} title="Berichte"
        subtitle="Die Berichte nach Fragen geordnet, darunter, wo weitere Zahlen in den Arbeitsseiten stehen." />
      {View ? <ReportFilterProvider value={shared}><View onClose={close} onNavigate={onNavigate} settings={settings} /></ReportFilterProvider> : <><SetFilters {...shared} />{sections.map((s) => (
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

// Gesetzte Filter schon auf den Kacheln, damit niemand gefiltert in einen Bericht geht, ohne es zu sehen. Genannt werden die
// Berichte, in denen wenigstens einer wirkt; wirkt dort nicht jeder, sagt es der Satz.
function SetFilters({ filter, setFilter }: ReportFilterState) {
  const { properties } = useProperty()
  const period = useOptionalPeriod()
  const defaultYear = period?.calendarYear ?? null
  const panel = useFilterPanel()
  const thisYear = Number(localToday().slice(0, 4))
  const marksOf = (f: typeof filter) => reportMarks(f, null, properties, thisYear, defaultYear)
  const marks = marksOf(filter)
  if (marks.length === 0) return null
  const { views, every } = reportReach(filter, properties, thisYear, period)
  const titles = REPORTS.flatMap((e) => (e.kind === 'report' && views.includes(e.view) ? [`„${e.title}“`] : []))
  const change = (next: typeof filter) => {
    setFilter(next)
    if (marksOf(next).length === 0) focusPageTitle()
  }
  return (
    <div className="grid gap-1 mb-3 no-print">
      <p className="muted text-s m-0">{`Gesetzte Filter, sie gelten in ${andList(titles)}${every ? '' : ', soweit sie dort passen'}:`}</p>
      <FilterMarks panel={panel} marks={marks} value={toFilterValue(filter)} onReset={() => change(resetReportFilter(filter))} onChange={(v) => change(currentIfNone(fromFilterValue(filter, v)))} />
    </div>
  )
}
