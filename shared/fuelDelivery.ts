// Warum sich eine Lieferung nicht entfernen lässt, solange Positionen an ihr hängen (#757 Punkt 2). Der Server lehnt
// dann mit diesem Satz ab (server/src/db/fuel.ts, `removeDelivery`; der Fremdschlüssel ist RESTRICT), und die Karte
// „Lieferungen“ sagt denselben Satz, bevor sie fragt. Ohne Lieferung verteilte Mietfuchs die Positionen ohne
// Abgrenzung und verschöbe Geld zwischen Heizperioden; das entscheidet der Vermieter, nicht das Entfernen.
export const deliveryLinkedText = (label: string, count: number): string =>
  `An der Lieferung „${label || 'Lieferung'}“ ${count === 1 ? 'hängt noch 1 Kostenposition' : `hängen noch ${count} Kostenpositionen`}. ` +
  'Lösen Sie zuerst die Verknüpfung oder löschen Sie die Positionen; dann lässt sich die Lieferung entfernen.'
