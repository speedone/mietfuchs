// Kalender (#801, PR 8, Entwurf 2026-12-04-wartung-design.md, 9.3 und 9.4): Adressen und Sätze der Karten „Termine im
// Kalender“ (Reiter „Anstehend“) und „Termine im Kalender abonnieren“ (Einstellungen). Ohne DOM prüfbar.

import { CALENDAR_OWN_TEXT } from '../../shared/calendarTexts.ts'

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

// Von wo eine Adresse gilt, die diese Seite nennt: für das Kalender-Abo (`feedReachText`) und die Schnittstelle
// (`apiReachText`, accessKeysView.ts)
export type Reach = { reachable: 'local' | 'network'; window: boolean; loopback: boolean; secure: boolean }
export const reachOf = (info: { reachable?: 'local' | 'network'; window?: boolean } | null, origin: string): Reach =>
  ({ reachable: info?.reachable ?? 'local', window: info?.window ?? false, loopback: isLoopbackOrigin(origin), secure: origin.startsWith('https:') })

// Ehrlich über freie Texte (Durchsicht S3): Namen der Mieter und Beträge stehen ab Werk nicht darin, Titel und Bezeichnungen
// aber so, wie der Nutzer sie eingetragen hat.
export const FILE_SHARE_TEXT =
  `Ihr Kalenderprogramm kann die Datei an einen Dienst im Internet weitergeben. Deshalb stehen darin ab Werk keine Namen der Mieter und keine Beträge. ${CALENDAR_OWN_TEXT}`

// #999: Datei und Abo stehen auf verschiedenen Seiten; jede Karte nennt den anderen Weg.
export const FILE_TO_FEED_TEXT = 'Laufend aktuell bleibt Ihr Kalender mit dem Abo unter Einstellungen › Zugang & Geräte.'
export const FEED_TO_FILE_TEXT = 'Einmalig als Datei, ohne Abo: Ausstattung & Wartung › Anstehend, Karte „Termine im Kalender“.'

export const FEED_SECRET_TEXT =
  `Wer die Adresse kennt, sieht Ihre Termine, ohne Passwort. Darin stehen keine Namen der Mieter und keine Beträge. ${CALENDAR_OWN_TEXT} Geben Sie die Adresse nicht weiter; ist sie in falsche Hände geraten, erzeugen Sie eine neue, dann gilt die alte nicht mehr.`

// Wer die Adresse erreicht, in Laienworten. `reachable` und `window` aus `GET /api/auth`, `secure`: Seite über https
// geöffnet (eigenes Zertifikat, Durchsicht S5). Im Programmfenster kann sich die Adresse nach einem Neustart ändern
// (Entwurf 9.4, Durchsicht S4); das Wort „Port“ steht bewusst nicht da.
export function feedReachText({ reachable, window, loopback, secure }: Reach): string {
  const running = 'Ihr Kalenderprogramm holt die Termine nur, solange Mietfuchs auf diesem Rechner läuft; sonst zeigt es den letzten Stand.'
  const device = 'Tragen Sie das Abo im Kalender des Geräts selbst ein; ein Kalender, der im Internet abonniert, erreicht die Adresse nicht.'
  const restart = window ? ' Im Programmfenster kann sich die Adresse nach einem Neustart von Mietfuchs ändern; holt Ihr Kalenderprogramm dann keine Termine mehr, erzeugen Sie hier eine neue Adresse.' : ''
  const certificate = secure ? ' Öffnen Sie Mietfuchs mit einem eigenen Zertifikat, muss vermutlich auch Ihr Kalenderprogramm diesem Zertifikat vertrauen, sonst holt es die Termine nicht.' : ''
  const tail = `${device} ${running}${restart}${certificate}`
  if (reachable === 'local') {
    const phone = window ? 'Für das Handy erlauben Sie in den Einstellungen „Zugriff aus dem Heimnetz“. ' : ''
    return `Mietfuchs ist nur auf diesem Rechner erreichbar. Die Adresse funktioniert deshalb nur in einem Kalenderprogramm auf diesem Rechner, nicht auf dem Handy. ${phone}${tail}`
  }
  const here = loopback
    ? 'Diese Adresse nennt diesen Rechner selbst: Für ein anderes Gerät ersetzen Sie ihren Anfang durch die Adresse, unter der Sie Mietfuchs dort öffnen. '
    : ''
  return `Mietfuchs ist in Ihrem Heimnetz erreichbar. Ein Kalenderprogramm auf einem Gerät im selben Netz kann die Adresse abonnieren, außerhalb des Heimnetzes nicht. ${here}${tail}`
}

// Ein Objekt, dessen Termine sich nicht berechnen ließen, fehlt in der Datei (Durchsicht M1); das Cockpit nennt den Grund.
export function skippedText(names: readonly string[]): string {
  const list = names.map((n) => `„${n}“`).join(', ')
  return names.length === 1
    ? `${list} fehlt in der Datei: Seine Termine lassen sich gerade nicht berechnen. Den Grund nennt das Cockpit des Objekts.`
    : `${list} fehlen in der Datei: Ihre Termine lassen sich gerade nicht berechnen. Den Grund nennt das Cockpit des jeweiligen Objekts.`
}
