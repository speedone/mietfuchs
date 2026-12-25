// Die Reihenfolge der Ablesungen eines Zählers (#1361). **Die eine Stelle dafür**: Wer von einer Ablesung zur nächsten
// rechnet, den jüngsten Stand sucht oder Ablesungen eines Tages zeigt, ordnet hier (Wächter: readingOrder-guard.test.ts).
//
// Geordnet wird nach dem Tag. Am selben Tag gilt die Reihenfolge, in der die Ablesungen gespeichert sind. Die eine
// Ausnahme sind **mehrere Zählerwechsel desselben Tages**, denn ihre Reihenfolge lässt sich in der Oberfläche nicht ändern:
//
// - **Die gespeicherte Reihenfolge bleibt, solange sie am Rand des Tages nicht zurückspringt**: von der Ablesung des Tages
//   davor zur ersten des Tages, von der letzten des Tages zur Ablesung des Tages danach. Rand ist nur die Ablesung eines
//   anderen Tages, nie eine gewöhnliche vom selben Tag. Was 0.29.0 richtig rechnete, ändert sich
//   so nie: Ein richtig eingetragener Tag wird nicht umgestellt, auch wenn eine andere Reihenfolge ebenfalls aufginge (altes
//   Gerät zur Prüfung aus- und wieder eingebaut: von 1.300 auf 0, dann von 0,2 auf 1.300) und auch nicht wegen eines
//   Tippfehlers in einem Stand **zwischen** den Wechseln (1.300 auf 5 statt 0, dann 0 auf 40): Der fällt am selben Tag
//   ohnehin heraus und ändert den Verbrauch davor und danach nicht.
// - **Springt sie am Rand zurück, wird nur umgestellt, wenn genau ein anderes Ergebnis ganz ohne Rücksprung bleibt**, die
//   Stände zwischen den Wechseln eingeschlossen. Gezählt werden Ergebnisse, nicht Reihenfolgen: Bei 900 auf 0, 0 auf 0,
//   0 auf 0 ergeben mehrere Reihenfolgen dasselbe. Ein Ergebnis ist, mit welchem Stand der Tag beginnt und mit welchem er
//   endet; was dazwischen liegt, summiert sich in jeder Reihenfolge gleich. Bleibt keines oder mehr als eines, bleibt die
//   gespeicherte Reihenfolge mit ihren Hinweisen: Dann weiß nur der Vermieter, was am Zähler geschah.
//
// Fehlt die Ablesung davor oder danach, entfällt diese Prüfung; ohne beide springt nichts zurück, und die gespeicherte
// Reihenfolge bleibt. Gewöhnliche Ablesungen desselben Tages und ein Wechsel ohne Endstand behalten ihren Platz und
// zählen bei der Prüfung mit.
//
// **Zwei Tarife** (shared/tariffs.ts): Entschieden wird einmal je Zähler und Tag, an dem Stand, der verteilt wird (`value`,
// die Summe aus HT und NT). Die Listen je Tarif übernehmen diese Reihenfolge (`keepOrder`) und ordnen nicht für sich, sonst
// gingen HT und NT nicht mehr in der Summe auf.
//
// **Umgestellt wird nur der Tag, der selbst am Rand zurückspringt**, nie ein Nachbartag mit. Liegen zwei solche Tage
// unmittelbar hintereinander und sind beide falsch gespeichert, blockieren sie einander, und es bleibt wie in 0.29.0.
// Ablesungen mehrerer Zähler in einer Liste werden je Zähler geordnet.
//
// **Was deshalb unkorrigiert bleibt, wie in 0.29.0**: eine falsch gespeicherte Reihenfolge, die am Rand nicht zurückspringt.
// Das sind ab drei Wechseln die in der Mitte vertauschten (derselbe Anfang und dasselbe Ende, der Verbrauch davor und
// danach stimmt ohnehin, nur die Menge „nicht verteilt“ des Tages nicht), jede Reihenfolge ohne Ablesung davor, deren
// letzter neuer Stand nicht über der Ablesung danach liegt, der umgekehrt gespeicherte Wiedereinbau des alten Geräts
// ohne Ablesung davor, ein Tag, den eine gewöhnliche Ablesung desselben Tages am Rand deckt, und zwei falsch gespeicherte
// Tage unmittelbar hintereinander. Einen eigenen Hinweis gibt es dafür nicht; es bleibt bei „Mehrere Ablesungen am selben Tag“, wo
// die Stände nicht aneinander anschließen.

type Ordered = { date: string; value: number; meterId?: string | undefined; replacement?: boolean | null | undefined; oldEndValue?: number | null | undefined }

// Weniger, als ein Zählwerk anzeigt (sechs Stellen wie `clean` in tariffs.ts), ist kein Rücksprung und kein anderes Ergebnis.
const NOISE = 1e-6
const isSwap = (r: Ordered): boolean => r.replacement === true && r.oldEndValue != null
// Bis zu welchem Stand das Gerät bis zu dieser Ablesung lief: beim Wechsel der Endstand des alten, ohne ihn unbekannt
const reached = (r: Ordered): number | null => (r.replacement === true ? r.oldEndValue ?? null : r.value)
// Mehr ordnet niemand um: Sechs Wechsel an einem Tag sind 720 Reihenfolgen. Darüber bleibt die gespeicherte Reihenfolge.
const MAX_SWAPS = 6

