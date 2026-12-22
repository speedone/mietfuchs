// Ein nachgeladener Programmteil (pdf.js, pdf-lib), mit der richtigen Ursache, wenn er fehlt (#1134). Der Browser nennt einen Teil,
// den es nach einem Update nicht mehr gibt, und eine Verbindung, die weg ist, mit demselben Fehler. Neu laden hilft nur beim
// ersten; ohne Verbindung kostete es die offenen Eingaben. Deshalb eine kurze Frage an den Server.
import { appFetch, isOffline, OfflineError } from './access'
import { isChunkError } from './crashReport'

export const PROBE_MS = 3_000

async function reachable(): Promise<boolean> {
  if (isOffline()) return false
  const stop = new AbortController()
  const timer = setTimeout(() => stop.abort(), PROBE_MS)
  try {
    const res = await appFetch('/healthz', { signal: stop.signal })
    // 503 kommt von Mietfuchs selbst (Datenbestand nicht lesbar), 502 und 504 von einem Zwischenserver ohne Mietfuchs dahinter
    return res.status !== 502 && res.status !== 504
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
