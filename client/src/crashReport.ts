// Was nach einem Fehler beim Zeichnen dasteht (#1134, components/ErrorBoundary.tsx): welcher Fall es ist und der Bericht zum
// Kopieren. Der Bericht verlässt den Browser nur, wenn der Nutzer ihn weitergibt. Übliche Schreibweisen der Adresse des
// Rechners, Anfrageteile und Dateinamen unter /uploads/ werden gekürzt, eine Gewähr ist das nicht: Die Meldung kann auch ein Stück der Daten enthalten,
// die sich nicht lesen ließen (beim Lesen von JSON etwa einen Namen). Darauf weist die Fehleransicht hin.
import { isOffline, OfflineError } from './access'
import { version } from '../package.json'

// Ein nachgeladener Programmteil (pdf.js, pdf-lib) fehlt: Nach einem Update heißt er anders, und ein Tab von vorher fragt nach
// dem alten Namen. Chromium, Firefox, Safari und Vite nennen das je anders.
export const isChunkError = (e: unknown): boolean =>
  e instanceof Error && /dynamically imported module|importing a module script failed|not a valid javascript mime type|unable to preload css/i.test(e.message)

export const CHUNK_TEXT = 'Ein Teil von Mietfuchs ließ sich nicht laden. Meist wurde Mietfuchs aktualisiert, während diese Seite offen war. Laden Sie die Seite neu.'

export type CrashKind = 'chunk' | 'offline' | 'foreignDom' | 'render'
export function crashKind(e: unknown): CrashKind {
  if (e instanceof OfflineError) return 'offline'
  if (isChunkError(e)) return isOffline() ? 'offline' : 'chunk'
  // React findet einen Knoten nicht mehr, den es selbst eingesetzt hat: Eine Übersetzung oder Erweiterung hat ihn ersetzt
  if (e instanceof Error && e.name === 'NotFoundError' && /removeChild|insertBefore|not a child|can not be found/i.test(e.message)) return 'foreignDom'
  return 'render'
}

const MESSAGE_MAX = 500
// Vor dem Kürzen abschneiden: Die Muster brauchen für sehr lange Meldungen sonst Sekunden, bei jedem Zeichnen
const RAW_MAX = 2_000
const FRAMES_MAX = 6
const FRAME_MAX = 90
const cut = (s: string, max: number): string => (s.length > max ? `${s.slice(0, max)} …` : s)
// Adresse mit oder ohne Rechner; ein Pfad ohne Rechner nur am Wortanfang („und/oder?“ ist keiner)
const ADDRESS = /(?:https?:\/\/([^/\s?#)"']+)|(?<![\w/]))(\/[^\s?#)"']*)?([?#][^\s)"']*)?/g
const BARE_HOST = /(?:\[[0-9a-f:]+\]|\b\d{1,3}(?:\.\d{1,3}){3}|\blocalhost|\b(?:[\w-]+\.)+(?!(?:m?js|tsx?|css|html):)[a-z]{2,}):\d{2,5}\b|\b\d{1,3}(?:\.\d{1,3}){3}\b/gi
export const shorten = (s: string): string => s
  .replace(/\/uploads\/(?:[^\n"')]*?\.[a-z0-9]{2,5}\b|[^\s"')]+)/gi, '/uploads/…')
  .replace(ADDRESS, (all: string, host: string | undefined, path: string | undefined, query: string | undefined) => {
    // Die Erklärung von React zu einer gekürzten Fehlernummer, samt ihren Angaben
    if (host === 'react.dev') return all
    if (host === undefined && path === undefined) return all
    // Zeile und Spalte hinter dem Anfrageteil bleiben
    return `${path ?? ''}${/:\d+:\d+$/.exec(query ?? '')?.[0] ?? ''}`
  })
  .replace(BARE_HOST, '[Adresse]')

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
    cut(shorten(describe(e).slice(0, RAW_MAX)), MESSAGE_MAX),
    ...frames.map((l) => cut(shorten(l.slice(0, RAW_MAX)), FRAME_MAX)),
  ].join('\n')
}
