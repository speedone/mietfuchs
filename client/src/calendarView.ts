// Kalender (#801, PR 8, Entwurf 2026-12-04-wartung-design.md, 9.3 und 9.4): Adressen und Sätze der Karten „Termine im
// Kalender“ (Reiter „Prüfungen“) und „Termine im Kalender abonnieren“ (Einstellungen). Ohne DOM prüfbar.

// Die Datei zum Herunterladen: ab Werk alle Objekte und ohne Namen der Mieter (Datensparsamkeit, Entwurf 9.3).
export function calendarFileHref(propertyId: string | null, names: boolean): string {
  const query = new URLSearchParams()
  if (propertyId) query.set('property', propertyId)
  if (names) query.set('names', '1')
  const text = query.toString()
  return `/api/calendar.ics${text ? `?${text}` : ''}`
}

// Die Abo-Adresse: Ursprung der Seite und der Pfad, den der Server beim Erzeugen genau einmal nennt.
export const feedAddress = (origin: string, path: string): string => `${origin}${path}`

// Ist die Seite über diesen Rechner selbst geöffnet? Dann nennt die Adresse ihn und taugt nicht für ein anderes Gerät.
export function isLoopbackOrigin(origin: string): boolean {
  try {
    const host = new URL(origin).hostname
    return host === 'localhost' || host === '[::1]' || host === '::1' || /^127\./.test(host)
  } catch {
    return false
  }
}

export const FILE_SHARE_TEXT =
  'Ihr Kalenderprogramm kann die Datei an einen Dienst im Internet weitergeben. Deshalb stehen darin ab Werk nur Art, Objekt und Wohnung, keine Namen und keine Beträge.'

export const FEED_SECRET_TEXT =
  'Wer die Adresse kennt, sieht Ihre Termine, ohne Passwort. Darin stehen nur Art, Objekt und Wohnung, keine Namen der Mieter und keine Beträge. Geben Sie die Adresse nicht weiter; ist sie in falsche Hände geraten, erzeugen Sie eine neue, dann gilt die alte nicht mehr.'

// Wer die Adresse erreicht, in Laienworten. `reachable` und `window` aus `GET /api/auth`.
export function feedReachText({ reachable, window, loopback }: { reachable: 'local' | 'network'; window: boolean; loopback: boolean }): string {
  const running = 'Ihr Kalenderprogramm holt die Termine nur, solange Mietfuchs auf diesem Rechner läuft; sonst zeigt es den letzten Stand.'
  if (reachable === 'local') {
    const phone = window ? 'Für das Handy erlauben Sie in den Einstellungen „Zugriff aus dem Heimnetz“. ' : ''
    return `Mietfuchs ist nur auf diesem Rechner erreichbar. Die Adresse funktioniert deshalb nur in einem Kalenderprogramm auf diesem Rechner, nicht auf dem Handy. ${phone}${running}`
  }
  const here = loopback
    ? 'Diese Adresse nennt diesen Rechner selbst: Für ein anderes Gerät ersetzen Sie ihren Anfang durch die Adresse, unter der Sie Mietfuchs dort öffnen. '
    : ''
  return `Mietfuchs ist in Ihrem Heimnetz erreichbar. Ein Kalenderprogramm auf einem Gerät im selben Netz kann die Adresse abonnieren, außerhalb des Heimnetzes nicht. ${here}${running}`
}

// Ein Objekt, dessen Termine sich nicht berechnen ließen, fehlt in der Datei (Durchsicht M1); das Cockpit nennt den Grund.
export function skippedText(names: readonly string[]): string {
  const list = names.map((n) => `„${n}“`).join(', ')
  return names.length === 1
    ? `${list} fehlt in der Datei: Seine Termine lassen sich gerade nicht berechnen. Den Grund nennt das Cockpit des Objekts.`
    : `${list} fehlen in der Datei: Ihre Termine lassen sich gerade nicht berechnen. Den Grund nennt das Cockpit des jeweiligen Objekts.`
}
