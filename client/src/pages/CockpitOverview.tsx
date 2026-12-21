// Cockpit über alle Objekte (#700): je Objekt eine Zeile mit Zeitraum, Stand, offenen Punkten und nächster Frist,
// darunter „Demnächst fällig“ über alle Objekte und einmal die Erinnerung ans Backup. Nur ab dem zweiten Objekt
// erreichbar (Cockpit.tsx). Geladen werden je Objekt dieselben Antworten wie für sein Cockpit, nur für den Zeitraum, in
// dem es nach dem Wechsel stünde; gerechnet wird in propertyOverview.ts mit der Checkliste des Cockpits.
import { useCallback, useMemo, useState, type ReactNode } from 'react'
import type { CostItem, HeatingPlant, HeatingSettlementInfo, Meter, PrepaymentStepPlan, Property, Settings, Settlement, SettlementClaims, Tenancy, Unit, UpcomingDeadlines, UploadCoverage } from '../types'
import type { NavTarget } from '../nav'
import { useSectionJump, type JumpTarget } from '../focus'
import type { CockpitView } from '../cockpitView'
import type { Consumption } from '../cockpitChecklist'
import { api, loadErrorText } from '../api'
import { isFresh, useLoad } from '../useLoad'
import LoadGate from '../components/LoadGate'
import { localToday, periodView, type PeriodView } from '../periodForm'
import { usePeriod, usePeriodChoice, useSetCalendarYear, useSwitchTo } from '../period'
import { useProperty, withProperty } from '../property'
import { rulesOf } from '../../../shared/period.ts'
import { andList } from '../../../shared/wording.ts'
import { filesByItem } from '../receipts'
import { softBreak } from '../softBreak'
import { overviewRow, overviewSubtitle, sortByUrgency, splitQuiet, upcomingOfAll, type OverviewUpcomingRow, type PropertyLoad } from '../propertyOverview'
import { BACKUP_TARGET } from '../jumpTargets'
import PageHeader from '../components/PageHeader'
import Card from '../components/Card'
import Table from '../components/Table'
import { NoticeBox } from '../components/Notice'
import { AllUpcomingCard } from '../components/UpcomingCard'
import BackupReminder from '../components/BackupReminder'
import CockpitTabs, { cockpitOwnLabel } from '../components/CockpitTabs'
import DisclosureButton from '../components/DisclosureButton'
import { ArrearsCard, InboxCard } from '../components/OverviewExtraCards'
import { useToast } from '../components/feedback'

type Props = {
  settings: Settings | null
  onView: (view: CockpitView) => void
  // Das Cockpit des gewählten Objekts zeigen (nach dem Sprung aus einer Zeile)
  onShowOwn: () => void
  onNavigate: (tab: NavTarget, focus?: JumpTarget) => void
  // Ein Sprung zur Karte „Mietrückstände“ (#1099, aus der Seite „Auswertungen“)
  focus?: JumpTarget | null
  onFocusDone?: () => void
  // Was auf jeder Ansicht des Cockpits steht (Frage zu Updates, Hinweis aufs Programmfenster)
  children?: ReactNode
}

const BADGE = { overdue: 'badge red', open: 'badge', info: 'badge gray' } as const

// Der Bestand eines Objekts für seinen Zeitraum, mit denselben Abrufen wie sein Cockpit (Cockpit.tsx). Scheitert die
// Abrechnung oder eine Liste, steht der Satz des Servers in der Zeile; ohne Heizung, Fristen, offene Posten oder den Plan
// der Übernahme bleibt die Zeile, wie im Cockpit des Objekts.
async function loadProperty(property: Property, view: PeriodView, signal: AbortSignal): Promise<PropertyLoad> {
  const at = (path: string) => withProperty(path, property.id)
  try {
    const [settlement, costItems, meters, consumption, units, tenancies, heatingList, plants, upcoming, claims] = await Promise.all([
      api<Settlement>(at(`/api/settlement/${view.param}`), { signal }),
      api<CostItem[]>(at('/api/costItems'), { signal }),
      api<Meter[]>(at('/api/meters'), { signal }),
      api<Consumption[]>(at(`/api/consumption/${view.param}`), { signal }),
      api<Unit[]>(at('/api/units'), { signal }),
      api<Tenancy[]>(at('/api/tenancies'), { signal }),
      api<HeatingSettlementInfo[]>(at('/api/heating-settlements'), { signal }).catch(() => []),
      api<HeatingPlant[]>(at('/api/heating-plants'), { signal }).catch(() => []),
      api<UpcomingDeadlines>(at('/api/upcoming'), { signal }).then((u) => (u && Array.isArray(u.items) ? u : null), () => null),
      api<SettlementClaims>(at('/api/settlement-claims'), { signal }).then((c) => (c && Array.isArray(c.claims) ? c : null), () => null),
    ])
    // #762: der Plan von „In die Staffel übernehmen“ nur nach dem Versand mit Anschreiben, wie im Cockpit; nur lesend
    const steps = settlement.closed?.sentAt && settlement.letters
      ? await api<PrepaymentStepPlan>(at(`/api/settlement/${view.param}/prepayment-steps/plan`), { method: 'POST', body: JSON.stringify({}), signal })
        .then((p) => (Array.isArray(p?.items) ? p.items : null), () => null)
      : null
    // Archiviert (#802): was beim Archivieren offen blieb, für die Zeile „<Objekt> (archiviert): n Dinge offen“
    const archiveOpen = property.archivedOn
      ? await api<{ items: unknown[] }>(`/api/properties/${property.id}/archive-check`, { signal }).then((r) => (Array.isArray(r?.items) ? r.items.length : null), () => null)
      : undefined
    return { property, view, data: { settlement, costItems, meters, consumption, units, tenancies, heatingList, plants, upcoming, claims, steps, ...(archiveOpen !== undefined ? { archiveOpen } : {}) }, error: null }
  } catch (e) {
    if (signal.aborted) throw e
    return { property, view, data: null, error: loadErrorText(e) }
  }
}

