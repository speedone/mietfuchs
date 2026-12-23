// Die Akte einer Wohnung (#1168), aufgebaut wie die des Mieters: oben, was offen ist, dann Mieter, Eckdaten, Notiz, Zähler,
// Ausstattung, Verlauf und Dokumente. Sie zeigt nur; Mieter, Zimmer und Wohnung öffnen im selben Fenster ihre eigene Akte.
import { useCallback, useState } from 'react'
import { fmtDate, fmtEuro } from '../api'
import { subjectOptions } from '../documentForm'
import type { OccupancyRow } from '../occupancy'
import { localToday } from '../periodForm'
import { nothingOpenText, openNotes, placeDevices, placeDue, placeMeters, placeUnits, tenanciesOpen, unitFacts, unitHistory, unitOccupancy, unitOpenDamages, unitTenancies, type PlaceData, type PlaceMoney } from '../placeFile'
import { loadPlace, loadPlaceMoney } from '../placeFileLoad'
import { useOptionalProperty } from '../property'
import type { FileJump, TenancyFileInput } from '../tenancyFile'
import { PropertyName, TenantName, UnitName, type UnitFileTarget } from '../tenancyFileContext'
import { unitWordAt } from '../unitWord'
import type { Unit } from '../../../shared/types.ts'
import { useLoad } from '../useLoad'
import Drawer from './Drawer'
import { eventRow, FileDocuments, FileFacts, FileOpenSection, FileRows, FileSection, lineRow, openRow, tenancyOpenRows } from './FileParts'
import LoadGate from './LoadGate'

export default function UnitFileDrawer({ unitId, propertyId, name, onJump, onClose }: UnitFileTarget & {
  onJump: (jump: FileJump) => void
  onClose: () => void
}) {
  const property = useOptionalProperty()?.properties.find((p) => p.id === propertyId) ?? null
  const today = localToday()
  const [data, setData] = useState<PlaceData | null>(null)
  const [adding, setAdding] = useState(false)
  const [money, setMoney] = useState<PlaceMoney | null>(null)
  // Das Geld für sich: Scheitert es, bleibt der Rest der Akte erreichbar
  const loadBase = useCallback(async (signal: AbortSignal) => {
    const next = await loadPlace(propertyId, signal)
    if (!next.units.some((u) => u.id === unitId)) throw new Error('Diese Einheit gibt es nicht mehr.')
    if (!signal.aborted) setData(next)
  }, [propertyId, unitId])
  const loadMoney = useCallback(async (signal: AbortSignal) => {
    const next = await loadPlaceMoney(propertyId, unitId, today, signal)
    if (!signal.aborted) setMoney(next)
  }, [propertyId, unitId, today])
  const baseLoad = useLoad(loadBase)
  const moneyLoad = useLoad(loadMoney)

  const unit = data?.units.find((u) => u.id === unitId)
  const row = data ? unitOccupancy(data, unitId, today) : null
  const parent = unit?.parentUnitId ? data?.units.find((u) => u.id === unit.parentUnitId) : undefined
  const noun = data && unit ? unitWordAt(data.units, unit, today).noun : 'Einheit'
  const units = data?.units.filter((u) => u.id === unitId || u.parentUnitId === unitId) ?? []

  return (
    <Drawer open title={`Akte: ${unit?.name ?? name}`} width={680} cancelLabel="Schließen" onClose={onClose} value={adding}
      subtitle={<>{property && <><PropertyName propertyId={property.id} name={property.name} />{' › '}</>}{parent && <><UnitName unitId={parent.id} name={parent.name} propertyId={propertyId} />{' › '}</>}{parent ? 'Zimmer' : noun}</>}>
      <LoadGate state={baseLoad.state} retry={baseLoad.retry} what="die Akte">
        <div className="stack">
          {data && unit && row && (
            <>
              <UnitFileBody data={data} unit={unit} row={row} propertyId={propertyId} today={today} property={property} money={money} onJump={onJump} moneyLoad={moneyLoad} />
              <FileDocuments propertyId={propertyId} path={`/api/documents?unit=${encodeURIComponent(unitId)}`} today={today} label={`Dokumente zu ${unit.name}`}
                subjects={subjectOptions(property?.name ?? '', units, unitTenancies(data, unitId))} subject={`u:${unitId}`} adding={adding} onAdding={setAdding}
                empty="Noch keine Dokumente zu dieser Einheit und ihren Mietern, etwa Grundriss, Fotos oder Mietvertrag." />
            </>
          )}
        </div>
      </LoadGate>
    </Drawer>
  )
}

