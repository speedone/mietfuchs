// Kleine Auszüge aus dem Stand eines Abschlusses, je Eintrag des Bestands einmal gezogen und gemerkt (#1084). Die
// Steuer aller Objekte und die offenen Posten brauchen aus jedem der 450 Stände auf dem Messbestand `xl` nur wenig (die
// angerechneten Vorauszahlungen je Mieter, absorbedPrepayments.ts, und die eingefrorenen Endstände der eigenen
// Heizkostenabrechnung, snapshot.ts), und den ganzen Stand dafür einzufrieren und zu behalten kostete Zeit und
// Arbeitsspeicher. Ist ein Stand noch nicht entpackt (db/read.ts, `withFrozenStand`), wird er dafür einmal entpackt, und
// **alle** angemeldeten Auszüge werden zugleich gezogen; behalten wird nur, was sie liefern. Eine eigene Datei ohne
// Importe, damit Leser außerhalb von db/ den Leser des Bestands nicht importieren müssen.
//
// Ein Auszug liest den Stand nur (er ist hier nicht eingefroren) und gibt etwas zurück, das er nicht mehr verändert;
// gemerkt wird nur an einem eingefrorenen Eintrag, denn nur der ändert sich nicht mehr.

// Einträge, deren Stand noch als Text vorliegt, mit dem schon entpackten Stand, sobald es ihn gibt.
export const UNOPENED = new WeakMap<object, { text: string; opened: () => unknown }>()

type Extract = (stand: unknown) => unknown
// Der ganze Stand über den Eintrag (db/read.ts entpackt ihn dort beim ersten Zugriff). Gelesen wird er nur von den
// Auszügen, und die lesen über `openFrozen`.
const wholeStand = (entry: object): unknown => Reflect.get(entry, 'settlement')
const EXTRACTS: Extract[] = []
const DONE = new WeakMap<object, Map<Extract, { value: unknown } | { error: unknown }>>()

export function standExtract<T>(extract: (stand: unknown) => T): (entry: object) => T {
  EXTRACTS.push(extract)
  return (entry) => {
    if (!Object.isFrozen(entry)) return extract(wholeStand(entry))
    const done = DONE.get(entry)?.get(extract) ?? extractAll(entry).get(extract)
    if (done === undefined) return extract(wholeStand(entry))
    if ('error' in done) throw done.error
    // Der Wert stammt von `extract` und hat dessen Typ; die Map kennt ihn nicht.
    return done.value as T
  }
}

function extractAll(entry: object): Map<Extract, { value: unknown } | { error: unknown }> {
  const done = DONE.get(entry) ?? new Map<Extract, { value: unknown } | { error: unknown }>()
  const missing = EXTRACTS.filter((x) => !done.has(x))
  if (missing.length > 0) {
    let stand: unknown
    try {
      const lazy = UNOPENED.get(entry)
      const opened = lazy?.opened()
      stand = lazy === undefined ? wholeStand(entry) : opened !== undefined ? opened : JSON.parse(lazy.text)
    } catch (error) {
      // Ein Stand, der sich nicht entpacken lässt (Inneres kaputt, Ende lesbar): Jeder Auszug meldet den Fehler der Anfrage,
      // die ihn braucht; das Vorab-Ziehen in den Pausen darf daran nicht den Server beenden (Durchsicht #1084).
      for (const x of missing) done.set(x, { error })
      DONE.set(entry, done)
      return done
    }
    for (const x of missing) {
      try {
        done.set(x, { value: x(stand) })
      } catch (error) {
        done.set(x, { error })
      }
    }
    DONE.set(entry, done)
  }
  return done
}

// Vorab in Pausen: Nach dem Lesen des Bestands zieht der Server die Auszüge jedes Abschlusses (`onFreshClosed` in
// db/read.ts), je Durchgang der Ereignisschleife höchstens ein paar Millisekunden lang. Eine Anfrage wartet so nie
// länger als einen Abschnitt, und wer danach die Steuer aller Objekte oder die offenen Posten öffnet, findet sie gemerkt.
// Ein Fehler wird mit gemerkt und erst der Anfrage gemeldet, die den Auszug braucht.
const WARM_SLICE_MS = 4
let warmQueue: object[] = []
let warmAt = 0
let warming = false
// Ein neuer Bestand ersetzt die Liste (Durchsicht #1084): Die Einträge eines ersetzten Bestands samt Text blieben sonst
// im Speicher und würden noch entpackt.
export function warmExtracts(entries: readonly object[]): void {
  warmQueue = entries.filter((e) => Object.isFrozen(e) && UNOPENED.has(e) && !DONE.has(e))
  warmAt = 0
  if (!warming && warmAt < warmQueue.length) {
    warming = true
    setImmediate(warmStep)
  }
}
function warmStep(): void {
  const until = performance.now() + WARM_SLICE_MS
  while (warmAt < warmQueue.length && performance.now() < until) {
    const entry = warmQueue[warmAt++]
    if (entry !== undefined) extractAll(entry)
  }
  if (warmAt < warmQueue.length) setImmediate(warmStep)
  else {
    warmQueue = []
    warmAt = 0
    warming = false
  }
}
