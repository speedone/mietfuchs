// Seite „Ausstattung & Wartung“ (#801, Entwurf 10.2): was in Haus und Wohnungen eingebaut ist, je Bereich eine Karte
// („Ganzes Haus“, dann jede Wohnung), mit „Seit“, Eigentum, Zustand und dem Verlauf erneuerter Geräte. Ausgebaute stehen
// erst auf Wunsch da. Unter jeder Wohnung die Zähler zur Ansicht (sie werden auf der Seite Zähler gepflegt). Logik in
// equipmentForm.ts. Der Reiter „Prüfungen“ (PR 4, WartungPruefungen.tsx) zeigt Prüfpflichten und eigene Termine; beide
// Reiter bleiben eingehängt (Muster der Seite Belege), ein Sprung aus „Demnächst fällig“ wechselt in „Prüfungen“.
// PR 5: Reiter „Arbeiten“ (WartungArbeiten.tsx) und „Kosten je Wohnung“ (WartungKosten.tsx); an jeder Gerätezeile und
// jeder Prüfung „Arbeit eintragen“ und „Dokument ablegen“ (E27). Das Fenster „Arbeit“ hält diese Seite für alle Wege.
// PR 7: Reiter „Schäden“ (WartungSchaeden.tsx, Fenster DamageDrawer.tsx); eine Arbeit kann zu einem Schaden gehören,
// ein Dokument an einem Schaden hängen. Die Reiterleiste bricht um (flex-wrap), auch fünf Reiter passen bei 390 px.
import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { api, errorText } from '../api'
import DamageDrawer from '../components/DamageDrawer'
import DocumentDrawer from '../components/DocumentDrawer'
import WorkDrawer from '../components/WorkDrawer'
import { contextDateOf } from '../documentBatch'
import { damageSubjectOptions, documentKindFor, equipmentSubjectOptions, subjectOptions, workSubjectOptions } from '../documentForm'
import { ActionMenu } from '../components/ActionMenu'
import Card from '../components/Card'
import EmptyState from '../components/EmptyState'
import EquipmentDrawer from '../components/EquipmentDrawer'
import { useConfirm, useToast } from '../components/feedback'
import LoadGate from '../components/LoadGate'
import PageHeader from '../components/PageHeader'
import RenewEquipmentDrawer from '../components/RenewEquipmentDrawer'
import SmokeAlarmsDrawer from '../components/SmokeAlarmsDrawer'
import Table from '../components/Table'
import {
  conditionLabel, equipmentAreas, equipmentDeleteQuestion, ownershipLabel, partialDateLabel, removedCount, smokeAlarmUnits,
} from '../equipmentForm'
import { localToday } from '../periodForm'
import { useOptionalProperty, withProperty } from '../property'
import { isRemoved } from '../../../shared/equipment.ts'
import { kindSpec } from '../../../shared/maintenance/catalog.ts'
import type { CostItem, Damage, Equipment, HeatingPlant, Meter, WorkEntry } from '../../../shared/types.ts'
import type { DutyListItem } from '../../../shared/maintenance/duties.ts'
import { METER_TYPE_LABELS, type Tenancy, type Unit } from '../types'
import { useLoad } from '../useLoad'
import { useSaving } from '../useSaving'
import { flushSync } from 'react-dom'
import type { JumpTarget } from '../focus'
import { workInvoiceStart, type WorkInvoiceStart } from '../workInvoice'
import { NEW_UNIT_TARGET } from '../jumpTargets'
import type { Tab } from '../nav'
import { placeOfDamage } from '../damageForm'
import { workPresetForDuties, type WorkPreset } from '../workForm'
import WartungArbeiten from './WartungArbeiten'
import WartungKosten from './WartungKosten'
import WartungPruefungen, { type WartungFocus } from './WartungPruefungen'
import WartungSchaeden from './WartungSchaeden'

type View = 'ausstattung' | 'pruefungen' | 'arbeiten' | 'schaeden' | 'kosten'
const VIEWS: readonly View[] = ['ausstattung', 'pruefungen', 'arbeiten', 'schaeden', 'kosten']
const VIEW_LABELS: Readonly<Record<View, string>> = { ausstattung: 'Ausstattung', pruefungen: 'Prüfungen', arbeiten: 'Arbeiten', schaeden: 'Schäden', kosten: 'Kosten je Wohnung' }

