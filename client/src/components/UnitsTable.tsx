// Die Karte „Wohnungen“ der Stammdaten als Tabelle mit Sortierung, Suche und Filter (#1051, Entwurf
// docs/superpowers/specs/2026-12-19-tabellen-design.md, Abschnitt 1): je Einheit Lage, Fläche, Mieter, Kaltmiete heute und
// je m², Stand, auf Wunsch über alle Objekte (#1041: Vergleichswohnungen innerhalb einer Größe nach je m² wählen). Werte
// aus unitTable.ts, Stand und Miete aus occupancy.ts. Die Wohnungen des gewählten Objekts kommen aus dem Bestand der App
// (ein Speichern ist sofort zu sehen), die übrigen Objekte lädt die Karte selbst über die vorhandenen Routen.
import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { api, fmtDate, fmtEuro, loadErrorText } from '../api'
import { localToday } from '../periodForm'
import { useProperty, withProperty } from '../property'
import { useSwitchTo } from '../period'
import { isArchived } from '../../../shared/archive.ts'
import { usageOf, type Tenancy, type Unit, type UnitUsage } from '../types'
import { connectionSummary, flatIdsWithRooms, roomCountOf } from '../unitForm'
import { unitWordAt } from '../unitWord'
import { featureFilterId, featuresText, INCLUSIVE_NOTE, perM2Text, unitChoices, unitTableRows, unitTableSpec, type UnitChoices, type UnitTablePart, type UnitTableRow } from '../unitTable'
import { TenantName, UnitName } from '../tenancyFileContext'
import { useTableView } from '../useTableView'
import type { UnitFeatureCount } from '../../../shared/types.ts'
import type { NavTarget } from '../nav'
import type { JumpTarget } from '../focus'
import Card from './Card'
import Field from './Field'
import { NoticeBox } from './Notice'
import { useAfterDelay } from './LoadGate'
import { useTabRevisit } from './Tabs'
import { useLoad } from '../useLoad'
import Table from './Table'
import TableTools, { groupedRows, SortHeader } from './TableTools'
import Term from './Term'
import { lockKeysText } from '../../../shared/lockKeys.ts'
import UnitFeaturesDrawer from './UnitFeaturesDrawer'
import { useToast } from './feedback'

// Der Tag davor, für „bis …“ (#259)
const dayBeforeIso = (iso: string): string => (iso ? new Date(Date.parse(`${iso}T00:00:00Z`) - 86400000).toISOString().slice(0, 10) : '')
// Kurz für die Liste (#259)
const USAGE_SHORT: Record<UnitUsage, string> = { vermietet: 'vermietet', eigen: 'Eigennutzung', ausgenommen: 'nicht beteiligt' }
const SCOPES = ['property', 'all'] as const

// Was je Objekt geladen ist (übrige Objekte unter „Alle Objekte“); `error`: Satz des Servers, die übrigen bleiben.
type Loaded = { parts: UnitTablePart[]; errors: { name: string; error: string }[] }
const NOTHING_LOADED: Loaded = { parts: [], errors: [] }

