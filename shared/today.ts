// Welcher Kalendertag gerade ist (#1231): nach der Ortszeit des Rechners, nicht nach UTC. In Deutschland liegt UTC eine oder
// zwei Stunden zurück; kurz nach Mitternacht wäre „heute“ sonst noch der Vortag. Server und Oberfläche nehmen beide diese
// Funktionen. Gerechnet wird mit dem Tag danach wie überall in UTC mit inklusiven Grenzen; diese Datei sagt nur, welcher es ist.
// Der Zeitpunkt wird hineingereicht, die Zeitzone ist die der Laufzeit (`TZ`).
const pad = (n: number, width = 2): string => String(n).padStart(width, '0')

export const localDay = (now: Date): string => `${pad(now.getFullYear(), 4)}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`

// Der örtliche Tag eines gespeicherten Zeitpunkts (`closedAt`, `uploadedAt` …). Gespeichert bleibt der Zeitpunkt in UTC; sein
// Anfang (`slice(0, 10)`) wäre kurz nach Mitternacht der Vortag. Ein reiner Tag aus altem Bestand bleibt, wie er ist, und
// Unlesbares kommt ungeprüft zurück: Wer einen echten Tag braucht, prüft selbst (`closingDay`).
export function dayOfStamp(at: string): string {
  const day = at.slice(0, 10)
  const d = at.includes('T') ? new Date(at) : null
  // Einen 30. Februar rechnet `Date` in den März um; er bleibt hier als Unsinn erkennbar.
  if (d === null || Number.isNaN(d.getTime()) || new Date(`${day}T00:00:00Z`).toISOString().slice(0, 10) !== day) return day
  return localDay(d)
}

// Tage von einem Kalendertag zum anderen, negativ, wenn `to` davor liegt.
export const daysBetween = (from: string, to: string): number =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000)
