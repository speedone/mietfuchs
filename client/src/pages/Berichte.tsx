// Seite „Berichte“ (#1099, Entwurf docs/superpowers/specs/2026-12-21-auswertungen-design.md; bis #1128 „Auswertungen“): die
// Berichte als Kacheln nach Fragen, jede mit einem Satz und „Ansehen“. Ein Bericht (Art `report`, reportViews.tsx) steht
// seit #1128 in der Seite statt der Kacheln, über die ganze Breite (seine Tabellen sind bis 1180 px breit, neben einer
// Liste wären sie zu eng); `berichte:<Kennung>` springt hinein (`useViewJump`). Die Anlage V (Art `link`) bleibt
// eine Arbeitsseite; ihre Kachel steht unter „Steuer“ und führt mit „Zu …“ dorthin. Die Seite selbst rechnet nichts und lädt nur die gespeicherten Ansichten (#1147), die Zähler und bei leerem Objekt die übrigen (reportStock.ts); was sie zeigt, steht in reports.ts.
import { useEffect, useRef, useState } from 'react'
import PageHeader from '../components/PageHeader'
import Card from '../components/Card'
import { useProperty } from '../property'
import { isArchived } from '../../../shared/archive.ts'
import { andList } from '../../../shared/wording.ts'
import { useMeterStock, useReportStock } from '../reportStock'
import { REPORTS, reportSections, whereOf, type ReportView, type ReportViewId } from '../reports'
import { REPORT_VIEWS, reportView } from '../reportViews'
import type { NavTarget } from '../nav'
import { focusPageTitle, type JumpTarget } from '../focus'
import { useViewJump } from '../viewJump'
import { FilterMarks, useFilterPanel } from '../components/FilterTools'
import { currentIfNone, fromFilterValue, EMPTY_REPORT_FILTER, placeText, spanText, reportMarks, reportReach, resetReportFilter, toFilterValue, type ReportFilter } from '../reportFilter'
import { ReportFilterProvider, selectionOf, useStoredReportFilter, type ReportFilterState } from '../reportFilterState'
import { REPORT_SOURCES } from '../reportSources'
import { SavedViewTiles } from '../components/SavedReportViews'
import { keepOwnSelection, SavedViewsProvider, takeOwnSelection, useSavedReportViews } from '../savedReportViews'
import { openSettings } from '../reportViewState'
import { choicesOf, storeChoice } from '../storedChoice'
import { useOptionalPeriod } from '../period'
import { localToday } from '../periodForm'
import { PAGE_VIEWS } from '../nav'
import type { Settings, Tenancy, Unit } from '../types'
import type { SavedReportView } from '../../../shared/types.ts'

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
  // Ein Bericht, dessen Kachel zum Bestand einen Grund zeigt (etwa ein Objekt ohne Wohnung), öffnet weder gemerkt noch per Sprung (Durchsicht #1128 Schritt 3, Integrationsdurchsicht); die Kacheln nennen
  // den Grund. Die Seite hängt erst mit geladenem Bestand ein.
  const stock = { ...useReportStock(units.length, tenancies.length), meters: useMeterStock(), properties: properties.filter((p) => !isArchived(p)).length }
  const fitsStock = (view: ReportViewId) =>
    (REPORTS.find((e): e is ReportView => e.kind === 'report' && e.view === view)?.fits?.(stock) ?? 'show') === 'show'
  const saved = useSavedReportViews()
  const [open, setOpenState] = useState<ReportViewId | null>(() => {
    const stored = storedReport()
    // Eine Ansicht hat ihre Kachel schon geprüft (`viewStanding`)
    return stored !== null && (saved.openId !== null || fitsStock(stored)) ? stored : null
  })
  const setOpen = (view: ReportViewId | null, remember = true) => {
    try {
      if (view === null || !remember) sessionStorage.removeItem(REPORT_STORAGE_KEY)
      else sessionStorage.setItem(REPORT_STORAGE_KEY, view)
    } catch { /* ohne Speicher bleibt es bei der Wahl dieser Seite */ }
    setOpenState(view)
  }
  // Nach „Alle Berichte“ der Fokus auf den Knopf der Kachel, von der man kam
  const back = useRef<string | null>(null)
  const jump = useViewJump('berichte')
  const jumpSeq = jump?.seq
  // Der gemeinsame Filter der Berichte (#1144); ein Sprung von außen fragt nach dem gewählten Objekt und setzt ihn zurück
  const shared = useStoredReportFilter(jump === null ? null : jumpFilter(jump.view))
  // Die eigene Auswahl von vor der Ansicht gilt wieder (#1147)
  const restoreOwn = () => {
    const own = takeOwnSelection(properties.map((p) => p.id))
    if (own) shared.setFilter(own)
  }
  // Der Bericht einer Ansicht ließ sich nicht wieder öffnen
  useEffect(() => { if (open === null && jump === null) restoreOwn() }, [])
  useEffect(() => {
    if (!jump) return
    // Ein Sprung fragt selbst; nur die eigenen Angaben der Berichte kommen zurück
    takeOwnSelection([])
    shared.setFilter(jumpFilter(jump.view))
    if (Object.hasOwn(PAGE_VIEWS.berichte, jump.view)) {
      const view = jump.view === ALL_RESULTS ? 'tenantResults' : jump.view as ReportViewId
      saved.setOpenId(null)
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
    const button = document.querySelector<HTMLElement>(back.current)
    if (button) button.focus()
    else focusPageTitle()
    back.current = null
  }, [open])
  const close = () => {
    back.current = saved.openId !== null ? `[data-saved-view="${CSS.escape(saved.openId)}"]` : `[data-report-view="${open}"]`
    saved.setOpenId(null)
    restoreOwn()
    setOpen(null)
  }
  // Eine gespeicherte Ansicht (#1147) ist ein Abruf: Ihre Auswahl gilt, bis man sie verlässt (`restoreOwn`)
  const openSaved = (v: SavedReportView) => {
    const view = v.report as ReportViewId
    const { filter, choices } = openSettings(view, v.settings, properties)
    keepOwnSelection(shared.filter)
    const { [view]: _own, ...others } = shared.filter.groups ?? {}
    const groups = { ...others, ...filter.groups }
    shared.setFilter({ ...filter, ...(Object.keys(groups).length > 0 ? { groups } : {}) })
    for (const c of choicesOf(view)) storeChoice(c, choices[c.id] ?? null)
    saved.setOpenId(v.id)
    setOpen(view)
  }
  // Aus dem Vergleich in den Bericht hinter einer Spalte: mit denselben Objekten und demselben Jahr und ohne einen alten Filter, den der
  // Vergleich nicht kennt; sonst stünde dort eine andere Zahl
  const openReport = (view: ReportViewId, year?: number) => {
    const { filter, setFilter } = shared
    const compares = open !== null && REPORT_SOURCES[open].compares === true
    const everything = compares && filter.properties.kind === 'current'
    setFilter({ ...(compares ? { ...resetReportFilter(filter), properties: filter.properties } : filter), ...(everything ? { properties: { kind: 'all' as const } } : {}), ...(year !== undefined ? { time: { kind: 'year' as const, year } } : {}) })
    saved.setOpenId(null)
    setOpen(view)
  }
  const sections = reportSections(stock)
  const View = open === null ? null : reportView(open)
  // Die Kontextzeile folgt der Wahl im Bericht
  const scope = open === null ? undefined : REPORT_SOURCES[open]
  const sel = open !== null && scope ? selectionOf(open, scope, shared, properties, property, period) : null
  const place = sel && (shared.filter.properties.kind !== 'current' || sel.scope.compares) ? placeText(shared.filter, sel.chosen) : undefined
  // Ein Bericht nach Kalenderjahr sagt es immer, auch wo Kalender- und Abrechnungsjahr zusammenfallen (wie sein Feld)
  // Nach Abrechnungszeitraum: der der Seitenleiste, solange weder Objekt noch Jahr gewählt sind, sonst das Jahr, in dem er beginnt
  const chosenPeriod = sel?.scope.counts === 'period' && (shared.filter.properties.kind !== 'current' || shared.filter.time.kind !== 'default')
  // Über mehrere Jahre die gewählten, benannt nach der Zählweise
  const yearWord = sel ? { calendar: 'Kalenderjahr', period: 'Abrechnungsjahr', day: 'Jahr', each: 'Jahr' }[sel.scope.counts] : ''
  const years = sel?.scope.time === 'years' ? (sel.range ? `${yearWord}${sel.range.from === sel.range.to ? '' : 'e'} ${spanText(sel.range)}` : `Alle ${yearWord}e`) : null
  const span = years !== null ? years : sel?.scope.counts === 'each' ? `Jahr ${sel.year}` : sel?.scope.counts === 'calendar' ? `Kalenderjahr ${sel.year}` : sel && chosenPeriod ? `Abrechnungsjahr ${sel.year}` : undefined
  return (
    <>
      {/* „Kosten je Wohnung“ zählt das Jahr der Zahlung wie die Steuer; die Kontextzeile nennt dann das Kalenderjahr (wie
          vorher der Reiter der Kosten, Durchsicht #1010 S2) */}
      <PageHeader context={sel?.scope.counts === 'day' ? 'property' : 'period'} place={place} span={span} own={open !== null} title="Berichte"
        subtitle="Die Berichte nach Fragen geordnet, zum Ansehen, Drucken und Speichern." />
      {View ? <SavedViewsProvider value={saved}><ReportFilterProvider value={shared}><View onClose={close} onNavigate={onNavigate} onOpenReport={openReport} settings={settings} /></ReportFilterProvider></SavedViewsProvider> : <><SavedViewTiles saved={saved} stock={stock} properties={properties} onOpen={openSaved} /><SetFilters {...shared} />{sections.map((s) => (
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
                      : entry.kind === 'report'
                        ? <button type="button" className="btn small secondary" data-report-view={entry.view} onClick={() => { saved.setOpenId(null); setOpen(entry.view) }}>Ansehen{' '}<span className="sr-only">({entry.title})</span></button>
                        : <button type="button" className="btn small secondary" onClick={() => onNavigate(entry.target)}>Zu {whereOf(entry)} →</button>}
                  </div>
                </Card>
              </li>
            ))}
          </ul>
        </section>
      ))}
      </>}
    </>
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
  // Gilt er fast überall, die Ausnahmen statt einer langen Aufzählung
  const without = REPORTS.flatMap((e) => (e.kind === 'report' && views.includes(e.view) ? [] : [`„${e.title}“`]))
  const where = without.length > 0 && without.length <= 3 && titles.length > without.length ? `allen Berichten außer ${andList(without)}` : andList(titles)
  const change = (next: typeof filter) => {
    setFilter(next)
    if (marksOf(next).length === 0) focusPageTitle()
  }
  return (
    <div className="grid gap-1 mb-3 no-print">
      <p className="muted text-s m-0">{`Gesetzte Filter, sie gelten in ${where}${every ? '' : ', soweit sie dort passen'}:`}</p>
      <FilterMarks panel={panel} marks={marks} value={toFilterValue(filter)} onReset={() => change(resetReportFilter(filter))} onChange={(v) => change(currentIfNone(fromFilterValue(filter, v)))} />
    </div>
  )
}
