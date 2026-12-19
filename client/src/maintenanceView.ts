// Reiter der Seite „Ausstattung & Wartung“ (#801, Entwurf 2026-12-05-archiv-und-wartung-ui-design.md, Abschnitt 9)
// ohne React: „Anstehend“, „Geräte“, „Erledigt & Schäden“. Die früheren fünf Reiter (Ausstattung, Prüfungen, Arbeiten,
// Schäden, Kosten je Wohnung) leiten weiter; „Kosten je Wohnung“ ist seitdem auf der Seite Kosten (seit #1010 ein eigener Reiter).
import type { DamageRow } from './damageForm'
import { PAGE_VIEWS } from './nav'
import { isDamageClosed } from '../../shared/damages.ts'
import type { DutyGroup, DutyGroupKey } from './dutyView'
import type { WorkRow } from './workForm'

export const MAINTENANCE_TABS = ['anstehend', 'geraete', 'erledigt'] as const
export type MaintenanceTab = typeof MAINTENANCE_TABS[number]
// Die Beschriftungen stehen in nav.ts (PAGE_VIEWS), weil ein Sprung `wartung:geraete` dort geprüft wird (#991).
export const MAINTENANCE_TAB_LABELS: Readonly<Record<MaintenanceTab, string>> = PAGE_VIEWS.wartung

// Wohin eine Kennung führt, auch eine der früheren Reiter (gemerkt in der Sitzung, alter Sprung).
export type MaintenanceTarget = { tab: MaintenanceTab } | { page: 'kosten'; section: 'costsByUnit' }
const FORMER: Readonly<Record<string, MaintenanceTarget>> = {
  pruefungen: { tab: 'anstehend' },
  ausstattung: { tab: 'geraete' },
  arbeiten: { tab: 'erledigt' },
  schaeden: { tab: 'erledigt' },
  kosten: { page: 'kosten', section: 'costsByUnit' },
}
export function maintenanceTabFor(id: string): MaintenanceTarget | null {
  if ((MAINTENANCE_TABS as readonly string[]).includes(id)) return { tab: id as MaintenanceTab }
  return FORMER[id] ?? null
}

// ---------- Anstehend ----------

// Eingeklappt unter der Liste: was nicht in den nächsten 90 Tagen ansteht oder nicht beim Vermieter liegt. Oben bleibt,
// was jetzt zu tun ist, und jede offene Angabe (ohne Termin, Datum der letzten Prüfung fehlt, Trifft das zu?).
const FOLDED: Readonly<Partial<Record<DutyGroupKey, string>>> = {
  later: 'Später',
  community: 'Sache der Gemeinschaft',
  tenant: 'Sache der Mieter',
  info: 'Zur Information',
  off: 'Ausgeschaltet oder trifft nicht zu',
}
export type FoldedDutyGroup = { group: DutyGroup; label: string }
// Die Zahl in der Beschriftung zählt Zeilen, wie sie aufgeklappt dastehen (gleiche Prüfungen mehrerer Wohnungen als eine).
export function splitDutyGroups(groups: readonly DutyGroup[]): { top: DutyGroup[]; folded: FoldedDutyGroup[] } {
  const top: DutyGroup[] = []
  const folded: FoldedDutyGroup[] = []
  for (const group of groups) {
    const word = FOLDED[group.key]
    if (word === undefined) top.push(group)
    else folded.push({ group, label: `${word} (${group.bundles.length})` })
  }
  return { top, folded }
}

// ---------- Erledigt & Schäden ----------

export type HistoryFilter = { onlyDamages: boolean; onlyOpen: boolean }
export type HistoryRow = { kind: 'work'; on: string; row: WorkRow } | { kind: 'damage'; on: string; row: DamageRow }

// Arbeiten (Tag der Arbeit) und Schäden (bemerkt am) in einer Liste, die jüngste zuerst; am selben Tag der Schaden vor
// der Arbeit, sonst nach Kennung. „Nur offen“ zeigt die Schäden, die noch nicht erledigt sind (eine Arbeit ist erledigt).
export function historyRows(works: readonly WorkRow[], damages: readonly DamageRow[], filter: HistoryFilter): HistoryRow[] {
  const rows: HistoryRow[] = [
    ...(filter.onlyDamages || filter.onlyOpen ? [] : works.map((row): HistoryRow => ({ kind: 'work', on: row.work.doneOn, row }))),
    ...damages.filter((d) => !filter.onlyOpen || !isDamageClosed(d.damage.status)).map((row): HistoryRow => ({ kind: 'damage', on: row.damage.noticedOn, row })),
  ]
  const id = (r: HistoryRow) => (r.kind === 'work' ? r.row.work.id : r.row.damage.id)
  return rows.sort((a, b) => (a.on !== b.on ? (a.on < b.on ? 1 : -1) : a.kind !== b.kind ? (a.kind === 'damage' ? -1 : 1) : id(a) < id(b) ? -1 : 1))
}
