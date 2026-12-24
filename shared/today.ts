// Welcher Kalendertag gerade ist (#1231): nach der Ortszeit des Rechners, nicht nach UTC. In Deutschland liegt UTC eine oder
// zwei Stunden zurück; kurz nach Mitternacht wäre „heute“ sonst noch der Vortag. Server und Oberfläche nehmen beide diese
// Funktion. Gerechnet wird mit dem Tag danach wie überall in UTC mit inklusiven Grenzen; diese Datei sagt nur, welcher es ist.
// Der Zeitpunkt wird hineingereicht, die Zeitzone ist die der Laufzeit (`TZ`).
const pad = (n: number, width = 2): string => String(n).padStart(width, '0')

export const localDay = (now: Date): string => `${pad(now.getFullYear(), 4)}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`

// Tag und Uhrzeit der Ortszeit in der Form eines ISO-Zeitpunkts, für Stempel, deren Tag der örtliche sein muss (Rechnung).
// Beides aus derselben Uhr: Mit der Uhrzeit aus UTC stünde eine kurz nach Mitternacht ausgestellte Rechnung hinter der
// Berichtigung vom selben Vormittag.
export const localStamp = (now: Date): string =>
  `${localDay(now)}T${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}.${pad(now.getMilliseconds(), 3)}Z`
