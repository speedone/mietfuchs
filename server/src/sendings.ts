// Was ein anderes Programm über die Schnittstelle schickt (#1247): Zählerstände und Belege. Aufgerufen in index.ts innerhalb
// des einen `writeData` der Route; die Schlange dort reiht auch zwei gleichzeitige Sendungen hintereinander.
//
// - **Keine zweite Regel**: Fragen zu einem Stand stellt `readingQuestions` wie im Fenster der Ablesung, Abschlüsse prüft
//   `closedForReadings` wie das Einlesen aus einer Tabelle, den Rest `readingRefusal` wie jede Route. Was dort eine Rückfrage
//   ist, ist hier eine Ablehnung, denn es ist niemand da, der sie beantwortet.
// - **Eine Ablehnung wird nicht gemerkt**: Dieselbe Sendung geht durch, sobald ihr Grund behoben ist.
// - **Sätze nennen keine vorhandenen Stände und keine Namen**: Der Zugang darf schreiben, ohne lesen zu dürfen. Ganz verbergen
//   lässt sich beides nicht: Wer viele Stände schickt, grenzt den vorhandenen ein (jeder angenommene steht im Verlauf), und
//   `duplicateFile` gilt für ganz Mietfuchs, auch über die Objekte des Zugangs hinaus. Dafür muss er die Datei schon haben.
import type * as z from 'zod'
import { isArchived } from '../../shared/archive.ts'
import { unitKey } from '../../shared/meterUnits.ts'
import { readingQuestions, type ReadingQuestionKind } from '../../shared/readingQuestion.ts'
import { BOTH_NEEDED, tariffProblem, tariffSum } from '../../shared/tariffs.ts'
import { ApiProblem, type Caller } from './api/action.ts'
import { type addReading, type addReceipt, type Refusal } from './api/writes.ts'
import type { Database } from './db/client.ts'
import { readStock, type Stock } from './db/read.ts'
import { readingRefusal } from './db/repository.ts'
import { fileKnown, findSending, receiptsSince, insertSentReading, insertSentReceipt, sendingKept, type Sending } from './db/sendings.ts'
import path from 'node:path'
import type { UploadRow } from './db/uploads.ts'
import { propertyOfRecord } from './requestProperty.ts'
import { closedForReadings } from './tableImport/closedReadings.ts'
import { sha256Of } from './uploads.ts'

const refuse = (reason: Refusal, message: string): never => { throw new ApiProblem(409, message, reason) }
const NO_METER = 'Diesen Zähler gibt es nicht, oder der Zugang umfasst sein Objekt nicht.'
const NO_PROPERTY = 'Dieses Objekt gibt es nicht, oder der Zugang umfasst es nicht.'
const ARCHIVED = 'Das Objekt ist in Mietfuchs archiviert und nimmt nichts mehr an.'

const allows = (caller: Caller, propertyId: string): boolean => caller.properties === 'all' || caller.properties.includes(propertyId)
const fingerprintOf = (...parts: unknown[]): string => sha256Of(Buffer.from(JSON.stringify(parts)))

// Die Antwort von damals, wenn es diese Sendung schon gab; `null`: neu
async function repeated(db: Database, caller: Caller, sendingId: string, fingerprint: string): Promise<Record<string, unknown> | null> {
  const known = await findSending(db, caller.keyId, sendingId)
  if (!known) return null
  if (known.fingerprint !== fingerprint) refuse('sendingIdReused', 'Diese Kennung (sendingId) hat schon eine andere Sendung benutzt. Eingetragen wurde nichts.')
  // Rückgängig gemacht, gelöscht oder in den Papierkorb gelegt: Das war eine Entscheidung des Vermieters
  if (!(await sendingKept(db, known))) refuse('removed', 'Diese Sendung wurde schon angenommen und danach in Mietfuchs entfernt oder rückgängig gemacht. Sie wird nicht erneut angelegt.')
  return known.answer
}

const QUESTIONS: Record<ReadingQuestionKind, string> = {
  future: 'Der Tag der Ablesung liegt in der Zukunft.',
  belowPrevious: 'Der Stand liegt unter einem früheren Stand dieses Zählers, der Verbrauch dazwischen wäre negativ. Ist ein früherer Stand falsch, berichtigen Sie ihn in Mietfuchs auf der Seite „Zähler“; dort erfassen Sie auch einen Tausch.',
  aboveNext: 'Der Stand liegt über einem späteren Stand dieses Zählers, der Verbrauch dazwischen wäre negativ.',
}

const BOTH_IN_API = 'Diese Schnittstelle erwartet highValue und lowValue und in value ihre Summe.'

type Given<S extends { input: z.ZodType }> = z.output<S['input']>
type Context = { today: string, now: Date, newId: () => string }

