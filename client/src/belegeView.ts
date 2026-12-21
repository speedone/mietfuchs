// Entscheidungslogik des Eingangs und des Ordners der Belege (#490; seit #802 die Seite „Eingang“ und die Ansicht „Nach
// Kostenart“ der Unterlagen), getrennt von der Darstellung (pages/Belege.tsx, pages/BelegeEingang.tsx,
// pages/BelegeOrdner.tsx). Geprüft in belegeView.test.ts. Eine gemerkte Ansicht gibt es seither nicht mehr.
import type { QueueEntry } from './evaluationQueue'
import { isReceipt, type FolderFilter, type ReceiptCard } from './receipts'
import type { AiStatus, AssessmentSource, BillingPeriod, PeriodKey, PeriodRules, UploadInfo } from './types'
import { isCalendarRules, periodContaining, periodStartingIn, startYearOf } from '../../shared/period.ts'
import { inboxPeriodKey, knownPeriodKey, type PeriodUpload } from './inboxPeriod'

// ---------- Ablage ----------

// Als Beleg lässt sich ein PDF, ein Bild oder eine E-Rechnung als XML-Datei (#189) ablegen. Was sonst dabei ist, wird
// übergangen, und die Seite sagt es mit demselben Satz, gleich wo abgelegt wird (Eingang, Kosten, „Nur ablegen“). Ob eine
// XML-Datei eine E-Rechnung ist, prüft der Server am Inhalt; jedes andere XML lehnt er ab.
export const SKIPPED_FILES = 'Nur PDFs, Bilder und E-Rechnungen (XML) lassen sich als Beleg hochladen; die übrigen Dateien wurden übergangen.'
// Wie der Server nur mit Endung .xml; der Typ allein (`text/xml` an einer .txt) führte dort zur Ablehnung
export const isXmlFile = (f: Pick<File, 'type' | 'name'>): boolean => /\.xml$/i.test(f.name)
export const isAcceptedFile = (f: Pick<File, 'type' | 'name'>): boolean => /^(application\/pdf|image\/(?!svg))/.test(f.type) || isXmlFile(f)
// Die Dateiauswahl jeder Ablage für Belege (nicht der Heizung: Dort liest nur die KI).
export const RECEIPT_ACCEPT = 'application/pdf,image/*,.xml,application/xml,text/xml'

// Ohne KI (#189): Eine E-Rechnung im PDF wertet der Server ohne KI aus, sie geht also in die Auswertung; alles andere
// wird nur abgelegt. `hasEInvoice` aus pdfIntake.ts, hineingereicht, damit es sich ohne pdf.js prüfen lässt.
export async function splitForStore(files: readonly File[], hasEInvoice: (f: File) => Promise<boolean>): Promise<{ evaluate: File[], store: File[] }> {
  const evaluate: File[] = []
  const store: File[] = []
  for (const f of files) (await hasEInvoice(f) ? evaluate : store).push(f)
  return { evaluate, store }
}

// Kontoauszug (#188): Endungen, die nur ein Kontoauszug trägt (ZIP mit Auszügen, MT940). Solche Dateien übergeht die
// Ablage wie jede andere, aber der Satz dazu führt in den Reiter „Kontoauszug“ des Mietkontos (Durchsicht Teil 3, W5). camt kommt als
// .xml an den Server und wird dort am Inhalt erkannt.
export const BANK_FILE_NAME = /\.(zip|sta|940|mt940)$/i
// Der Satz zu übergangenen Dateien, leer, wenn keine übergangen wurde.
export function skippedText(files: Iterable<File>): string {
  const skipped = [...files].filter((f) => !isAcceptedFile(f))
  if (skipped.length === 0) return ''
  return skipped.some((f) => BANK_FILE_NAME.test(f.name)) ? BANK_FILE_TEXT : SKIPPED_FILES
}

