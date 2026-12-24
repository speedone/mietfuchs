// Ein Brief an mehrere Mieter (#1227), ohne DOM: welche Mietverhältnisse zur Wahl stehen und welche „Ganzes Objekt“ wählt.
// Zur Wahl stehen laufende und künftige; vorgewählt werden die laufenden. Eine Garage, ein Stellplatz oder Lager desselben
// Mieters bleibt abgewählt, wenn er im Objekt schon einen Brief bekommt: Jeder Mieter bekommt genau einen.
import { effectiveLandlord } from '../../shared/landlord.ts'
import { kindAt } from '../../shared/unitKind.ts'
import { compareName } from '../../shared/compareName.ts'
import { fmtDate } from './api'
import { tenantRecipient, type LetterRecipient } from './freeLetter'
import { tenancyPhase } from './tenancyList'
import type { Property, Settings, Tenancy, Unit } from './types'

export type LetterRow = {
  recipient: LetterRecipient
  // Zusatz zur Zeile (Einzug, gekündigt, zweite Einheit), sonst leer
  note: string
  // Gehört zu „Ganzes Objekt“
  whole: boolean
}
export type LetterGroup = { propertyId: string; name: string; rows: LetterRow[] }

const nameKey = (t: Pick<Tenancy, 'tenantName'>): string => t.tenantName.normalize('NFC').trim().replace(/\s+/g, ' ').toLocaleLowerCase('de-DE')

export function letterGroup({ property, units, tenancies, settings, today }: {
  property: Property
  units: readonly Unit[]
  tenancies: readonly Tenancy[]
  settings: Settings
  today: string
}): LetterGroup {
  const unitOf = new Map(units.map((u) => [u.id, u]))
  const landlord = effectiveLandlord(property, settings)
  // Nebenraum: was neben einer Wohnung oder einem Laden gemietet wird
  const side = (t: Tenancy): boolean => {
    const u = unitOf.get(t.unitId)
    const kind = u ? kindAt(u, today, u.parentUnitId ? unitOf.get(u.parentUnitId) : undefined) : null
    return kind === 'stellplatz' || kind === 'lager' || (kind === null && u !== undefined && /garage|stellplatz|carport|tiefgarage/i.test(u.name))
  }
  const listed = tenancies.filter((t) => unitOf.has(t.unitId) && tenancyPhase(t, today) !== 'former')
    .sort((a, b) => Number(side(a)) - Number(side(b)) || compareName(unitOf.get(a.unitId)?.name ?? '', unitOf.get(b.unitId)?.name ?? '') || (a.start < b.start ? -1 : a.start > b.start ? 1 : 0))
  const seen = new Map<string, string>()
  return {
    propertyId: property.id, name: property.name,
    rows: listed.map((t) => {
      const unit = unitOf.get(t.unitId) ?? null
      const running = tenancyPhase(t, today) === 'current'
      const first = side(t) ? seen.get(nameKey(t)) : undefined
      if (running && !seen.has(nameKey(t))) seen.set(nameKey(t), unit?.name ?? '')
      const note = !running ? `Einzug am ${fmtDate(t.start)}`
        : first !== undefined ? `bekommt den Brief schon für ${first}`
          : t.end !== null ? `endet am ${fmtDate(t.end)}` : ''
      return { recipient: tenantRecipient({ tenancy: t, unit, units, property, landlord, today }), note, whole: running && first === undefined }
    }),
  }
}

export const wholeKeys = (g: LetterGroup): string[] => g.rows.filter((r) => r.whole).map((r) => r.recipient.key)
// Ist genau „Ganzes Objekt“ gewählt (oder mehr), teils oder nichts?
export function groupState(g: LetterGroup, picked: ReadonlySet<string>): 'all' | 'some' | 'none' {
  const whole = wholeKeys(g)
  if (whole.length > 0 && whole.every((k) => picked.has(k))) return 'all'
  return g.rows.some((r) => picked.has(r.recipient.key)) ? 'some' : 'none'
}
export function toggleGroup(g: LetterGroup, picked: ReadonlySet<string>): Set<string> {
  const next = new Set(picked)
  if (groupState(g, picked) === 'all') for (const r of g.rows) next.delete(r.recipient.key)
  else for (const k of wholeKeys(g)) next.add(k)
  return next
}
// Die Empfänger in der Reihenfolge der Liste, je Mietverhältnis einmal
export const pickedRecipients = (groups: readonly LetterGroup[], picked: ReadonlySet<string>): LetterRecipient[] =>
  groups.flatMap((g) => g.rows.filter((r) => picked.has(r.recipient.key)).map((r) => r.recipient))
