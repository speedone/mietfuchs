// Reiter „Anstehend“ der Seite „Ausstattung & Wartung“ (#801, PR 4, Entwurf 5.3, 9.2; Entwurf 2026-12-05 9.2): die
// Prüfpflichten des Objekts in Gruppen, je mit Rechtsgrundlage, und die eigenen Termine. Oben nur, was jetzt oder in den
// nächsten 90 Tagen ansteht, und jede offene Angabe (ohne Termin, Datum fehlt, Trifft das zu?); „Später“, „Sache der
// Gemeinschaft“, „Sache der Mieter“, „Zur Information“ und Ausgeschaltetes eingeklappt darunter (`splitDutyGroups`). „Einstellen“ öffnet DutySettingsDrawer, ein Termin ReminderDrawer.
// „Liste | Jahresplan“ (Entwurf 9.3) schaltet die Pflichten zwischen Gruppen und Jahresplan (YearPlan.tsx); die Wahl
// merkt der Browser (`YEAR_PLAN_VIEW_KEY`), Voreinstellung Liste. Eigene Termine und Kalender stehen in beiden Ansichten,
// gedruckt wird mit „Jahresplan drucken“ nur der Plan. Erledigte eigene Termine stehen eingeklappt unter den offenen (#1221).
// Ein Sprung aus „Demnächst fällig“ (`focus`) öffnet die Prüfung bzw. den Termin. Gruppen und Texte in dutyView.ts.
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { api } from '../api'
import { ActionMenu } from '../components/ActionMenu'
import DisclosureButton from '../components/DisclosureButton'
import Card from '../components/Card'
import { CalendarFileCard } from '../components/CalendarCards'
import DutySettingsDrawer from '../components/DutySettingsDrawer'
import { NoticeBox } from '../components/Notice'
import EmptyState from '../components/EmptyState'
import LoadGate from '../components/LoadGate'
import ReminderDrawer from '../components/ReminderDrawer'
import Table from '../components/Table'
import TableTools, { groupedRows, SortHeader } from '../components/TableTools'
import Term from '../components/Term'
import { DUTY_LEVEL_TEXT, DUTY_SOON_DAYS, dutyGroups, reminderRows, type DutyGroupKey, type DutyLevel, type DutyRow, type ReminderRow } from '../dutyView'
import { useOptionalProperty, withProperty } from '../property'
import type { DutyListItem } from '../../../shared/maintenance/duties.ts'
import type { CustomReminder, Damage, Equipment, Unit } from '../../../shared/types.ts'
import { dutyDoneByWork } from '../../../shared/works.ts'
import { useLoad } from '../useLoad'
import { PlaceName } from '../tenancyFileContext'
import { dutyTableRows, dutyTableSpec, mergeDuties, reminderAbout, reminderTableSpec, shownDutyGroups, type DutyCard, type DutyTableRow } from '../maintenanceTable'
import { splitDutyGroups } from '../maintenanceView'
import { showsTools } from '../tableView'
import { usePinned, useTableView, type TableView } from '../useTableView'
import YearPlan from '../components/YearPlan'
import { YEAR_PLAN_VIEW_KEY, readYearPlanView, type YearPlanView } from '../yearPlan'
import type { WorkEntry } from '../../../shared/types.ts'

const VIEW_LABELS: Record<YearPlanView, string> = { list: 'Liste', plan: 'Jahresplan' }
function storedPlanView(): YearPlanView {
  try { return readYearPlanView(localStorage) } catch { return 'list' }
}

const NO_PINS: readonly string[] = []
const NO_DAMAGES: readonly Damage[] = []
const BADGE: Record<DutyLevel, string> = { overdue: 'badge red', open: 'badge', info: 'badge gray', neutral: '' }

type Editing = { kind: 'duty'; item: DutyListItem } | { kind: 'reminder'; reminder: CustomReminder | null }
export type WartungFocus = { kind: 'duty' | 'reminder' | 'row'; id: string } | { kind: 'done'; ids: string[] } | { kind: 'group'; key: DutyGroupKey }

