// Oberflächenseite des Datenmodells: Beschriftungen und Helfer. Die Typen selbst stehen in
// shared/types.ts und werden hier weitergereicht, damit die Importe im Client unverändert
// bleiben (#48).
import type { CostKey, DepositForm, DepositStatus, PropertyKind, Unit, UnitUsage } from '../../shared/types.ts'
export type * from '../../shared/types.ts'

// Die Arten eines Objekts (#92), wie sie die Oberfläche nennt.
export const PROPERTY_KIND_LABELS: Record<PropertyKind, string> = {
  mfh: 'Mehrfamilienhaus',
  zfh: 'Zweifamilienhaus',
  etw: 'Eigentumswohnung',
  efh: 'Einfamilienhaus',
  sonstiges: 'Sonstiges (z. B. Garagen)',
}

export const UNIT_USAGE_LABELS: Record<UnitUsage, string> = {
  vermietet: 'vermietet - Anteil trägt der Mieter',
  eigen: 'Eigennutzung - Anteil trägt der Vermieter',
  ausgenommen: 'nicht beteiligt - bleibt außen vor',
}

export function usageOf(u: Pick<Unit, 'participates' | 'selfUsed'>): UnitUsage {
  if (u.participates) return 'vermietet'
  return u.selfUsed ? 'eigen' : 'ausgenommen'
}

// Ist eine Einheit in irgendeiner Stufe der Nutzung beteiligt? Ein solches Zimmer mit 0 m² zählt mit der durchschnittlichen Fläche der übrigen (#1627).
export const everTakesPart = (u: Partial<Pick<Unit, 'participates' | 'selfUsed' | 'usageChanges'>>): boolean =>
  u.participates !== false || u.selfUsed === true || (u.usageChanges ?? []).some((c) => c.usage !== 'ausgenommen')

export const DEPOSIT_STATUS_LABELS: Record<DepositStatus, string> = {
  offen: 'offen',
  erhalten: 'erhalten',
  teilweise: 'teilweise erhalten',
  'zurückgezahlt': 'zurückgezahlt',
}

// Form der Sicherheit (#228), im Auswahlfeld der Stammdaten und im Verlauf.
export const DEPOSIT_FORM_LABELS: Record<DepositForm, string> = {
  account: 'Kautionskonto oder Sparbuch auf Ihren Namen',
  pledged: 'verpfändetes Sparbuch des Mieters',
  guarantee: 'Bürgschaft oder Kautionsversicherung',
  other: 'andere Form',
}

// Die Beschriftungen der Zählerarten braucht auch die Berechnung für ihre Hinweise (#180).
export { METER_TYPE_LABELS } from '../../shared/wording.ts'

// Kostenarten, Zuordnung und Vorbelegung stehen seit der Belegbuchung (#170) in shared/, weil
// der Server dieselbe Antwort braucht. Hier weitergereicht, damit die Importe der Seiten bleiben.
export { CATEGORIES, NOT_ALLOCABLE, defaultKeyFor, isNotAllocable, matchCategory } from '../../shared/categories.ts'

export const KEY_LABELS: Record<CostKey, string> = {
  area: 'nach Wohnfläche',
  persons: 'nach Personenzahl',
  units: 'nach Wohneinheiten',
  direct: 'Direktzuordnung',
  meter: 'nach Verbrauch (Zähler)',
  custom: 'nach vereinbarten Anteilen (%)',
  external: 'laut Gemeinschaftsabrechnung',
  amounts: 'Einzelbeträge je Mieter (z. B. Messdienst)',
  heatingSystem: 'nach Heizkostenverordnung (eigene Heizkostenabrechnung)',
  devices: 'nach Anzahl der Geräte',
}