export function splitFiles(files: Iterable<File>): { ok: File[]; skipped: number } {
  const all = [...files]
  const ok = all.filter(isAcceptedFile)
  return { ok, skipped: all.length - ok.length }
}

// Ob die Ablage auswertet oder nur speichert. Nur wenn die KI ausdrücklich „nicht erreichbar“ meldet (Grund wie bei einem
// gescheiterten Beleg, #487) und gerade nichts läuft, speichert die Ablage nur, und jeder Beleg steht danach unter „Ohne
// Position“ (Regel 5 in #490). Eine Zeitüberschreitung, ein abgelehnter Schlüssel oder keine Antwort sind kein „ohne KI“:
// Dann wertet sie aus wie vorher, und scheitert es, bleibt der Beleg gespeichert (KeptReceipt). Ein Dienst im Internet
// wird dafür nie gefragt (`external`), das Öffnen einer Seite soll nichts hinausschicken.
export type AiMode = 'ki' | 'ohne'
export function aiMode(status: Pick<AiStatus, 'ok' | 'reason'> | null, external: boolean, busy = false): AiMode {
  return !external && !busy && status?.ok === false && status.reason === 'unreachable' ? 'ohne' : 'ki'
}

// ---------- Eingang: „Ohne Position“ ----------

// Die Belege ohne Position, die der Eingang unter „Ohne Position“ zeigt: die des gewählten Objekts und Jahres und die
// ohne Zuordnung (`inboxOf`). Ausgelassen wird, was der Eingang schon anderswo zeigt: ein Beleg, der gerade
// ausgewertet wird oder wartet, und einer, dessen offene Auswertung unter „Zu prüfen“ steht. Ein gespeicherter, nicht
// ausgewerteter Beleg (#487) behält seine Karte; `kept` nennt den Eintrag der Warteschlange dazu, damit die Karte den
// Grund und „Erneut versuchen“ zeigt.
export function withoutPosition(here: readonly ReceiptCard[], queue: readonly QueueEntry[], shownAssessments: ReadonlySet<string>):
  { cards: ReceiptCard[]; kept: Map<string, QueueEntry> } {
  const busy = new Set(queue.filter((x) => x.status === 'wartend' || x.status === 'läuft').flatMap((x) => (x.file ? [x.file] : [])))
  const kept = new Map<string, QueueEntry>()
  for (const x of queue) if (x.status === 'gespeichert' && x.failure && !x.failure.meterPhoto) kept.set(x.failure.file, x)
  const cards = here.filter((c) => !busy.has(c.upload.file) && !(c.upload.assessment?.open && shownAssessments.has(c.upload.assessment.id)))
  return { cards, kept }
}

