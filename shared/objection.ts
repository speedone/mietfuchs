// Einwendungen gegen die Abrechnung (#1016): was Server und Oberfläche gleich sehen müssen. Einwendungen sind bis zum Ablauf
// des zwölften Monats nach Zugang mitzuteilen (§ 556 Abs. 3 Satz 5 BGB), danach ausgeschlossen, außer der Mieter hat die
// Verspätung nicht zu vertreten (Satz 6). Den Zugang kennt Mietfuchs nicht; gerechnet wird ab dem Versand, eine
// „verspätete“ kann deshalb rechtzeitig sein. Sie wird benannt, nie abgelehnt.
export const OBJECTION_NOTE_MAX = 2000

export const objectionLate = (receivedOn: string, deadline: string | null): boolean => deadline !== null && receivedOn > deadline
