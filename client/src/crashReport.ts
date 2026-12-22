// Was nach einem Fehler beim Zeichnen dasteht (#1134, components/ErrorBoundary.tsx): welcher Fall es ist und der Bericht zum
// Kopieren. Der Bericht verlässt den Browser nur, wenn der Nutzer ihn weitergibt. Er nennt deshalb keine Adresse des Rechners
// und keinen Anfrageteil (darin stehen Kennungen und Dateinamen); die Meldung selbst kann aber ein Stück der Daten enthalten,
// die sich nicht lesen ließen (beim Lesen von JSON etwa einen Namen). Darauf weist die Fehleransicht hin.
import { version } from '../package.json'

// Ein nachgeladener Programmteil (pdf.js, pdf-lib) fehlt: Nach einem Update heißt er anders, und ein Tab von vorher fragt nach
// dem alten Namen. Chromium, Firefox, Safari und Vite nennen das je anders.
export const isChunkError = (e: unknown): boolean =>
  e instanceof Error && /dynamically imported module|importing a module script failed|unable to preload css/i.test(e.message)

export const CHUNK_TEXT = 'Ein Teil von Mietfuchs ließ sich nicht laden. Meist wurde Mietfuchs aktualisiert, während diese Seite offen war. Laden Sie die Seite neu.'

export type CrashKind = 'chunk' | 'foreignDom' | 'render'
export function crashKind(e: unknown): CrashKind {
  if (isChunkError(e)) return 'chunk'
  // React findet einen Knoten nicht mehr, den es selbst eingesetzt hat: Eine Übersetzung oder Erweiterung hat ihn ersetzt
  if (e instanceof Error && e.name === 'NotFoundError' && /removeChild|insertBefore|not a child|can not be found/i.test(e.message)) return 'foreignDom'
  return 'render'
}

const MESSAGE_MAX = 500
const FRAMES_MAX = 6
const FRAME_MAX = 90
const cut = (s: string, max: number): string => (s.length > max ? `${s.slice(0, max)} …` : s)
const withoutHost = (s: string): string => s.replace(/https?:\/\/[^/\s)]+/g, '').replace(/\?[^\s:)]*/g, '')

function describe(e: unknown): string {
  if (e instanceof Error) return `${e.name}: ${e.message}`
  try { return String(e) } catch { return 'Unbekannter Fehler' }
}

export function crashReport(e: unknown, { place, userAgent = typeof navigator === 'undefined' ? '' : navigator.userAgent }: { place?: string; userAgent?: string } = {}): string {
  const frames = (e instanceof Error ? e.stack ?? '' : '').split('\n').map((l) => l.trim()).filter((l) => /:\d+:\d+\)?$/.test(l)).slice(0, FRAMES_MAX)
  return [
    `Mietfuchs ${version}`,
    ...(place ? [`Seite: ${place}`] : []),
    ...(userAgent ? [`Browser: ${userAgent}`] : []),
    cut(withoutHost(describe(e)), MESSAGE_MAX),
    ...frames.map((l) => cut(withoutHost(l), FRAME_MAX)),
  ].join('\n')
}
