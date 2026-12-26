import { isCalendarDay } from '../../shared/calendarDay.ts'
import { readDay } from '../../shared/readDay.ts'
import { parseNumberDe } from './numbers'
import { appFetch, isOffline, isRawNetworkError, OfflineError, OFFLINE_TEXT } from './access'
import { CHUNK_TEXT, isChunkError } from './crashReport'
// Eine Ablehnung des Servers mit Status und Rumpf (#170): Die Buchung braucht bei 409 den Stand
// oder die neue Vorschau aus der Antwort, nicht nur die Meldung. Für alle anderen Aufrufer bleibt
// es ein `Error` mit derselben Meldung wie bisher.
export class ApiError extends Error {
  status: number
  data: Record<string, unknown>
  constructor(message: string, status: number, data: Record<string, unknown>) {
    super(message)
    this.status = status
    this.data = data
  }
}

// Der Satz zu einer Antwort ohne eigenen Satz des Servers (#758): meist ein Zwischenserver (Proxy), der mit 502 oder 500
// und einer HTML-Seite antwortet. Der Statuscode steht nur als Zusatz dahinter, nie als Anfang: „500 Internal Server Error“
// sagt dem Vermieter nichts.
export function statusSentence(status: number): string {
  if (status === 404) return 'Mietfuchs kennt diese Adresse nicht. Laden Sie die Seite neu; hilft das nicht, starten Sie Mietfuchs neu.'
  if (status === 413) return 'Die Datei ist zu groß, um sie zu senden. Bitte wählen Sie eine kleinere Datei.'
  if (status === 401 || status === 403) return 'Mietfuchs hat die Anfrage nicht angenommen. Bitte melden Sie sich neu an und versuchen Sie es noch einmal.'
  if (status >= 500 || status === 408 || status === 429) {
    return 'Mietfuchs hat gerade nicht richtig geantwortet. Warten Sie einen Moment und versuchen Sie es noch einmal; hilft das nicht, starten Sie Mietfuchs neu.'
  }
  return 'Mietfuchs hat die Anfrage nicht angenommen. Laden Sie die Seite neu und versuchen Sie es noch einmal.'
}

// Ein Text, der für Entwickler geschrieben ist (SQLite- und Netzkennungen, SQL, Fehler des Parsers, Aufrufstapel).
const TECHNICAL = /\bSQLITE_[A-Z_]+|database (table )?is locked|\bE(CONNREFUSED|CONNRESET|NOENT|ACCES|PERM|BUSY|TIMEDOUT|NOTFOUND|MFILE|XIST)\b|^Failed query|Unexpected (token|end of)|is not valid JSON|\bundefined\b|Cannot read propert|\bat \S+:\d+:\d+/i

// Merkmale eines deutschen Satzes: Umlaut oder ein häufiges Wort. Texte der Entwickler (SQLITE_BUSY …) tragen keines.
const GERMAN = /[äöüÄÖÜß]|\b(der|die|das|den|dem|nicht|bitte|ist|und|sie|für|mit|kein|keine|gibt|wurde|wird|bei|oder)\b/i

// Die Meldung, wie die Oberfläche sie zeigt: der deutsche Satz des Servers unverändert; ohne Satz (kein JSON, kein `error`)
// der Satz zum Status mit dem Code in Klammern; ein technischer Text nie allein, sondern als Zusatz hinter einem Satz.
// Wo der Server den technischen Text schon eingeordnet hat („Technischer Befund: …“), bleibt sein Satz.
export function readableMessage(message: string | undefined, status: number): string {
  if (!message) return `${statusSentence(status)} (Fehler ${status})`
  // Ein deutscher Satz des Servers bleibt, auch wenn er einen Namen trägt, der technisch aussieht (K5)
  // „Failed query …“ ist immer technisch, auch wenn die Abfrage einen Namen mit Umlaut enthält
  if (/Technischer Befund:/.test(message) || (!/^Failed query/i.test(message) && GERMAN.test(message)) || !TECHNICAL.test(message)) return message
  return `${statusSentence(status)} (${message})`
}