// Ablesungen, deren Reihenfolge am Tag schon entschieden ist (Listen je Tarif): der Platz in der entschiedenen Folge.
const DECIDED = new WeakMap<object, number>()
/** Die Liste ist schon in der Reihenfolge, in der gerechnet wird; `orderReadings` behält sie für diese Ablesungen bei, auch in einem Ausschnitt. */
export function keepOrder<R extends object>(ordered: readonly R[]): R[] {
  ordered.forEach((r, n) => DECIDED.set(r, n))
  return [...ordered]
}

// Die Ablesungen eines Zählers, nach dem Tag geordnet, in der Reihenfolge, in der gerechnet wird.
function orderMeter<R extends Ordered>(list: R[]): R[] {
  // Schon entschieden: nach dem Tag, am Tag nach dem Platz in der entschiedenen Folge.
  if (list.length > 0 && list.every((r) => DECIDED.has(r))) {
    return list.map((r, i) => ({ r, i })).sort((a, b) => (a.r.date < b.r.date ? -1 : a.r.date > b.r.date ? 1 : (DECIDED.get(a.r) ?? 0) - (DECIDED.get(b.r) ?? 0) || a.i - b.i)).map((x) => x.r)
  }
  let out = list
  for (let from = 0; from < list.length;) {
    let to = from + 1
    while (to < list.length && (list[to] as R).date === (list[from] as R).date) to++
    const places: number[] = []
    for (let k = from; k < to; k++) if (isSwap(list[k] as R)) places.push(k)
    const [first, end] = [from, to]
    from = to
    if (places.length < 2 || places.length > MAX_SWAPS) continue
    // Springt es zurück? `edges`: nur am Rand des Tages, also von der Ablesung des Tages davor zur ersten des Tages und von
    // der letzten des Tages zur Ablesung des Tages danach. Sonst auch zwischen den Ablesungen des Tages.
    const jumpsBack = (tried: readonly R[], edges: boolean): boolean => {
      for (let k = Math.max(first, 1); k <= end && k < tried.length; k++) {
        if (edges && k !== first && k !== end) continue
        const stand = reached(tried[k] as R)
        if (stand !== null && stand - (tried[k - 1] as R).value < -NOISE) return true
      }
      return false
    }
    // Der Auslöser ist bewusst eng: Nur ein Rücksprung gegenüber einem anderen Tag zeigt, dass dieser Tag mit der falschen
    // Ablesung beginnt oder endet. Umgestellt wird nur dieser Tag; der Tag davor steht schon fest, der danach bleibt, wie
    // er gespeichert ist, auch wenn die beiden einander so blockieren.
    if (!jumpsBack(out, true)) continue
    // Die Ergebnisse ganz ohne Rücksprung: womit der Tag beginnt und endet, dazu eine Reihenfolge, die es ergibt.
    const results = new Map<string, R[]>()
    const tried = out.slice()
    const fill = (at: number, rest: readonly R[]): void => {
      if (results.size > 1) return
      if (rest.length > 0) { rest.forEach((r, i) => { tried[places[at] as number] = r; fill(at + 1, [...rest.slice(0, i), ...rest.slice(i + 1)]) }); return }
      if (jumpsBack(tried, false)) return
      const key = `${Math.round((reached(tried[first] as R) ?? NaN) / NOISE)}|${Math.round((tried[end - 1] as R).value / NOISE)}`
      if (!results.has(key)) results.set(key, places.map((k) => tried[k] as R))
    }
    fill(0, places.map((k) => out[k] as R))
    const [only] = results.values()
    if (results.size !== 1 || !only) continue
    if (out === list) out = list.slice()
    places.forEach((k, at) => { out[k] = only[at] as R })
  }
  return out
}

export function orderReadings<R extends Ordered>(readings: readonly R[]): R[] {
  // Stabil: Am selben Tag bleibt die gespeicherte Reihenfolge.
  const sorted = readings.slice().sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))
  // Je Zähler die Plätze seiner Ablesungen in der Liste; die geordneten kommen auf dieselben Plätze zurück.
  const byMeter = new Map<string, number[]>()
  sorted.forEach((r, k) => {
    const list = byMeter.get(r.meterId ?? '')
    if (list) list.push(k)
    else byMeter.set(r.meterId ?? '', [k])
  })
  for (const slots of byMeter.values()) {
    const own = slots.map((k) => sorted[k] as R)
    const ordered = orderMeter(own)
    if (ordered !== own) ordered.forEach((r, n) => { sorted[slots[n] as number] = r })
  }
  return sorted
}

/** Die jüngste Ablesung, am selben Tag die letzte in der Reihenfolge, in der gerechnet wird. Für einen Zähler. */
export function latestOf<R extends Ordered>(readings: readonly R[]): R | null {
  let last: string | null = null
  for (const r of readings) if (last === null || r.date > last) last = r.date
  if (last === null) return null
  // Ohne zweiten Wechsel am Tag entscheidet nichts als die gespeicherte Reihenfolge.
  const day = readings.filter((r) => r.date === last)
  if (day.filter(isSwap).length < 2) return day[day.length - 1] ?? null
  return orderReadings(readings).at(-1) ?? null
}
