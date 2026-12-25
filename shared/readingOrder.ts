// Die Reihenfolge der Ablesungen eines Zählers (#1361). **Die eine Stelle dafür**: Wer von einer Ablesung zur nächsten
// rechnet, den jüngsten Stand sucht oder Ablesungen eines Tages zeigt, ordnet hier (Wächter: readingOrder-guard.test.ts).
//
// Geordnet wird nach dem Tag. Am selben Tag gilt die Reihenfolge, in der die Ablesungen gespeichert sind. Die eine
// Ausnahme sind **mehrere Zählerwechsel desselben Tages**, denn ihre Reihenfolge lässt sich in der Oberfläche nicht ändern:
//
// - **Die gespeicherte Reihenfolge bleibt, solange sie am Rand nicht zurückspringt**: vom Stand vor dem ersten Wechsel des
//   Tages zu dessen Endstand, vom neuen Stand des letzten Wechsels zur Ablesung danach. Was 0.29.0 richtig rechnete, ändert sich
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
// Tage mit mehreren Wechseln unmittelbar hintereinander werden zusammen betrachtet, denn der Stand vor dem zweiten Tag ist
// der neue Stand des letzten Wechsels am ersten; je Tag gilt dann, was über alle Anordnungen ohne Rücksprung eindeutig
// ist. Ablesungen mehrerer Zähler in einer Liste werden je Zähler geordnet.
//
// **Was deshalb unkorrigiert bleibt, wie in 0.29.0**: eine falsch gespeicherte Reihenfolge, die am Rand nicht zurückspringt.
// Das sind ab drei Wechseln die in der Mitte vertauschten (derselbe Anfang und dasselbe Ende, der Verbrauch davor und
// danach stimmt ohnehin, nur die Menge „nicht verteilt“ des Tages nicht), jede Reihenfolge ohne Ablesung davor, deren
// letzter neuer Stand nicht über der Ablesung danach liegt, und der umgekehrt gespeicherte Wiedereinbau des alten Geräts
// ohne Ablesung davor. Einen eigenen Hinweis gibt es dafür nicht; es bleibt bei „Mehrere Ablesungen am selben Tag“, wo
// die Stände nicht aneinander anschließen.

type Ordered = { date: string; value: number; meterId?: string | undefined; replacement?: boolean | null | undefined; oldEndValue?: number | null | undefined }

// Weniger, als ein Zählwerk anzeigt (sechs Stellen wie `clean` in tariffs.ts), ist kein Rücksprung und kein anderes Ergebnis.
const NOISE = 1e-6
const isSwap = (r: Ordered): boolean => r.replacement === true && r.oldEndValue != null
// Bis zu welchem Stand das Gerät bis zu dieser Ablesung lief: beim Wechsel der Endstand des alten, ohne ihn unbekannt
const reached = (r: Ordered): number | null => (r.replacement === true ? r.oldEndValue ?? null : r.value)
// Mehr ordnet niemand um: sechs Wechsel an einem Tag sind 720 Reihenfolgen, und so viele dürfen es auch über
// aufeinanderfolgende solche Tage zusammen sein. Darüber bleibt die gespeicherte Reihenfolge.
const MAX_SWAPS = 6
const MAX_TRIED = 720
const ORDERS = [1, 1, 2, 6, 24, 120, 720]

type Day = { from: number; to: number; places: number[] }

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
  // Tage mit mehreren Wechseln, unmittelbar aufeinanderfolgende als eine Gruppe
  const groups: Day[][] = []
  let previousTo = -1
  for (let i = 0; i < list.length;) {
    let j = i + 1
    while (j < list.length && (list[j] as R).date === (list[i] as R).date) j++
    const places: number[] = []
    for (let k = i; k < j; k++) if (isSwap(list[k] as R)) places.push(k)
    if (places.length > 1 && places.length <= MAX_SWAPS) {
      const last = groups[groups.length - 1]
      if (last && previousTo === i) last.push({ from: i, to: j, places })
      else groups.push([{ from: i, to: j, places }])
      previousTo = j
    }
    i = j
  }
  if (groups.length === 0) return list
  let out = list
  for (const days of groups) {
    const [from, to] = [(days[0] as Day).from, (days[days.length - 1] as Day).to]
    // Springt es an diesen Tagen zurück: vom Stand davor, zwischen den Ablesungen, zur Ablesung danach? `edges`: nur an den
    // Rändern, also zum ersten Wechsel des Tages hin und vom letzten weg.
    const edge = new Set(days.flatMap((d) => [d.places[0] as number, (d.places[d.places.length - 1] as number) + 1]))
    const jumpsBack = (tried: readonly R[], edges: boolean): boolean => {
      for (let k = Math.max(from, 1); k <= to && k < tried.length; k++) {
        if (edges && !edge.has(k)) continue
        const end = reached(tried[k] as R)
        if (end !== null && end - (tried[k - 1] as R).value < -NOISE) return true
      }
      return false
    }
    // Der Auslöser ist bewusst eng: Nur ein Rücksprung am Rand zeigt, dass der Tag mit dem falschen Wechsel beginnt oder endet.
    if (!jumpsBack(out, true)) continue
    if (days.reduce((a, d) => a * (ORDERS[d.places.length] ?? MAX_TRIED + 1), 1) > MAX_TRIED) continue
    // Je Tag die Ergebnisse ohne Rücksprung: womit der Tag beginnt und endet, dazu eine Reihenfolge, die es ergibt.
    const results = days.map(() => new Map<string, R[]>())
    const tried = out.slice()
    const walk = (n: number): void => {
      const day = days[n]
      if (!day) {
        if (jumpsBack(tried, false)) return
        days.forEach((d, m) => {
          const key = `${Math.round((reached(tried[d.from] as R) ?? NaN) / NOISE)}|${Math.round((tried[d.to - 1] as R).value / NOISE)}`
          const found = results[m] as Map<string, R[]>
          if (!found.has(key)) found.set(key, d.places.map((k) => tried[k] as R))
        })
        return
      }
      const swaps = day.places.map((k) => out[k] as R)
      const fill = (at: number, rest: readonly R[]): void => {
        if (rest.length === 0) { walk(n + 1); return }
        rest.forEach((r, i) => { tried[day.places[at] as number] = r; fill(at + 1, [...rest.slice(0, i), ...rest.slice(i + 1)]) })
      }
      fill(0, swaps)
    }
    walk(0)
    days.forEach((d, m) => {
      const found = results[m] as Map<string, R[]>
      const [only] = found.values()
      if (found.size !== 1 || !only) return
      if (out === list) out = list.slice()
      d.places.forEach((k, at) => { out[k] = only[at] as R })
    })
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
