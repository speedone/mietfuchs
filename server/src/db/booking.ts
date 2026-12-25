// Vorschau und Buchung einer Auswertung über die Datenbank (Belegbuchung, #170). Das Fachliche
// steht in bookingPlan.ts; hier wird gelesen, was der Planer braucht, und seine Schreibliste in
// **einer** Transaktion ausgeführt.
//
// Die Route ruft `bookAssessment` durch die Schreibschlange (`opened.write`). Lesen, Planen und
// Schreiben geschehen damit, ohne dass eine andere Anfrage dazwischenkommt; zwei gleichzeitige
// Buchungen derselben Zeile sehen nacheinander den Stand der anderen. Die zweite ist dann ohne
// Änderung oder ein Widerspruch.
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import type { AssessmentView, BookingPreview, CostItem, LineDecision, PeriodKey } from '../../../shared/types.ts'
import { describeAssessment, openTargets, type BookedLine, type OpenTarget, type OtherInvoice } from '../assessment.ts'
import { planBooking, previewWith, settle, tokenSource, type BookingOutcome, type Planned } from '../bookingPlan.ts'
import { narrowToProperty } from '../snapshot.ts'
import { paymentDay } from '../../../shared/assessment.ts'
import { periodOfKey, rulesOf } from '../../../shared/period.ts'
import type { Database } from './client.ts'
import { bookedLines, invoiceNumbers, listAssessments, readAssessment, writeLine, type AssessmentRecord, type InvoiceNumberRow } from './assessments.ts'
import { readStock, type Stock } from './read.ts'
import { insertCostItemIn, insertCostSource, patchCostItemIn } from './repository.ts'
import { hasOwnRhythm, inSettlementPeriod, type SettledItem } from '../../../shared/heatingPeriod.ts'
import { hasVatTenancyIn } from '../../../shared/vat.ts'
import { uploadRows, type UploadRow } from './uploads.ts'

// Eine Ablehnung mit einer Meldung für den Nutzer; die Fehlerbehandlung in index.ts gibt sie
// unverändert weiter.
export class BookingRefusal extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

const NOT_FOUND = 'Diese Auswertung gibt es nicht (mehr). Bitte laden Sie die Seite neu.'
const fileGone = (name: string): string =>
  `Den Beleg „${name}“ gibt es nicht mehr. Die Auswertung lässt sich deshalb nicht buchen; laden Sie den Beleg bitte erneut hoch.`

type Context = { stock: Stock; booked: BookedLine[]; uploads: Map<string, UploadRow>; invoices: InvoiceNumberRow[] }

async function contextOf(db: Database): Promise<Context> {
  return { stock: await readStock(db), booked: await bookedLines(db), uploads: await uploadRows(db), invoices: await invoiceNumbers(db) }
}

const exists = (uploadDir: string, file: string): boolean => {
  const full = path.join(uploadDir, path.basename(file))
  return fs.existsSync(full) && fs.statSync(full).isFile()
}
const nameOf = (ctx: Context, file: string): string => ctx.uploads.get(file)?.originalName || file

// Je Kontext einmal gebaut (#651): Die Liste fragt je Auswertung mehrmals nach Zwillingen und dem Ausschnitt ihres
// Objekts; bei 26.000 Belegen und 190.000 Ablesungen kostete jede Frage einen Durchgang durch alles (2,3 s je Liste).
// Der Kontext wird nach `contextOf` nicht verändert.
const filesBySha = new WeakMap<Context, Map<string, string[]>>()
const scopes = new WeakMap<Context, Map<string, ScopedStock>>()
type ScopedStock = ReturnType<typeof narrowToProperty<Stock['units'][number], Stock['tenancies'][number], Stock['costItems'][number], Stock['meters'][number], Stock['readings'][number], Stock['payments'][number], Stock['closedSettlements'][number]>>

// Andere Belege mit demselben Inhalt. Eine leere Prüfsumme (noch nicht nachgetragen) trifft nichts.
function twinFilesOf(ctx: Context, file: string): string[] {
  const sha = ctx.uploads.get(file)?.sha256
  if (!sha) return []
  let index = filesBySha.get(ctx)
  if (!index) {
    index = new Map()
    for (const u of ctx.uploads.values()) {
      const list = index.get(u.sha256)
      if (list) list.push(u.file)
      else index.set(u.sha256, [u.file])
    }
    filesBySha.set(ctx, index)
  }
  return (index.get(sha) ?? []).filter((f) => f !== file)
}

