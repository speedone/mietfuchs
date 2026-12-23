// Die Akte eines Mietverhältnisses von überall öffnen (#1168): Die App hält das eine Fenster (`TenancyFileHost`), jede Seite
// ruft es über den Namen des Mieters auf (`TenantName`). Ohne Host (Tests einzelner Teile, Musterseite) bleibt der Name Text.
import { createContext, useContext, type ReactNode } from 'react'
import TenancyFileDrawer from './components/TenancyFileDrawer'
import { useOptionalProperty } from './property'
import type { FileJump } from './tenancyFile'

export type TenancyFileTarget = { tenancyId: string; propertyId: string | null; name: string }
const OpenTenancyFile = createContext<((target: TenancyFileTarget) => void) | null>(null)
export const useOpenTenancyFile = (): ((target: TenancyFileTarget) => void) | null => useContext(OpenTenancyFile)

// `onJump` führt in das Objekt des Mietverhältnisses und dort zum Eintrag; das Fenster ist dann schon zu.
export function TenancyFileHost({ target, onTarget, onJump, children }: {
  target: TenancyFileTarget | null
  onTarget: (target: TenancyFileTarget | null) => void
  onJump: (propertyId: string | null, jump: FileJump) => void
  children: ReactNode
}) {
  return (
    <OpenTenancyFile value={onTarget}>
      {children}
      {target && <TenancyFileDrawer key={target.tenancyId} {...target} onClose={() => onTarget(null)}
        onJump={(jump) => { onTarget(null); onJump(target.propertyId, jump) }} />}
    </OpenTenancyFile>
  )
}

// Ohne `propertyId` gilt das gewählte Objekt.
export function TenantName({ tenancyId, name, propertyId }: { tenancyId: string; name: string; propertyId?: string | null }) {
  const open = useOpenTenancyFile()
  const property = useOptionalProperty()?.property
  if (!open) return <>{name}</>
  return (
    <button type="button" className="cursor-pointer border-0 bg-transparent p-0 text-left text-inherit underline decoration-dotted underline-offset-3 hover:decoration-solid print:no-underline" style={{ font: 'inherit' }}
      onClick={() => open({ tenancyId, propertyId: propertyId === undefined ? property?.id ?? null : propertyId, name })}>
      <span className="sr-only">Akte öffnen: </span>{name}
    </button>
  )
}
