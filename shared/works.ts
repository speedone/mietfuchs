// Erledigte Arbeiten (#801, PR 5, Entwurf 2026-12-04-wartung-design.md, 6 und 10.4), für Server und Oberfläche: Arten
// mit Beschriftung, Grenzen und welche Art eine Prüfpflicht erledigen kann. Geld steht nie an der Arbeit, nur an den
// verknüpften Kostenpositionen (Entwurf 6.2, E4).
import type { WorkKind } from './types.ts'

export const WORK_KINDS: readonly WorkKind[] = ['inspection', 'maintenance', 'repair', 'renewal', 'installation', 'other']
export const isWorkKind = (k: unknown): k is WorkKind => typeof k === 'string' && (WORK_KINDS as readonly string[]).includes(k)

export const WORK_KIND_LABELS: Readonly<Record<WorkKind, string>> = {
  inspection: 'Prüfung',
  maintenance: 'Wartung',
  repair: 'Reparatur',
  renewal: 'Erneuerung',
  installation: 'Einbau',
  other: 'Sonstiges',
}

// Nur Prüfung und Wartung erledigen eine Prüfpflicht (Entwurf 6.1, 6.4).
export const WORK_KINDS_FOR_DUTY: readonly WorkKind[] = ['inspection', 'maintenance']
export const mayFulfilDuty = (kind: WorkKind): boolean => WORK_KINDS_FOR_DUTY.includes(kind)
// „Erledigt eintragen“ (Praxisrunde A) öffnet eine Prüfung oder Wartung. Einen Austausch erledigt „Erneuern“ am Gerät,
// denn erst das neue Gerät setzt die Frist neu; eine Prüfung ließe ihn nur verschwinden.
export const dutyDoneByWork = (dutyKey: string): boolean => !dutyKey.endsWith('.replacement')

export const WORK_DESCRIPTION_MAX = 500
export const WORK_CONTRACTOR_MAX = 120
export const WORK_NOTE_MAX = 2000

// Kostenarten, die die Auswertung „Kosten je Wohnung“ als Erhaltung führt (Entwurf 6.5); alles andere sind
// Betriebskosten im weiten Sinn (auch Grundsteuer und Versicherung).
export const MAINTENANCE_CATEGORIES: readonly string[] = ['Nicht umlagefähig', 'Entnahme Erhaltungsrücklage']
export const isMaintenanceCategory = (category: string): boolean => MAINTENANCE_CATEGORIES.includes(category)