// Belege ohne Position, die einem anderen Objekt oder Jahr zugedacht sind: je Objekt und Jahr ihre Zahl, für die Zeile
// mit dem Sprung dorthin. `null` heißt: ohne Angabe, es bleibt beim gewählten. Bei abweichendem Rhythmus (`rulesOf`)
// gruppiert der Zeitraum (#1029, `inboxPeriodKey`, nach den Regeln des Ziels, bei einem anderen Objekt also dessen):
// `period` ist dann das Ziel des Sprungs, `year` sein Beginn.
export type ElsewhereGroup = { propertyId: string | null; year: number | null; period: PeriodKey | null; count: number }
// Was schon als Auswertung unter „Zu prüfen“ steht (`shown`), zählt nicht noch einmal.
export function elsewhereGroups(cards: readonly ReceiptCard[], filter: FolderFilter, shown: ReadonlySet<string> = new Set(),
  rulesOf?: (propertyId: string) => PeriodRules | null): ElsewhereGroup[] {
  const groups: ElsewhereGroup[] = []
  for (const c of cards) {
    if (c.items.length > 0 || !isReceipt(c)) continue
    if (c.upload.assessment?.open && shown.has(c.upload.assessment.id)) continue
    const { propertyId, year } = c.upload
    const otherProperty = filter.propertyId !== 'all' && propertyId !== null && propertyId !== filter.propertyId
    const pagePid = filter.period?.propertyId ?? (filter.propertyId === 'all' ? null : filter.propertyId)
    // Die Regeln des Ziels: bei einem anderen Objekt dessen eigene (Durchsicht M1), sonst die der Seite
    const pid = otherProperty ? propertyId : (propertyId ?? pagePid)
    const rules = pid !== null && rulesOf ? rulesOf(pid) : null
    let otherTime = filter.year !== 'all' && year !== null && year !== filter.year
    let period: PeriodKey | null = null
    if (rules !== null && !isCalendarRules(rules) && year !== null && filter.year !== 'all') {
      const key = inboxPeriodKey(rules, c.upload)
      if (otherProperty) period = key
      else {
        const page = filter.period && (propertyId === null || propertyId === filter.period.propertyId) ? filter.period.key : null
        if (page !== null) otherTime = key !== page
        period = otherTime ? key : null
      }
    }
    if (!otherProperty && !otherTime) continue
    // Mit Zeitraum gruppiert nur Objekt und Zeitraum (Durchsicht S3), `year` ist dann sein Beginn
    const key = { propertyId: otherProperty ? propertyId : null, year: period !== null ? startYearOf(period) : otherTime ? year : null, period }
    const g = groups.find((x) => x.propertyId === key.propertyId && x.year === key.year && x.period === key.period)
    if (g) g.count++
    else groups.push({ ...key, count: 1 })
  }
  return groups
}

// ---------- Ordner: Suche ----------

// Wo ein Treffer der Suche liegt: Die Suche durchsucht alle Objekte und Jahre und nennt beides am Treffer. Ein Beleg an
// Positionen nennt deren Objekte und Jahre, einer ohne Position, wem er zugedacht ist. Das Objekt nur ab zwei Objekten.
export function hitPlace(card: ReceiptCard, nameOf: (propertyId: string) => string, manyProperties: boolean): string {
  const linked = card.items.length > 0
  const ids = linked ? card.propertyIds : card.upload.propertyId ? [card.upload.propertyId] : []
  const years = linked ? card.years : card.upload.year !== null ? [card.upload.year] : []
  const where = manyProperties ? (ids.length > 0 ? ids.map(nameOf).join(', ') : 'ohne Objekt') : null
  const when = years.length > 0 ? years.join(', ') : 'ohne Jahr'
  return [where, when].filter(Boolean).join(' · ')
}

// ---------- Sprünge ----------

// Wohin ein Beleg ohne Position gehört, wenn nicht ins gewählte Objekt und Jahr: das andere Objekt und/oder Jahr, `null`
// je Teil, der passt. `null` insgesamt: Er steht im gewählten (auch ohne eigene Angabe). `here.propertyId` null heißt:
// nur ein Objekt, das Objekt zählt nicht.
// `here.period`: Zeitraum und Regeln der Seite bei abweichendem Rhythmus (#1029); dann zählt im selben Objekt der Zeitraum
// des Belegs (`inboxPeriodKey`), denn zwei Zeiträume können im selben Jahr beginnen.
export function placeOf(u: PeriodUpload & Pick<UploadInfo, 'propertyId'>,
  here: { propertyId: string | null; year: number; period?: { key: PeriodKey; rules: PeriodRules } | null }):
  { propertyId: string | null; year: number | null } | null {
  const propertyId = here.propertyId !== null && u.propertyId !== null && u.propertyId !== here.propertyId ? u.propertyId : null
  let year = u.year !== null && u.year !== here.year ? u.year : null
  if (propertyId === null && here.period && !isCalendarRules(here.period.rules)) {
    const key = inboxPeriodKey(here.period.rules, u)
    year = key !== null && key !== here.period.key ? startYearOf(key) : null
  }
  return propertyId === null && year === null ? null : { propertyId, year }
}

