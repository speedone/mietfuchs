// Die Reihenfolge der Ablesungen eines Zählers (#1361). **Die eine Stelle dafür**: Verbrauch (`meterSegments` in
// server/src/calc.ts) und eigene Heizkostenabrechnung (`sortReadings` in server/src/heating.ts) rechnen von einer
// Ablesung zur nächsten, und beim Zählerwechsel vom Stand davor zum Endstand des alten Geräts.
//
// Geordnet wird nach dem Tag. Am selben Tag gilt die Reihenfolge, in der die Ablesungen gespeichert sind, mit einer
// Ausnahme: **Mehrere Zählerwechsel eines Tages werden verkettet.** Der Endstand des alten Geräts eines Wechsels
// schließt an den neuen Stand des Wechsels davor an (von 1.300 auf 0, dann von 0 auf 500). Trägt jemand die beiden in
// umgekehrter Reihenfolge ein, ergab die gespeicherte Reihenfolge einen negativen Verbrauch und eine Menge, die „nicht
// verteilt“ herausfiel; ändern ließ sich die Reihenfolge nicht. Gibt es genau eine Kette über alle Wechsel des Tages,
// gilt sie. Gibt es keine oder mehr als eine, bleibt die gespeicherte Reihenfolge, mit den Hinweisen wie bisher: Dann
// weiß nur der Vermieter, was am Zähler geschah.
//
// Bei zwei Tarifen (shared/tariffs.ts) müssen Summe und NT anschließen. Damit ergeben die Summe und HT dieselbe
// Reihenfolge; NT allein kann eine Kette sehen, wo die Summe keine hat, das betrifft nur die Anzeige je Tarif.
// Gewöhnliche Ablesungen desselben Tages und ein Wechsel ohne Endstand behalten ihren Platz.

type Ordered = { date: string; value: number; replacement?: boolean | null | undefined; oldEndValue?: number | null | undefined; lowValue?: number | null | undefined; oldEndLowValue?: number | null | undefined }

// Zwei Stände sind derselbe, wenn sie sich um weniger unterscheiden, als ein Zählwerk anzeigt (sechs Stellen wie `clean`
// in tariffs.ts); HT entsteht dort als Differenz und trägt deren Rundung.
const same = (a: number, b: number): boolean => Math.abs(a - b) < 1e-6
const chained = (r: Ordered): boolean => r.replacement === true && r.oldEndValue != null
// Schließt `next` an `prev` an? Der Endstand des alten Geräts ist der neue Stand des Wechsels davor, bei zwei Tarifen auch NT.
const follows = (prev: Ordered, next: Ordered): boolean =>
  same(next.oldEndValue ?? NaN, prev.value) && (prev.lowValue == null || next.oldEndLowValue == null || same(next.oldEndLowValue, prev.lowValue))

// Die eine Reihenfolge, in der jeder Wechsel an den vorigen anschließt; `null`, wenn es keine oder mehrere gibt. Mehr als
// sechs Wechsel an einem Tag ordnet niemand um.
function chainOf<R extends Ordered>(swaps: readonly R[]): R[] | null {
  if (swaps.length > 6) return null
  let found: R[] | null = null
  let count = 0
  const walk = (done: R[], rest: readonly R[]): void => {
    if (count > 1) return
    if (rest.length === 0) { count++; found = done; return }
    const last = done[done.length - 1]
    rest.forEach((r, i) => { if (last === undefined || follows(last, r)) walk([...done, r], [...rest.slice(0, i), ...rest.slice(i + 1)]) })
  }
  walk([], swaps)
  return count === 1 ? found : null
}

export function orderReadings<R extends Ordered>(readings: readonly R[]): R[] {
  // Stabil: Am selben Tag bleibt die gespeicherte Reihenfolge.
  const sorted = readings.slice().sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))
  for (let i = 0; i < sorted.length;) {
    let j = i + 1
    while (j < sorted.length && (sorted[j] as R).date === (sorted[i] as R).date) j++
    if (j - i > 1) {
      const places: number[] = []
      for (let k = i; k < j; k++) if (chained(sorted[k] as R)) places.push(k)
      if (places.length > 1) {
        const chain = chainOf(places.map((k) => sorted[k] as R))
        if (chain) places.forEach((k, n) => { sorted[k] = chain[n] as R })
      }
    }
    i = j
  }
  return sorted
}
