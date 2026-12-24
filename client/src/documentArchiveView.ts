// Belege aus Paperless-ngx (#1246): die Sätze der Karte in den Einstellungen und des Knopfs im Eingang.
import type { DocumentArchiveResult, DocumentArchiveView } from '../../shared/types.ts'
import { countOf } from '../../shared/wording.ts'

export type ConnectedArchive = Extract<DocumentArchiveView, { connected: true }>

export const ARCHIVE_HELP_URL = 'https://github.com/speedone/mietfuchs/blob/main/docs/paperless-ngx.md'

// Ab so vielen fragt Mietfuchs vorher: Beim ersten Mal liegen dort oft Jahre an Belegen.
export const ASK_FROM = 20

export const fetchQuestion = (count: number) => ({
  title: `${count} Belege holen?`,
  message: `In Paperless-ngx warten ${count} Dokumente. Jedes kommt als eigener Beleg in den Eingang, und dort ordnen Sie es einer Kostenposition zu. Sind es zu viele, geben Sie das Schlagwort in Paperless-ngx zuerst nur den Belegen, die Sie jetzt brauchen.`,
  confirmLabel: `${count} Belege holen`,
})

const clock = (iso: string): string => new Date(iso).toLocaleString('de-DE', { dateStyle: 'medium', timeStyle: 'short' })

// Was ein Lauf ergeben hat, in einem Satz
export function resultText(r: DocumentArchiveResult): string {
  const parts = [
    ...(r.taken > 0 ? [`${countOf(r.taken, 'Beleg liegt', 'Belege liegen')} neu im Eingang.`] : []),
    ...(r.matched > 0 ? [`${countOf(r.matched, 'Dokument gab', 'Dokumente gab')} es in Mietfuchs schon.`] : []),
    ...(r.deleted > 0 ? [`${countOf(r.deleted, 'Dokument haben', 'Dokumente haben')} Sie hier schon einmal gelöscht. Gelöschtes kommt nur mit „Gelöschte wieder holen“ in den Einstellungen zurück.`] : []),
    ...(r.refused.length > 0 ? [`${countOf(r.refused.length, 'Dokument wurde', 'Dokumente wurden')} nicht übernommen.`] : []),
  ]
  return parts.length > 0 ? parts.join(' ') : r.error || r.cancelled || r.stuck > 0 ? '' : 'Es gab nichts Neues.'
}

export const lastRunText = (r: DocumentArchiveResult): string =>
  [`Zuletzt ${r.auto ? 'automatisch ' : ''}abgefragt am ${clock(r.at)}.`, resultText(r)].filter(Boolean).join(' ')

export function runningText(running: NonNullable<ConnectedArchive['running']>): string {
  if (running.total === null) return 'Mietfuchs fragt Paperless-ngx …'
  return running.total === 0 ? 'Gleich fertig …' : `Mietfuchs holt Belege: ${running.done} von ${running.total} …`
}