export async function submitReading(db: Database, input: Given<typeof addReading>, caller: Caller, { today, now, newId }: Context): Promise<Record<string, unknown>> {
  const { meterId, date, value, highValue, lowValue, sendingId, unit } = input
  // Ohne zwei Tarife derselbe Fingerabdruck wie vor #1023, sonst wäre eine Wiederholung nach dem Update eine andere Sendung
  const tariffs = highValue === undefined && lowValue === undefined ? [] : [highValue ?? null, lowValue ?? null]
  const fingerprint = fingerprintOf('reading', meterId, date, value, unit ?? null, ...tariffs)
  const before = await repeated(db, caller, sendingId, fingerprint)
  if (before) return before

  const stock = await readStock(db)
  const meter = stock.meters.find((m) => m.id === meterId)
  const propertyId = meter ? await propertyOfRecord(db, 'meters', meterId) : null
  if (!meter || propertyId === null || !allows(caller, propertyId)) throw new ApiProblem(404, NO_METER)
  // Heizkostenverteiler heißen in list_meters immer „Einheiten“, gleich was am Zähler steht (api/meters.ts)
  const given = unit === undefined ? null : unitKey(meter.type, unit)
  if (given !== null && given !== unitKey(meter.type, meter.unit) && !(meter.type === 'hkv' && given === unitKey('hkv', 'Einheiten'))) {
    refuse('unitMismatch', 'Die Einheit passt nicht zu der des Zählers in Mietfuchs. Rechnen Sie den Stand vorher um; hat Ihr Programm keine Einheit, lassen Sie unit weg.')
  }
  requireActive(stock, propertyId)
  const { closedAt, heatingClosedAt } = closedForReadings(stock, propertyId)
  if ((closedAt(date) ?? heatingClosedAt(meterId, date)) !== null) {
    refuse('periodClosed', 'Der Tag liegt in einem abgeschlossenen Zeitraum. Daran ändert die Schnittstelle nichts; in Mietfuchs lässt sich die Abrechnung wieder öffnen.')
  }
  const own = stock.readings.filter((r) => r.meterId === meterId)
  if (own.some((r) => r.date === date)) refuse('dayTaken', 'Für diesen Tag gibt es an diesem Zähler schon eine Ablesung. Sie bleibt unverändert.')
  const stand = { value, ...(lowValue !== undefined ? { lowValue } : {}) }
  if ((highValue === undefined) !== (lowValue === undefined)) refuse('tariffMismatch', `Es fehlt ein Stand. ${BOTH_IN_API}`)
  if (highValue !== undefined && lowValue !== undefined && tariffSum(highValue, lowValue) !== tariffSum(value, 0)) refuse('tariffMismatch', `value ist nicht die Summe aus highValue und lowValue. ${BOTH_IN_API}`)
  const mismatch = tariffProblem(meter, { date, ...stand }, own)
  if (mismatch !== null) refuse('tariffMismatch', mismatch === BOTH_NEEDED ? `${BOTH_NEEDED} ${BOTH_IN_API}` : mismatch)
  const [question] = readingQuestions({ meterId, date, ...stand, replacement: false }, own, { today, meterType: meter.type })
  if (question) refuse(question.kind, `${QUESTIONS[question.kind]}${lowValue !== undefined && question.kind !== 'future' ? ' Prüfen Sie auch, ob HT und NT vertauscht sind.' : ''}`)
  const refusal = await readingRefusal(db, { meterId, date, ...stand })
  // Übrig ist hier nur die eingefrorene Heizperiode eines Versorgungszählers; Form und Jahr hat das Schema geprüft
  if (refusal !== null) refuse('periodClosed', refusal)

  const id = newId()
  const answer = { id, meterId, date, value, ...(highValue !== undefined && lowValue !== undefined ? { highValue, lowValue } : {}), sendingId }
  await insertSentReading(db, { meterId, date, ...stand }, { keyId: caller.keyId, sendingId, kind: 'reading', fingerprint, recordId: id, answer, at: now.toISOString() })
  return answer
}

// Weit über dem, was ein Vermieter scannt; bremst ein Programm, das in einer Schleife sendet, bevor die Platte voll ist
export const RECEIPTS_PER_DAY = 200
export const RECEIPT_BYTES_PER_DAY = 1024 ** 3

