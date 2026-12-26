// Übersicht über alle Objekte im Cockpit (#700): je Objekt eine Zeile und „Demnächst fällig“ über alle. Ohne DOM
// prüfbar (propertyOverview.test.ts). **Keine eigene Regel**: Die offenen Punkte sind die der Checkliste des Objekts
// (cockpitChecklist.ts), die Fristen die Einträge des Servers mit den Texten aus upcomingView.ts. Hier steht nur, wie
// beides je Objekt zu einer Zeile wird.
import { settlementDispatch } from './dispatchView'
import { archiveCockpitLine } from './archiveForm'
import type { Property, Settings, Settlement, UpcomingDeadline, UpcomingDeadlines } from './types'
import type { PeriodView } from './periodForm'
import { checklistSummary, cockpitChecklist, isFreshPeriod, yearItemsOf, type ChecklistInput } from './cockpitChecklist'
import { SENT_CHECK } from './cockpitChecks'
import { sentAtRefusal } from './sentAtStep'
import { upcomingEntries, type UpcomingRow } from './upcomingView'
import { andList } from '../../shared/wording.ts'
import { compareText } from '../../shared/apportion.ts'
import { compareName } from '../../shared/compareName.ts'

// Was die Übersicht je Objekt lädt: dieselben Antworten wie das Cockpit des Objekts, für seinen eigenen Zeitraum.
export type PropertyData = Pick<ChecklistInput, 'units' | 'tenancies' | 'costItems' | 'meters' | 'consumption' | 'heatingList' | 'plants' | 'steps' | 'claims'> & {
  settlement: Settlement
  // `null`, wenn der Abruf scheiterte; dann fehlen nur die Fristen dieses Objekts
  upcoming: UpcomingDeadlines | null
  // Archiviert (#802, Entwurf 15): Zahl der offenen Punkte aus `GET /api/properties/:id/archive-check`; fehlt sonst
  archiveOpen?: number | null
}
// Der Bestand eines Objekts oder der Satz, warum er sich nicht lesen ließ
export type PropertyLoad = { property: Property; view: PeriodView; data: PropertyData | null; error: string | null }
// Was für alle Objekte gleich ist
export type OverviewShared = Pick<ChecklistInput, 'uploadFiles' | 'bookedFiles' | 'today'> & { settings: Settings | null }

// `fresh`: im Zeitraum ist nichts erfasst (das Cockpit zeigt dann den ersten Schritt statt der Checkliste).
export type OverviewState = 'fresh' | 'draft' | 'closed' | 'sent'
const STATE_TEXT: Record<OverviewState, string> = { fresh: 'noch nichts erfasst', draft: 'Entwurf', closed: 'abgeschlossen', sent: 'versendet' }

export type OverviewRow = {
  // „<Objekt> (archiviert): n Dinge offen“ (#802), sonst null
  archived: string | null
  // Was beim Archivieren offen blieb (Zahl aus `archiveOpen`); zählt für die Dringlichkeit wie offene Punkte
  archiveOpen: number
  propertyId: string
  name: string
  // „Abrechnungsjahr“ oder „Abrechnungszeitraum“, und der Zeitraum des Objekts selbst
  periodKind: string
  periodLabel: string
  state: OverviewState | null
  stateText: string
  // Ein Versanddatum, das zu prüfen ist, steht neutral statt grün (#337), wie im Cockpit des Objekts.
  stateBadge: string
  // Zahl und Titel der offenen Punkte der Checkliste; `null` ohne Checkliste (nichts erfasst, nicht lesbar)
  open: number | null
  openTitles: string[]
  // Die nächste Frist mit Datum, in den Worten von „Demnächst fällig“
  next: Pick<UpcomingRow, 'level' | 'levelText' | 'title' | 'when'> | null
  // Der Tag dieser Frist (ISO), für die Reihenfolge nach Dringlichkeit
  nextDate: string | null
  error: string | null
}

export const nameOf = (property: Pick<Property, 'name'>): string => property.name || 'Ohne Namen'

