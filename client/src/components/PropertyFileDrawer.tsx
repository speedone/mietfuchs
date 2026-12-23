// Die Akte eines Objekts (#1168), aufgebaut wie die von Mieter und Wohnung: oben, was offen ist, dann die Wohnungen mit ihren
// Mietern, Eckdaten samt Schlüsseln, Zähler und Ausstattung des Hauses, Arbeiten und Schäden aller Orte und die Dokumente des Hauses.
import { useCallback, useState } from 'react'
import { subjectOptions } from '../documentForm'
import { localToday } from '../periodForm'
import { nothingOpenText, openNotes, placeDevices, placeDue, placeMeters, placeUnits, propertyFacts, propertyHistory, propertyOpenDamages, tenanciesOpen, unitOpenCount, type PlaceData, type PlaceMoney } from '../placeFile'
import { loadPlace, loadPlaceMoney } from '../placeFileLoad'
import { useOptionalProperty } from '../property'
import type { FileJump } from '../tenancyFile'
import { TenantName, UnitName, type PropertyFileTarget } from '../tenancyFileContext'
import { FLAT_WORD, unitWordAt } from '../unitWord'
import type { Property, StoredDocument } from '../../../shared/types.ts'
import { useLoad } from '../useLoad'
import Drawer from './Drawer'
import { eventRow, FileDocuments, FileFacts, FileOpenSection, FileRows, FileSection, lineRow, openRow, tenancyOpenRows } from './FileParts'
import LoadGate from './LoadGate'

const ofHouse = (d: StoredDocument): boolean => d.unitId === null && d.tenancyId === null

export default function PropertyFileDrawer({ propertyId, name, onJump, onClose }: PropertyFileTarget & {
  onJump: (jump: FileJump) => void
  onClose: () => void
}) {
  const property = useOptionalProperty()?.properties.find((p) => p.id === propertyId) ?? null
  const today = localToday()
  const [data, setData] = useState<PlaceData | null>(null)
  const [money, setMoney] = useState<PlaceMoney | null>(null)
  const [adding, setAdding] = useState(false)
  const baseLoad = useLoad(useCallback(async (signal: AbortSignal) => {
    const next = await loadPlace(propertyId, signal)
    if (!signal.aborted) setData(next)
  }, [propertyId]))
  // Das Geld für sich: Scheitert es, bleibt der Rest der Akte erreichbar
  const moneyLoad = useLoad(useCallback(async (signal: AbortSignal) => {
    const next = await loadPlaceMoney(propertyId, null, today, signal)
    if (!signal.aborted) setMoney(next)
  }, [propertyId, today]))
  const title = property?.name ?? name
  return (
    <Drawer open title={`Akte: ${title}`} subtitle="Objekt" width={680} cancelLabel="Schließen" onClose={onClose} value={adding}>
      <LoadGate state={baseLoad.state} retry={baseLoad.retry} what="das Objekt">
        <div className="stack">
          {data && property && <PropertyFileBody data={data} property={property} today={today} money={money} moneyLoad={moneyLoad} onJump={onJump} />}
          {data && (
            <FileDocuments propertyId={propertyId} path="/api/documents" keep={ofHouse} today={today} label={`Dokumente zu ${title}`}
              subjects={subjectOptions(title, [], [])} subject="p" adding={adding} onAdding={setAdding}
              note="Dokumente der Einheiten und Mieter stehen in deren Akten."
              empty="Noch keine Dokumente zum ganzen Haus, etwa Hausordnung, Energieausweis oder Versicherung." />
          )}
        </div>
      </LoadGate>
    </Drawer>
  )
}

function PropertyFileBody({ data, property, today, money, moneyLoad, onJump }: {
  data: PlaceData
  property: Property
  today: string
  money: PlaceMoney | null
  moneyLoad: Pick<ReturnType<typeof useLoad>, 'state' | 'retry'>
  onJump: (jump: FileJump) => void
}) {
  const propertyId = property.id
  // Erst mit dem Stand der Mieten: Vorher zeigt der Abschnitt „lädt“ oder den Fehler
  const open = money ? tenanciesOpen(data.tenancies, money, property) : null
  // Bei vielen Einheiten steht nur der Anfang der Liste da: zuerst, was das ganze Haus betrifft und überfällig ist, dann was Mieter jetzt schulden
  const items = (open ?? []).flatMap((t) => t.items.map((item) => ({ ...t, items: [item] })))
  const red = items.filter((t) => t.items[0]?.tone === 'red')
  const rest = items.filter((t) => t.items[0]?.tone !== 'red')
  const names = new Map(data.units.map((u) => [u.id, u.name]))
  const unitName = (id: string): string => names.get(id) ?? ''
  const units = placeUnits(data, today)
  const flatsOnly = data.units.every((u) => unitWordAt(data.units, u, today) === FLAT_WORD)
  const meters = placeMeters(data, null)
  const devices = placeDevices(data, null, today)
  const history = propertyHistory(data)
  return (
    <>
      <FileOpenSection today={today} money={moneyLoad} notes={openNotes(open ?? [])} empty={nothingOpenText(open ?? [])} onJump={onJump}
        rows={[
          ...propertyOpenDamages(data, data.damages.filter((x) => x.unitId === null)).map(openRow), ...placeDue(data, today, property, null).map(openRow),
          ...tenancyOpenRows(red, propertyId, unitName), ...propertyOpenDamages(data, data.damages.filter((x) => x.unitId !== null)).map(openRow), ...tenancyOpenRows(rest, propertyId, unitName),
        ]} />
      <FileSection title={flatsOnly ? 'Wohnungen' : 'Einheiten'}>
        {units.length === 0 ? <p className="muted">Noch keine Wohnung angelegt.</p> : (
          <FileRows onJump={onJump} many="Einheiten" rows={units.map(({ row, running }) => {
            const count = unitOpenCount(data, open, row.unitId, placeDue(data, today, property, row.unitId, false))
            return {
              key: row.unitId, spoken: row.name, jump: null,
              content: (
                <>
                  {row.room && <span aria-hidden="true">↳ </span>}<UnitName unitId={row.unitId} name={row.name} propertyId={propertyId} />
                  <span className="muted">{' · '}</span>
                  {running.length === 0 ? <span className="muted">{row.text}</span>
                    : running.map((t, i) => <span key={t.tenancyId}>{i > 0 && ', '}<TenantName tenancyId={t.tenancyId} name={t.name} propertyId={propertyId} /></span>)}
                  {count !== null && count > 0 && <strong>{` · ${count} offen`}</strong>}
                </>
              ),
            }
          })} />
        )}
      </FileSection>
      <FileSection title="Eckdaten" aside={<button type="button" className="btn small secondary" onClick={() => onJump({ label: '', target: 'stammdaten:objekt', focus: null })}>Zum Objekt<span className="sr-only"> in den Stammdaten</span></button>}>
        <FileFacts facts={propertyFacts(property, data.units)} />
      </FileSection>
      {meters.length > 0 && <FileSection title="Zähler des Hauses"><FileRows rows={meters.map(lineRow)} onJump={onJump} many="Zähler" /></FileSection>}
      {devices.length > 0 && <FileSection title="Ausstattung des Hauses"><FileRows rows={devices.map(lineRow)} onJump={onJump} many="Geräte" /></FileSection>}
      <FileSection title="Arbeiten und Schäden">
        {history.length === 0 ? <p className="muted">Noch kein Eintrag.</p> : <FileRows onJump={onJump} many="Einträge" rows={history.map((e) => eventRow(e, propertyId))} />}
      </FileSection>
    </>
  )
}