// `kept`: Die Datei gehört jetzt zum Bestand. Sonst ist sie die Wiederholung einer schon angenommenen, und die Route löscht sie.
export async function submitReceipt(db: Database, given: Given<typeof addReceipt>, caller: Caller, file: UploadRow, { now }: Pick<Context, 'now'>): Promise<{ kept: boolean, answer: Record<string, unknown> }> {
  const { sendingId } = given
  const fingerprint = fingerprintOf('receipt', file.sha256, given.propertyId ?? null)
  const before = await repeated(db, caller, sendingId, fingerprint)
  if (before) return { kept: false, answer: before }

  const stock = await readStock(db)
  const own = stock.properties.filter((p) => allows(caller, p.id))
  if (given.propertyId !== undefined && !own.some((p) => p.id === given.propertyId)) throw new ApiProblem(404, NO_PROPERTY)
  const propertyId = given.propertyId ?? (own.length === 1 ? own[0]?.id ?? null : null)
  if (propertyId !== null) requireActive(stock, propertyId)
  if (await fileKnown(db, file.sha256)) refuse('duplicateFile', 'Diese Datei liegt schon in Mietfuchs und wird nicht noch einmal abgelegt.')

  const day = await receiptsSince(db, caller.keyId, new Date(now.getTime() - 24 * 60 * 60_000).toISOString(), now.toISOString())
  if (day.count >= RECEIPTS_PER_DAY || day.bytes + file.size > RECEIPT_BYTES_PER_DAY) {
    throw new ApiProblem(429, `Über diesen Zugang kamen in den letzten 24 Stunden schon sehr viele Belege (erlaubt sind ${RECEIPTS_PER_DAY} oder zusammen 1 GB). Dieser wurde nicht angenommen.`, 'dailyLimit')
  }

  const answer = { propertyId, sha256: file.sha256, receivedAt: file.uploadedAt, sendingId }
  const sending: Sending = { keyId: caller.keyId, sendingId, kind: 'receipt', fingerprint, recordId: file.file, answer, at: now.toISOString() }
  await insertSentReceipt(db, { ...file, propertyId }, sending)
  return { kept: true, answer }
}

function requireActive(stock: Stock, propertyId: string): void {
  const property = stock.properties.find((p) => p.id === propertyId)
  if (property && isArchived(property)) refuse('archived', ARCHIVED)
}

// Der Name der Datei, wie ihn ein anderes Programm nennt: ohne Pfad, ohne Steuer- und Richtungszeichen, begrenzt. Die Endung
// bleibt, denn an ihr hängt die Art.
export function sentFileName(given: string): string {
  const base = (given.normalize('NFC').split(/[\\/]/).at(-1) ?? '').replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, '').replace(/\s+/g, ' ').trim()
  const dot = base.lastIndexOf('.')
  const extension = dot > 0 ? [...base.slice(dot)].slice(0, 10).join('') : ''
  const stem = [...(dot > 0 ? base.slice(0, dot) : base)].slice(0, 100).join('')
  return `${stem || 'Beleg'}${extension}`
}

// Welche Art eine Datei ihrem Anfang nach ist, als Endungen, die dazu passen. E-Rechnungen (XML) prüft `checkXmlReceipt`.
const starts = (head: Buffer, text: string, at = 0): boolean => head.subarray(at, at + text.length).equals(Buffer.from(text, 'latin1'))
const HEIF_BRANDS = ['heic', 'heix', 'heim', 'heis', 'hevc', 'hevx', 'mif1', 'msf1', 'heif']
function extensionsOf(head: Buffer): string[] {
  // Manche Scanner schreiben etwas davor; die Betrachter suchen die Kennung in den ersten 1.024 Byte
  if (head.includes('%PDF-')) return ['.pdf']
  if (starts(head, '\xff\xd8\xff')) return ['.jpg', '.jpeg']
  if (starts(head, '\x89PNG\r\n\x1a\n')) return ['.png']
  if (starts(head, 'GIF8')) return ['.gif']
  if (starts(head, 'RIFF') && starts(head, 'WEBP', 8)) return ['.webp']
  if (starts(head, 'II*\0') || starts(head, 'MM\0*')) return ['.tif', '.tiff']
  if (starts(head, 'ftyp', 4) && HEIF_BRANDS.some((b) => starts(head, b, 8))) return ['.heic', '.heif']
  return []
}
export const HEAD_BYTES = 1024
// Vor dem Hochladen im Browser steht die Dateiauswahl, vor einem Programm nichts: Hier zählt der Inhalt (#1247)
export function sentFileProblem(name: string, head: Buffer): string | null {
  if (head.length === 0) return 'Die Datei ist leer (0 Byte).'
  const extension = path.extname(name).toLowerCase()
  if (extension === '.xml') return null
  const fitting = extensionsOf(head)
  if (fitting.length === 0) return 'Belege nimmt Mietfuchs als PDF oder Bild an (JPG, PNG, WebP, GIF, TIFF, HEIC), dazu E-Rechnungen als XML. Der Inhalt dieser Datei ist nichts davon.'
  return fitting.includes(extension) ? null : `Name und Inhalt der Datei passen nicht zusammen: Dem Inhalt nach endet der Name auf ${fitting.join(' oder ')}.`
}
