// Texte zur Datensicherung: die Zeile „zuletzt heruntergeladen“ in den Einstellungen und die Erinnerung im Cockpit.
// Ob erinnert wird, entscheidet der Server (`GET /api/backup/status`, server/src/backupMark.ts); hier steht nur der
// Wortlaut, ohne Seite prüfbar. **„Heruntergeladen“, nie „gesichert“**: Der Server weiß nur, dass er das Archiv ganz
// gesendet hat, nicht, ob und wo der Browser es gespeichert hat.
import { fmtDate } from './api'
import type { BackupStatus, MissingFile } from './types'
import { isRetained } from '../../shared/documents.ts'
import { andList } from '../../shared/wording.ts'

// Die Antwort des Servers, nur wenn sie die erwartete Gestalt hat (eine ältere Fassung kennt die Route nicht).
export function asBackupStatus(value: unknown): BackupStatus | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null
  const v = value as Partial<BackupStatus>
  const lastOk = v.lastDownloadAt === null || (typeof v.lastDownloadAt === 'string' && !Number.isNaN(Date.parse(v.lastDownloadAt)))
  const reminderOk = v.reminder === null || v.reminder === 'never' || v.reminder === 'old' || v.reminder === 'closed'
  if (!lastOk || !reminderOk) return null
  const missing = v.missing && typeof v.missing.count === 'number' && Array.isArray(v.missing.files) ? v.missing : null
  const failure = v.failure && typeof v.failure.file === 'string' ? v.failure : null
  const days = v.days && typeof v.days.count === 'number' && Array.isArray(v.days.items) ? v.days : null
  return { lastDownloadAt: v.lastDownloadAt ?? null, reminder: v.reminder ?? null, ...(missing ? { missing } : {}), ...(failure ? { failure } : {}), ...(days ? { days } : {}) }
}

const dateOf = (iso: string): string => new Date(iso).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' })

// **Das Alter zählt Kalendertage des Ortes, an dem auch das Datum gebildet wird**, nicht volle 24 Stunden: Ein Backup
// von gestern 23 Uhr ist heute um 9 Uhr „gestern“, passend zum gezeigten Datum. Gerechnet über die Mitternacht beider
// Tage in UTC-Zählung ihrer Ortsdaten, damit die Zeitumstellung (ein Tag mit 23 oder 25 Stunden) nichts verschiebt.
export function calendarDaysSince(iso: string, now: Date): number {
  const then = new Date(iso)
  const day = (d: Date): number => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())
  return Math.max(0, Math.round((day(now) - day(then)) / 86_400_000))
}

export function ageText(days: number): string {
  if (days <= 0) return 'heute'
  if (days === 1) return 'gestern'
  return `vor ${days} Tagen`
}

// Die Zeile in der Karte „Daten & Sicherung“
export function lastBackupLine(status: BackupStatus, now: Date = new Date()): string {
  if (status.lastDownloadAt === null) return 'Von diesem Rechner wurde bisher kein Backup heruntergeladen.'
  return `Backup zuletzt heruntergeladen am ${dateOf(status.lastDownloadAt)} (${ageText(calendarDaysSince(status.lastDownloadAt, now))}).`
}

// Dateien, die der Bestand nennt, die im Datenordner aber fehlen (#1294). Ihre Namen stehen in der Liste darunter.
type Missing = NonNullable<BackupStatus['missing']>
export const missingFilesText = ({ count, folders }: Missing): string => {
  const one = count === 1
  const mostly = folders?.length
    ? ` ${folders.length === 1 ? 'Im Ordner' : 'In den Ordnern'} ${andList(folders.map((f) => `„${f}“`))} fehlt alles oder ein großer Teil: Vermutlich ist ein Laufwerk oder Datenträger nicht angeschlossen, oder Mietfuchs fehlen die Rechte. Dann ist nichts verloren.` : ''
  return `Im Datenordner ${one ? 'ist diese Datei' : 'sind diese Dateien'} nicht da oder nicht zu lesen. ${one ? 'Liegt sie' : 'Liegen sie'} auf einem anderen Datenträger, schließen Sie ihn an und laden Sie das Backup danach herunter.${mostly}`
}
export const moreMissingText = ({ count, files }: Missing): string | null => (count > files.length ? `und ${count - files.length === 1 ? 'eine' : count - files.length} weitere` : null)

// Gespeicherte Tage, die es nicht gibt (#1363). Jeder steht mit seiner Seite in der Liste darunter.
type Days = NonNullable<BackupStatus['days']>
export const impossibleDaysTitle = ({ count }: Days): string => (count === 1 ? 'Ein gespeichertes Datum stimmt nicht' : `${count} gespeicherte Daten stimmen nicht`)
export const impossibleDaysAction = ({ count }: Days): string =>
  `Bitte berichtigen Sie ${count === 1 ? 'es auf der genannten Seite' : 'sie auf den genannten Seiten'}. Bis dahin können Berechnungen damit falsch sein.`
export const moreDaysText = ({ count, items }: Days): string | null => (count > items.length ? `und ${count - items.length === 1 ? 'ein weiteres' : `${count - items.length} weitere`}` : null)