// Die Rechnungsnummern der Auswertungen, die vor dieser angelegt wurden (Durchsicht PR 2): Doppel ist nur die spätere,
// das Original bleibt ohne diesen Grund.
function earlierInvoices(ctx: Context, file: string): OtherInvoice[] {
  const own = ctx.invoices.find((o) => o.file === file)?.order ?? Number.POSITIVE_INFINITY
  return ctx.invoices.filter((o) => o.order < own).map(({ order: _order, ...o }) => ({ ...o, originalName: nameOf(ctx, o.file) }))
}

function scopeOf(ctx: Context, propertyId: string | null) {
  if (!propertyId) return null
  let byProperty = scopes.get(ctx)
  if (!byProperty) scopes.set(ctx, (byProperty = new Map()))
  let scoped = byProperty.get(propertyId)
  if (!scoped) byProperty.set(propertyId, (scoped = narrowToProperty(ctx.stock, propertyId)))
  return scoped
}

const twinNamesOf = (ctx: Context, file: string): Map<string, string> => new Map(twinFilesOf(ctx, file).map((f) => [f, nameOf(ctx, f)]))

// Die offenen Zeilen der Auswertungen eines Objekts mit eindeutigem Ziel (#170): Kommt eine
// Rechnung in zwei Belegen, ersetzen ihre Zeilen gemeinsam dieselbe Schätzung, und die Ampel rechnet
// sie zusammen (`peerTargets` in assessment.ts). **Einmal je Auswertung berechnet** und für alle
// Ansichten derselben Liste wiederverwendet (Durchsicht): Je Ansicht neu gerechnet wüchse die Liste
// quadratisch, und das in der Leseschlange.
type Peer = { id: string, file: string, targets: OpenTarget[] }

// Die Regeln der Zeiträume des Objekts einer Auswertung (#208); ohne Objekt das Kalenderjahr.
const rulesFor = (ctx: Context, propertyId: string | null) => rulesOf(ctx.stock.properties.find((p) => p.id === propertyId))
// Die Heizanlagen des Objekts und ihre abgeschlossenen getrennten Heizkostenabrechnungen
const plantsOf = (ctx: Context, propertyId: string | null) => ctx.stock.heatingPlants.filter((p) => p.propertyId === propertyId)
const closedHeatingFor = (ctx: Context, propertyId: string | null) =>
  ctx.stock.closedHeatingSettlements.filter((c) => plantsOf(ctx, propertyId).some((p) => p.id === c.plantId))

// Die Positionen für Ansicht und Planer: Heizpositionen des Objekts mit eigener Heizperiode im Zeitraum ihrer Abrechnung
// (#1315). Geschrieben wird nie daraus, sondern aus dem Bestand (`bookAssessment`).
function settledItems(ctx: Context, propertyId: string | null, items: readonly CostItem[]): readonly SettledItem<CostItem>[] {
  const plants = plantsOf(ctx, propertyId)
  if (!plants.some(hasOwnRhythm)) return items
  const rules = rulesFor(ctx, propertyId)
  return items.map((i) => (i.propertyId === propertyId ? inSettlementPeriod(i, rules, plants) : i))
}

// Mieter mit Umsatzsteuer im Objekt (#316): Nur dann zeigt der Eingang die enthaltene Steuer der Zeilen und bucht sie.
const vatTenancyFor = (ctx: Context, propertyId: string | null) =>
  (propertyId === null ? undefined : hasVatTenancyIn(ctx.stock.tenancies, ctx.stock.units, propertyId))
// `targetKey`: der Zielzeitraum der Ansicht (`describeAssessment`), samt Bindung an gebuchte Zeilen.
const inputVatApplies = (ctx: Context, a: AssessmentRecord['assessment'], targetKey: PeriodKey | undefined): boolean => {
  const within = vatTenancyFor(ctx, a.propertyId)
  if (within === undefined) return false
  const target = targetKey === undefined ? null : periodOfKey(rulesFor(ctx, a.propertyId), targetKey)
  return target !== null && within(target.from, target.to)
}