export default function WartungPruefungen({ propertyId, units, equipment, multipleProperties, stamp, focus, onFocusDone, onWork, onDocument, onDone, onEquipment, works = [], onOpenWork, newReminder = 0, pins, damages = NO_DAMAGES, onOpenDamage, onDamageWork, onRemindersChanged }: {
  propertyId: string | null
  units: readonly Unit[]
  equipment: readonly Equipment[]
  multipleProperties: boolean
  // ändert sich, wenn sich die Ausstattung geändert hat; dann rechnet der Server die Pflichten neu
  stamp: number
  focus: WartungFocus | null
  onFocusDone: () => void
  // „Arbeit anlegen“ und „Dokument anlegen“ an einer Prüfung (PR 5, E27); die Seite öffnet das Fenster.
  onWork?: (item: DutyListItem) => void
  onDocument?: (item: DutyListItem) => void
  // „Erledigt eintragen“ (Praxisrunde A): eine Prüfung oder eine zusammengefasste Zeile; die Seite öffnet die Arbeit.
  onDone?: (items: DutyListItem[]) => void
  // Ohne Prüfungen: in den Reiter „Geräte“, denn die Prüfungen ergeben sich aus der Ausstattung.
  onEquipment?: () => void
  // Erledigte Arbeiten für den Jahresplan; ein Haken öffnet die Arbeit.
  works?: readonly WorkEntry[]
  onOpenWork?: (work: WorkEntry) => void
  // „+ Termin anlegen“ steht im Seitenkopf (Bedienwege #991, wie die anderen Reiter); jede neue Zahl öffnet das Fenster
  newReminder?: number
  // Eben Gespeichertes aus den Fenstern der Seite bleibt zu sehen
  pins?: readonly string[]
  // Meldungen und Schäden für die Termine dazu (#1224), mit dem Weg dorthin und zur Arbeit; die Seite öffnet das Fenster
  damages?: readonly Damage[]
  onOpenDamage?: (damage: Damage) => void
  onDamageWork?: (damage: Damage) => void
  // Ein Termin wurde gespeichert, erledigt oder gelöscht: Die Seite zeigt ihn auch an der Meldung.
  onRemindersChanged?: () => void
}) {
  const [planView, setPlanViewState] = useState<YearPlanView>(storedPlanView)
  // Ein Sprung zur Gruppe zeigt die Liste, ohne die gemerkte Wahl zu ändern (Durchsicht M3); erst die nächste Wahl gilt.
  const [listForJump, setListForJump] = useState(false)
  const shownView: YearPlanView = listForJump ? 'list' : planView
  const [groupJump, setGroupJump] = useState<DutyGroupKey | null>(null)
  const [rowJump, setRowJump] = useState<string | null>(null)
  const setPlanView = (v: YearPlanView) => {
    setListForJump(false)
    setPlanViewState(v)
    try { localStorage.setItem(YEAR_PLAN_VIEW_KEY, v) } catch { /* ohne Speicher gilt die Wahl, solange die Seite offen ist */ }
  }
  const [duties, setDuties] = useState<{ today: string; items: DutyListItem[] } | null>(null)
  const [reminders, setReminders] = useState<CustomReminder[] | null>(null)
  const [editing, setEditing] = useState<Editing | null>(null)
  useEffect(() => { if (newReminder > 0) setEditing({ kind: 'reminder', reminder: null }) }, [newReminder])
  const [notice, setNotice] = useState('')
  const [saved, setSaved] = useState<readonly string[]>([])
  // Von Hand aufgeklappte Gruppen; zugeklappte fehlen auf dem Blatt, und es sagt das.
  const [unfolded, setUnfolded] = useState<ReadonlySet<string>>(new Set())
  const [doneOpen, setDoneOpen] = useState(false)
  const doneSummary = useRef<HTMLElement>(null)
  const justSaved = useRef<string | null>(null)
  const propertyName = useOptionalProperty()?.properties.find((p) => p.id === propertyId)?.name ?? ''

  const fetchAll = useCallback(async (signal: AbortSignal) => {
    // `stamp` steht nur in den Abhängigkeiten: nach einer Änderung der Ausstattung neu laden
    const [d, r] = await Promise.all([
      api<{ today: string; items: DutyListItem[] }>(withProperty('/api/duties', propertyId), { signal }),
      api<CustomReminder[]>(withProperty('/api/custom-reminders', propertyId), { signal }),
    ])
    if (signal.aborted) return
    setDuties(d)
    setReminders(r)
  }, [propertyId, stamp])
  const { state, retry, reload } = useLoad(fetchAll)

  const groups = useMemo(() => (duties ? dutyGroups(duties.items, duties.today) : []), [duties])
  // Suche, Filter und Gruppen über alle Karten (#1139). Die Schwelle zählt, was dasteht: Rauchwarnmelder in sechs Wohnungen
  // sind eine Zeile, und ein kleines Haus behält seinen ruhigen Reiter (`dutyView`).
  const dutyRows = useMemo(() => dutyTableRows(groups), [groups])
  const found = useTableView({ id: 'pruefungen', rows: dutyRows, spec: dutyTableSpec })

  // Sprung aus „Demnächst fällig“: öffnen, sobald die Daten da sind. Gibt es das Ziel nicht mehr, sagt es eine Meldung
  // wie bei den Belegen (Durchsicht K6).
  useEffect(() => {
    if (!focus || !duties || !reminders) return
    if (focus.kind === 'group') {
      // Sammelzeile des Cockpits (Durchsicht S1): zur Überschrift der Gruppe, in der Liste; der Fokus folgt nach dem Zeichnen.
      setListForJump(true)
      found.reveal()
      found.setGroup(null)
      setGroupJump(focus.key)
    } else if (focus.kind === 'row') {
      // Zusammengefasste Zeile einer Akte (#1168): zu ihr, in der Liste; gibt es die Prüfung nicht mehr, sagt es die Meldung.
      const known = duties.items.some((i) => i.id === focus.id)
      if (known) { setListForJump(true); found.show(focus.id); found.setGroup(null); setRowJump(focus.id) }
      setNotice(known ? '' : 'Diese Prüfung gibt es nicht mehr, etwa weil das Gerät ausgebaut ist oder die Prüfung nicht mehr zutrifft.')
    } else if (focus.kind === 'done') {
      // „Erledigt eintragen“ aus dem Cockpit: die Arbeit für die Prüfungen, die es noch gibt.
      const items = duties.items.filter((i) => i.equipmentId !== null && focus.ids.includes(i.id))
      if (items.length > 0) onDone?.(items)
      setNotice(items.length > 0 ? '' : 'Diese Prüfung gibt es nicht mehr, etwa weil das Gerät ausgebaut ist oder die Prüfung nicht mehr zutrifft.')
    } else if (focus.kind === 'duty') {
      const item = duties.items.find((i) => i.id === focus.id)
      if (item?.equipmentId) { found.show(item.id); setEditing({ kind: 'duty', item }) }
      setNotice(item?.equipmentId ? '' : 'Diese Prüfung gibt es nicht mehr, etwa weil das Gerät ausgebaut ist oder die Prüfung nicht mehr zutrifft.')
    } else {
      const reminder = reminders.find((r) => r.id === focus.id)
      if (reminder) { reminderView.show(reminder.id); if (reminder.doneOn !== null) setDoneOpen(true); setEditing({ kind: 'reminder', reminder }) }
      setNotice(reminder ? '' : 'Diesen Termin gibt es nicht mehr. Wurde er gelöscht, holt ihn der Verlauf zurück.')
    }
    onFocusDone()
  }, [focus, duties, reminders, onFocusDone, onDone])

  // Nach dem Zeichnen der Liste: zur Überschrift der Gruppe; gibt es sie nicht mehr, bleibt der Reiter oben. Eine
  // eingeklappte Gruppe klappt vorher auf.
  useEffect(() => {
    if (groupJump === null || shownView !== 'list') return
    const fold = document.querySelector<HTMLDetailsElement>(`details[data-duty-fold="${groupJump}"]`)
    if (fold) fold.open = true
    const heading = document.querySelector<HTMLElement>(`[data-duty-group="${groupJump}"] h2, [data-duty-group="${groupJump}"] h3`)
    if (heading) {
      heading.setAttribute('tabindex', '-1')
      heading.scrollIntoView?.({ block: 'start' })
      heading.focus()
    }
    setGroupJump(null)
  }, [groupJump, shownView])

  const today = duties?.today ?? ''
  const dutyView = { ...found, tools: showsTools(groups.reduce((n, g) => n + g.bundles.length, 0), found.state, false) }
  const grouped = found.groups()
  // Eingegrenzt oder umgruppiert steht alles offen da: Ein Treffer unter „Später (7)“ bliebe sonst verborgen.
  const plain = !found.result.narrowed && grouped === null
  const cards = shownDutyGroups(groups, found.rows, found.isShown, grouped)
  const { folded } = splitDutyGroups(groups)
  const foldedKeys = new Set<string>(plain ? folded.map((f) => f.group.key) : [])
  const top = cards.filter((c) => !foldedKeys.has(c.key))
  // Vor jedem Fenster festgehalten: Danach passt die Prüfung vielleicht nicht mehr zum Filter, und der Fokus kommt zurück.
  const held = <A,>(open: ((a: A) => void) | undefined, ids: (a: A) => string[]) => open && ((a: A) => { ids(a).forEach(found.pin); open(a) })
  const oneId = (item: DutyListItem) => [item.id]
  const dutyCard = (g: DutyCard) => (
    <DutyGroupCard key={g.key} group={g} view={found} propertyId={propertyId} onSet={(item) => { found.pin(item.id); setEditing({ kind: 'duty', item }) }}
      onWork={held(onWork, oneId)} onDocument={held(onDocument, oneId)} onDone={held(onDone, (items) => items.map((i) => i.id))} />
  )
  const reminderList = useMemo(() => (reminders && duties ? reminderRows(reminders, duties.today, {
    units: new Map(units.map((u) => [u.id, u.name])),
    equipment: new Map(equipment.map((e) => [e.id, e.label])),
    damages,
  }) : []), [reminders, duties, units, equipment, damages])
  const reminderView = useTableView({ id: 'termine', rows: reminderList, spec: reminderTableSpec })
  usePinned(reminderView, saved)
  usePinned(reminderView, pins ?? NO_PINS)
  usePinned(found, pins ?? NO_PINS)
  // Erledigte für sich, solange nichts eingegrenzt oder gruppiert ist (#1221); sonst stehen Treffer aus beiden offen da.
  const splitReminders = !reminderView.result.narrowed && reminderView.groups() === null && reminderList.some((r) => r.done)
  const doneReminders = splitReminders ? reminderView.rows.filter((r) => r.done) : []
  const listedReminders = splitReminders ? reminderView.rows.filter((r) => !r.done) : reminderView.rows
  // Auf dem Blatt wie oben: Zugeklapptes fehlt und wird genannt; ist nichts offen, ist alles darauf.
  const doneClosed = splitReminders && !doneOpen && listedReminders.length > 0
  const reminderSheet = !splitReminders ? {} : doneClosed
    ? { sections: [{ title: null, rows: listedReminders }], leftOut: `Erledigt: ${doneReminders.length} ${doneReminders.length === 1 ? 'Termin' : 'Termine'}` }
    : { sections: [{ title: 'Offen', rows: listedReminders }, { title: 'Erledigt', rows: doneReminders }] }
  // Eben erledigt rückt die Zeile unter „Erledigt“; der Fokus ginge mit ihrem Knopf verloren.
  useEffect(() => {
    const id = justSaved.current
    justSaved.current = null
    if (id !== null && document.activeElement === document.body && reminders?.some((r) => r.id === id && r.doneOn !== null)) doneSummary.current?.focus()
  }, [reminders])
  const renderReminder = (r: ReminderRow) => (
    <tr key={r.id} data-reminder={r.id} {...reminderView.rowProps(r.id, r.done ? 'muted' : undefined)}>
      <td data-label="Termin">
        {r.level !== 'neutral' && <><span className={BADGE[r.level]}>{DUTY_LEVEL_TEXT[r.level]}</span>{' '}</>}
        {r.title}
        {r.damage && (onOpenDamage
          ? <p className="m-0"><button type="button" className="btn small ghost" onClick={() => { reminderView.pin(r.id); if (r.damage) onOpenDamage(r.damage) }}>{reminderAbout(r)}</button></p>
          : <p className="muted m-0">{reminderAbout(r)}</p>)}
        {r.reminder.note && <p className="muted m-0">{r.reminder.note}</p>}
      </td>
      <td data-label="Wann">{r.when}</td>
      <td data-label="Wiederholung und Ort">{r.repeat}{r.place !== '' && <>, <PlaceName unitId={r.reminder.unitId ?? equipment.find((e) => e.id === r.reminder.equipmentId)?.unitId ?? null} propertyId={r.reminder.propertyId} text={r.place} /></>}</td>
      <td>
        <button type="button" className="btn small secondary" onClick={() => { reminderView.pin(r.id); setEditing({ kind: 'reminder', reminder: r.reminder }) }}>
          ✎ Bearbeiten<span className="sr-only">{`: ${r.title}`}</span>
        </button>
      </td>
    </tr>
  )
  const reminderTable = (label: string, rows: readonly ReminderRow[]) => (
    <Table aria-label={label} className="stacked">
      <thead>
        <tr>
          <SortHeader view={reminderView} column="title">Termin</SortHeader>
          <SortHeader view={reminderView} column="when">Wann</SortHeader>
          <SortHeader view={reminderView} column="detail">Wiederholung und Ort</SortHeader>
          <th><span className="sr-only">Aktionen</span></th>
        </tr>
      </thead>
      <tbody>{groupedRows(reminderView, 4, renderReminder, rows)}</tbody>
    </Table>
  )
  const done = (id?: string) => { setEditing(null); if (id !== undefined) { setSaved([id]); justSaved.current = id } void reload(); if (editing?.kind === 'reminder') onRemindersChanged?.() }
  // Das Blatt zeigt, was dasteht: Zugeklapptes nennt es unter „Nicht auf dieser Liste“. Steht oben nichts, ist alles darauf.
  const closed = plain && top.length > 0 ? folded.filter((f) => !unfolded.has(f.group.key)) : []
  useEffect(() => {
    if (rowJump === null || shownView !== 'list') return
    const id = CSS.escape(rowJump)
    const row = document.querySelector<HTMLElement>(`[data-duty-bundle="${CSS.escape(`bundle:${rowJump}`)}"], [data-duty="${id}"]`)
    if (row) {
      const fold = row.closest('details')
      if (fold) fold.open = true
      row.tabIndex = -1
      row.scrollIntoView?.({ block: 'center' })
      row.focus({ preventScroll: true })
    }
    setRowJump(null)
  }, [rowJump, shownView])

  const closedKeys = new Set<string>(closed.map((f) => f.group.key))

  return (
    <>
      <LoadGate state={state} retry={retry} what="die Prüfungen">
        {notice && <NoticeBox level="error" action={notice} />}
        <p className="muted">
          Welche <Term id="inspectionDuty">Prüfpflichten</Term> gelten, rechnet Mietfuchs aus der Ausstattung und dem Land des Objekts.
          Gesetzliche Pflichten nennen ihre Fundstelle, Empfehlungen sagen, dass sie keine Pflicht sind.
        </p>
        {groups.length > 0 && (
          <div role="group" aria-label="Ansicht" className="flex gap-2 mb-4 no-print">
            {(['list', 'plan'] as const).map((v) => (
              <button key={v} type="button" className="btn small secondary aria-pressed:bg-accent-soft aria-pressed:text-accent-strong aria-pressed:border-accent" aria-pressed={shownView === v}
                onClick={() => setPlanView(v)}>{VIEW_LABELS[v]}</button>
            ))}
          </div>
        )}
        {groups.length > 0 && shownView === 'plan' && (
          <Card title="Jahresplan">
            <YearPlan groups={groups} works={works} today={today} propertyName={propertyName} onDone={onDone} onOpenWork={onOpenWork} />
          </Card>
        )}
        {groups.length === 0
          ? (
            <EmptyState action={onEquipment ? { label: 'Zu den Geräten', onClick: onEquipment } : null}>
              Noch keine Prüfungen. Sie ergeben sich aus der Ausstattung, etwa Rauchwarnmeldern, Heizung oder Aufzug.
            </EmptyState>
          )
          : shownView === 'list' && plain && top.length === 0 && <p>{`In den nächsten ${DUTY_SOON_DAYS} Tagen steht keine Prüfung an, und keine Angabe fehlt.`}</p>}
        {shownView === 'list' && groups.length > 0 && (
          <TableTools view={dutyView} noun={{ one: 'Prüfung', many: 'Prüfungen', none: 'Keine Prüfung' }} searchIn="Prüfung, Gerät, Wohnung, Norm"
            list={{ title: 'Prüfungen', ...(grouped === null ? { merge: mergeDuties, leftOut: closed.map((f) => `${f.word}: ${f.group.rows.length} ${f.group.rows.length === 1 ? 'Prüfung' : 'Prüfungen'}`).join(', ') || null, sections: groups.filter((g) => !closedKeys.has(g.key)).map((g) => ({ title: g.title, rows: found.rows.filter((r) => r.group === g.key) })) } : {}) }} />
        )}
        {shownView === 'list' && top.map(dutyCard)}
        {shownView === 'list' && plain && folded.map(({ group: { key }, label }) => (
          <details key={key} data-duty-fold={key} className="mb-4" open={unfolded.has(key)}
            onToggle={(e) => { const { open } = e.currentTarget; setUnfolded((s) => { if (s.has(key) === open) return s; const n = new Set(s); if (open) n.add(key); else n.delete(key); return n }) }}>
            <summary>{label}</summary>
            {cards.filter((c) => c.key === key).map(dutyCard)}
          </details>
        ))}
        <Card title="Eigene Termine">
          {reminderList.length === 0
            ? <p className="muted m-0">Noch keine eigenen Termine; oben rechts mit „+ Termin anlegen“. Sie erscheinen in „Demnächst fällig“ im Cockpit.</p>
            : (
              <>
                <TableTools view={reminderView} noun={{ one: 'Termin', many: 'Termine', of: 'Terminen', none: 'Kein Termin' }} searchIn="Termin, Ort, Notiz" list={{ title: 'Eigene Termine', ...reminderSheet }} />
                {listedReminders.length === 0
                  ? <p className="muted">Kein eigener Termin ist offen.</p>
                  : <div hidden={reminderView.noMatch}>{reminderTable('Eigene Termine', listedReminders)}</div>}
                {splitReminders && (
                  <details data-reminder-fold open={doneOpen} onToggle={(e) => setDoneOpen(e.currentTarget.open)}>
                    <summary ref={doneSummary}>{`Erledigt (${doneReminders.length})`}</summary>
                    {reminderTable('Erledigte Termine', doneReminders)}
                  </details>
                )}
              </>
            )}
        </Card>
        <CalendarFileCard propertyId={propertyId} propertyName={propertyName} multipleProperties={multipleProperties} />
      </LoadGate>
      {editing?.kind === 'duty' && (
        <DutySettingsDrawer key={editing.item.id} propertyId={propertyId} item={editing.item} today={today} onClose={() => setEditing(null)} onSaved={done} onStale={() => void reload()} />
      )}
      {editing?.kind === 'reminder' && (
        <ReminderDrawer key={editing.reminder?.id ?? 'new'} propertyId={propertyId} reminder={editing.reminder} units={units}
          equipment={equipment} damages={damages} multipleProperties={multipleProperties} onClose={() => setEditing(null)} onSaved={done} onStale={() => { void reload(); onRemindersChanged?.() }}
          onOpenDamage={onOpenDamage && ((d) => { setEditing(null); onOpenDamage(d) })} onDamageWork={onDamageWork && ((d) => { setEditing(null); onDamageWork(d) })} />
      )}
    </>
  )
}

