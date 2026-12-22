// Ein nachgeladener Programmteil (pdf.js, pdf-lib), mit der richtigen Ursache, wenn er fehlt (#1134). Der Browser nennt einen Teil,
// den es nach einem Update nicht mehr gibt, und eine Verbindung, die weg ist, mit demselben Fehler. Neu laden hilft nur beim
// ersten; ohne Verbindung kostete es die offenen Eingaben. Deshalb eine kurze Frage an den Server.
import { appFetch, OfflineError } from './access'
import { isChunkError } from './crashReport'

export const PROBE_MS = 3_000

async function reachable(): Promise<boolean> {
  const stop = new AbortController()
  const timer = setTimeout(() => stop.abort(), PROBE_MS)
  try {
    const res = await appFetch('/healthz', { signal: stop.signal })
    // Auch ein 503 kann von Mietfuchs selbst kommen (Datenbestand nicht lesbar), oder von einem Zwischenserver ohne Mietfuchs
    // dahinter. Deshalb zählt der Name in der Antwort. Gefragt wird immer: Nach einem Neustart ist „getrennt“ noch gemerkt.
    return (await res.json() as { app?: unknown } | null)?.app === 'mietfuchs'
  } catch {
    return false
  } finally {
    clearTimeout(timer)
  }
}

export async function partError(e: unknown): Promise<unknown> {
  return isChunkError(e) && !(await reachable()) ? new OfflineError(e) : e
}

export async function loadPart<T>(load: () => Promise<T>): Promise<T> {
  try {
    return await load()
  } catch (e) {
    throw await partError(e)
  }
}
