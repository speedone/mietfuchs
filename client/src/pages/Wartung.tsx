// Seite „Ausstattung & Wartung“ (#801): vier Reiter (Entwurf 2026-12-05-archiv-und-wartung-ui-design.md, Abschnitt 9,
// maintenanceView.ts). „Anstehend“ (WartungPruefungen.tsx) zeigt oben, was in den nächsten 90 Tagen ansteht oder eine
// Angabe braucht, den Rest eingeklappt, dazu eigene Termine und den Kalender. „Geräte“: was in Haus und Wohnungen
// eingebaut ist, je Bereich eine Karte („Ganzes Haus“, dann jede Wohnung), mit „Seit“, Eigentum, Zustand und dem Verlauf
// erneuerter Geräte; Ausgebaute erst auf Wunsch, unter jeder Wohnung die Zähler zur Ansicht (Logik in equipmentForm.ts).
// „Erledigt & Schäden“ (WartungErledigt.tsx): Arbeiten und Schäden in einer Liste nach Datum. „Dienstleister“ (#901,
// WartungDienstleister.tsx): das Verzeichnis für alle Objekte. „Kosten je Wohnung“ ist
// seit #1128 ein Bericht der Seite „Berichte“ (CostsByUnitReport.tsx). Alle Reiter bleiben eingehängt; der gewählte gilt je Sitzung, auch
// eine Kennung der früheren fünf Reiter (`maintenanceTabFor`). Die Seitenfenster (Gerät, Arbeit, Schaden, Dokument)
// hält diese Seite für alle Wege; an jeder Gerätezeile und jeder Prüfung „Arbeit anlegen“ und „Dokument anlegen“.
import { everyClaim } from '../../../shared/claims.ts'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { api, errorText } from '../api'
import DamageDrawer from '../components/DamageDrawer'
import DocumentDrawer from '../components/DocumentDrawer'
import WorkDrawer from '../components/WorkDrawer'
import { contextDateOf } from '../documentBatch'
import { damageSubjectOptions, documentKindFor, equipmentSubjectOptions, subjectOptions, workSubjectOptions } from '../documentForm'
import { ActionMenu } from '../components/ActionMenu'
import Card from '../components/Card'
import ContractorLetterDrawer from '../components/ContractorLetterDrawer'
import EmptyState from '../components/EmptyState'
import EquipmentDrawer from '../components/EquipmentDrawer'
import { useConfirm, useToast } from '../components/feedback'
import LoadGate from '../components/LoadGate'
import PageHeader from '../components/PageHeader'
import ReminderDrawer from '../components/ReminderDrawer'
import { reminderPresetOf, type ReminderPreset } from '../dutyForm'
import RenewEquipmentDrawer from '../components/RenewEquipmentDrawer'
import SmokeAlarmsDrawer from '../components/SmokeAlarmsDrawer'
import Table from '../components/Table'
import {
  conditionLabel, equipmentAreas, equipmentDeleteQuestion, ownershipLabel, partialDateLabel, removedCount, smokeAlarmUnits, unitsWithoutCertificate,
} from '../equipmentForm'
import { localToday } from '../periodForm'
import { useOptionalProperty, withProperty } from '../property'
import { isRemoved } from '../../../shared/equipment.ts'
import { kindSpec } from '../../../shared/maintenance/catalog.ts'
import type { CostItem, CustomReminder, Damage, DamageKind, Equipment, HeatingPlant, Meter, TenantClaims, TenantClaimView, WorkEntry } from '../../../shared/types.ts'
import OpenRequestsCard from '../components/OpenRequestsCard'
import { ifUnchanged } from '../staleRecord'
import type { DamageAction } from '../damageForm'
import type { DutyListItem } from '../../../shared/maintenance/duties.ts'
import { METER_TYPE_LABELS, type Settings, type Tenancy, type Unit } from '../types'
import { useLoad } from '../useLoad'
import { useSaving } from '../useSaving'
import { flushSync } from 'react-dom'
import type { JumpTarget } from '../focus'
import { workInvoiceStart, type WorkInvoiceStart } from '../workInvoice'
import { LETTER_TEMPLATES_TARGET, NEW_UNIT_TARGET } from '../jumpTargets'
import type { NavTarget } from '../nav'
import { claimsLedgerYear, tenantClaimsOf } from '../tenantClaimsView'
import type { ClaimWay } from '../components/ClaimOfferBlock'
import { placeOfDamage } from '../damageForm'
import { workPresetForDuties, type WorkPreset } from '../workForm'
import { MAINTENANCE_TAB_LABELS, MAINTENANCE_TABS, maintenanceTabFor, type MaintenanceTab } from '../maintenanceView'
import Tabs, { TabPanel, useStoredTab, type TabDef } from '../components/Tabs'
import TableTools, { groupedRows, SortHeader } from '../components/TableTools'
import { equipmentTableRows, equipmentTableSpec, historyKeyOf, type EquipmentTableRow } from '../maintenanceTable'
import { usePinned, useTableView } from '../useTableView'
import WartungDienstleister from './WartungDienstleister'
import WartungErledigt from './WartungErledigt'
import WartungPruefungen, { type WartungFocus } from './WartungPruefungen'
import DisclosureButton from '../components/DisclosureButton'
import UnitProfile from '../components/UnitProfile'
import { showInArchive } from '../unterlagenView'
import { OpenFileButton, PlaceName } from '../tenancyFileContext'

