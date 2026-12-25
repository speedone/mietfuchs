// Gradtage (#208, Entwurf 3.5): welcher Anteil eines Jahres an Heizwärme auf eine Zeitspanne
// entfällt. Ein Jahr hat 1.000 Promille; ein Monat seinen Wert aus der Tabelle des Registers
// (`hkv.degree-days`), Juni bis August zusammen den Sommerwert. Innerhalb eines Monats zählt jeder
// Tag gleich (Monatswert ÷ Tage des Monats, im Februar eines Schaltjahres ÷ 29), im Sommer der
// Sommerwert ÷ Tage von Juni bis August. Diese Tageswerte sind eine Festlegung (Entwurf 3.5, 15.3,
// ⟨Norm offen: DIN 94680⟩); ista nennt sie beispielhaft (Oktober 80/31).
//
// Die Tabelle kommt als Argument herein und wird hier nicht gelesen: Die Berechnung holt sie mit
// `law()`, damit der Wert, mit dem gerechnet wurde, mit der Abrechnung einfriert, und diese Datei
// enthält keine Zahl der Tabelle (law-literals.test.ts). Liegt in shared/, weil der Server rechnet
// und das Lexikon dieselbe Tabelle erklärt. Hängt an keiner Uhr und keiner Locale.

import type { DegreeDayTable } from './law/heizkostenv.ts'
import { dayNumber, yearAfter } from './time/day.ts'
import { measure } from './time/measure.ts'
import { union, type Span } from './time/span.ts'

// Tage der zwölf Monate ab einem Beginn: 365, über einen 29. Februar 366. „Genau zwölf Monate
// ergeben den Jahresbetrag“ (Entwurf 3.7, D3) heißt deshalb nicht immer × 365.
export const yearDaysFrom = (from: string): number => dayNumber(yearAfter(from)) - dayNumber(from)

// Promille der Gradtage über die Vereinigung der Spannen: Was sich überschneidet, zählt einmal.
// Zwölf Monate ergeben 1.000, mehr als zwölf Monate mehr (Entwurf 3.7: „über zwölf Monate liegt
// der Gradtagsanteil über 1.000 ‰ und senkt den Betrag entsprechend“). Gezählt wird Tag für Tag in
// `measure` (shared/time); eine Spanne mit Ende vor dem Beginn fällt weg.
export const degreeDayPermille = (ranges: readonly Span[], table: DegreeDayTable): number => measure('degreeDays', union(ranges), table)