type Editing =
  | { kind: 'new'; unitId: string | null }
  | { kind: 'edit'; eq: Equipment; removeOn?: string }
  | { kind: 'renew'; eq: Equipment }
  | { kind: 'smoke' }
  | { kind: 'work'; work: WorkEntry | null; preset?: WorkPreset }
  | { kind: 'document'; subject: string; duty?: boolean }
  | { kind: 'damage'; damage: Damage | null }

type RowAction = 'work' | 'document' | 'renew' | 'remove' | 'delete'

export default function Wartung({ units, tenancies, plants, focus, onFocusDone, onNavigate, onInvoice }: {
  units: Unit[] | null
  tenancies: Tenancy[] | null
  plants?: readonly HeatingPlant[]
  focus?: JumpTarget | null
  onFocusDone?: () => void
  // Sprung aus dem Fenster „Schaden“ in die Kaution (#801, PR 7)
  onNavigate?: (tab: Tab, focus?: JumpTarget) => void
  // „Rechnung erfassen“ im Fenster der Arbeit (Praxisrunde B): App.tsx führt auf die Seite Kosten
  onInvoice?: (start: WorkInvoiceStart) => void
}) {
  const propertyCtx = useOptionalProperty()
  const property = propertyCtx?.property ?? null
  const multipleProperties = (propertyCtx?.properties.length ?? 0) > 1
  const [view, setView] = useState<View>('ausstattung')
  const [stamp, setStamp] = useState(0)
  const [jump, setJump] = useState<WartungFocus | null>(null)
  // Sprung aus „Demnächst fällig“: in den Reiter „Prüfungen“, dort öffnet die Liste den Eintrag.
  useEffect(() => {
    if (!focus || (focus.kind !== 'duty' && focus.kind !== 'reminder' && focus.kind !== 'duties' && focus.kind !== 'dutyDone')) return
    setView('pruefungen')
    if (focus.kind === 'dutyDone') setJump({ kind: 'done', ids: focus.ids })
    else if (focus.kind === 'duties') { if (focus.group) setJump({ kind: 'group', key: focus.group }) }
    else setJump({ kind: focus.kind, id: focus.id })
    onFocusDone?.()
  }, [focus, onFocusDone])
  const jumpDone = useCallback(() => setJump(null), [])
  const tabs = useRef<Record<View, HTMLButtonElement | null>>({ ausstattung: null, pruefungen: null, arbeiten: null, schaeden: null, kosten: null })
  const onKey = (e: KeyboardEvent) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight' && e.key !== 'Home' && e.key !== 'End') return
    e.preventDefault()
    const at = VIEWS.indexOf(view)
    const next = e.key === 'Home' ? VIEWS[0] : e.key === 'End' ? VIEWS[VIEWS.length - 1] : VIEWS[(at + (e.key === 'ArrowRight' ? 1 : VIEWS.length - 1)) % VIEWS.length]
    if (!next) return
    setView(next)
    tabs.current[next]?.focus()
  }
  const propertyId = property?.id ?? null
  const [all, setAll] = useState<Equipment[]>([])
  const [meters, setMeters] = useState<Meter[]>([])
  const [works, setWorks] = useState<WorkEntry[]>([])
  const [costItems, setCostItems] = useState<CostItem[]>([])
  const [damages, setDamages] = useState<Damage[]>([])
  const [editing, setEditing] = useState<Editing | null>(null)
  const [withRemoved, setWithRemoved] = useState(false)
  const confirm = useConfirm()
  const toast = useToast()
  const saving = useSaving()
  const today = localToday()

  const fetchAll = useCallback(async (signal: AbortSignal) => {
    const [eqs, ms, ws, cs, ds] = await Promise.all([
      api<Equipment[]>(withProperty('/api/equipment', propertyId), { signal }),
      api<Meter[]>(withProperty('/api/meters', propertyId), { signal }),
      api<WorkEntry[]>(withProperty('/api/works', propertyId), { signal }),
      api<CostItem[]>(withProperty('/api/costItems', propertyId), { signal }),
      api<Damage[]>(withProperty('/api/damages', propertyId), { signal }),
    ])
    if (signal.aborted) return
    setAll(eqs)
    setMeters(ms)
    setWorks(ws)
    setCostItems(cs)
    setDamages(ds)
  }, [propertyId])
  const { state, retry, reload } = useLoad(fetchAll)

  // Ohne gewähltes Objekt (Seitentests) alle Wohnungen, wie die Route mit genau einem Objekt.
  const ownUnits = (units ?? []).filter((u) => propertyId === null || u.propertyId === propertyId)
  // Nur Wohnungen bekommen Rauchwarnmelder in einem Schritt, keine Zimmer und Stellplätze (Durchsicht K5).
  const dwellings = smokeAlarmUnits(ownUnits, tenancies ?? [])
  const unitIds = new Set(ownUnits.map((u) => u.id))
  const ownTenancies = (tenancies ?? []).filter((t) => unitIds.has(t.unitId))
  const areas = equipmentAreas(all, ownUnits, today, withRemoved, property?.kind)
  const hidden = removedCount(all, today)
  const done = () => { setEditing(null); setStamp((n) => n + 1); void reload() }
  // Zurück aus „Rechnung erfassen“ (Praxisrunde B): das Fenster der Arbeit bzw. des Schadens wieder öffnen, sobald frisch geladen
  useEffect(() => {
    if (!focus || (focus.kind !== 'work' && focus.kind !== 'damage') || !('id' in focus)) return
    if (state.phase === 'loading' || (state.phase === 'ready' && state.loading)) return
    if (focus.kind === 'work') {
      const work = works.find((w) => w.id === focus.id)
      setView('arbeiten')
      if (work) setEditing({ kind: 'work', work })
    } else {
      const damage = damages.find((d) => d.id === focus.id)
      setView('schaeden')
      if (damage) setEditing({ kind: 'damage', damage })
    }
    onFocusDone?.()
  }, [focus, onFocusDone, state, works, damages])

  async function remove(eq: Equipment) {
    const ok = await confirm({ title: `„${eq.label}“ löschen?`, message: equipmentDeleteQuestion(eq), confirmLabel: 'Löschen', danger: true })
    if (!ok) return
    try {
      await api(withProperty(`/api/equipment/${encodeURIComponent(eq.id)}`, propertyId), { method: 'DELETE' })
      toast(`„${eq.label}“ gelöscht.`)
      setStamp((n) => n + 1)
      void reload()
    } catch (e) {
      toast(errorText(e), 'error')
    }
  }

  const choose = (eq: Equipment, action: RowAction) => {
    if (action === 'work') setEditing({ kind: 'work', work: null, preset: { place: `equipment:${eq.id}` } })
    else if (action === 'document') setEditing({ kind: 'document', subject: `e:${eq.id}` })
    else if (action === 'renew') setEditing({ kind: 'renew', eq })
    else if (action === 'remove') setEditing({ kind: 'edit', eq, removeOn: today.split('-').reverse().join('.') })
    else void saving.run(() => remove(eq))
  }

  const menuOf = (eq: Equipment) => {
    const gone = isRemoved(eq, today) || eq.removedOn
    const replaced = all.some((e) => e.replacesId === eq.id)
    const reason = replaced ? 'Schon erneuert; das neue Gerät steht in der Liste.' : gone ? 'Schon ausgebaut.' : null
    return [
      { id: 'work' as const, label: 'Arbeit eintragen', reason: null },
      { id: 'document' as const, label: 'Dokument ablegen', reason: null },
      { id: 'renew' as const, label: 'Erneuern', reason },
      { id: 'remove' as const, label: 'Ausbauen', reason },
      { id: 'delete' as const, label: 'Löschen …', reason: null, danger: true },
    ]
  }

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
  const workForDamage = (d: Damage) => setEditing({ kind: 'work', work: null, preset: { place: placeOfDamage(d), kind: 'repair', damageId: d.id } })
  const toDeposit = (tenancyId: string) => {
    setEditing(null)
    onNavigate?.('stammdaten', { kind: 'deposit', tenancyId })
  }

  return (
    <>
      <PageHeader title="Ausstattung & Wartung" context="property"
        subtitle="Was in Haus und Wohnungen eingebaut ist, seit wann, wem es gehört, und welche Prüfungen anstehen."
        actions={view === 'ausstattung' ? (
          <>
            <button className="btn" onClick={() => add(null)}>+ Gerät anlegen</button>
            {dwellings.length > 0 && <button className="btn secondary" onClick={() => setEditing({ kind: 'smoke' })}>+ Rauchwarnmelder für alle Wohnungen anlegen</button>}
          </>
        ) : view === 'arbeiten' ? <button className="btn" onClick={addWork}>+ Arbeit anlegen</button>
          : view === 'schaeden' && <button className="btn" onClick={addDamage}>+ Schaden anlegen</button>} />
      <div role="tablist" aria-label="Ansicht von Ausstattung und Wartung" className="flex flex-wrap gap-1 border-b border-line mb-4 no-print" onKeyDown={onKey}>
        {VIEWS.map((v) => (
          <button key={v} ref={(el) => { tabs.current[v] = el }} type="button" role="tab" id={`wartung-tab-${v}`} aria-controls={`wartung-${v}`}
            aria-selected={view === v} tabIndex={view === v ? 0 : -1} onClick={() => setView(v)}
            className="min-h-9 px-4 py-2 -mb-px cursor-pointer border-0 border-b-2 border-solid border-transparent bg-transparent text-m text-muted font-medium hover:text-text aria-selected:border-accent aria-selected:text-text aria-selected:font-strong">
            {VIEW_LABELS[v]}
          </button>
        ))}
      </div>
      <div role="tabpanel" id="wartung-pruefungen" aria-labelledby="wartung-tab-pruefungen" hidden={view !== 'pruefungen'} tabIndex={0}>
        <WartungPruefungen propertyId={propertyId} units={ownUnits} equipment={all} multipleProperties={multipleProperties}
          stamp={stamp} focus={jump} onFocusDone={jumpDone} onWork={workForDuty} onDocument={documentForDuty} onDone={doneForDuties} />
      </div>
      <div role="tabpanel" id="wartung-arbeiten" aria-labelledby="wartung-tab-arbeiten" hidden={view !== 'arbeiten'} tabIndex={0}>
        <LoadGate state={state} retry={retry} what="die Arbeiten">
          <WartungArbeiten works={works} units={ownUnits} equipment={all} costItems={costItems} onNew={addWork}
            onEdit={(work) => setEditing({ kind: 'work', work })} onDocument={(work) => setEditing({ kind: 'document', subject: `w:${work.id}` })} />
        </LoadGate>
      </div>
      <div role="tabpanel" id="wartung-schaeden" aria-labelledby="wartung-tab-schaeden" hidden={view !== 'schaeden'} tabIndex={0}>
        <LoadGate state={state} retry={retry} what="die Schäden">
          <WartungSchaeden damages={damages} units={ownUnits} equipment={all} works={works} costItems={costItems} onNew={addDamage}
            onEdit={(damage) => setEditing({ kind: 'damage', damage })} onWork={workForDamage}
            onDocument={(d) => setEditing({ kind: 'document', subject: `d:${d.id}` })} />
        </LoadGate>
      </div>
      <div role="tabpanel" id="wartung-kosten" aria-labelledby="wartung-tab-kosten" hidden={view !== 'kosten'} tabIndex={0}>
        {view === 'kosten' && <WartungKosten propertyId={propertyId} stamp={stamp} />}
      </div>
      <div role="tabpanel" id="wartung-ausstattung" aria-labelledby="wartung-tab-ausstattung" hidden={view !== 'ausstattung'} tabIndex={0}>
      <LoadGate state={state} retry={retry} what="die Ausstattung">
        {all.length === 0 && meters.length === 0 && units !== null && ownUnits.length === 0
          ? (
            // Praxisrunde A: Ohne Wohnungen kommt zuerst die Wohnung; Geräte am Haus gehen trotzdem.
            <EmptyState action={onNavigate ? { label: 'Wohnung anlegen', onClick: () => onNavigate('stammdaten', NEW_UNIT_TARGET) } : null}
              secondary={{ label: '+ Gerät anlegen', onClick: () => add(null) }}>
              Legen Sie zuerst Wohnungen an. Danach erfassen Sie hier, was in Haus und Wohnungen eingebaut ist, und Mietfuchs nennt die Prüfungen.
            </EmptyState>
          )
          : all.length === 0 && meters.length === 0
          ? (
            <EmptyState action={{ label: '+ Gerät anlegen', onClick: () => add(null) }}
              secondary={dwellings.length > 0 ? { label: '+ Rauchwarnmelder für alle Wohnungen anlegen', onClick: () => setEditing({ kind: 'smoke' }) } : null}>
              Noch keine Ausstattung in diesem Objekt. Ein Jahr genügt als Angabe, wann etwas eingebaut wurde.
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
              {areas.map((area) => {
                const areaMeters = area.unitId === null ? [] : meters.filter((m) => m.unitId === area.unitId)
                return (
                  <Card key={area.key} title={area.title}
                    aside={<button className="btn small secondary" onClick={() => add(area.unitId)}>+ Gerät anlegen<span className="sr-only">{`: ${area.title}`}</span></button>}>
                    {area.rows.length === 0
                      ? <p className="muted m-0">Noch nichts eingetragen.</p>
                      : (
                        <Table aria-label={`Ausstattung: ${area.title}`} className="stacked">
                          <thead>
                            <tr><th>Art</th><th>Bezeichnung</th><th className="num">Anzahl</th><th>Seit</th><th>Eigentum</th><th>Zustand</th><th><span className="sr-only">Aktionen</span></th></tr>
                          </thead>
                          <tbody>
                            {area.rows.map(({ eq, history }) => (
                              <tr key={eq.id}>
                                <td data-label="Art">{kindSpec(eq.kind).label}</td>
                                <td data-label="Bezeichnung">
                                  {eq.label}
                                  {(eq.manufacturer || eq.model) && <span className="muted">{` · ${[eq.manufacturer, eq.model].filter(Boolean).join(' ')}`}</span>}
                                  {history && <p className="muted m-0">{history}</p>}
                                  {eq.removedOn && <p className="muted m-0">{`ausgebaut ${partialDateLabel(eq.removedOn)}`}</p>}
                                </td>
                                <td data-label="Anzahl" className="num">{eq.quantity}</td>
                                <td data-label="Seit">{partialDateLabel(eq.installedOn) || 'unbekannt'}</td>
                                <td data-label="Eigentum">{ownershipLabel(eq.ownership)}</td>
                                <td data-label="Zustand">{conditionLabel(eq.condition)}</td>
                                <td>
                                  <button className="btn small secondary" onClick={() => setEditing({ kind: 'edit', eq })}>✎ Bearbeiten<span className="sr-only">{`: ${eq.label}`}</span></button>{' '}
                                  <ActionMenu context={eq.label} items={menuOf(eq)} onSelect={(id) => choose(eq, id)} />
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </Table>
                      )}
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
      </div>
      {editing?.kind === 'new' && (
        <EquipmentDrawer propertyId={propertyId} propertyKind={property?.kind ?? null} units={ownUnits} tenancies={ownTenancies} plants={plants ?? []}
          unitId={editing.unitId} onClose={() => setEditing(null)} onSaved={done} />
      )}
      {editing?.kind === 'edit' && (
        <EquipmentDrawer key={editing.eq.id} propertyId={propertyId} propertyKind={property?.kind ?? null} units={ownUnits} tenancies={ownTenancies} plants={plants ?? []}
          eq={editing.eq} removeOn={editing.removeOn} onClose={() => setEditing(null)} onSaved={done} onStale={() => void reload()} />
      )}
      {editing?.kind === 'renew' && (
        <RenewEquipmentDrawer key={editing.eq.id} propertyId={propertyId} eq={editing.eq} today={today} onClose={() => setEditing(null)} onSaved={done} onStale={() => void reload()} />
      )}
      {editing?.kind === 'work' && (
        <WorkDrawer key={editing.work?.id ?? 'new'} propertyId={propertyId} work={editing.work} preset={editing.preset} units={ownUnits} equipment={all}
          costItems={costItems} damages={damages} today={today} onClose={() => setEditing(null)} onSaved={done} onStale={() => void reload()}
          onInvoice={onInvoice ? (work, refund) => {
            // Erst schließen (gespeichert ist schon), sonst fragte der Sprung „Offene Eingaben verwerfen?“ (Browserprüfung)
            flushSync(() => setEditing(null))
            void reload()
            onInvoice(workInvoiceStart(work, damages.find((d) => d.id === work.damageId) ?? null, refund))
          } : undefined} />
      )}
      {editing?.kind === 'damage' && (
        <DamageDrawer key={editing.damage?.id ?? 'new'} propertyId={propertyId} damage={editing.damage} units={ownUnits} equipment={all}
          tenancies={ownTenancies} works={editing.damage ? works.filter((w) => w.damageId === editing.damage?.id) : []} today={today}
          onClose={() => setEditing(null)} onSaved={done} onStale={() => void reload()} onDeposit={onNavigate ? toDeposit : undefined}
          onOpenWork={(id) => { const work = works.find((w) => w.id === id); if (work) setEditing({ kind: 'work', work }) }}
          onNewWork={editing.damage ? () => { if (editing.damage) workForDamage(editing.damage) } : undefined} />
      )}
      {editing?.kind === 'document' && (
        <DocumentDrawer propertyId={propertyId} subjects={documentSubjects(editing.subject)} subject={editing.subject} today={today}
          kind={documentKindFor(editing.subject, { works, duty: editing.duty })} date={contextDateOf(editing.subject, { works, damages })}
          onClose={() => setEditing(null)} onSaved={() => setEditing(null)} />
      )}
      {editing?.kind === 'smoke' && (
        <SmokeAlarmsDrawer propertyId={propertyId} state={property?.state} units={dwellings} today={today} onClose={() => setEditing(null)} onSaved={done} />
      )}
    </>
  )
}
