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

// Pflichten, deren Termin nicht aus einem eigenen Abstand folgt, mit dem Grund (Fenster ohne Feld, Server lehnt mit dem
// Satz ab). Die Zwischenprüfung des Aufzugs liegt in der Mitte der Frist der Hauptprüfung (BetrSichV Anhang 2 Abschnitt 2
// Nr. 4.3, Register `betrsichv.elevator-interim`; Durchsicht S3). Den Termin des Kehrens legt der Feuerstättenbescheid
// fest (Register `kuo.intervals`: § 14a SchfHwG, die KÜO nur als Vorschlag; Durchsicht K4).
const CHIMNEY_BY_NOTICE = 'Den Termin des Kehrens und Überprüfens legt der Feuerstättenbescheid fest (§ 14a SchfHwG). Tragen Sie ihn bitte unter „Termin laut Bescheid oder Prüfbuch“ ein.'
export const OWN_INTERVAL_REFUSED: Readonly<Partial<Record<DutyKey, string>>> = {
  'heating.chimney': CHIMNEY_BY_NOTICE,
  'stove.chimney': CHIMNEY_BY_NOTICE,
  'elevator.interim': 'Die Zwischenprüfung liegt in der Mitte der Frist der Hauptprüfung (BetrSichV Anhang 2 Abschnitt 2 Nr. 4.3). Einen eigenen Abstand stellen Sie bitte bei der Hauptprüfung ein.',
}

// Pflichten, deren Termin der Feuerstättenbescheid festlegt (Kehren und Überprüfen: Register `kuo.intervals`, § 14a
// SchfHwG; Feuerstättenschau: `schfhwg.inspection`, § 14 Abs. 1 SchfHwG). Dort darf der Termin laut Bescheid nach dem
// errechneten liegen; bei jeder anderen gesetzlichen Frist nicht (Durchsicht S4).
export const DUTY_KEYS_DATED_BY_NOTICE: readonly DutyKey[] = ['heating.chimney', 'stove.chimney', 'heating.inspection', 'stove.inspection']

// Die Kennung der Pflicht eines Zählers (Eichfrist, Entwurf E14: gelesen aus `meters`, keine Einstellung).
export const meterDutyId = (meterId: string): string => `meter:${meterId}:calibration`