function peersFrom(records: readonly AssessmentRecord[], ctx: Context): Peer[] {
  return records.flatMap((r) => {
    const scoped = scopeOf(ctx, r.assessment.propertyId)
    if (!scoped) return []
    return [{ id: r.assessment.id, file: r.assessment.file, targets: openTargets(r, { items: settledItems(ctx, r.assessment.propertyId, scoped.costItems), booked: ctx.booked, twinNames: twinNamesOf(ctx, r.assessment.file), rules: rulesFor(ctx, r.assessment.propertyId), plants: plantsOf(ctx, r.assessment.propertyId) }) }]
  })
}

// Was davon für eine Auswertung zählt: nicht ihre eigenen Zeilen und nicht die eines Belegs mit
// gleichem Inhalt (Durchsicht). Derselbe Beleg zweimal hochgeladen ist keine zweite Rechnung, das
// zweite Verknüpfen lehnt der Planer ab; zusammengezählt zeigte die Ampel die doppelte Summe.
function peerTargetsFor(record: AssessmentRecord, peers: readonly Peer[], ctx: Context): OpenTarget[] {
  const twins = new Set(twinFilesOf(ctx, record.assessment.file))
  // Sind zwei **andere** Belege untereinander Zwillinge, zählt nur einer davon (Integrations-
  // durchsicht), und zwar der zuerst angelegte: `peers` folgt der Reihenfolge von listAssessments.
  const seen = new Set<string>()
  return peers.filter((p) => {
    if (p.id === record.assessment.id || twins.has(p.file)) return false
    const sha = ctx.uploads.get(p.file)?.sha256
    if (!sha) return true
    if (seen.has(sha)) return false
    seen.add(sha)
    return true
  }).flatMap((p) => p.targets)
}

// Die Auswertungen des Objekts, deren Beleg noch im Belegordner liegt, wie in `viewAssessments`.
async function peersOf(db: Database, record: AssessmentRecord, uploadDir: string, ctx: Context): Promise<Peer[]> {
  const propertyId = record.assessment.propertyId
  if (!propertyId) return []
  const records = (await listAssessments(db, propertyId)).filter((r) => r.assessment.id !== record.assessment.id && exists(uploadDir, r.assessment.file))
  return peersFrom(records, ctx)
}

function viewOf(record: AssessmentRecord, ctx: Context, peers: readonly Peer[]): AssessmentView {
  const a = record.assessment
  const scoped = scopeOf(ctx, a.propertyId)
  const twins = twinFilesOf(ctx, a.file)
  const twin = ctx.booked.find((l) => twins.includes(l.file))
  const view = describeAssessment(record, {
    items: settledItems(ctx, a.propertyId, scoped?.costItems ?? []),
    units: scoped?.units ?? [],
    meters: scoped?.meters ?? [],
    propertyKind: ctx.stock.properties.find((p) => p.id === a.propertyId)?.kind ?? null,
    originalName: nameOf(ctx, a.file),
    twinOf: twin ? nameOf(ctx, twin.file) : null,
    twinNames: new Map(twins.map((f) => [f, nameOf(ctx, f)])),
    booked: ctx.booked,
    peerTargets: peerTargetsFor(record, peers, ctx),
    rules: rulesFor(ctx, a.propertyId),
    vatTenancyIn: vatTenancyFor(ctx, a.propertyId),
    plants: plantsOf(ctx, a.propertyId),
    closedHeating: closedHeatingFor(ctx, a.propertyId),
    otherInvoices: earlierInvoices(ctx, a.file),
    closed: (scoped?.closedSettlements ?? []).map((c) => c.period),
  })
  return inputVatApplies(ctx, a, view.targetPeriod) ? { ...view, inputVatApplies: true } : view
}

// Die Auswertungen eines Objekts, ohne die, deren Datei nicht mehr im Belegordner liegt.
export async function viewAssessments(db: Database, propertyId: string, openOnly: boolean, uploadDir: string): Promise<AssessmentView[]> {
  const ctx = await contextOf(db)
  const records = (await listAssessments(db, propertyId)).filter((r) => exists(uploadDir, r.assessment.file))
  const peers = peersFrom(records, ctx)
  return records
    .map((r) => viewOf(r, ctx, peers))
    .filter((v) => !openOnly || v.open)
}

