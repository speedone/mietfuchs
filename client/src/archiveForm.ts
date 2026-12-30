// Objekte archivieren (#802, Entwurf docs/superpowers/specs/2026-12-05-archiv-und-wartung-ui-design.md, Abschnitt 15):
// Entscheidungslogik der Rückfrage, der Auswahllisten und des Banners. Die Sätze mit Rechtsbezug kommen aus
// shared/archive.ts (Server und Oberfläche gleich).
import type { ArchiveReason, CostItem, Property } from './types'
import { ARCHIVE_REASON_LABELS, isArchived } from '../../shared/archive.ts'
import { allowsSpread, spreadSpan } from '../../shared/spread.ts'
import { fmtDate } from './api'

export type ArchiveForm = { archivedOn: string; reason: ArchiveReason | ''; saleContractOn: string }
export type ArchiveField = 'archivedOn' | 'reason' | 'saleContractOn'

export const emptyArchiveForm = (): ArchiveForm => ({ archivedOn: '', reason: '', saleContractOn: '' })

// Die Prüfung im Fenster rechnet mit dem eingegebenen Übergang (abgelaufen ist, was bis dahin endete), solange keiner
// eingegeben ist, mit heute. Der gewählte Grund entscheidet, ob ein Erwerber eintritt (verkauft, übertragen).
export function archiveCheckUrl(propertyId: string, archivedOn: string, reason: ArchiveReason | '' = ''): string {
  const query = [
    ...(/^\d{4}-\d{2}-\d{2}$/.test(archivedOn) ? [`archivedOn=${archivedOn}`] : []),
    ...(reason ? [`reason=${reason}`] : []),
  ]
  return `/api/properties/${encodeURIComponent(propertyId)}/archive-check${query.length > 0 ? `?${query.join('&')}` : ''}`
}

export const ARCHIVE_REASON_OPTIONS: readonly { value: ArchiveReason; label: string }[] =
  (Object.keys(ARCHIVE_REASON_LABELS) as ArchiveReason[]).map((value) => ({ value, label: ARCHIVE_REASON_LABELS[value] }))

export function archiveFormProblems(f: ArchiveForm): Partial<Record<ArchiveField, string>> {
  const out: Partial<Record<ArchiveField, string>> = {}
  if (!f.archivedOn) out.archivedOn = 'Bitte geben Sie den Tag des Übergangs von Nutzen und Lasten an.'
  if (!f.reason) out.reason = 'Bitte wählen Sie den Grund.'
  if (f.reason === 'verkauft' && f.saleContractOn && f.archivedOn && f.saleContractOn > f.archivedOn) {
    out.saleContractOn = 'Der Kaufvertrag liegt in der Regel vor dem Übergang. Bitte prüfen Sie das Datum.'
  }
  return out
}

export function archiveBody(f: ArchiveForm): { archivedOn: string; reason: ArchiveReason | ''; saleContractOn: string | null } {
  return { archivedOn: f.archivedOn, reason: f.reason, saleContractOn: f.reason === 'verkauft' && f.saleContractOn ? f.saleContractOn : null }
}

export const archivedLabel = (p: Pick<Property, 'name'>): string => `${p.name || 'Ohne Namen'} (archiviert)`

// Auswahllisten (Seitenleiste, Eingang): Archivierte nur mit „Archivierte anzeigen“ und in eigener Gruppe; das gewählte
// steht immer da, sonst zeigte das Auswahlfeld einen anderen Eintrag, als gewählt ist (client/CLAUDE.md, Tests).
export type PropertyGroup = { label: string | null; options: { value: string; label: string }[] }
export function propertyGroups(properties: readonly Property[], value: string | undefined, showArchived: boolean): PropertyGroup[] {
  const active = properties.filter((p) => !isArchived(p))
  const archived = properties.filter((p) => isArchived(p) && (showArchived || p.id === value))
  const groups: PropertyGroup[] = [{ label: null, options: active.map((p) => ({ value: p.id, label: p.name || 'Ohne Namen' })) }]
  if (archived.length > 0) groups.push({ label: 'Archiviert', options: archived.map((p) => ({ value: p.id, label: archivedLabel(p) })) })
  return groups
}

// Die Zeile im Cockpit über alle Objekte (Entwurf 15): was beim Archivieren offen blieb (archive-check)
export const archiveCockpitLine = (name: string, open: number): string =>
  `${name} (archiviert): ${open === 0 ? 'nichts offen' : open === 1 ? '1 Ding offen' : `${open} Dinge offen`}`

export function archivedBanner(p: Pick<Property, 'archivedOn' | 'archiveReason'>): string | null {
  if (!p.archivedOn) return null
  return `Archiviert seit ${fmtDate(p.archivedOn)}${p.archiveReason ? ` (${ARCHIVE_REASON_LABELS[p.archiveReason]})` : ''}`
}

// Verteilter Erhaltungsaufwand (§ 82b EStDV) mit Raten nach dem Jahr des Übergangs: Dann nennt die Rückfrage den Rest.
// Die Jahre wie in der Rechnung (`spreadSpan`); was nach dem Jahr des Übergangs bezahlt ist, betrifft das Ende nicht.
// `entered`: das eingetragene Jahr; hat es eine Verteilung schon vor dem Übergang beendet, ist dort nichts mehr offen.
export function spreadOpenAfter(items: readonly CostItem[], archivedOn: string, entered: number | null = null): boolean {
  const year = Number(archivedOn.slice(0, 4))
  return items.some((c) => {
    if (!c.spreadYears || !allowsSpread(c)) return false
    const { from, to } = spreadSpan({ ...c, spreadYears: c.spreadYears })
    return from <= year && to > year && !(entered !== null && entered >= from && entered < year)
  })
}

// #1521: Erst nach dem Jahr des Übergangs bezahlt: Bei „verkauft“ und „übertragen“ wird daraus ein Abzug im Jahr der Zahlung
// (`paidAfterGone`), und die Rückfrage sagt es. Nicht, wenn schon das eingetragene Jahr die Verteilung aufhebt.
export function spreadPaidAfter(items: readonly CostItem[], archivedOn: string, entered: number | null = null): boolean {
  const year = Number(archivedOn.slice(0, 4))
  return items.some((c) => {
    if (!c.spreadYears || !allowsSpread(c)) return false
    const { from } = spreadSpan({ ...c, spreadYears: c.spreadYears })
    return from > year && entered !== from
  })
}

// Vorliebe je Browser, wie die Ansicht des Cockpits (cockpitView.ts)
const SHOW_KEY = 'mietfuchs.archived.show'
export function readShowArchived(): boolean {
  try {
    return localStorage.getItem(SHOW_KEY) === '1'
  } catch {
    return false
  }
}
export function writeShowArchived(show: boolean): void {
  try {
    localStorage.setItem(SHOW_KEY, show ? '1' : '0')
  } catch {
    // Ohne Speicher gilt die Wahl bis zum Neuladen.
  }
}
