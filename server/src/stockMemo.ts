// Ergebnisse je Bestand merken (#651, Schritt 3).
//
// Abrechnung, Steuer und Verbrauch hängen nur am Bestand und am Tag (`asOf`). Der Bestand aus `readStock` ist tief
// eingefroren und bleibt derselbe Gegenstand, bis sich eine Tabelle des Bestands ändert (db/stockCache.ts); ein
// Schreiben nur an anderen Tabellen (Kautionen, Dokumente, Belege) lässt ihn stehen. Dieselbe Frage an denselben
// Bestand bekommt deshalb dieselbe Antwort, ohne neu zu rechnen: das Cockpit und die Seite „Abrechnung“ teilen die
// Abrechnung, die Steuer eines Objekts und die Übersicht aller Objekte teilen die Steuer je Objekt.
//
// **`compute` liest nichts außerhalb des Bestands** (keine Datenbank, keine Uhr): Was nicht im Bestand steht, kann
// sich ändern, ohne dass der Bestand ein anderer wird, und das Gemerkte bliebe dann stehen.
// **Der Schlüssel muss alles nennen, woran das Ergebnis außer dem Bestand hängt**: Objekt, Zeitraum oder Jahr und den
// Tag, mit dem gerechnet wird. Ein offener (nicht eingefrorener) Bestand, etwa ein Schnappschuss aus einem Test,
// wird nie gemerkt. Ein Fehler wird nicht gemerkt. Das Ergebnis wird tief eingefroren, weil es allen folgenden
// Anfragen gehört; wer es verändern will, kopiert.
// Was nur an einem Objekt hängt, merkt propertyMemo.ts am Ausschnitt des Objekts; es übersteht so ein Schreiben an
// einem anderen Objekt.

import { deepFreeze } from './db/stockCache.ts'

const memos = new WeakMap<object, Map<string, unknown>>()
// Je Bestand begrenzt: Er lebt nur bis zum nächsten Schreiben, ein Server ohne Schreiben über Tage sammelte sonst
// je Tag, Objekt und Jahr ein Ergebnis an. An der Grenze geht das am längsten nicht gefragte (Durchsicht #1079): Die
// Übersicht aller Objekte legt je Objekt mehrere Schlüssel an und fragt dazwischen immer wieder dasselbe Ergebnis über
// alle Objekte; ganz geleert rechnete sie es bei vielen Objekten mitten im Laden neu.
const MAX_PER_STOCK = 200

export function onStock<T>(stock: object, key: string, compute: () => T): T {
  if (!Object.isFrozen(stock)) return compute()
  let memo = memos.get(stock)
  if (!memo) memos.set(stock, (memo = new Map()))
  if (memo.has(key)) {
    const hit = memo.get(key) as T
    // Ans Ende der Reihenfolge: zuletzt gefragt
    memo.delete(key)
    memo.set(key, hit)
    return hit
  }
  const value = deepFreeze(compute())
  if (memo.size >= MAX_PER_STOCK) {
    const oldest = memo.keys().next()
    if (!oldest.done) memo.delete(oldest.value)
  }
  memo.set(key, value)
  return value
}