type View = MaintenanceTab
// Die Reiter über den Baustein Tabs (#991); der gewählte gilt je Sitzung. Eine gemerkte Kennung der früheren Reiter leitet
// weiter, „kosten“ führt auf „Anstehend“ (die Kosten je Wohnung sind ein Bericht der Seite „Berichte“).
const TAB_DEFS: TabDef<View>[] = MAINTENANCE_TABS.map((id) => ({ id, label: MAINTENANCE_TAB_LABELS[id] }))
const migrateTab = (raw: string): View | null => {
  const target = maintenanceTabFor(raw)
  return target && 'tab' in target ? target.tab : null
}

type Editing =
  | { kind: 'new'; unitId: string | null }
  | { kind: 'edit'; eq: Equipment; removeOn?: string }
  | { kind: 'renew'; eq: Equipment }
  | { kind: 'smoke' }
  | { kind: 'letter'; name: string; work: WorkEntry | null }
  | { kind: 'work'; work: WorkEntry | null; preset?: WorkPreset }
  | { kind: 'document'; subject: string; duty?: boolean }
  | { kind: 'damage'; damage: Damage | null; as?: DamageKind }
  // Termin zu einer Meldung oder einem Schaden (#1224); die übrigen öffnet der Reiter „Anstehend“ selbst
  | { kind: 'reminder'; reminder: CustomReminder | null; preset?: ReminderPreset }

// Karte der gruppierten Liste und Blatt heißen gleich (#1140)
const DEVICES_TITLE = 'Ausstattung in Haus und Wohnungen'

type RowAction = 'work' | 'document' | 'renew' | 'remove'