// Der Zeitraum, der im Kalenderjahr beginnt (wie die Mappe des Ordners und der gewählte Zeitraum einer Auswertung, eine
// Regel in `periodStartingIn`, #985), beim Kalenderobjekt das Jahr selbst
export function periodKeyOfYear(rules: PeriodRules, year: number): PeriodKey {
  return periodStartingIn(rules, year).key
}

// Der Zeitraum, in den „Von Hand erfassen“ springt (#985, Durchsicht S2): der mit dem Rechnungsdatum, wenn es im Jahr des
// Belegs liegt (ein von Hand geändertes Jahr gewinnt, wie in der Belegbuchung, `invoiceDayOfAssessment`); sonst der der
// Seite (`page`, nur im selben Objekt), wenn er das Jahr des Belegs berührt; sonst der, der im Jahr beginnt. Das Jahr am
// Beleg ist nach einer Auswertung das Kalenderjahr des Rechnungsdatums; der Zeitraum, der darin beginnt, war bei Juli bis
// Juni für eine Rechnung vom März der folgende. `null`: weder Jahr noch Seite.
// Bei abweichendem Rhythmus geht vor, was der Beleg selbst weiß (#1029, `knownPeriodKey`: Ziel seiner Auswertung, gewählter
// Zeitraum).
export function receiptPeriodKey(rules: PeriodRules, u: PeriodUpload, page: BillingPeriod | null): PeriodKey | null {
  const known = isCalendarRules(rules) ? null : knownPeriodKey(rules, u)
  if (known !== null) return known
  const day = u.invoiceDate != null && /^\d{4}-\d{2}-\d{2}$/.test(u.invoiceDate) && (u.year === null || Number(u.invoiceDate.slice(0, 4)) === u.year) ? u.invoiceDate : null
  if (day !== null) return periodContaining(rules, day).key
  if (page !== null && (u.year === null || (page.from <= `${u.year}-12-31` && page.to >= `${u.year}-01-01`))) return page.key
  return u.year === null ? null : periodStartingIn(rules, u.year).key
}

// ---------- Zuordnen statt Buchen ----------

// Die Rückfrage, wenn ein Beleg mit offener Auswertung an eine Position kommt: Sie nennt, woher die Vorschläge
// stammen, aus der KI oder aus einer E-Rechnung (#189).
export function discardQuestion(source: AssessmentSource): { title: string; message: string } {
  const from = source === 'e-rechnung' ? 'aus der E-Rechnung' : 'der KI'
  return { title: `Vorschläge ${from} verwerfen?`, message: `Die Vorschläge ${from} zu diesem Beleg werden verworfen; der Beleg kommt an die gewählte Position.` }
}

// „Vorschläge verwerfen“ an einer offenen Auswertung, deren Beleg schon an einer Position hängt (#1106): Gelöscht wird
// nichts, der Beleg bleibt an `holders` (den Positionen, an denen er hängt).
export function discardOnlyQuestion(source: AssessmentSource, holders: readonly string[]): { title: string; message: string } {
  const from = source === 'e-rechnung' ? 'aus der E-Rechnung' : 'der KI'
  const stays = holders.length === 0 ? 'Der Beleg bleibt gespeichert.' : `Der Beleg bleibt an ${holders.map((h) => `„${h}“`).join(', ')}.`
  return { title: `Vorschläge ${from} verwerfen?`, message: `Die Vorschläge ${from} zu diesem Beleg werden verworfen. ${stays} Gelöscht wird nichts, und an den Positionen ändert sich nichts.` }
}

// Kontoauszug (#188): Der Server weist einen Auszug an den Routen der Belege mit diesem Satz ab (422, `bankFile`); der
// Eingang setzt dann den Knopf zum Reiter „Kontoauszug“ daneben.
export const BANK_FILE_TEXT = 'Das ist ein Kontoauszug. Kontoauszüge lesen Sie im Mietkonto im Reiter „Kontoauszug“ ein.'
export const isBankFileError = (text: string | undefined): boolean => text === BANK_FILE_TEXT