// Eine Gruppe der Prüfungen als Karte mit Tabelle; auch auf der Musterseite. Gleiche Pflichten gleicher Art und gleichen
// Termins stehen in einer Zeile („Rauchwarnmelder: 6 Wohnungen“); „Wohnungen zeigen“ klappt die Geräte darunter auf.
const DUTY_HEADS = [['title', 'Prüfung'], ['where', 'Wo'], ['when', 'Termin'], ['basis', 'Grundlage']] as const
type DutyAction = 'work' | 'document'
export function DutyGroupCard({ group: g, view, propertyId = null, onSet, onWork, onDocument, onDone }: {
  group: DutyCard
  // Mit ihr sortieren die Köpfe alle Karten zugleich; ohne (Musterseite) sind es einfache Köpfe
  view?: TableView<DutyTableRow>
  // Ohne Objekt (Musterseite) bleibt „Wo“ Text
  propertyId?: string | null
  onSet: (item: DutyListItem) => void
  onWork?: (item: DutyListItem) => void
  onDocument?: (item: DutyListItem) => void
  onDone?: (items: DutyListItem[]) => void
}) {
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set())
  const toggle = (id: string) => setOpen((prev) => {
    const next = new Set(prev)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    return next
  })
  const menu = [
    ...(onWork ? [{ id: 'work' as DutyAction, label: 'Arbeit anlegen', reason: null }] : []),
    ...(onDocument ? [{ id: 'document' as DutyAction, label: 'Dokument anlegen', reason: null }] : []),
  ]
  // Erledigt eintragen nur, wo eine Arbeit die Pflicht erledigen kann: am Gerät, nicht ausgeschaltet, kein Austausch
  // (den erledigt „Erneuern“, `dutyDoneByWork`).
  const doneable = (rows: readonly DutyRow[]) => onDone !== undefined && rows.every((r) => r.item.applies !== 'no' && r.settable && dutyDoneByWork(r.item.dutyKey))
  const actions = (r: DutyRow) => (
    <>
      {doneable([r]) && (
        <><button type="button" className="btn small secondary" onClick={() => onDone?.([r.item])}>
          ✓ Erledigt eintragen<span className="sr-only">{`: ${r.title}, ${r.where}`}</span>
        </button>{' '}</>
      )}
      {r.settable && (
        <button type="button" className="btn small secondary" onClick={() => onSet(r.item)}>
          Einstellen<span className="sr-only">{`: ${r.title}, ${r.where}`}</span>
        </button>
      )}
      {r.settable && menu.length > 0 && (
        <>
          {' '}
          <ActionMenu context={`${r.title}, ${r.where}`} items={menu}
            onSelect={(id) => (id === 'work' ? onWork?.(r.item) : onDocument?.(r.item))} />
        </>
      )}
    </>
  )
  const badge = (level: DutyLevel) => level !== 'neutral' && <><span className={BADGE[level]}>{DUTY_LEVEL_TEXT[level]}</span>{' '}</>
  return (
    <Card title={g.title} data-duty-group={g.key}>
      <Table aria-label={`Prüfungen: ${g.title}`} className="stacked">
        <thead>
          <tr>{DUTY_HEADS.map(([column, label]) => (view ? <SortHeader key={column} view={view} column={column}>{label}</SortHeader> : <th key={column}>{label}</th>))}<th><span className="sr-only">Aktionen</span></th></tr>
        </thead>
        <tbody>
          {g.bundles.map((b) => {
            const [only] = b.rows
            if (b.rows.length === 1 && only) {
              return (
                <tr key={only.id} data-duty={only.id}>
                  <td data-label="Prüfung">{badge(only.level)}{only.title}{only.note && <p className="muted m-0">{only.note}</p>}</td>
                  <td data-label="Wo"><PlaceName unitId={only.item.unitId} propertyId={propertyId} text={only.where} /></td>
                  <td data-label="Termin">{only.when}</td>
                  <td data-label="Grundlage">{only.basis}</td>
                  <td>{actions(only)}</td>
                </tr>
              )
            }
            const shown = open.has(b.id)
            const unitsWord = b.where.endsWith('Wohnungen') ? 'Wohnungen' : 'Geräte'
            const domId = `duty-bundle-${g.key}-${b.id.replace(/[^a-zA-Z0-9_-]/g, '-')}`
            return (
              <Fragment key={b.id}>
                <tr data-duty-bundle={b.id}>
                  <td data-label="Prüfung">{badge(b.level)}<span id={`${domId}-title`}>{b.title}<span className="sr-only">{`, ${b.where}`}</span></span>{b.note && <p className="muted m-0">{b.note}</p>}</td>
                  <td data-label="Wo">
                    {b.where}
                    <br />
                    <DisclosureButton open={shown} onToggle={() => toggle(b.id)} className="btn small ghost" describedBy={`${domId}-title`}
                      closedLabel={`${unitsWord} zeigen`} openLabel={`${unitsWord} ausblenden`} />
                  </td>
                  <td data-label="Termin">{b.when}</td>
                  <td data-label="Grundlage">{b.basis}</td>
                  <td>
                    {doneable(b.rows) && (
                      <button type="button" className="btn small secondary" onClick={() => onDone?.(b.rows.map((r) => r.item))}>
                        ✓ Erledigt eintragen<span className="sr-only">{`: ${b.title}, ${b.where}`}</span>
                      </button>
                    )}
                  </td>
                </tr>
                {shown && b.rows.map((r) => (
                  <tr key={r.id} data-duty={r.id}>
                    <td data-label="Prüfung"><span className="muted">↳ </span>{r.item.unitName ?? r.item.equipmentLabel}</td>
                    <td data-label="Wo"><PlaceName unitId={r.item.unitId} propertyId={propertyId} text={r.where} /></td>
                    <td data-label="Termin">{r.when === b.when ? '' : r.when}</td>
                    <td data-label="Grundlage" />
                    <td>{actions(r)}</td>
                  </tr>
                ))}
              </Fragment>
            )
          })}
        </tbody>
      </Table>
    </Card>
  )
}
