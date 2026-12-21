// Mieternummer am Mietverhältnis (#902): eine Kennung, die der Vermieter selbst nach seinem Muster vergibt (Abgleich mit
// Buchhaltung und eigenen Tabellen). Hier ohne DOM: der Rumpf des Formulars, der Hinweis auf dieselbe Nummer an einem
// anderen Mietverhältnis und die Zeile in der Liste. Dieselbe Nummer zweimal ist kein Fehler (beim Mieterwechsel kann
// sie gewollt mitgehen), deshalb nur ein Hinweis am Feld, keine Sperre.
import type { Tenancy, TenantNumberEntry } from '../../shared/types.ts'

// Geleert geht `null` an den Server: `PUT` übernimmt nur genannte Schlüssel, ein fehlender ließe die alte Nummer stehen.
export const tenantNumberBody = (value: string): { tenantNumber: string | null } => ({ tenantNumber: value.trim() || null })

// Verglichen ohne Leerraum außen, mehrfacher innen wie einer, ohne Unterschied zwischen Groß und Klein: „m-17“ und „M-17“
// meinen dieselbe, „M 17“ und „M  17“ ebenso (wie beim Kontoauszug, server/src/bank/importSuggest.ts).
const key = (value: string): string => value.trim().replace(/\s+/g, ' ').toUpperCase()

// Der Satz am Feld, wenn dieselbe Nummer an einem anderen Mietverhältnis steht (alle Objekte), sonst `null`.
export function tenantNumberClash(value: string, selfId: string | undefined, entries: readonly TenantNumberEntry[]): string | null {
  const wanted = key(value)
  if (wanted === '') return null
  const others = entries.filter((e) => e.tenancyId !== selfId && key(e.tenantNumber) === wanted)
  if (others.length === 0) return null
  const names = others.map((e) => `${e.tenantName} (${e.propertyName}, ${e.unitName})`)
  const list = names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} und ${names.at(-1)}`
  return `Diese Mieternummer steht schon bei ${list}. Das ist erlaubt, etwa wenn sie beim Mieterwechsel mitgeht; prüfen Sie nur, ob sie gemeint ist.`
}

// Die Zeile unter dem Namen in der Liste der Mietverhältnisse; ohne Nummer keine.
export const tenantNumberLine = (t: Pick<Tenancy, 'tenantNumber'>): string | null =>
  t.tenantNumber ? `Mieternummer ${t.tenantNumber}` : null