// Die Einträge, die eine Frist mit Datum sind: Die Kaution hat keine (ihr Tag ist der Auszug), und was nur zur
// Kenntnis dasteht, ist nichts, was der Vermieter versäumen kann.
const isDeadline = (row: UpcomingRow, item: UpcomingDeadline): boolean => item.kind !== 'deposit' && item.kind !== 'openObjection' && item.kind !== 'unreadableDay' && row.level !== 'info'

export function overviewRow(load: PropertyLoad, shared: OverviewShared): OverviewRow {
  const { property, view, data } = load
  const archived = property.archivedOn ? archiveCockpitLine(nameOf(property), load.data?.archiveOpen ?? 0) : null
  const archiveOpen = property.archivedOn ? load.data?.archiveOpen ?? 0 : 0
  const base = { propertyId: property.id, name: nameOf(property), archived, archiveOpen, periodKind: view.switcherLabel, periodLabel: view.label }
  if (!data) return { ...base, state: null, stateText: 'nicht lesbar', stateBadge: 'badge red', open: null, openTitles: [], next: null, nextDate: null, error: load.error ?? 'Der Stand ließ sich nicht laden.' }
  const { settlement, upcoming } = data
  const today = upcoming?.today ?? shared.today
  const fresh = isFreshPeriod(settlement, yearItemsOf({ costItems: data.costItems, view, plants: data.plants }).length)
  const checks = cockpitChecklist({ ...data, ...shared, property, view })
  const { openTitles } = checklistSummary(checks)
  // #699: „versendet“ erst, wenn jeder Mieter seine Abrechnung hat; dann zählt das späteste Datum.
  const dispatch = settlementDispatch(settlement)
  const sentAt = dispatch?.complete ? dispatch.last : null
  const state: OverviewState = fresh ? 'fresh' : sentAt ? 'sent' : settlement.closed ? 'closed' : 'draft'
  const stateBadge = state === 'sent'
    ? (sentAt && sentAtRefusal(sentAt, settlement.period.to, shared.today) ? 'badge' : 'badge green')
    : state === 'closed' ? 'badge' : 'badge gray'

  // Die Frist des Zeitraums der Zeile, wenn der Server sie nicht ohnehin nennt (er nennt sie erst 90 Tage vorher):
  // derselbe Eintrag wie in „Demnächst fällig“, mit der Frist der Abrechnung. Nur solange die Checkliste den Versand
  // als offen führt; ohne Abrechnung (nur Pauschalen) und im leeren Zeitraum gibt es keine Frist zu nennen.
  const items: UpcomingDeadline[] = [...(upcoming?.items ?? [])]
  const sendOpen = checks.some((c) => c.title === SENT_CHECK && c.level !== 'gruen')
  if (!fresh && !sentAt && sendOpen && settlement.deadline && !items.some((i) => i.kind === 'settlement' && i.heating === undefined && i.period === view.key)) {
    items.push({ kind: 'settlement', id: `settlement:${view.key}`, date: settlement.deadline, period: view.key, label: view.label, closed: !!settlement.closed, ...(dispatch?.partly ? { missing: dispatch.missing.map((t) => t.tenantName) } : {}) })
  }
  const first = upcomingEntries({ today, until: upcoming?.until ?? today, items })
    .filter((x) => isDeadline(x.row, x.item))
    .sort((a, b) => (a.item.date < b.item.date ? -1 : a.item.date > b.item.date ? 1 : 0))[0]
  const next = first?.row ?? null

  return {
    ...base, state, stateText: dispatch?.partly && state === 'closed' ? 'teilweise versendet' : STATE_TEXT[state], stateBadge,
    open: fresh ? null : openTitles.length, openTitles: fresh ? [] : openTitles,
    next: next && { level: next.level, levelText: next.levelText, title: next.title, when: next.when },
    nextDate: first?.item.date ?? null,
    error: null,
  }
}

// Reihenfolge nach Dringlichkeit (#991, Schritt 6): abgelaufene Frist, nicht lesbar, offene Frist, offene Punkte ohne
// Frist, der Rest; innerhalb davon die nächste Frist zuerst, dann der Name. Ruhig ist ein Objekt ohne offene Punkte, ohne
// Frist, die etwas verlangt, und ohne Fehler; es steht eingeklappt darunter.
const urgency = (r: OverviewRow): number =>
  r.next?.level === 'overdue' ? 0 : r.error !== null ? 1 : r.next?.level === 'open' ? 2 : (r.open ?? 0) > 0 || r.archiveOpen > 0 ? 3 : 4
