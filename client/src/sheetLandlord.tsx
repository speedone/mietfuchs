// Der Vermieter im Kopf gedruckter Berichte und Listen (#1223, Text: `sheetLandlord` in shared/landlord.ts). Die App gibt die
// Einstellungen einmal hinein; jedes Blatt nennt nur, von welchen Objekten es handelt. Ohne Provider (Musterseite, Tests) keiner.
import { createContext, useContext, type ReactNode } from 'react'
import { isArchived } from '../../shared/archive.ts'
import { sheetLandlord, type SheetLandlordSettings } from '../../shared/landlord.ts'
import type { PrintList } from './printList'
import { useOptionalProperty } from './property'
import type { Property } from './types'

const Ctx = createContext<SheetLandlordSettings | null>(null)
export function SheetLandlordProvider({ settings, children }: { settings: SheetLandlordSettings | null; children: ReactNode }) {
  return <Ctx.Provider value={settings}>{children}</Ctx.Provider>
}

// Die Kennungen der Objekte eines Blatts. `null` darin: etwas, das zu keinem Objekt gehört (ein beiseitegelegter Umsatz, ein
// allgemeines Dokument). Wessen es ist, weiß niemand; dann zählen alle nicht archivierten Objekte.
export type SheetProperties = readonly (string | null)[]
export function propertiesOfSheet(about: SheetProperties, properties: readonly Property[]): Property[] {
  const known = new Set(properties.map((p) => p.id))
  const anyone = about.some((id) => id === null || !known.has(id))
  return properties.filter((p) => about.includes(p.id) || (anyone && !isArchived(p)))
}

export function useSheetLandlord(): (about: SheetProperties) => string | null {
  const settings = useContext(Ctx)
  const properties = useOptionalProperty()?.properties ?? []
  return (about) => sheetLandlord(propertiesOfSheet(about, properties), settings)
}

// Gleich nach dem Objekt. Ein Bericht, der den Vermieter schon nennt („Ergebnis je Mieter“), nennt ihn nicht zweimal.
const LABEL = 'Vermieter'
export function withLandlord(facts: PrintList['facts'], landlord: string | null): PrintList['facts'] {
  if (landlord === null) return facts
  const others = facts.filter((f) => f.label !== LABEL)
  const at = others.findIndex((f) => f.label === 'Objekt' || f.label === 'Objekte') + 1
  return [...others.slice(0, at), { label: LABEL, value: landlord }, ...others.slice(at)]
}