function UnitFileBody({ data, unit, row, propertyId, today, property, money, onJump, moneyLoad }: {
  data: PlaceData
  unit: Unit
  row: OccupancyRow
  propertyId: string
  today: string
  property: TenancyFileInput['property']
  money: PlaceMoney | null
  onJump: (jump: FileJump) => void
  moneyLoad: Pick<ReturnType<typeof useLoad>, 'state' | 'retry'>
}) {
  const unitId = unit.id
  const edit = (what: string) => (
    <button type="button" className="btn small secondary" onClick={() => onJump({ label: '', target: 'stammdaten', focus: { kind: 'unit', id: unitId } })}>✎ Bearbeiten<span className="sr-only">{`: ${what}`}</span></button>
  )
  // Erst mit dem Stand der Mieten: Vorher zeigt der Abschnitt „lädt“ oder den Fehler
  const open = money ? tenanciesOpen(unitTenancies(data, unitId), money, property) : []
  const rooms = row.hasRooms ? placeUnits(data, today, unitId) : []
  const meters = placeMeters(data, unitId)
  const devices = placeDevices(data, unitId, today)
  const history = unitHistory(data, unitId)
  return (
    <>
      <FileOpenSection today={today} money={moneyLoad} notes={openNotes(open)} empty={nothingOpenText(open)} onJump={onJump}
        rows={[...placeDue(data, today, property, unitId).map(openRow), ...unitOpenDamages(data, unitId).map(openRow), ...tenancyOpenRows(open, propertyId, (id) => (id === unitId ? '' : data.units.find((u) => u.id === id)?.name ?? ''))]} />
      {rooms.length > 0 && (
        <FileSection title="Zimmer">
          <FileRows onJump={onJump} many="Zimmer" rows={rooms.map((r) => ({
            key: r.row.unitId, spoken: r.row.name, jump: null,
            content: <><UnitName unitId={r.row.unitId} name={r.row.name} propertyId={propertyId} /><span className="muted">{` · ${r.row.text}`}</span></>,
          }))} />
        </FileSection>
      )}
      {(row.tenancies.length > 0 || rooms.length === 0) && (
        <FileSection title="Mieter">
          {row.tenancies.length === 0 ? <p className="muted">Noch kein Mietverhältnis.</p> : (
            <FileRows onJump={onJump} many="Mieter" rows={row.tenancies.map((t) => ({
              key: t.id, spoken: t.tenantName, jump: null,
              content: <><TenantName tenancyId={t.id} name={t.tenantName} propertyId={propertyId} /><span className="muted">{` · ${t.period}${t.rentCents !== null ? ` · ${t.rentLabel} ${fmtEuro(t.rentCents)}` : ''}${t.parking !== null ? ` · ${t.parking}` : ''}`}</span></>,
            }))} />
          )}
        </FileSection>
      )}
      <FileSection title="Eckdaten" aside={edit('Eckdaten')}><FileFacts facts={unitFacts(unit, row)} /></FileSection>
      {(unit.notes ?? '').trim() !== '' && <FileSection title="Notiz" aside={edit('Notiz')}><p className="whitespace-pre-wrap">{unit.notes}</p></FileSection>}
      {meters.length > 0 && <FileSection title="Zähler"><FileRows rows={meters.map(lineRow)} onJump={onJump} many="Zähler" /></FileSection>}
      {devices.length > 0 && <FileSection title="Ausstattung"><FileRows rows={devices.map(lineRow)} onJump={onJump} many="Geräte" /></FileSection>}
      <FileSection title="Verlauf">
        {unitTenancies(data, unitId).length > 0 && <p className="muted">Zahlungen, Abrechnungen und Forderungen stehen in der Akte des Mieters.</p>}
        {history.length === 0 ? <p className="muted">Noch kein Eintrag.</p> : <FileRows onJump={onJump} many="Einträge" rows={history.map((e) => eventRow(e, propertyId))} />}
      </FileSection>
    </>
  )
}