export default function UnitsTable({ units, tenancies, showsMeaHere, pinned, onFocused, onEdit, onNavigate, features, onFeaturesChanged, empty, after, cardProps }: {
  units: readonly Unit[]
  tenancies: readonly Tenancy[]
  // Bei einer Eigentumswohnung immer, sonst sobald eine Wohnung Anteile hat (wie bisher)
  showsMeaHere: boolean
  // Eine Einheit des gewählten Objekts, die sichtbar bleiben soll (eben gespeichert, Ziel eines Sprungs)
  // `focus`: Sprung (Integrationsdurchsicht S1). Die Karte fokussiert das ✎, sobald die Zeile zu sehen ist, und meldet es
  // mit `onFocused`; erst dann öffnet die Seite das Fenster, damit es sich das ✎ als Auslöser merkt.
  pinned: { id: string; reveal?: boolean; focus?: boolean } | null
  onFocused?: (id: string) => void
  onEdit: (u: Unit) => void
  onNavigate?: (tab: NavTarget, focus?: JumpTarget) => void
  // Die benutzten Merkmale aller Objekte (#1156); leer: kein „Merkmale verwalten“
  features: readonly UnitFeatureCount[]
  onFeaturesChanged: () => void | Promise<void>
  // Ohne Einheit im gewählten Objekt: der Leerzustand der Seite
  empty: ReactNode
  after?: ReactNode
  cardProps?: Record<string, unknown>
}) {
  const { properties, property } = useProperty()
  const switchTo = useSwitchTo()
  const toast = useToast()
  const several = properties.filter((p) => !isArchived(p)).length >= 2
  const [loaded, setLoaded] = useState<Loaded>(NOTHING_LOADED)

  const own: UnitTablePart = useMemo(() => ({ propertyId: property?.id ?? '', propertyName: property?.name ?? '', units, tenancies }), [property?.id, property?.name, units, tenancies])
  const today = localToday()
  const [scope, setScopeState] = useState<string>('property')
  const all = several && scope === 'all'
  const parts = useMemo(() => (all ? [own, ...loaded.parts] : [own]), [all, own, loaded.parts])
  const rows = useMemo(() => unitTableRows(parts, today), [parts, today])
  const floor = rows.some((r) => (r.unit.floor ?? '').trim() !== '')
  const mea = showsMeaHere || (all && rows.some((r) => r.unit.mea != null))
  // Mit Merkmalen gibt es etwas zu suchen, auch bei wenigen Einheiten (#1156)
  const hasFeatures = rows.some((r) => featuresText(r) !== null)
  // Als Text verglichen: Neu geladene Zeilen mit denselben Zimmerzahlen und Objekten bauen die Beschreibung nicht neu.
  const choiceText = useMemo(() => JSON.stringify(unitChoices(rows)), [rows])
  const spec = useMemo(() => unitTableSpec({ all, floor, mea, choices: JSON.parse(choiceText) as UnitChoices }), [all, floor, mea, choiceText])
  const view = useTableView({ id: 'wohnungen', rows, spec, scopes: several ? SCOPES : [], defaultScope: 'property', toolsFrom: hasFeatures ? 2 : undefined })
  // Der Umfang lebt im gemerkten Zustand der Tabelle; die Zeilen hängen an ihm, deshalb hier gespiegelt.
  useEffect(() => { setScopeState(view.state.scope ?? 'property') }, [view.state.scope])

  // Die übrigen nicht archivierten Objekte, nur unter „Alle Objekte“, je Objekt für sich (wie die Belegung). Geladen wie
  // überall über useLoad (Durchsicht S3): ein Abbruch je neuem Lauf, „Erneut versuchen“, frisch beim Zurückkommen.
  const others = useMemo(() => (all ? properties.filter((p) => !isArchived(p) && p.id !== property?.id) : []), [all, properties, property?.id])
  const load = useCallback(async (signal: AbortSignal) => {
    if (others.length === 0) { setLoaded(NOTHING_LOADED); return }
    const list = await Promise.all(others.map(async (p) => {
      try {
        const [u, t] = await Promise.all([
          api<Unit[]>(withProperty('/api/units', p.id), { signal }),
          api<Tenancy[]>(withProperty('/api/tenancies', p.id), { signal }),
        ])
        return { part: { propertyId: p.id, propertyName: p.name, units: u, tenancies: t } }
      } catch (e) {
        if (signal.aborted) throw e
        return { error: { name: p.name, error: loadErrorText(e) } }
      }
    }))
    if (signal.aborted) return
    setLoaded({
      parts: list.flatMap((x) => ('part' in x && x.part ? [x.part] : [])),
      errors: list.flatMap((x) => ('error' in x && x.error ? [x.error] : [])),
    })
  }, [others])
  const { state: loadState, retry, reload } = useLoad(load)
  useTabRevisit(() => reload().catch(() => {}))
  const loading = loadState.phase === 'loading' || (loadState.phase === 'ready' && loadState.loading)
  const late = useAfterDelay(all && loading)
  const [managing, setManaging] = useState(false)
  // Das Seitenfenster gibt den Fokus an seinen Auslöser zurück. Den gibt es ohne Merkmale nicht mehr (und nach „Rückgängig“ neu):
  // dann an den neuen Knopf, sonst an die Überschrift der Karte.
  const card = useRef<HTMLElement>(null)
  const manageButton = useRef<HTMLButtonElement>(null)
  const managed = useRef(false)
  useEffect(() => {
    if (managing) { managed.current = true; return }
    if (!managed.current) return
    managed.current = false
    if (document.activeElement !== null && document.activeElement !== document.body) return
    if (manageButton.current) { manageButton.current.focus(); return }
    const heading = card.current?.querySelector<HTMLElement>('h2, h3')
    if (heading) { heading.tabIndex = -1; heading.focus() }
  }, [managing])

  // Ein neues Objekt je Sprung oder Öffnen, damit dieselbe Wohnung ein zweites Mal festgehalten wird
  const { pin, reveal } = view
  const ownId = property?.id
  const [focusRow, setFocusRow] = useState<{ id: string } | null>(null)
  // Ein Sprung oder Speichern gilt einmal: Ein späterer Objektwechsel nimmt Suche und Filter nicht noch einmal zurück
  const handled = useRef<typeof pinned>(null)
  useEffect(() => {
    if (pinned === null || !ownId || handled.current === pinned) return
    handled.current = pinned
    if (pinned.reveal) reveal()
    pin(`${ownId}:${pinned.id}`)
    if (pinned.focus) setFocusRow({ id: pinned.id })
  }, [pinned, ownId, pin, reveal])
  // Erst fokussieren, wenn die Zeile zu sehen ist: Ein ✎ in einer ausgeblendeten Zeile nimmt keinen Fokus, und das
  // Fenster merkte sich sonst body als Auslöser (Integrationsdurchsicht S1, wie `FocusTenancyRow`).
  const onFocusedRef = useRef(onFocused)
  onFocusedRef.current = onFocused
  const { isShown } = view
  useLayoutEffect(() => {
    if (focusRow === null) return
    const key = `${ownId}:${focusRow.id}`
    if (rows.some((r) => r.key === key) && !isShown(key)) return
    setFocusRow(null)
    ;[...document.querySelectorAll<HTMLElement>('[data-unit-edit]')].find((b) => b.dataset.unitEdit === focusRow.id)?.focus({ preventScroll: true })
    onFocusedRef.current?.(focusRow.id)
  }, [focusRow, ownId, rows, isShown])

  // Zimmer und ihre Wohnung je Objekt, für die Kostenverteilung
  const unitsOf = useMemo(() => new Map(parts.map((p) => [p.propertyId, p.units])), [parts])
  const flatsOf = useMemo(() => new Map(parts.map((p) => [p.propertyId, flatIdsWithRooms(p.units)])), [parts])
  // Eingerückt unter der Wohnung steht ein Zimmer nur, solange sie sicher darüber steht: unsortiert und nicht nach etwas
  // gruppiert, das beide trennt.
  const sorted = view.state.sort !== null || (view.state.group !== undefined && view.state.group !== 'property')

  // Die Handgriffe der Zeilen über eine Referenz, damit der Zeilenbaum nur von den Daten abhängt (Durchsicht S5: eine
  // Suche im Reiter Mietverhältnisse rendert Stammdaten neu, die Wohnungszeilen aber nicht)
  const actions = useRef({ onEdit, editElsewhere: async (r: UnitTableRow) => {} })
  useLayoutEffect(() => {
    actions.current = {
      onEdit,
      editElsewhere: async (r: UnitTableRow) => {
        if (!(await switchTo(r.propertyId, undefined))) return
        toast(`Objekt gewechselt: „${r.propertyName}“`, 'info')
        onNavigate?.('stammdaten', { kind: 'unit', id: r.unit.id })
      },
    }
  })

  const row = (r: UnitTableRow) => {
    const u = r.unit
    const list = unitsOf.get(r.propertyId) ?? []
    const flats = flatsOf.get(r.propertyId) ?? new Set<string>()
    const here = r.propertyId === ownPropertyId
    const indent = r.room && !sorted
    const sub = [!floor ? u.floor : null, u.rooms != null ? `${u.rooms.toLocaleString('de-DE')} Zi.` : null, u.notes].filter(Boolean).join(' · ')
    return (
      <tr key={r.key} {...view.rowProps(r.key)}>
        {all && <td data-label="Objekt">{r.propertyName}</td>}
        <td data-label="Name" className={indent ? 'pl-6' : undefined}>
          {indent && <span aria-hidden="true">↳ </span>}
          <UnitName unitId={u.id} name={u.name} propertyId={r.propertyId} />
          {r.hasRooms && <span className="badge gray badge-next">{roomCountOf(list, u.id)} Zimmer</span>}
          {r.room && !indent && r.parentName !== null && <div className="muted cell-sub">{`Zimmer in ${r.parentName}`}</div>}
          {sub !== '' && <div className="muted cell-sub">{sub}</div>}
          {/* Unter dem Namen statt als Spalte: Die Tabelle ist schon breit, und die meisten Bestände haben keine (#1156) */}
          {featuresText(r) !== null && <div className="muted cell-sub"><span className="sr-only">Merkmale: </span>{featuresText(r)}</div>}
          {u.lockKeys !== undefined && <div className="muted cell-sub">Schlüssel: {lockKeysText(u.lockKeys)}</div>}
        </td>
        {floor && <td data-label="Lage">{u.floor ?? ''}</td>}
        <td className="num" data-label="Wohnfläche">{u.areaM2.toLocaleString('de-DE')} m²</td>
        {mea && <td className="num" data-label="MEA">{u.mea != null ? u.mea.toLocaleString('de-DE') : '-'}</td>}
        <td data-label="Mieter">
          {r.running.map((t, i) => <Fragment key={t.id}>{i > 0 && ', '}<TenantName tenancyId={t.id} name={t.name} propertyId={r.propertyId} /></Fragment>)}
          {r.upcoming !== null && <span className="muted">{r.upcoming}</span>}
        </td>
        <td className="num" data-label="Kaltmiete heute">
          {r.rentCents !== null ? fmtEuro(r.rentCents) : r.rentMissing ? <span className="muted">nicht erfasst</span> : ''}
          {r.rentCents !== null && r.rentInclusive && <div className="muted cell-sub">{INCLUSIVE_NOTE}</div>}
          {/* Mehrere laufende Mietverhältnisse: die Summe oben, die Mieten einzeln darunter (Integrationsdurchsicht) */}
          {r.rentCents !== null && (r.rentParts.length > 1 || r.rentMissing) && (
            <div className="muted cell-sub">{`${r.tenants.length} Mietverhältnisse: ${[...r.rentParts.map(fmtEuro), ...(r.rentMissing ? ['nicht erfasst'] : [])].join(' + ')}`}</div>
          )}
        </td>
        <td className="num" data-label="Kaltmiete je m²">{perM2Text(r.perM2Cents)}</td>
        <td data-label="Stand">
          {r.statusText}
          {r.statusNotes.map((n) => <div key={n} className="muted cell-sub">{n}</div>)}
        </td>
        <td data-label="Kostenverteilung">
          {flats.has(u.id) && <span className="badge gray" title="Die Wohnung wird über ihre Zimmer vermietet; die Zimmer nehmen an der Verteilung teil">über die Zimmer</span>}
          {!flats.has(u.id) && usageOf(u) === 'vermietet' && <span className="badge accent">beteiligt</span>}
          {!flats.has(u.id) && usageOf(u) === 'eigen' && (
            <span className="badge gray" title="In der Verteilbasis, Anteil trägt der Vermieter">
              Eigennutzung - Eigenanteil
            </span>
          )}
          {!flats.has(u.id) && usageOf(u) === 'ausgenommen' && (
            <span className="badge gray" title="Bleibt vollständig außen vor">nicht beteiligt</span>
          )}
          {/* Nutzungswechsel (#259) stehen unter der Angabe, mit dem Tag. */}
          {(u.usageChanges ?? []).length > 0 && (
            <div className="muted cell-sub">
              {[`${USAGE_SHORT[usageOf(u)]} bis ${fmtDate(dayBeforeIso((u.usageChanges ?? [])[0]?.from ?? ''))}`, ...(u.usageChanges ?? []).map((c) => `ab ${fmtDate(c.from)} ${USAGE_SHORT[c.usage]}`)].join(' · ')}
            </div>
          )}
          {/* Eine Einheit ohne Anschluss (#117, #142) soll man in der Liste sehen. */}
          {connectionSummary(u.noConnection ?? []) && (
            <span className="badge gray badge-next">{connectionSummary(u.noConnection ?? [])}</span>
          )}
        </td>
        <td className="actions no-print">
          {here ? (
            <span className="nowrap">
              <button className="btn small secondary" data-unit-edit={u.id} aria-label={`${unitWordAt(list, u, today).noun} bearbeiten: ${u.name}`} onClick={() => actions.current.onEdit(u)}>✎ Bearbeiten</button>
              {/* Gelöscht wird im Fenster „Bearbeiten“ (#991); sonst hat die Wohnung keine seltene Aktion, also kein Menü */}
            </span>
          ) : (
            <>
              <button className="btn small secondary" aria-label={`${unitWordAt(list, u, today).noun} bearbeiten: ${u.name}, wechselt zu „${r.propertyName}“`} onClick={() => void actions.current.editElsewhere(r)}>✎ Bearbeiten</button>
              <div className="muted cell-sub whitespace-normal">wechselt das Objekt</div>
            </>
          )}
        </td>
      </tr>
    )
  }
  const { rowProps, groups } = view
  const span = 8 + (all ? 1 : 0) + (floor ? 1 : 0) + (mea ? 1 : 0)
  const ownPropertyId = property?.id
  // Der Zeilenbaum hängt nur an Daten und Ansicht; `row` liest sonst nur Konstanten und `actions` (siehe oben).
  const body = useMemo(() => groupedRows({ groups, rows: view.rows }, span, row), [view.rows, groups, span, rowProps, all, floor, mea, sorted, unitsOf, flatsOf, ownPropertyId, today])

  const scopeField = several ? (
    <Field label="Objekte" className="table-scope">
      <select value={view.state.scope ?? 'property'} onChange={(e) => view.setScope(e.target.value === 'all' ? 'all' : 'property')}>
        <option value="property">{property?.name ?? 'Dieses Objekt'}</option>
        <option value="all">Alle Objekte</option>
      </select>
    </Field>
  ) : undefined

  return (
    <Card title={all ? 'Wohnungen aller Objekte' : 'Wohnungen'} {...cardProps} ref={card}
      aside={features.length > 0 && <button ref={manageButton} type="button" className="btn small secondary" onClick={() => setManaging(true)}>Merkmale verwalten …</button>}>
      {units.length === 0 && !all ? empty : (
        <>
          <TableTools view={view} noun={{ one: 'Einheit', many: 'Einheiten', none: 'Keine Einheit' }} searchIn={hasFeatures ? 'Wohnung, Mieter, Lage, Merkmal, Objekt' : 'Wohnung, Mieter, Lage, Objekt'} scope={scopeField}
            // Mitten im Laden stünden nur die Wohnungen dieses Objekts auf dem Blatt (Durchsicht M1)
            list={{ title: 'Wohnungen', wait: all && loading ? 'Drucken und CSV gibt es, sobald alle Objekte geladen sind.' : null, ...(all ? { place: 'Alle Objekte', propertyOf: (r: UnitTableRow) => r.propertyId } : { place: undefined, propertyOf: undefined }), leftOut: loaded.errors.length > 0 && all ? `nicht geladen: ${loaded.errors.map((e) => e.name).join(', ')}` : null }} />
          {/* Im Baum, solange „Alle Objekte“ gilt (Vorleser); der Satz erst nach der Verzögerung wie in LoadGate */}
          {all && <p className="muted m-0" role="status">{loading && late ? <><span className="spinner" />Lade die übrigen Objekte …</> : null}</p>}
          {all && !loading && loaded.errors.map((e) => <NoticeBox key={e.name} level="error" title={`Nicht geladen: ${e.name}`} action={e.error} fix={{ label: 'Erneut versuchen', onClick: retry }} />)}
          {/* Durchsicht S2: der gewohnte Leerzustand mit dem Weg zum Anlegen, damit fremde Wohnungen nicht als eigene gelten */}
          {units.length === 0 && all && empty}
          <div hidden={view.noMatch}>
            <Table className="stacked">
              <thead>
                <tr>
                  {all && <SortHeader view={view} column="property">Objekt</SortHeader>}
                  <SortHeader view={view} column="name">Name</SortHeader>
                  {floor && <SortHeader view={view} column="floor">Lage</SortHeader>}
                  <SortHeader view={view} column="area" className="num">Wohnfläche</SortHeader>
                  {/* Nicht sortierbar: Der Begriff ist selbst ein Knopf, und ein Knopf im Knopf geht nicht */}
                  {mea && <th className="num"><Term id="mea">MEA</Term></th>}
                  <SortHeader view={view} column="tenant">Mieter</SortHeader>
                  <SortHeader view={view} column="rent" className="num">Kaltmiete heute</SortHeader>
                  <SortHeader view={view} column="perM2" className="num"><span className="sr-only">Kaltmiete</span>{' '}je m²</SortHeader>
                  <SortHeader view={view} column="status">Stand</SortHeader>
                  <th>Kosten{'\u00ad'}verteilung</th>
                  <th className="no-print"></th>
                </tr>
              </thead>
              <tbody>{body}</tbody>
            </Table>
          </div>
        </>
      )}
      {after}
      {managing && <UnitFeaturesDrawer features={features} onClose={() => setManaging(false)} onChanged={async (renamed) => { if (renamed) view.renameFilter(featureFilterId(renamed.from), featureFilterId(renamed.to)); await Promise.all([onFeaturesChanged(), reload().catch(() => { /* die Karte zeigt den Ladefehler */ })]) }} />}
    </Card>
  )
}
