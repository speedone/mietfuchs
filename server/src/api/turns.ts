// Über alle Zugänge läuft eine lesende Abfrage zugleich (#1244), reihum zwischen den Schlüsseln. Eine Suche rechnet auf einem
// großen Bestand rund eine Sekunde und lässt so lange nichts anderes dran. Schreiben zählt nicht mit: Es ist schnell, und eine
// Hausautomation schickt die Stände vieler Zähler auf einmal.
//
// **Zwischen zwei Abfragen liegt eine Pause, `setImmediate` genügt nicht**: Node nimmt je Durchlauf seiner Schleife nur eine
// neue Verbindung an. Liefe in jedem eine Suche, wartete die Oberfläche hinter jeder Verbindung, die vor ihr ankam, und auch
// ein aufgelegter Aufruf fiele erst auf, wenn seine Suche gelaufen ist. Die Pause gilt deshalb auch, wenn gerade niemand wartet.
export const MAX_WAITING = 20
export const PAUSE_MS = 25

type Turn = { release: () => void }
type Options = { maxWaiting?: number, pause?: (next: () => void, ms: number) => void }

export function createTurns({ maxWaiting = MAX_WAITING, pause = (next, ms) => void setTimeout(next, ms) }: Options = {}) {
  // Nur Schlüssel, für die etwas wartet; der erste ist als Nächster dran
  const lines = new Map<string, Set<() => void>>()
  let busy = false

  const next = (): void => {
    const [first] = lines
    if (first === undefined) return void (busy = false)
    const [key, line] = first
    lines.delete(key)
    const [start] = line
    if (start === undefined) return next()
    line.delete(start)
    // Hinten wieder anstellen: Die anderen Schlüssel kommen vorher dran
    if (line.size > 0) lines.set(key, line)
    start()
  }
  const begin = (): Turn => {
    busy = true
    const since = performance.now()
    let open = true
    return {
      release: () => {
        if (!open) return
        open = false
        // Nie länger als die Abfrage selbst: Viele kurze nacheinander werden kaum langsamer
        pause(next, Math.min(PAUSE_MS, Math.ceil(performance.now() - since)))
      },
    }
  }

  return {
    // `'full'`: Für diesen Schlüssel warten schon genug. `null`: Der Aufrufer hat aufgelegt (`gone`), bevor er dran war
    take(key: string, gone: AbortSignal): Promise<Turn | 'full' | null> {
      if (gone.aborted) return Promise.resolve(null)
      if (!busy) return Promise.resolve(begin())
      const line = lines.get(key) ?? new Set()
      if (line.size >= maxWaiting) return Promise.resolve('full')
      return new Promise((resolve) => {
        const start = (): void => {
          gone.removeEventListener('abort', leave)
          resolve(begin())
        }
        const leave = (): void => {
          line.delete(start)
          if (line.size === 0 && lines.get(key) === line) lines.delete(key)
          resolve(null)
        }
        line.add(start)
        lines.set(key, line)
        gone.addEventListener('abort', leave, { once: true })
      })
    },
    // Wie viele Abfragen warten
    waiting: (): number => [...lines.values()].reduce((sum, line) => sum + line.size, 0),
  }
}
