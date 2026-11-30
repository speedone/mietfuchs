// Nach einem Netzfehler fragt die Seite, bis Mietfuchs wieder antwortet (#774). Bei einem dauerhaft nicht erreichbaren
// Server (beendet, Rechner im Ruhezustand) darf sie nicht endlos im Takt von zwei Sekunden fragen, auch nicht in einem
// Tab, den niemand sieht (#758): Der Abstand wächst (2, 4, 8, 16, höchstens 30 Sekunden), im verborgenen Tab ruht die
// Frage, und beim Sichtbarwerden fragt die Seite sofort einmal.
export const RECONNECT_FIRST_MS = 2_000
export const RECONNECT_MAX_MS = 30_000

// `ask` liefert die Antwort des Servers oder `null`, solange er nicht antwortet. Ergibt die Funktion zum Beenden.
export function watchReconnect<T>(ask: () => Promise<T | null>, onBack: (answer: T) => void): () => void {
  let delay = RECONNECT_FIRST_MS
  let timer: ReturnType<typeof setTimeout> | undefined
  let stopped = false
  let asking = false
  const schedule = () => {
    clearTimeout(timer)
    if (stopped || document.hidden) return
    timer = setTimeout(() => { void tick() }, delay)
  }
  const stop = () => {
    stopped = true
    clearTimeout(timer)
    document.removeEventListener('visibilitychange', onVisibility)
  }
  const tick = async () => {
    if (stopped || asking) return
    asking = true
    let answer: T | null = null
    try {
      answer = await ask()
    } finally {
      asking = false
    }
    if (stopped) return
    if (answer !== null) {
      stop()
      onBack(answer)
      return
    }
    delay = Math.min(delay * 2, RECONNECT_MAX_MS)
    schedule()
  }
  function onVisibility() {
    clearTimeout(timer)
    if (!document.hidden) void tick()
  }
  document.addEventListener('visibilitychange', onVisibility)
  schedule()
  return stop
}