export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const headers =
    init?.body && !(init.body instanceof FormData)
      ? { 'Content-Type': 'application/json', ...init?.headers }
      : init?.headers
  // Über appFetch: Verlangt der Server eine Anmeldung, meldet es das Ereignis für den Anmeldedialog (#528)
  const res = await appFetch(path, { ...init, headers })
  if (!res.ok) {
    const raw: unknown = await res.json().catch(() => ({}))
    const data: Record<string, unknown> = raw !== null && typeof raw === 'object' ? { ...raw } : {}
    const message = readableMessage(typeof data.error === 'string' ? data.error : undefined, res.status)
    throw new ApiError(message, res.status, data)
  }
  return res.json() as Promise<T>
}

// Der Satz zu einem gescheiterten Abruf, für die Oberfläche (#146). api() wirft die Meldung des
// Servers als Error; Netz weg ist schon in appFetch der deutsche Satz (#774), ein roher Netzfehler des Browsers wird es hier.
// Ein nachgeladener Programmteil, den es nach einem Update nicht mehr gibt, ist kein Netzfehler, auch wenn Chrome ihn so nennt (#1134).
export const errorText = (e: unknown): string => (isChunkError(e) ? (isOffline() ? OFFLINE_TEXT : CHUNK_TEXT) : isRawNetworkError(e) ? OFFLINE_TEXT : e instanceof Error ? e.message : String(e))

// Der Satz zu einem gescheiterten Laden einer Seite: Verlangt der Server eine Anmeldung (#528), ist der Server erreichbar,
// und es gilt sein Satz; der Anmeldedialog steht dann schon da, und nach der Anmeldung lädt die Seite neu.
// Netz weg ist der gemeinsame Satz (#774), sonst der Satz des Servers (früher ein Entwicklertext wie „läuft npm run dev?“).
export const loadErrorText = (e: unknown): string =>
  e instanceof ApiError && e.status === 401 ? e.message : e instanceof OfflineError ? OFFLINE_TEXT : errorText(e)

// Seit der Belegbuchung (#170) in shared/costItem.ts, weil der Server denselben Betrag ausschreibt.
export { euro as fmtEuro } from '../../shared/costItem.ts'

// Eine Wohnfläche mit ihrer Einheit. Zwei Nachkommastellen, wie Wohnflächen üblicherweise
// angegeben werden; eine Vorschrift über die Genauigkeit gibt es nicht.
export const fmtArea = (m2: number) =>
  `${m2.toLocaleString('de-DE', { maximumFractionDigits: 2 })} m²`

// Akzeptiert deutsche ("1.234,56") und technische ("1234.56") Schreibweise
// Geld liest derselbe Leser wie Mengen (numbers.ts): „1.240“ sind 1.240 € und nicht 1,24 €, und
// ein Tippfehler wie „78.43,5“ wird abgelehnt statt still falsch gelesen. Vorher galt für Geld eine
// eigene, lockerere Regel, und bei Einzelbeträgen landete ein falsch gelesener Betrag unbemerkt
// beim Vermieter (zweite Integrationsdurchsicht zu #105).
export function parseEuro(s: string): number | null {
  const n = parseNumberDe(s.replace(/€/g, ''))
  return n === null ? null : Math.round(n * 100)
}

export const fmtDate = (iso: string) => {
  const [y, m, d] = iso.split('-')
  return `${d}.${m}.${y}`
}
// Ein gespeicherter Tag für die Anzeige: Einer, den es nicht gibt, steht wörtlich da („2026-13-01“), nicht als „01.13.2026“ (#1395)
export const dayText = (stored: string): string => (readDay(stored) === null ? `„${stored}“` : fmtDate(stored))
// Derselbe Tag für ein Datumsfeld: leer, wenn es ihn nicht gibt, damit das Speichern nach ihm fragt
export const dayInput = (stored: string): string => (isCalendarDay(stored) ? stored : '')
