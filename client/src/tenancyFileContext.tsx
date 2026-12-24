// Die Akten von Mieter, Wohnung und Objekt von überall öffnen (#1168): Die App hält das eine Fenster (`TenancyFileHost`), jede Seite
// ruft es über den Namen auf (`TenantName`, `UnitName`, `PropertyName`); aus einer Akte heraus wechselt es seinen Inhalt. Ohne Host (Tests einzelner Teile, Musterseite) bleibt der Name Text.
import { createContext, useContext, type ReactNode } from 'react'
import PropertyFileDrawer from './components/PropertyFileDrawer'
import TenancyFileDrawer from './components/TenancyFileDrawer'
import UnitFileDrawer from './components/UnitFileDrawer'
import { useOptionalProperty } from './property'
import type { TenantRef } from './reportList'
import type { FileJump } from './tenancyFile'

export type TenancyFileTarget = { tenancyId: string; propertyId: string | null; name: string }
export type UnitFileTarget = { unitId: string; propertyId: string; name: string }
export type PropertyFileTarget = { propertyId: string; name: string }
export type FileTarget = TenancyFileTarget | UnitFileTarget | PropertyFileTarget
const OpenTenancyFile = createContext<((target: FileTarget) => void) | null>(null)
export const useOpenTenancyFile = (): ((target: FileTarget) => void) | null => useContext(OpenTenancyFile)

// `onJump` führt in das Objekt der Akte und dort zum Eintrag; das Fenster ist dann schon zu.
export function TenancyFileHost({ target, onTarget, onJump, children }: {
  target: FileTarget | null
  onTarget: (target: FileTarget | null) => void
  onJump: (propertyId: string | null, jump: FileJump) => void
  children: ReactNode
}) {
  const close = () => onTarget(null)
  const jump = (j: FileJump) => { if (target) { close(); onJump(target.propertyId, j) } }
  return (
    <OpenTenancyFile value={onTarget}>
      {children}
      {target && ('unitId' in target ? <UnitFileDrawer key={target.unitId} {...target} onClose={close} onJump={jump} />
        : 'tenancyId' in target ? <TenancyFileDrawer key={target.tenancyId} {...target} onClose={close} onJump={jump} />
          : <PropertyFileDrawer key={target.propertyId} {...target} onClose={close} onJump={jump} />)}
    </OpenTenancyFile>
  )
}

// Ohne `propertyId` gilt das gewählte Objekt.
export function TenantName({ tenancyId, name, propertyId }: { tenancyId: string; name: string; propertyId?: string | null }) {
  const open = useOpenTenancyFile()
  const property = useOptionalProperty()?.property
  if (!open) return <>{name}</>
  return <FileLink name={name} onOpen={() => open({ tenancyId, propertyId: propertyId === undefined ? property?.id ?? null : propertyId, name })} />
}

/** Ein Text, in dem jeder genannte Mieter seine Akte öffnet. `tenants` in der Reihenfolge des Texts; wer nicht darin steht („und 2 weitere“), fehlt. */
export function TenantText({ text, tenants }: { text: string; tenants: readonly TenantRef[] }) {
  const parts: ReactNode[] = []
  let done = 0
  let from = 0
  for (const t of tenants) {
    const at = t.name === '' ? -1 : text.indexOf(t.name, from)
    if (at < 0) continue
    from = at + t.name.length
    if (t.tenancyId === null) continue
    // Ein Knopf darf am Zeilenende von Klammer und Komma getrennt werden, ein Wort nicht: Sie bleiben zusammen in einem Kasten
    const before = /[^\s]*$/.exec(text.slice(done, at))?.[0] ?? ''
    const after = /^[^\s]*/.exec(text.slice(from))?.[0] ?? ''
    const name = <TenantName key={`${at}`} tenancyId={t.tenancyId} propertyId={t.propertyId} name={t.name} />
    parts.push(text.slice(done, at - before.length), before + after === '' ? name : <span key={`${at}`} className="inline-block">{before}{name}{after}</span>)
    done = from + after.length
    from = done
  }
  return <>{parts}{text.slice(done)}</>
}

export function UnitName({ unitId, name, propertyId }: { unitId: string; name: string; propertyId: string }) {
  const open = useOpenTenancyFile()
  if (!open) return <>{name}</>
  return <FileLink name={name} onOpen={() => open({ unitId, propertyId, name })} />
}

// Für Karten und Ordner, deren Überschrift kein Knopf sein kann
export function OpenFileButton({ target }: { target: FileTarget }) {
  const open = useOpenTenancyFile()
  return open && <button type="button" className="btn small secondary" onClick={() => open(target)}>Akte öffnen<span className="sr-only">{`: ${target.name}`}</span></button>
}

// Der Ort eines Geräts, einer Prüfung, einer Arbeit oder eines Schadens in Worten: führt zur Akte der Einheit, am Haus zu der des Objekts
export const PlaceName = ({ unitId, propertyId, text }: { unitId: string | null; propertyId: string | null; text: string }) =>
  propertyId === null ? <>{text}</> : unitId !== null ? <UnitName unitId={unitId} name={text} propertyId={propertyId} /> : <PropertyName propertyId={propertyId} name={text} />

export function PropertyName({ propertyId, name }: PropertyFileTarget) {
  const open = useOpenTenancyFile()
  if (!open) return <>{name}</>
  return <FileLink name={name} onOpen={() => open({ propertyId, name })} />
}

// Ausrichtung wie der Text ringsum: In einer rechtsbündigen Zelle stünde ein umbrochener Name sonst links
function FileLink({ name, onOpen }: { name: string; onOpen: () => void }) {
  return (
    <button type="button" className="cursor-pointer border-0 bg-transparent p-0 text-inherit underline decoration-dotted underline-offset-3 hover:decoration-solid print:no-underline" style={{ font: 'inherit', textAlign: 'inherit' }}
      onClick={onOpen}>
      {name}<span className="sr-only">, Akte öffnen</span>
    </button>
  )
}