export async function viewAssessment(db: Database, id: string, uploadDir: string): Promise<AssessmentView> {
  const record = await readAssessment(db, id)
  if (!record) throw new BookingRefusal(404, NOT_FOUND)
  const ctx = await contextOf(db)
  if (!exists(uploadDir, record.assessment.file)) throw new BookingRefusal(404, fileGone(nameOf(ctx, record.assessment.file)))
  return viewOf(record, ctx, await peersOf(db, record, uploadDir, ctx))
}

export async function viewRecord(db: Database, record: AssessmentRecord, uploadDir: string): Promise<AssessmentView> {
  const ctx = await contextOf(db)
  return viewOf(record, ctx, await peersOf(db, record, uploadDir, ctx))
}

async function plannedFor(db: Database, id: string, decisions: readonly LineDecision[], uploadDir: string, newId: () => string) {
  const record = await readAssessment(db, id)
  if (!record) throw new BookingRefusal(404, NOT_FOUND)
  const ctx = await contextOf(db)
  if (!exists(uploadDir, record.assessment.file)) throw new BookingRefusal(404, fileGone(nameOf(ctx, record.assessment.file)))
  const scoped = scopeOf(ctx, record.assessment.propertyId)
  const twinFiles = twinFilesOf(ctx, record.assessment.file)
  const planned = planBooking({
    assessment: record.assessment, lines: record.lines, items: settledItems(ctx, record.assessment.propertyId, ctx.stock.costItems), booked: ctx.booked,
    units: scoped?.units ?? [], twinFiles,
    fileNames: new Map([...ctx.booked.map((l) => l.file), ...twinFiles].map((f) => [f, nameOf(ctx, f)])),
    closed: ctx.stock.closedSettlements,
    closedHeating: closedHeatingFor(ctx, record.assessment.propertyId),
    rules: rulesFor(ctx, record.assessment.propertyId),
    plants: plantsOf(ctx, record.assessment.propertyId),
    vatTenancyIn: vatTenancyFor(ctx, record.assessment.propertyId),
  }, decisions, newId)
  return { record, ctx, planned }
}

const tokenOf = (p: Planned): string => crypto.createHash('sha256').update(tokenSource(p)).digest('hex')

export async function previewBooking(db: Database, id: string, decisions: readonly LineDecision[], uploadDir: string): Promise<BookingPreview> {
  // Die Kennungen neuer Positionen gehen nicht in die Marke ein; hier entsteht keine.
  const { planned } = await plannedFor(db, id, decisions, uploadDir, () => 'vorschau')
  return previewWith(planned, tokenOf(planned))
}

export type { BookingOutcome } from '../bookingPlan.ts'

export async function bookAssessment(
  db: Database, id: string, decisions: readonly LineDecision[], token: string, options: { uploadDir: string; newId: () => string },
): Promise<BookingOutcome> {
  const { record, ctx, planned } = await plannedFor(db, id, decisions, options.uploadDir, options.newId)
  const preview = previewWith(planned, tokenOf(planned))
  const settled = settle(planned, decisions.length, token, preview)
  if (settled) return settled
  // `Stock` schneidet zwei Listentypen; benannt, damit `map` die vollständigen Positionen sieht.
  const stockItems: readonly CostItem[] = ctx.stock.costItems
  const items = new Map(stockItems.map((i) => [i.id, i]))
  await db.transaction(async (tx) => {
    for (const w of planned.writes) {
      if (w.kind === 'createSource') {
        await insertCostSource(tx, w.propertyId, w.id)
      } else if (w.kind === 'createItem') {
        await insertCostItemIn(tx, w.id, w.body, { invoiceDate: paymentDay(record.assessment), heating: w.heating ?? {}, ...(w.sourceId === undefined ? {} : { sourceId: w.sourceId }) })
      } else if (w.kind === 'updateItem') {
        const current = items.get(w.id)
        if (!current) throw new BookingRefusal(409, 'Eine Position ist während der Buchung verschwunden. Bitte laden Sie die Seite neu.')
        // Das Jahr der Zahlung hat die Vorschau genannt; die Rückfragen dazu sind damit beantwortet.
        await patchCostItemIn(tx, current, 'taxYear' in w.patch ? { ...w.patch, confirmTaxYear: true, confirmSpread: true } : w.patch)
      } else {
        await writeLine(tx, record.assessment.id, w.idx, w.change)
      }
    }
  })
  return { kind: 'done', changed: true, preview }
}