export default function Wartung({ units, tenancies, settings = null, plants, focus, onFocusDone, onNavigate, onInvoice, onOpenClaim, onOpenAiSettings }: {
  units: Unit[] | null
  tenancies: Tenancy[] | null
  // Für den Briefkopf (#1228); ohne fehlt „Brief schreiben“
  settings?: Settings | null
  plants?: readonly HeatingPlant[]
  focus?: JumpTarget | null
  onFocusDone?: () => void
  // Sprung aus dem Fenster „Schaden“ in die Kaution (#801, PR 7)
  onNavigate?: (tab: NavTarget, focus?: JumpTarget) => void
  // „Kostenposition anlegen“ im Fenster der Arbeit (Praxisrunde B): App.tsx führt auf die Seite Kosten
  onInvoice?: (start: WorkInvoiceStart) => void
  // Zu einer vorhandenen Forderung im Mietkonto (#1125), im Jahr, in dem sie dort steht
  onOpenClaim?: (propertyId: string, year: number) => void
  onOpenAiSettings?: () => void
}) {
  const propertyCtx = useOptionalProperty()
  const property = propertyCtx?.property ?? null
  const multipleProperties = (propertyCtx?.properties.length ?? 0) > 1
  const [newReminder, setNewReminder] = useState(0)
  const [newContractor, setNewContractor] = useState(0)
  const [importingContractors, setImportingContractors] = useState(false)
  const [contractorJump, setContractorJump] = useState<string | null>(null)
  const contractorJumped = useCallback(() => setContractorJump(null), [])
  const [view, setView] = useStoredTab<View>('mietfuchs.wartung.reiter', MAINTENANCE_TABS, 'anstehend', { page: 'wartung', migrate: migrateTab })
  const [stamp, setStamp] = useState(0)
  const [jump, setJump] = useState<WartungFocus | null>(null)
  // Sprung zur Karte „Offene Meldungen“ (#893), erledigt, sobald die Karte steht
  const [requestsJump, setRequestsJump] = useState(false)
  // Sprung aus „Demnächst fällig“: in den Reiter „Anstehend“, dort öffnet die Liste den Eintrag.
  useEffect(() => {
    if (!focus || (focus.kind !== 'duty' && focus.kind !== 'reminder' && focus.kind !== 'duties' && focus.kind !== 'dutyDone' && focus.kind !== 'requests')) return
    setView('anstehend')
    // Offene Meldungen (#893): Die Karte steht oben im Reiter „Anstehend“.
    if (focus.kind === 'requests') { setRequestsJump(true); onFocusDone?.(); return }
    if (focus.kind === 'dutyDone') setJump({ kind: 'done', ids: focus.ids })
    else if (focus.kind === 'duties') { if (focus.group) setJump({ kind: 'group', key: focus.group }); else if (focus.id) setJump({ kind: 'row', id: focus.id }) }
    else setJump({ kind: focus.kind, id: focus.id })
    onFocusDone?.()
  }, [focus, onFocusDone, setView])
  const jumpDone = useCallback(() => setJump(null), [])
  const propertyId = property?.id ?? null
  const [all, setAll] = useState<Equipment[]>([])
  const [meters, setMeters] = useState<Meter[]>([])
  const [works, setWorks] = useState<WorkEntry[]>([])
  const [costItems, setCostItems] = useState<CostItem[]>([])
  const [damages, setDamages] = useState<Damage[]>([])
  const [reminders, setReminders] = useState<CustomReminder[]>([])
  // Forderungen des Objekts (#1125), damit keine zweite angeboten wird; `null`, wenn sie sich nicht laden lassen
  const [claims, setClaims] = useState<TenantClaimView[] | null>(null)
  const [editing, setEditing] = useState<Editing | null>(null)
  const [withRemoved, setWithRemoved] = useState(false)
  // Eben Gespeichertes bleibt in jeder Liste der Seite zu sehen (`usePinned`), ein Sprungziel unter „Erledigt & Schäden“ auch
  const [saved, setSaved] = useState<readonly string[]>([])
  const [historyJump, setHistoryJump] = useState<{ key: string } | null>(null)
  // Steckbrief je Wohnung (Entwurf 9.4): aufgeklappt in der Karte der Wohnung, je Wohnung für sich.
  const [profiles, setProfiles] = useState<ReadonlySet<string>>(new Set())
  const toggleProfile = (unitId: string) => setProfiles((s) => {
    const next = new Set(s)
    if (next.has(unitId)) next.delete(unitId)
    else next.add(unitId)
    return next
  })
  const confirm = useConfirm()
  const toast = useToast()
  const saving = useSaving()
  const today = localToday()

  const fetchAll = useCallback(async (signal: AbortSignal) => {
    const [eqs, ms, ws, cs, ds, rs, tc] = await Promise.all([
      api<Equipment[]>(withProperty('/api/equipment', propertyId), { signal }),
      api<Meter[]>(withProperty('/api/meters', propertyId), { signal }),
      api<WorkEntry[]>(withProperty('/api/works', propertyId), { signal }),
      api<CostItem[]>(withProperty('/api/costItems', propertyId), { signal }),
      api<Damage[]>(withProperty('/api/damages', propertyId), { signal }),
      api<CustomReminder[]>(withProperty('/api/custom-reminders', propertyId), { signal }),
      api<TenantClaims>(withProperty('/api/tenant-claims', propertyId), { signal }).then((a) => { const c = tenantClaimsOf(a); return c && everyClaim(c) }, () => null),
    ])
    if (signal.aborted) return
    setAll(eqs)
    setMeters(ms)
    setWorks(ws)
    setCostItems(cs)
    setDamages(ds)
    setReminders(rs)
    setClaims(tc)
  }, [propertyId])
  const { state, retry, reload } = useLoad(fetchAll)

  // Ohne gewähltes Objekt (Seitentests) alle Wohnungen, wie die Route mit genau einem Objekt.
  const ownUnits = useMemo(() => (units ?? []).filter((u) => propertyId === null || u.propertyId === propertyId), [units, propertyId])
  // Nur Wohnungen bekommen Rauchwarnmelder in einem Schritt, keine Zimmer und Stellplätze (Durchsicht K5).
  const dwellings = smokeAlarmUnits(ownUnits, tenancies ?? [])
  const ownTenancies = useMemo(() => {
    const unitIds = new Set(ownUnits.map((u) => u.id))
    return (tenancies ?? []).filter((t) => unitIds.has(t.unitId))
  }, [tenancies, ownUnits])
  const propertyKind = property?.kind
  const areas = useMemo(() => equipmentAreas(all, ownUnits, today, withRemoved, propertyKind), [all, ownUnits, today, withRemoved, propertyKind])
  // Eine Werkzeugzeile über allen Karten (#1139); „Gruppieren nach“ legt sie zu einer Liste über alle Wohnungen zusammen.
  const deviceRows = useMemo(() => equipmentTableRows(areas, ownUnits), [areas, ownUnits])
  const devices = useTableView({ id: 'geraete', rows: deviceRows, spec: equipmentTableSpec })
  const { pin: pinDevice, show: showDevice } = devices
  usePinned(devices, saved)
  const devicesGrouped = devices.groups() !== null
  const withoutCertificate = unitsWithoutCertificate(all, dwellings, today)
  const hidden = removedCount(all, today)
  const keep = (...ids: (string | undefined)[]) => setSaved(ids.flatMap((id) => (id === undefined ? [] : [id, historyKeyOf('work', id), historyKeyOf('damage', id)])))
  const done = (...ids: (string | undefined)[]) => { setEditing(null); setStamp((n) => n + 1); keep(...ids); void reload() }
  // Zurück aus „Kostenposition anlegen“ (Praxisrunde B): das Fenster der Arbeit bzw. des Schadens wieder öffnen, sobald frisch geladen
  useEffect(() => {
    if (!focus || (focus.kind !== 'work' && focus.kind !== 'damage') || !('id' in focus)) return
    if (state.phase === 'loading' || (state.phase === 'ready' && state.loading)) return
    if (focus.kind === 'work') {
      const work = works.find((w) => w.id === focus.id)
      setView('erledigt')
      setHistoryJump({ key: historyKeyOf('work', focus.id) })
      if (work) setEditing({ kind: 'work', work })
    } else {
      const damage = damages.find((d) => d.id === focus.id)
      setView('erledigt')
      setHistoryJump({ key: historyKeyOf('damage', focus.id) })
      if (damage) setEditing({ kind: 'damage', damage })
    }
    onFocusDone?.()
  }, [focus, onFocusDone, state, works, damages, setView])
  // Aus der globalen Suche: ein Dienstleister (#901)
  useEffect(() => {
    if (focus?.kind !== 'contractor') return
    setView('dienstleister')
    setContractorJump(focus.id)
    onFocusDone?.()
  }, [focus, onFocusDone, setView])
  // Aus der globalen Suche (#1060): ein Gerät im Reiter „Geräte“ mit seinem Fenster; ein ausgebautes blendet die
  // ausgebauten ein, sonst stünde das Fenster über einer Liste ohne seine Zeile.
  useEffect(() => {
    if (focus?.kind !== 'equipment') return
    if (state.phase === 'loading' || (state.phase === 'ready' && state.loading)) return
    const eq = all.find((e) => e.id === focus.id)
    setView('geraete')
    if (eq) {
      if (isRemoved(eq, today)) setWithRemoved(true)
      showDevice(eq.id)
      setEditing({ kind: 'edit', eq })
    }
    onFocusDone?.()
  }, [focus, onFocusDone, state, all, today, setView, showDevice])

  // Gelöscht wird im Fenster „… bearbeiten“ (#991); eine Ablehnung zeigt das Fenster
  async function remove(eq: Equipment): Promise<boolean> {
    const ok = await confirm({ title: `„${eq.label}“ löschen?`, message: equipmentDeleteQuestion(eq), confirmLabel: 'Löschen', danger: true })
    if (!ok) return false
    await api(withProperty(`/api/equipment/${encodeURIComponent(eq.id)}`, propertyId), { method: 'DELETE' })
    setEditing(null)
    toast(`„${eq.label}“ gelöscht.`)
    setStamp((n) => n + 1)
    void reload()
    return true
  }

  const choose = (eq: Equipment, action: RowAction) => {
    pinDevice(eq.id)
    if (action === 'work') setEditing({ kind: 'work', work: null, preset: { place: `equipment:${eq.id}` } })
    else if (action === 'document') setEditing({ kind: 'document', subject: `e:${eq.id}` })
    else if (action === 'renew') setEditing({ kind: 'renew', eq })
    else setEditing({ kind: 'edit', eq, removeOn: today.split('-').reverse().join('.') })
  }

  const menuOf = (eq: Equipment) => {
    const gone = isRemoved(eq, today) || eq.removedOn
    const replaced = all.some((e) => e.replacesId === eq.id)
    const reason = replaced ? 'Schon erneuert; das neue Gerät steht in der Liste.' : gone ? 'Schon ausgebaut.' : null
    return [
      { id: 'work' as const, label: 'Arbeit anlegen', reason: null },
      { id: 'document' as const, label: 'Dokument anlegen', reason: null },
      { id: 'renew' as const, label: 'Erneuern', reason },
      { id: 'remove' as const, label: 'Ausbauen', reason },
    ]
  }

  const renderDevice = ({ eq, history, area, only }: EquipmentTableRow) => (
    <tr key={eq.id} {...devices.rowProps(eq.id)}>
      {devicesGrouped && <td data-label="Wo"><PlaceName unitId={eq.unitId} propertyId={eq.propertyId} text={area.title} /></td>}
      <td data-label="Art">{kindSpec(eq.kind).label}</td>
      <td data-label="Bezeichnung">
        {eq.label}
        {(eq.manufacturer || eq.model) && <span className="muted">{` · ${[eq.manufacturer, eq.model].filter(Boolean).join(' ')}`}</span>}
        {only && <p className="muted m-0">{only}</p>}
        {history && <p className="muted m-0">{history}</p>}
        {eq.removedOn && <p className="muted m-0">{`ausgebaut ${partialDateLabel(eq.removedOn)}`}</p>}
      </td>
      <td data-label="Anzahl" className="num">{eq.quantity}</td>
      <td data-label="Seit">{partialDateLabel(eq.installedOn) || 'unbekannt'}</td>
      <td data-label="Eigentum">{ownershipLabel(eq.ownership)}</td>
      <td data-label="Zustand">{conditionLabel(eq.condition)}</td>
      <td>
        <button className="btn small secondary" onClick={() => { pinDevice(eq.id); setEditing({ kind: 'edit', eq }) }}>✎ Bearbeiten<span className="sr-only">{`: ${eq.label}`}</span></button>{' '}
        <ActionMenu context={eq.label} items={menuOf(eq)} onSelect={(id) => choose(eq, id)} />
      </td>
    </tr>
  )
  const deviceTable = (label: string, rows: readonly EquipmentTableRow[]) => (
    <Table aria-label={label} className="stacked">
      <thead>
        <tr>
          {devicesGrouped && <th>Wo</th>}
          <SortHeader view={devices} column="kind">Art</SortHeader>
          <SortHeader view={devices} column="label">Bezeichnung</SortHeader>
          <SortHeader view={devices} column="quantity" className="num">Anzahl</SortHeader>
          <SortHeader view={devices} column="since">Seit</SortHeader>
          <SortHeader view={devices} column="ownership">Eigentum</SortHeader>
          <SortHeader view={devices} column="condition">Zustand</SortHeader>
          <th><span className="sr-only">Aktionen</span></th>
        </tr>
      </thead>
      <tbody>{groupedRows(devices, devicesGrouped ? 8 : 7, renderDevice, rows)}</tbody>
    </Table>
  )

  const add = (unitId: string | null) => setEditing({ kind: 'new', unitId })
  const addWork = () => setEditing({ kind: 'work', work: null })
  // Aus einer Prüfung: Gerät und Pflicht vorbelegt, Art „Prüfung“.
  const workForDuty = (item: DutyListItem) => {
    if (item.equipmentId) setEditing({ kind: 'work', work: null, preset: { place: `equipment:${item.equipmentId}`, dutyKey: item.dutyKey } })
  }
  // „Erledigt eintragen“: Art, Pflicht, Gerät(e) und heute vorbelegt (Praxisrunde A).
  const doneForDuties = (items: DutyListItem[]) => setEditing({ kind: 'work', work: null, preset: workPresetForDuties(items, all) })
  const documentForDuty = (item: DutyListItem) => {
    if (item.equipmentId) setEditing({ kind: 'document', subject: `e:${item.equipmentId}`, duty: true })
  }
  const documentSubjects = (chosen: string) => [
    ...subjectOptions(property?.name ?? '', ownUnits, ownTenancies),
    ...equipmentSubjectOptions(ownUnits, all, chosen),
    ...workSubjectOptions(ownUnits, all, works),
    ...damageSubjectOptions(damages),
  ]
  const addDamage = () => setEditing({ kind: 'damage', damage: null })
  const addRequest = () => setEditing({ kind: 'damage', damage: null, as: 'request' })
  // An einer Meldung ist „damit erledigt“ vorbelegt (#893, E4), an einem Schaden nicht.
  const workForDamage = (d: Damage) => setEditing({ kind: 'work', work: null, preset: { place: placeOfDamage(d), kind: 'repair', damageId: d.id, ...(d.contractor ? { contractor: d.contractor } : {}), ...(d.kind === 'request' ? { damageDone: true as const } : {}) } })
  // Ein künftiger Termin dazu (#1224), Titel und Ort vorbelegt.
  const reminderForDamage = (d: Damage) => setEditing({ kind: 'reminder', reminder: null, preset: reminderPresetOf(d, ownTenancies, ownUnits) })
  const openReminder = (id: string) => { const reminder = reminders.find((r) => r.id === id); if (reminder) setEditing({ kind: 'reminder', reminder }) }
  // „Erledigt“ an der Meldung (#893, E5): Stand erledigt mit heute, auf dem gesehenen Stand.
  // Fehler als Fehler (Durchsicht Soll 1); die Erfolgsmeldung nur, wenn wirklich gespeichert wurde.
  async function markDone(d: Damage) {
    let saved = false
    await saving.run(async () => {
      try {
        await api(withProperty(`/api/damages/${encodeURIComponent(d.id)}`, propertyId), { method: 'PUT', body: JSON.stringify({ status: 'done', doneOn: today, ...ifUnchanged(d) }) })
        saved = true
      } catch (e) {
        toast(errorText(e), 'error')
      }
    })
    if (saved) toast(`Meldung „${d.title}“ erledigt.`)
    setStamp((n) => n + 1)
    void reload()
  }
  const damageAction = (d: Damage, action: DamageAction) => {
    if (action === 'work') workForDamage(d)
    else if (action === 'reminder') reminderForDamage(d)
    else if (action === 'done') void markDone(d)
    else setEditing({ kind: 'document', subject: `d:${d.id}` })
  }
  // „Forderung anlegen“ aus Meldung, Schaden und Arbeit (#1125): Gespeichert ist schon, also erst schließen, sonst fragte der
  // Sprung nach ungespeicherten Änderungen (wie „Kostenposition anlegen“).
  const claimWay: ClaimWay | undefined = onNavigate && {
    stock: { works, costItems, damages, equipment: all, tenancies: ownTenancies, claims },
    onNew: (start) => {
      flushSync(() => setEditing(null))
      void reload()
      onNavigate('mietkonto:zahlungen', { kind: 'newClaim', start })
    },
    onShow: (claim) => {
      flushSync(() => setEditing(null))
      void reload()
      const year = claimsLedgerYear([claim])
      if (propertyId !== null && year !== null) onOpenClaim?.(propertyId, year)
    },
  }
  const toDeposit = (tenancyId: string) => {
    setEditing(null)
    onNavigate?.('stammdaten', { kind: 'deposit', tenancyId })
  }

  return (
    <>
      <PageHeader title="Ausstattung & Wartung" context="property"
        subtitle="Was in Haus und Wohnungen eingebaut ist, seit wann, wem es gehört, und welche Prüfungen anstehen."
        actions={view === 'anstehend' ? (
          <>
            <button className="btn" onClick={() => setNewReminder((n) => n + 1)}>+ Termin anlegen</button>
            <button className="btn secondary" onClick={addRequest}>+ Meldung anlegen</button>
          </>
        ) : view === 'geraete' ? (
          <>
            <button className="btn" onClick={() => add(null)}>+ Gerät anlegen</button>
            {dwellings.length > 0 && <button className="btn secondary" onClick={() => setEditing({ kind: 'smoke' })}>+ Rauchwarnmelder für alle Wohnungen anlegen</button>}
          </>
        ) : view === 'dienstleister' ? (
          <>
            <button className="btn" onClick={() => setNewContractor((n) => n + 1)}>+ Dienstleister anlegen</button>
            <button className="btn secondary" onClick={() => setImportingContractors(true)}>Dienstleister einlesen</button>
          </>
        ) : view === 'erledigt' && (
          <>
            <button className="btn" onClick={addWork}>+ Arbeit anlegen</button>
            <button className="btn secondary" onClick={addRequest}>+ Meldung anlegen</button>
            <button className="btn secondary" onClick={addDamage}>+ Schaden anlegen</button>
          </>
        )} />
      <Tabs label="Ansicht von Ausstattung und Wartung" idPrefix="wartung" tabs={TAB_DEFS} value={view} onChange={setView} />
      <TabPanel idPrefix="wartung" id="anstehend" value={view} keepMounted>
        <OpenRequestsCard damages={damages} units={ownUnits} equipment={all} tenancies={ownTenancies}
          onEdit={(damage) => setEditing({ kind: 'damage', damage })} onAction={damageAction}
          pins={saved} jump={requestsJump} onJumped={() => setRequestsJump(false)} />
        <WartungPruefungen propertyId={propertyId} units={ownUnits} equipment={all} multipleProperties={multipleProperties}
          stamp={stamp} focus={jump} onFocusDone={jumpDone} onWork={workForDuty} onDocument={documentForDuty} onDone={doneForDuties}
          onEquipment={() => setView('geraete')} works={works} onOpenWork={(work) => setEditing({ kind: 'work', work })} newReminder={newReminder} pins={saved}
          damages={damages} onOpenDamage={(damage) => setEditing({ kind: 'damage', damage })} onDamageWork={workForDamage} onRemindersChanged={() => void reload()} />
      </TabPanel>
      <TabPanel idPrefix="wartung" id="erledigt" value={view} keepMounted>
        <LoadGate state={state} retry={retry} what="die Arbeiten und Schäden">
          <WartungErledigt reminders={reminders} onOpenReminder={openReminder} pins={saved} jump={historyJump} tenancies={ownTenancies} works={works} damages={damages} units={ownUnits} equipment={all} costItems={costItems} onNewWork={addWork} onNewDamage={addDamage}
            onEditWork={(work) => setEditing({ kind: 'work', work })} onWorkDocument={(work) => setEditing({ kind: 'document', subject: `w:${work.id}` })}
            onEditDamage={(damage) => setEditing({ kind: 'damage', damage })} onDamageWork={workForDamage} onDamageReminder={reminderForDamage} onDamageDone={(d) => void markDone(d)}
            onDamageDocument={(d) => setEditing({ kind: 'document', subject: `d:${d.id}` })}
            onCosts={onNavigate ? () => onNavigate('berichte:costsByUnit') : undefined} />
        </LoadGate>
      </TabPanel>
      <TabPanel idPrefix="wartung" id="dienstleister" value={view} keepMounted>
        <WartungDienstleister onOpenAiSettings={onOpenAiSettings} active={view === 'dienstleister'} newContractor={newContractor} importing={importingContractors} onImportClosed={() => setImportingContractors(false)} jump={contractorJump} onJumped={contractorJumped} onChanged={() => void reload()}
          {...(settings ? { onLetter: (name: string) => setEditing({ kind: 'letter', name, work: null }) } : {})} />
      </TabPanel>
      <TabPanel idPrefix="wartung" id="geraete" value={view} keepMounted>
      <LoadGate state={state} retry={retry} what="die Ausstattung">
        {all.length === 0 && meters.length === 0 && units !== null && ownUnits.length === 0
          ? (
            // Praxisrunde A: Ohne Wohnungen kommt zuerst die Wohnung; Geräte am Haus gehen trotzdem.
            <EmptyState action={onNavigate ? { label: 'Wohnung anlegen', onClick: () => onNavigate('stammdaten', NEW_UNIT_TARGET) } : null}>
              Legen Sie zuerst Wohnungen an. Danach erfassen Sie hier, was in Haus und Wohnungen eingebaut ist, und Mietfuchs nennt
              die Prüfungen; Geräte am Haus legen Sie schon jetzt oben rechts mit „+ Gerät anlegen“ an.
            </EmptyState>
          )
          : all.length === 0 && meters.length === 0
          ? (
            <EmptyState>
              Noch keine Ausstattung in diesem Objekt. Legen Sie sie oben rechts mit „+ Gerät anlegen“ an; ein Jahr genügt als
              Angabe, wann etwas eingebaut wurde.
            </EmptyState>
          )
          : (
            <>
              {hidden > 0 && (
                <label className="checkline">
                  <input type="checkbox" checked={withRemoved} onChange={(e) => setWithRemoved(e.target.checked)} />
                  {' '}Ausgebaute zeigen ({hidden})
                </label>
              )}
              {deviceRows.length > 0 && (
                <TableTools view={devices} noun={{ one: 'Gerät', many: 'Geräte', of: 'Geräten', none: 'Kein Gerät' }} searchIn="Gerät, Hersteller, Wohnung"
                  list={{ title: DEVICES_TITLE, leftOut: hidden > 0 && !withRemoved ? `${hidden} ausgebaute${hidden === 1 ? 's Gerät' : ' Geräte'}` : null }} />
              )}
              {devicesGrouped && !devices.noMatch && (
                <Card title={DEVICES_TITLE}>
                  <p className="muted">Zähler und Steckbrief je Wohnung stehen da, wenn nicht gruppiert ist.</p>
                  {deviceTable(DEVICES_TITLE, devices.rows)}
                </Card>
              )}
              {!devicesGrouped && areas.map((area) => {
                const rows = devices.rows.filter((r) => r.area.key === area.key)
                // Eingegrenzt bleiben nur die Karten mit Treffern
                if (devices.result.narrowed && !rows.some((r) => devices.isShown(r.eq.id))) return null
                const areaMeters = area.unitId === null ? [] : meters.filter((m) => m.unitId === area.unitId)
                return (
                  // „+ Gerät anlegen“ steht einmal im Seitenkopf; den Ort wählt das Feld „Wo“ (#991, ein Ort je Aktion)
                  <Card key={area.key} title={area.title} aside={property && <OpenFileButton target={area.unitId === null ? { propertyId: property.id, name: property.name } : { unitId: area.unitId, propertyId: property.id, name: ownUnits.find((u) => u.id === area.unitId)?.name ?? area.title }} />}>
                    {area.rows.length === 0
                      ? <p className="muted m-0">Noch nichts eingetragen; oben rechts mit „+ Gerät anlegen“.</p>
                      : deviceTable(`Ausstattung: ${area.title}`, rows)}
                    {area.unitId === null && withoutCertificate.length > 0 && (
                      <p className="muted m-0">{`Ohne Energieausweis: ${withoutCertificate.map((u) => u.name).join(', ')}. Die Ausweise dieses Objekts gelten nur für andere Wohnungen.`}</p>
                    )}
                    {area.unitId !== null && property && (() => {
                      const unitId = area.unitId
                      const unit = ownUnits.find((u) => u.id === unitId)
                      const open = profiles.has(unitId)
                      const name = unit?.name ?? area.title
                      const toFolder = (nodeId: string, path: readonly string[]) => {
                        // Der Pfad bis zum Ordner aus dem Baum (bei einem archivierten Objekt unter „Archivierte Objekte“).
                        showInArchive(nodeId, path.slice(0, -1))
                        onNavigate?.('unterlagen')
                      }
                      return (
                        <div className="mt-2">
                          <DisclosureButton open={open} onToggle={() => toggleProfile(unitId)} closedLabel={`Steckbrief: ${name}`}
                            openLabel="Steckbrief schließen" controls={`steckbrief-${unitId}`} className="btn small ghost" />
                          {open && (
                            <div id={`steckbrief-${unitId}`} className="mt-2">
                              <UnitProfile unitId={unitId} unitName={name} stamp={stamp}
                                input={{ property, units: ownUnits, equipment: all, works, damages, costItems, today }}
                                onDocuments={onNavigate ? toFolder : undefined} />
                            </div>
                          )}
                        </div>
                      )
                    })()}
                    {areaMeters.length > 0 && (
                      <p className="muted m-0">
                        {'Zähler (auf der Seite Zähler gepflegt): '}
                        {areaMeters.map((m) => `${m.name} (${METER_TYPE_LABELS[m.type]}${m.meterNumber ? `, Nr. ${m.meterNumber}` : ''})`).join(' · ')}
                      </p>
                    )}
                  </Card>
                )
              })}
            </>
          )}
      </LoadGate>
      </TabPanel>
      {editing?.kind === 'new' && (
        <EquipmentDrawer propertyId={propertyId} propertyKind={property?.kind ?? null} units={ownUnits} tenancies={ownTenancies} plants={plants ?? []}
          unitId={editing.unitId} onClose={() => setEditing(null)} onSaved={(eq) => done(eq.id)} />
      )}
      {editing?.kind === 'edit' && (
        <EquipmentDrawer key={editing.eq.id} propertyId={propertyId} propertyKind={property?.kind ?? null} units={ownUnits} tenancies={ownTenancies} plants={plants ?? []}
          eq={editing.eq} removeOn={editing.removeOn} onClose={() => setEditing(null)} onSaved={(eq) => done(eq.id)} onStale={() => void reload()}
          onDelete={() => remove(editing.eq)} />
      )}
      {editing?.kind === 'renew' && (
        <RenewEquipmentDrawer key={editing.eq.id} propertyId={propertyId} eq={editing.eq} units={ownUnits} today={today} onClose={() => setEditing(null)} onSaved={done} onStale={() => void reload()} />
      )}
      {editing?.kind === 'letter' && settings && (
        <ContractorLetterDrawer name={editing.name} work={editing.work} units={ownUnits} property={property} settings={settings}
          onManageTemplates={onNavigate && (() => onNavigate('einstellungen', LETTER_TEMPLATES_TARGET))} onClose={() => setEditing(null)} />
      )}
      {editing?.kind === 'work' && (
        <WorkDrawer key={editing.work?.id ?? 'new'} propertyId={propertyId} work={editing.work} preset={editing.preset} units={ownUnits} equipment={all}
          costItems={costItems} damages={damages} today={today} onClose={() => setEditing(null)} onSaved={done} onStale={() => void reload()}
          {...(settings ? { onLetter: (work: WorkEntry, name: string) => { void reload(); setEditing({ kind: 'letter', name, work }) } } : {})}
          onInvoice={onInvoice ? (work, refund) => {
            // Erst schließen (gespeichert ist schon), sonst fragte der Sprung „Ungespeicherte Änderungen verwerfen?“ (Browserprüfung)
            flushSync(() => setEditing(null))
            void reload()
            onInvoice(workInvoiceStart(work, damages.find((d) => d.id === work.damageId) ?? null, refund))
          } : undefined}
          claim={claimWay}
          onRenew={(eq) => { setStamp((n) => n + 1); void reload(); setEditing({ kind: 'renew', eq }) }} />
      )}
      {editing?.kind === 'damage' && (
        <DamageDrawer key={editing.damage?.id ?? `new-${editing.as ?? 'damage'}`} propertyId={propertyId} damage={editing.damage} kind={editing.as ?? null} units={ownUnits} equipment={all}
          tenancies={ownTenancies} works={editing.damage ? works.filter((w) => w.damageId === editing.damage?.id) : []} today={today}
          onClose={() => setEditing(null)} onSaved={done} onStale={() => void reload()} onDeposit={onNavigate ? toDeposit : undefined} claim={claimWay}
          onOpenWork={(id) => { const work = works.find((w) => w.id === id); if (work) setEditing({ kind: 'work', work }) }}
          reminders={editing.damage ? reminders.filter((r) => r.damageId === editing.damage?.id) : []}
          onOpenReminder={openReminder}
          onNewReminder={reminderForDamage}
          onNewWork={editing.damage ? () => { if (editing.damage) workForDamage(editing.damage) } : undefined} />
      )}
      {editing?.kind === 'reminder' && (
        <ReminderDrawer key={editing.reminder?.id ?? 'new'} propertyId={propertyId} reminder={editing.reminder} preset={editing.preset} units={ownUnits} equipment={all} damages={damages}
          multipleProperties={multipleProperties} onClose={() => setEditing(null)} onSaved={done} onStale={() => { setStamp((n) => n + 1); void reload() }}
          onOpenDamage={(damage) => setEditing({ kind: 'damage', damage })} onDamageWork={workForDamage} />
      )}
      {editing?.kind === 'document' && (
        <DocumentDrawer propertyId={propertyId} subjects={documentSubjects(editing.subject)} subject={editing.subject} today={today}
          kind={documentKindFor(editing.subject, { works, damages, duty: editing.duty })} date={contextDateOf(editing.subject, { works, damages })}
          onClose={() => setEditing(null)} onSaved={() => setEditing(null)} />
      )}
      {editing?.kind === 'smoke' && (
        <SmokeAlarmsDrawer propertyId={propertyId} state={property?.state} units={dwellings} today={today} onClose={() => setEditing(null)} onSaved={(created) => done(...(Array.isArray(created) ? created.map((e) => e.id) : []))} />
      )}
    </>
  )
}