// Die Rückfrage vor „Eintrag entfernen“: was danach fehlt, und dass die Datei selbst dadurch nicht wiederkommt
export function removeEntryQuestion(f: MissingFile, today: string): { title: string, message: string } {
  const receipt = f.store === 'uploads'
  const parts = f.doubtful ? ['Prüfen Sie zuerst, ob das Laufwerk oder der Datenträger mit Ihren Dateien angeschlossen ist. Ist er es nicht, ist die Datei nicht verloren.'] : []
  parts.push(`${receipt ? 'Der Beleg' : 'Das Dokument'} „${f.label}“ steht danach nicht mehr in Mietfuchs.`)
  if (f.uses.length > 0) parts.push(receipt ? `Ohne diesen Beleg: ${andList(f.uses)}. Die Beträge bleiben.` : `Es fehlt dann bei: ${andList(f.uses)}.`)
  if (f.retainUntil && isRetained({ retainUntil: f.retainUntil }, today)) parts.push(`Sie wollten es bis ${fmtDate(f.retainUntil)} aufbewahren.`)
  parts.push('Haben Sie die Datei noch, etwa auf einem anderen Datenträger oder in einem früheren Backup, holen Sie sie lieber zurück.')
  parts.push('Im Verlauf (Einstellungen, Reiter „Verlauf“) lässt sich das Entfernen zurücknehmen; die Datei selbst kommt dadurch nicht wieder.')
  return { title: f.doubtful ? 'Ist die Datei endgültig verloren?' : 'Eintrag entfernen?', message: parts.join(' ') }
}
export const backupFailureText = (file: string): string =>
  `Beim Lesen von „${file}“ ist das Herunterladen abgebrochen; was der Browser gespeichert hat, ist kein Backup. Vielleicht benutzt ein anderes Programm die Datei gerade, oder sie liegt nur in einem Online-Speicher. Öffnen Sie sie einmal und laden Sie das Backup dann noch einmal herunter.`

export type BackupReminderText = { title: string, text: string }
const KEEP_ELSEWHERE = 'Laden Sie ein Backup herunter und bewahren Sie es nicht auf diesem Rechner auf, etwa auf einem USB-Stick oder einer externen Festplatte.'

export function backupReminderText(status: BackupStatus, now: Date = new Date()): BackupReminderText | null {
  switch (status.reminder) {
    case null:
      return null
    case 'never':
      return { title: 'Noch kein Backup heruntergeladen', text: `Ihre Daten liegen nur auf diesem Rechner; geht er kaputt oder verloren, sind sie weg. ${KEEP_ELSEWHERE}` }
    case 'closed':
      return { title: 'Seit dem letzten Backup wurde eine Abrechnung abgeschlossen', text: `Der abgeschlossene Stand steht noch in keinem Backup. ${KEEP_ELSEWHERE}` }
    case 'old':
      return {
        title: status.lastDownloadAt === null ? 'Das letzte Backup ist lange her' : `Das letzte Backup wurde ${ageText(calendarDaysSince(status.lastDownloadAt, now))} heruntergeladen`,
        text: `Was Sie seither erfasst haben, steht in keinem Backup. ${KEEP_ELSEWHERE}`,
      }
  }
}

// Nach dem Klick auf den Download: Wann das Archiv ganz gesendet ist, erfährt die Seite nicht, und ein großes braucht
// Minuten. Deshalb fragt sie in wachsendem Abstand nach, bis der Server einen anderen Zeitpunkt nennt als vorher,
// zusammen rund zwei Minuten; danach bleibt das Nachfragen beim Fokus des Fensters. Ein Lesefehler zählt wie „noch
// nicht“. `failedAt`: der schon bekannte Abbruch, ein neuer zählt ebenso als Antwort. `stopped`: die Seite ist weg oder ein neuer Klick hat übernommen.
export const BACKUP_RECHECK_MS: readonly number[] = [2_000, 4_000, 8_000, 16_000, 30_000, 60_000]
export async function recheckUntilChanged(
  ask: () => Promise<BackupStatus | null>,
  before: string | null,
  { wait = (ms: number) => new Promise<void>((resolve) => { setTimeout(resolve, ms) }), stopped = () => false, failedAt = null }: { wait?: (ms: number) => Promise<void>, stopped?: () => boolean, failedAt?: string | null } = {},
): Promise<BackupStatus | null> {
  for (const ms of BACKUP_RECHECK_MS) {
    if (stopped()) return null
    await wait(ms)
    if (stopped()) return null
    let status: BackupStatus | null = null
    try {
      status = await ask()
    } catch {
      // noch nicht
    }
    if (status && (status.lastDownloadAt !== before || (status.failure && status.failure.at !== failedAt))) return status
  }
  return null
}

// Der Backup-Link lädt in einen unsichtbaren Rahmen (Einstellungen.tsx): Ein Download lädt dort kein Dokument, eine
// Ablehnung des Servers schon. Daraus der Satz für die Karte: der aus `#meldung` der Fehlerseite (`backupFailure` in
// server/src/index.ts), sonst `error` einer JSON-Antwort (etwa die abgelaufene Anmeldung), sonst der Text selbst. Leer
// heißt: nichts zu melden (der leere Rahmen beim Einhängen).
export function frameMessage(doc: Document | null): string {
  if (!doc?.body) return ''
  const marked = doc.getElementById('meldung')?.textContent?.trim()
  if (marked) return marked
  const text = doc.body.textContent?.trim() ?? ''
  if (!text) return ''
  try {
    const parsed: unknown = JSON.parse(text)
    if (typeof parsed === 'object' && parsed !== null && 'error' in parsed && typeof parsed.error === 'string') return parsed.error
  } catch {
    // kein JSON, dann der Text
  }
  return text.slice(0, 500)
}
