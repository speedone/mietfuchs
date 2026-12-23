// Einwendungen gegen die Abrechnung (#1016): was Server und Oberfläche gleich sehen müssen. Einwendungen sind bis zum Ablauf
// des zwölften Monats nach Zugang mitzuteilen (§ 556 Abs. 3 Satz 5 BGB), danach ausgeschlossen, außer der Mieter hat die
// Verspätung nicht zu vertreten (Satz 6). Den Zugang kennt Mietfuchs nicht; gerechnet wird ab dem Versand, eine
// „verspätete“ kann deshalb rechtzeitig sein. Sie heißt „vermutlich verspätet“ und wird nie abgelehnt.
//
// Fällt das Ende auf Sonnabend, Sonntag oder Feiertag, zählt der nächste Werktag noch. § 193 BGB nennt Willenserklärungen
// und Leistungen; ob er für die Einwendung (eine Mitteilung) gilt, ist hier an keiner Entscheidung gelesen. Der Vermieter
// verließe sich sonst auf einen Ablauf, der noch keiner ist, deshalb im Zweifel zugunsten des Mieters: nach dem Land des
// Objekts samt den Feiertagen einzelner Gemeinden, ohne Land der späteste Tag aller Länder.
import type { FederalState } from './types.ts'
import { latestWorkday } from './rentDue.ts'

export const OBJECTION_NOTE_MAX = 2000

// Der letzte Tag, an dem eine Einwendung noch nicht als verspätet gilt; `deadline` bleibt das Ende der Frist selbst.
export const objectionLastDay = (deadline: string | null, state: FederalState | null): string | null => (deadline === null ? null : latestWorkday(deadline, state))
export const objectionLate = (receivedOn: string, lastDay: string | null): boolean => lastDay !== null && receivedOn > lastDay

// Gegen welche Fassung sich eine Einwendung richtet: die jüngste, die am Tag des Eingangs schon versendet war (`versions`, die
// jüngste zuerst). Ohne Tag die jüngste; lag er vor jedem Versand, die älteste, damit die Prüfung deren Datum nennt.
export const versionFor = <T extends { sentAt: string }>(versions: readonly T[], receivedOn: string): T | null =>
  (receivedOn === '' ? versions[0] : versions.find((v) => v.sentAt <= receivedOn) ?? versions.at(-1)) ?? null