export function sortByUrgency(rows: readonly OverviewRow[]): OverviewRow[] {
  const day = (r: OverviewRow): string => r.nextDate ?? '9999-12-31'
  return [...rows].sort((a, b) => urgency(a) - urgency(b) || compareText(day(a), day(b)) || compareName(a.name, b.name))
}
export function splitQuiet(rows: readonly OverviewRow[]): { busy: OverviewRow[]; quiet: OverviewRow[] } {
  const quiet = (r: OverviewRow): boolean => urgency(r) === 4
  return { busy: rows.filter((r) => !quiet(r)), quiet: rows.filter(quiet) }
}

// „Demnächst fällig“ über alle Objekte: die Einträge jedes Objekts, nach Tag geordnet (wie der Server je Objekt: Tag,
// Art, Kennung; bei Gleichstand in der Reihenfolge der Objekte), jede Zeile mit ihrem Objekt.
// `propertyIds`: ein Darlehen mehrerer Objekte (#1148); der Knopf bleibt im gewählten, wenn es beteiligt ist.
export type OverviewUpcomingRow = UpcomingRow & { key: string; propertyId: string; propertyName: string; propertyIds?: readonly string[] }
export type OverviewUpcoming = { today: string; until: string; rows: OverviewUpcomingRow[] }

export function upcomingOfAll(loads: readonly PropertyLoad[]): OverviewUpcoming | null {
  const lists = loads.flatMap((l) => (l.data?.upcoming ? [{ property: l.property, list: l.data.upcoming }] : []))
  const [first] = lists
  if (!first) return null
  // Ein eigener Termin für alle Objekte (#801, PR 4) steht in der Liste jedes Objekts; hier nur einmal, beim ersten.
  const shared = new Set<string>()
  const all = lists.flatMap(({ property, list }, order) => {
    return upcomingEntries(list).flatMap(({ row, item }): { item: UpcomingDeadline; order: number; row: OverviewUpcomingRow }[] => {
      if ((item.kind === 'custom' || (item.kind === 'unreadableDay' && item.about === 'custom')) && item.allProperties) {
        if (shared.has(item.id)) return []
        shared.add(item.id)
        return [{ item, order, row: { ...row, key: `all:${row.id}`, propertyId: property.id, propertyName: 'Alle Objekte' } }]
      }
      if (item.kind === 'loanFixedRate' || (item.kind === 'unreadableDay' && item.about === 'loan')) {
        if (shared.has(item.id)) return []
        shared.add(item.id)
        const names = loads.filter((l) => item.propertyIds.includes(l.property.id)).map((l) => nameOf(l.property))
        return [{ item, order, row: { ...row, key: `loan:${row.id}`, propertyId: property.id, propertyName: andList(names), propertyIds: item.propertyIds } }]
      }
      return [{ item, order, row: { ...row, key: `${property.id}:${row.id}`, propertyId: property.id, propertyName: nameOf(property) } }]
    })
  })
  const text = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0)
  all.sort((a, b) => text(a.item.date, b.item.date) || text(a.item.kind, b.item.kind) || a.order - b.order || text(a.item.id, b.item.id))
  return { today: first.list.today, until: first.list.until, rows: all.map((x) => x.row) }
}

// Die Zeile unter der Überschrift: wie viele Objekte offene Punkte oder eine abgelaufene Frist haben.
export function overviewSubtitle(rows: readonly OverviewRow[], loading: boolean): string {
  if (loading) return 'Lade den Stand aller Objekte …'
  const overdue = rows.filter((r) => r.next?.level === 'overdue').length
  const open = rows.filter((r) => (r.open ?? 0) > 0).length
  const objects = (n: number): string => (n === 1 ? '1 Objekt' : `${n} Objekten`)
  if (overdue > 0) return `Bei ${objects(overdue)} ist eine Frist abgelaufen.`
  if (open > 0) return `Bei ${objects(open)} sind noch Punkte offen.`
  return 'Bei keinem Objekt ist etwas offen.'
}