export default function CockpitOverview({ settings, onView, onShowOwn, onNavigate, focus, onFocusDone, children }: Props) {
  const { properties, property } = useProperty()
  const choice = usePeriodChoice()
  const { label: periodLabel } = usePeriod()
  const switchTo = useSwitchTo()
  const toast = useToast()
  const [loads, setLoads] = useState<PropertyLoad[] | null>(null)
  const [uploads, setUploads] = useState<UploadCoverage[] | null>(null)

  // Alle Objekte zugleich; jedes für den Zeitraum, in dem sein Cockpit nach dem Wechsel stünde (seine eigenen Regeln).
  const fetchAll = useCallback((signal: AbortSignal) => {
    const today = localToday()
    return Promise.all([
      Promise.all(properties.map((p) => loadProperty(p, periodView(rulesOf(p), choice, today), signal))),
      // Die Dateien im Belegordner, damit „Belege vollständig“ dasselbe sagt wie im Cockpit des Objekts (#170); nur Datei
      // und gebuchte Positionen (#1079: die ganze Liste kostete bei 50 Objekten 12,7 MB)
      api<UploadCoverage[]>('/api/uploads?fields=coverage', { signal }).catch(() => null),
    ]).then(([list, files]) => {
      if (signal.aborted) return
      setLoads(list)
      setUploads(files)
    })
  }, [properties, choice])
  const { state: loadState, retry } = useLoad(fetchAll)
  // Die Karte steht im LoadGate, also erst nach dem ersten Laden
  const jumpAt = useSectionJump(focus, ['rentArrears'], loadState.phase === 'ready', onFocusDone)

  const rows = useMemo(() => {
    if (!loads) return []
    const shared = {
      settings, today: localToday(), nowMs: Date.now(),
      uploadFiles: uploads ? new Set(uploads.map((u) => u.file)) : null,
      bookedFiles: uploads ? filesByItem(uploads) : new Map<string, string[]>(),
    }
    return sortByUrgency(loads.map((l) => overviewRow(l, shared)))
  }, [loads, uploads, settings])
  // Was nichts offen hat, steht eingeklappt unter den übrigen (#991, Schritt 6)
  const { busy, quiet } = useMemo(() => splitQuiet(rows), [rows])
  const [showQuiet, setShowQuiet] = useState(false)
  const shownRows = busy.length === 0 || showQuiet ? rows : busy
  const upcoming = useMemo(() => (loads ? upcomingOfAll(loads) : null), [loads])

  // Der Wechsel in ein anderes Objekt wird gesagt: Die Seitenleiste zeigt ihn, eine Mitteilung nennt ihn.
  const announce = useCallback((id: string, name: string) => {
    if (id !== property?.id) toast(`Objekt gewechselt: „${name}“`, 'info')
  }, [property?.id, toast])
  const openCockpit = useCallback(async (id: string, name: string) => {
    if (!(await switchTo(id, undefined))) return
    announce(id, name)
    onShowOwn()
    window.scrollTo(0, 0)
  }, [switchTo, announce, onShowOwn])
  // Mietrückstände und Belege: in das Objekt (und den Zeitraum), dann auf die Seite (#991, Schritt 6)
  const setCalendarYear = useSetCalendarYear()
  const goTo = useCallback(async (id: string, name: string, tab: NavTarget, periodKey?: string, calendarYear?: number) => {
    if (!(await switchTo(id, periodKey))) return
    if (calendarYear !== undefined) setCalendarYear(calendarYear)
    announce(id, name)
    onNavigate(tab)
  }, [switchTo, setCalendarYear, announce, onNavigate])
  // Wie im Cockpit des Objekts: erst in den Zeitraum des Eintrags, dann an seine Stelle; hier zuvor in sein Objekt.
  const follow = useCallback(async (row: OverviewUpcomingRow) => {
    if (!(await switchTo(row.propertyId, row.action.period))) return
    announce(row.propertyId, row.propertyName)
    onNavigate(row.action.tab, row.action.focus)
  }, [switchTo, announce, onNavigate])

  return (
    <>
      <PageHeader context="none" title="Cockpit" subtitle={loadState.phase === 'failed' ? undefined : overviewSubtitle(rows, !isFresh(loadState))} />
      <CockpitTabs view="all" own={cockpitOwnLabel(property?.name, periodLabel)} onChange={onView}>
      {children}

      <LoadGate state={loadState} retry={retry} what="den Stand aller Objekte">
      <Card title="Stand je Objekt">
        <p className="muted">
          Je Objekt der Zeitraum seines Cockpits mit denselben Prüfungen wie dort, das Dringendste zuerst.
        </p>
      <Table className="stacked" aria-label="Stand je Objekt">
          <thead>
            <tr>
              <th>Objekt</th>
              <th>Zeitraum</th>
              <th>Stand</th>
              <th>Offene Punkte</th>
              <th>Nächste Frist</th>
              <th><span className="sr-only">Aktion</span></th>
            </tr>
          </thead>
          <tbody>
            {shownRows.map((r) => (
              <tr key={r.propertyId} data-row={r.propertyId}>
                <td data-label="Objekt">
                  {softBreak(r.name)}
                  {r.propertyId === property?.id && <div className="muted cell-sub">gewähltes Objekt</div>}
                  {r.archived && <div className="muted cell-sub">{r.archived}</div>}
                </td>
                <td data-label="Zeitraum">
                  {r.periodLabel}
                  <div className="muted cell-sub">{r.periodKind}</div>
                </td>
                {r.error !== null ? (
                  <td colSpan={3} data-label="Stand" className="text-red">{r.error}</td>
                ) : (
                  <>
                    <td data-label="Stand"><span className={r.stateBadge}>{r.stateText}</span></td>
                    <td data-label="Offene Punkte">
                      {r.open === null ? '–' : r.open === 0 ? 'nichts offen' : `${r.open} offen`}
                      {r.openTitles.length > 0 && <div className="muted cell-sub">{andList(r.openTitles)}</div>}
                    </td>
                    <td data-label="Nächste Frist">
                      {r.next ? (
                        <>
                          <span className={BADGE[r.next.level]}>{r.next.levelText}</span>{' '}{r.next.title}
                          <div className="muted cell-sub">{r.next.when}</div>
                        </>
                      ) : 'keine'}
                    </td>
                  </>
                )}
                <td className="actions no-print">
                  {/* Der Name steht für Vorleser dahinter (WCAG 2.5.3: der Name beginnt mit dem sichtbaren Wort). */}
                  <button type="button" className="btn small secondary" onClick={() => void openCockpit(r.propertyId, r.name)}>Cockpit öffnen{' '}<span className="sr-only">{r.name}</span></button>
                </td>
              </tr>
            ))}
          </tbody>
        </Table>
        {busy.length > 0 && quiet.length > 0 && (
          <DisclosureButton open={showQuiet} onToggle={() => setShowQuiet((v) => !v)} className="btn ghost small"
            closedLabel={quiet.length === 1 ? '1 Objekt ohne offene Punkte anzeigen' : `${quiet.length} Objekte ohne offene Punkte anzeigen`}
            openLabel={quiet.length === 1 ? 'Objekt ohne offene Punkte ausblenden' : 'Objekte ohne offene Punkte ausblenden'} />
        )}
      </Card>

      <AllUpcomingCard upcoming={upcoming} currentId={property?.id} onAction={(row) => void follow(row)} />
      <ArrearsCard jump={jumpAt('rentArrears')} properties={properties} currentId={property?.id} onGo={(id, name, tab, key, year) => void goTo(id, name, tab, key, year)} />
      <InboxCard properties={properties} onGo={(id, name, tab, key) => void goTo(id, name, tab, key)} />

      {rows.length > 0 && rows.every((r) => r.error !== null) && (
        <NoticeBox level="error" action="Der Stand der Objekte ließ sich nicht laden." />
      )}
      </LoadGate>

      {/* Die Erinnerung ans Backup steht einmal, nicht je Objekt */}
      <BackupReminder onOpen={() => onNavigate('einstellungen', BACKUP_TARGET)} />
      </CockpitTabs>
    </>
  )
}
