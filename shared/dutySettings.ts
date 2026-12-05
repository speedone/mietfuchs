// Einstellungen je Prüfpflicht (#801, PR 4, Entwurf 2026-12-04-wartung-design.md, 5.2), für Server und Oberfläche:
// Grenzen und welche Angaben eine Pflicht kennt. Die Pflichten selbst rechnet shared/maintenance/duties.ts; gespeichert
// wird nur die Abweichung (Entwurf E3).
import type { DutyKey } from './maintenance/catalog.ts'

export const DUTY_INTERVAL_MAX = 240
export const DUTY_REASON_MAX = 200

// Fälligkeitsmonat laut Prüfbuch nur beim Aufzug (§ 14 Abs. 5 BetrSichV), Optimierungsbedarf nur bei den Prüfungen nach
// § 60a und § 60b GModG (Entwurf 3.1, E18).
export const DUTY_KEYS_WITH_DUE_MONTH: readonly DutyKey[] = ['elevator.main']
export const DUTY_KEYS_WITH_OPTIMIZATION: readonly DutyKey[] = ['heating.check', 'heatPump.check']

// Die Kennung der Pflicht eines Zählers (Eichfrist, Entwurf E14: gelesen aus `meters`, keine Einstellung).
export const meterDutyId = (meterId: string): string => `meter:${meterId}:calibration`
