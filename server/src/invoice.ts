// Rechnung und E-Rechnung aus der Abrechnung eines Mieters mit Umsatzsteuer (#316, Plan S1-7.1; Spezifikation
// docs/superpowers/specs/2026-11-29-umsatzsteuer-design.md, Abschnitte 5.6, 6.3, 8).
//
// - **Das Modell ist die Rechnung** (Plan E8): `InvoiceModel` entsteht einmal beim Ausstellen, steht als JSON mit
//   Prüfsumme im Archiv (`issued_invoices`) und ändert sich nie. Die E-Rechnung (CII) wird aus ihm geschrieben
//   (`toCii`), die lesbare PDF setzt die Oberfläche aus der zurückgelesenen XML bzw., bei einem Kleinbetrag ohne
//   E-Rechnung, aus dem Modell (`GET /api/invoices/:number/model`).
// - **Ausgestellt wird beim Abschluss oder später** mit „Rechnung ausstellen“ (6.3 Nr. 3), Ausstellungsdatum der Tag.
//   Was fehlt, sperrt nur die Rechnung, nie den Abschluss (6.3 Nr. 2): `invoiceBlockers`.
// - **„Ja“ auf Frage 10 heißt immer Endrechnung** (E17, BMF-Entwurf zu E-Rechnungen, Rn. 3; § 14 Abs. 5 Satz 2 UStG):
//   Die vereinnahmten Vorauszahlungen werden mit Entgelt und Steuer abgesetzt (BT-113 brutto, BT-22 mit netto und
//   Steuer). Eine Restrechnung, die nur den Unterschied ausweist, schreibt Mietfuchs nicht.
// - **Kennung des Verkäufers** (E28): BT-29 ist die Steuernummer, BT-32 dieselbe, BT-31 die USt-IdNr.; ohne Steuernummer
//   genügt die USt-IdNr. für BR-CO-26.
import { createHash, randomInt } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { and, eq, isNotNull } from 'drizzle-orm'
import type { Executor } from './db/client.ts'
import { documents, issuedInvoices, properties, tenancies } from './db/schema.ts'
import { appendIssuedInvoice, readIssuedInvoices } from './db/issuedInvoices.ts'
import { nextSerial } from './db/serials.ts'
import { documentFileName, documentsDir } from './documents.ts'
import { retentionLock } from './retention.ts'
import { en16931Violations, writeCii, type CiiInvoice, type CiiLine, type CiiVatGroup } from './eInvoice/write.ts'
import { viewEInvoice } from './eInvoice/index.ts'
import { largestRemainder, compareText } from '../../shared/apportion.ts'
import { newCode, nextFreeNumber } from '../../shared/invoiceNumber.ts'
import { eInvoiceDue, invoicePayableCents, landlordStatusAt } from '../../shared/vat.ts'
import { effectiveLandlord } from '../../shared/landlord.ts'
import { isVatInvoice } from '../../shared/letter.ts'
import { defaultPermanent } from '../../shared/documents.ts'
import type { BillingPeriod, EInvoiceAddress, EInvoiceView, PendingInvoice, InvoiceKind, LandlordVatStep, Property, Settings, Tenancy, Notice, PrepaymentInvoicedStep, Statement, StatementCharge, StatementInvoice } from '../../shared/types.ts'

// Grund einer Berichtigung (S1-7.2); in S1-7.1 immer `null`.
export type InvoiceReason = 'withdrawn' | 'usageLeft' | 'reopen'

export type InvoiceLine = { costItemId: string; label: string; grossCents: number; vatInCents: number; netCents: number }
export type InvoiceModel = {
  number: string
  kind: InvoiceKind
  issuedOn: string
  corrects: { number: string; date: string } | null
  reason: InvoiceReason | null
  seller: CiiInvoice['seller']
  buyer: CiiInvoice['buyer']
  periodStart: string
  periodEnd: string
  // Die Leistung in Worten für BT-22: Wohnung bzw. Einheit und Anschrift des Objekts.
  premises: string
  tenantName: string
  lines: InvoiceLine[]
  charge: StatementCharge
  eInvoice: boolean
  iban: string | null
  paymentDeadlineDays: number
}

// Was die Rechnung außer der Abrechnung braucht. Vermieter nach Objekt vor Einstellungen (`effectiveLandlord`),
// Steuernummer und USt-IdNr. ebenso; der Empfänger nach E14: abweichende Anschrift des Mieters, sonst die des Objekts.
export type InvoiceContext = {
  landlord: { name: string; address: string; taxNumber: string | null; vatId: string | null; iban: string | null; smallBusiness: boolean; paymentDeadlineDays: number }
  buyer: { name: string; address: string }
  premises: string
  periodStart: string
  periodEnd: string
  // Antwort auf Frage 10 im Zeitraum (`prepaymentAnswerAt`), `null` ohne Antwort.
  prepaymentAnswer: PrepaymentInvoicedStep['answer'] | null
  // Kurzzeichen des Objekts, Rückfall für BT-29 ohne Steuernummer und ohne USt-IdNr. (nie ausgestellt, nur im Modell).
  propertyCode: string | null
}

// Befreiungsgrund der steuerfreien Gruppe (BT-120): die Vermietung ohne Option (§ 4 Nr. 12 Satz 1 Buchst. a UStG).
export const EXEMPTION_REASON = 'Steuerfrei nach § 4 Nr. 12 UStG'
export const PREPAYMENT_UNKNOWN_SENTENCE = 'Bitte sehen Sie im Mietvertrag nach oder fragen Sie Ihren Steuerberater.'

const filled = (s: string | null | undefined): s is string => typeof s === 'string' && s.trim() !== ''
const clean = (s: string | null | undefined): string | null => (filled(s) ? s.trim() : null)

// Euro mit Tausenderpunkt und Komma, ohne Locale der Laufzeit (#70).
export function euro(cents: number): string {
  const a = Math.abs(cents)
  const whole = String(Math.floor(a / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, '.')
  return `${cents < 0 ? '-' : ''}${whole},${String(a % 100).padStart(2, '0')} €`
}
const day = (iso: string): string => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}`

// Frage 10 im Zeitraum (E27, wie calc.ts `statementCharge`): die letzte Stufe für die Betriebskosten, die bis zum Ende
// des Zeitraums beginnt.
export function prepaymentAnswerAt(steps: readonly PrepaymentInvoicedStep[] | undefined, periodEnd: string, scope: 'operating' | 'heating' = 'operating'): PrepaymentInvoicedStep['answer'] | null {
  const step = [...(steps ?? [])].filter((x) => (x.scope === 'heating' ? 'heating' : 'operating') === scope && x.from <= periodEnd.slice(0, 7)).sort((a, b) => compareText(a.from, b.from)).at(-1)
  return step?.answer ?? null
}

// Anschrift aus einem Freitext (BR-08 bis BR-11): Zeilen getrennt an Komma oder Zeilenumbruch; die Zeile mit fünf
// Ziffern am Anfang ist Postleitzahl und Ort, die übrigen sind Straße und Zusatz (höchstens drei Zeilen in CII). Das
// Land ist Deutschland, außer die letzte Zeile nennt ein anderes in der Form „AT“ oder „Österreich“ nicht (nicht
// unterstützt: Mietfuchs vermietet in Deutschland).
export function splitAddress(text: string): EInvoiceAddress {
  const parts = text.split(/[\n,]/).map((s) => s.trim()).filter((s) => s !== '' && !/^deutschland$/i.test(s))
  const at = parts.findIndex((s) => /^\d{5}\s+\S/.test(s))
  if (at < 0) return { lines: parts.slice(0, 3), postcode: '', city: '', country: 'DE' }
  const m = /^(\d{5})\s+(.+)$/.exec(parts[at]) ?? ['', '', '']
  return { lines: parts.filter((_, i) => i !== at).slice(0, 3), postcode: m[1], city: m[2].trim(), country: 'DE' }
}

const missingNotice = (st: Statement, missing: string[]): Notice => ({
  code: 'vat.invoice-data-missing', level: 'warning', title: 'Rechnung noch nicht ausgestellt',
  text: `${st.tenantName}: Rechnung noch nicht ausgestellt: Es fehlt ${missing.join(', ')}. Eine Rechnung braucht diese Angaben (§ 14 Abs. 4 Nr. 1 und 2 UStG). Der Abschluss gilt trotzdem; ausstellen können Sie die Rechnung danach auf der Seite Abrechnung.`,
  subject: { kind: 'tenancy', id: st.tenancyId },
})

// Was das Ausstellen sperrt (6.3 Nr. 2), nie den Abschluss. Leer für einen Mieter ohne Rechnung (Wohnung, ohne
// steuerpflichtigen Monat).
export function invoiceBlockers(st: Statement, ctx: InvoiceContext): Notice[] {
  if (!isVatInvoice(st)) return []
  const out: Notice[] = []
  const missing: string[] = []
  if (!filled(ctx.landlord.name)) missing.push('Ihr Name als Vermieter')
  const seller = splitAddress(ctx.landlord.address)
  if (!filled(ctx.landlord.address) || seller.postcode === '' || seller.lines.length === 0) missing.push('Ihre vollständige Anschrift als Vermieter (Straße, Postleitzahl und Ort)')
  if (!filled(ctx.landlord.taxNumber) && !filled(ctx.landlord.vatId)) missing.push('Ihre Steuernummer oder USt-IdNr. (Einstellungen oder Objekt)')
  if (!filled(ctx.buyer.name)) missing.push('der Name des Mieters')
  const buyer = splitAddress(ctx.buyer.address)
  if (!filled(ctx.buyer.address) || buyer.postcode === '' || buyer.lines.length === 0) missing.push('die vollständige Anschrift des Mieters (Anschrift des Objekts oder abweichende Anschrift am Mietverhältnis)')
  if (missing.length > 0) out.push(missingNotice(st, missing))
  if (ctx.prepaymentAnswer === null || ctx.prepaymentAnswer === 'unknown') {
    out.push({
      code: 'vat.prepayment-invoice-unknown', level: 'warning', title: 'Rechnung noch nicht ausgestellt',
      text: `${st.tenantName}: Rechnung noch nicht ausgestellt: Ob die Vorauszahlungen schon mit Umsatzsteuer in Rechnung gestellt sind (etwa im Mietvertrag mit festem Betrag und ausgewiesener Steuer), ist ${ctx.prepaymentAnswer === null ? 'nicht beantwortet' : 'mit „Weiß ich nicht“ beantwortet'}. Davon hängt ab, wie die Rechnung die Vorauszahlungen absetzt (§ 14 Abs. 5 Satz 2 UStG). ${PREPAYMENT_UNKNOWN_SENTENCE}`,
      subject: { kind: 'tenancy', id: st.tenancyId },
    })
  }
  return out
}

// Das Modell zur Abrechnung `st`; `number` und `issuedOn` vergibt `issueInvoice`.
export function invoiceModelOf(st: Statement, ctx: InvoiceContext, number: string, issuedOn: string, corrects: InvoiceModel['corrects'], kind: InvoiceKind = 'B'): InvoiceModel {
  const charge = st.charge ?? (() => { throw new Error('Rechnung ohne Umsatzsteuer') })()
  const taxNumber = clean(ctx.landlord.taxNumber)
  const vatId = clean(ctx.landlord.vatId)
  return {
    number, kind, issuedOn, corrects, reason: null,
    seller: { name: ctx.landlord.name.trim(), address: splitAddress(ctx.landlord.address), id: taxNumber ?? (vatId === null ? ctx.propertyCode : null), vatId, taxNumber },
    buyer: { name: ctx.buyer.name.trim(), address: splitAddress(ctx.buyer.address) },
    periodStart: ctx.periodStart, periodEnd: ctx.periodEnd, premises: ctx.premises, tenantName: st.tenantName,
    lines: st.rows.filter((r) => r.shareCents !== 0).map((r) => {
      const vatInCents = r.inputVatCents ?? 0
      return { costItemId: r.costItemId, label: r.description && r.description !== r.category ? `${r.category}: ${r.description}` : r.category, grossCents: r.shareCents, vatInCents, netCents: r.shareCents - vatInCents }
    }),
    charge,
    eInvoice: eInvoiceDue(charge, { taxable: charge.byRate.length > 0, smallBusiness: ctx.landlord.smallBusiness, recipientIsBusiness: true, issuedOn }),
    iban: clean(ctx.landlord.iban),
    paymentDeadlineDays: ctx.landlord.paymentDeadlineDays || 30,
  }
}

// Der Text über die Vorauszahlungen (BT-22). Mit Rechnung über die Vorauszahlungen werden Entgelt und Steuer abgesetzt
// (§ 14 Abs. 5 Satz 2 UStG), sonst nur der gezahlte Betrag.
export function prepaymentNote(c: StatementCharge): string {
  const p = c.prepayment
  return p.invoiced
    ? `Abgesetzt sind die vereinnahmten Vorauszahlungen (§ 14 Abs. 5 Satz 2 UStG): Vorauszahlungen netto ${euro(p.netCents)}, Umsatzsteuer ${euro(p.vatCents)}, brutto ${euro(p.grossCents)}.`
    : `Abgesetzt sind die gezahlten Vorauszahlungen von ${euro(p.grossCents)}.`
}

// Die Netto-Zeilen einer Gruppe: der Betrag der Gruppe nach den Zeilenbeträgen geteilt (Restcent nach Kennung).
function spread(totalCents: number, lines: InvoiceLine[]): number[] {
  const weights = lines.map((l) => l.grossCents)
  const sum = weights.reduce((a, b) => a + b, 0)
  if (lines.length === 0) return []
  if (sum === 0) return lines.map((_, i) => (i === 0 ? totalCents : 0))
  return largestRemainder(totalCents, weights.map((w) => (totalCents * w) / sum), lines.map((l, i) => `${String(i).padStart(4, '0')}:${l.costItemId}`))
}

const percent = (rate: number): string => `${String(rate).replace('.', ',')} %`

export function toCii(m: InvoiceModel): CiiInvoice {
  const c = m.charge
  // Je Satz eine Gruppe S (BR-S-08 verlangt eine je Satz); „enthalten“ und „zuzüglich“ desselben Satzes zusammen.
  const rates = new Map<number, { netCents: number; vatCents: number }>()
  for (const r of c.byRate) {
    const g = rates.get(r.rate) ?? { netCents: 0, vatCents: 0 }
    rates.set(r.rate, { netCents: g.netCents + r.netCents, vatCents: g.vatCents + r.vatCents })
  }
  const groups: { category: 'S' | 'E'; rate: number; netCents: number; vatCents: number }[] = [
    ...[...rates.entries()].sort((a, b) => a[0] - b[0]).map(([rate, g]) => ({ category: 'S' as const, rate, ...g })),
    ...(c.exemptCents !== 0 ? [{ category: 'E' as const, rate: 0, netCents: c.exemptCents, vatCents: 0 }] : []),
  ]
  const several = groups.length > 1
  const base: InvoiceLine[] = m.lines.length > 0 ? m.lines : [{ costItemId: 'betriebskosten', label: 'Betriebskosten', grossCents: c.costsCents, vatInCents: 0, netCents: c.costsCents }]
  const lines: CiiLine[] = []
  for (const g of groups) {
    const parts = spread(g.netCents, base)
    const own = base.map((l, i) => ({ l, cents: parts[i] })).filter((x) => x.cents !== 0)
    const kept = own.length > 0 ? own : [{ l: base[0], cents: 0 }]
    for (const { l, cents } of kept) {
      lines.push({
        id: String(lines.length + 1),
        name: several ? `${l.label} (${g.category === 'E' ? 'steuerfrei' : percent(g.rate)})` : l.label,
        netCents: cents,
        vat: { category: g.category, rateBasisPoints: Math.round(g.rate * 100) },
      })
    }
  }
  const vatGroups: CiiVatGroup[] = groups.map((g) => ({
    category: g.category, rateBasisPoints: Math.round(g.rate * 100), basisCents: g.netCents, taxCents: g.vatCents,
    exemptionReason: g.category === 'E' ? EXEMPTION_REASON : null,
  }))
  const lineNet = lines.reduce((a, l) => a + l.netCents, 0)
  const payable = invoicePayableCents(c)
  const notes = [
    `Umlage der Betriebskosten für ${m.premises}, Abrechnungszeitraum ${day(m.periodStart)} bis ${day(m.periodEnd)}.${c.byRate.length > 0 ? ' Steuerpflichtig durch Verzicht auf die Steuerbefreiung (§ 9 Abs. 1 UStG).' : ''}`,
    prepaymentNote(c),
    // Hinweis auf die Steuerbefreiung im Text (§ 14 Abs. 4 Satz 1 Nr. 8 UStG, § 33 Satz 1 Nr. 4 UStDV): Die Rechnung ohne
    // E-Rechnung und die lesbare Fassung zeigen BT-120 nicht, nur die Bemerkungen.
    ...(c.exemptCents !== 0 ? [`Der übrige Teil (${euro(c.exemptCents)}) ist steuerfrei nach § 4 Nr. 12 UStG.`] : []),
  ]
  return {
    typeCode: m.corrects ? '384' : '380',
    number: m.number,
    issueDate: m.issuedOn,
    seller: m.seller,
    buyer: m.buyer,
    periodStart: m.periodStart,
    periodEnd: m.periodEnd,
    precedingInvoice: m.corrects,
    dueDate: null,
    paymentTerms: payable > 0 ? `Zahlbar innerhalb von ${m.paymentDeadlineDays} Tagen nach Zugang der Rechnung.` : payable < 0 ? `Guthaben von ${euro(-payable)} zu Ihren Gunsten.` : null,
    notes,
    lines,
    vatGroups,
    totals: { lineNet, taxExclusive: lineNet, tax: c.outputVatCents, taxInclusive: c.costsCents, prepaid: c.prepayment.grossCents, payable },
    iban: m.iban,
  }
}

// Fingerabdruck des Modells im Archiv: SHA-256 über das JSON, wie es gespeichert wird.
export const modelFingerprint = (json: string): string => createHash('sha256').update(json).digest('hex')

// Die Nummer der Rechnung im Zeitraum: Kalenderjahr als Jahreszahl, sonst der Schlüssel des Zeitraums.
export const invoicePeriodPart = (periodKey: string, calendar: boolean): string => (calendar ? periodKey.slice(0, 4) : periodKey)

// Kurzzeichen des Objekts und des Mietverhältnisses, beim ersten Bedarf vergeben (5.2) und nie geändert.
async function codesFor(db: Executor, propertyId: string, tenancyId: string, random: () => number): Promise<{ propertyCode: string; tenancyCode: string }> {
  const [p] = await db.select({ code: properties.code }).from(properties).where(eq(properties.id, propertyId))
  const [t] = await db.select({ code: tenancies.code }).from(tenancies).where(eq(tenancies.id, tenancyId))
  let propertyCode = p?.code ?? null
  let tenancyCode = t?.code ?? null
  if (propertyCode === null) {
    const taken = new Set((await db.select({ code: properties.code }).from(properties).where(isNotNull(properties.code))).map((r) => r.code ?? ''))
    propertyCode = newCode(taken, random)
    await db.update(properties).set({ code: propertyCode }).where(eq(properties.id, propertyId))
  }
  if (tenancyCode === null) {
    const taken = new Set((await db.select({ code: tenancies.code }).from(tenancies).where(isNotNull(tenancies.code))).map((r) => r.code ?? ''))
    tenancyCode = newCode(taken, random)
    await db.update(tenancies).set({ code: tenancyCode }).where(eq(tenancies.id, tenancyId))
  }
  return { propertyCode, tenancyCode }
}

export type IssueInput = {
  statement: Statement
  ctx: InvoiceContext
  at: string                 // Zeitpunkt (ISO, UTC); der Tag ist das Ausstellungsdatum
  issuedOn: string           // Tag der Ausstellung (heute nach der Uhr des Servers bzw. NKA_TEST_TODAY)
  propertyId: string
  periodKey: string
  calendar: boolean
  dataDir: string
  newId: () => string
  random?: () => number
}
export type IssueResult = { number: string; invoice: StatementInvoice } | { blockers: Notice[] }

// Stellt die Rechnung aus: Nummer, Archivzeile mit Modell und Sperre, bei E-Rechnung die XML als Dokument `e-rechnung`
// (gesperrt wie die Zeile). Verletzt die erzeugte XML eine Geschäftsregel der EN 16931 (etwa eine herausgerechnete Steuer,
// deren Rundung BR-S-09 nicht trifft), wird nicht ausgestellt; die Regel steht im Hinweis. Die Datei wird vor dem
// Eintrag geschrieben: Rollt der Vorgang zurück, bleibt sie ohne Zeile liegen (harmlos, wie in db/CLAUDE.md).
export async function issueInvoice(db: Executor, input: IssueInput): Promise<IssueResult> {
  const st = input.statement
  const blockers = invoiceBlockers(st, input.ctx)
  if (blockers.length > 0) return { blockers }
  const { propertyCode, tenancyCode } = await codesFor(db, input.propertyId, st.tenancyId, input.random ?? (() => randomInt(0, 1_000_000) / 1_000_000))
  const taken = new Set((await db.select({ number: issuedInvoices.number }).from(issuedInvoices)).map((r) => r.number))
  const number = nextFreeNumber({ propertyCode, kind: 'B', period: invoicePeriodPart(input.periodKey, input.calendar), tenancyCode, at: input.at }, taken)
  const model = invoiceModelOf(st, { ...input.ctx, propertyCode }, number, input.issuedOn, null)
  const cii = toCii(model)
  const violations = en16931Violations(cii)
  if (violations.length > 0) {
    return { blockers: [{ ...missingNotice(st, []), text: `${st.tenantName}: Rechnung noch nicht ausgestellt: Die E-Rechnung verletzte die Regeln ${violations.join(', ')} der EN 16931. Bitte prüfen Sie die Angaben zur Umsatzsteuer am Mietverhältnis.` }] }
  }
  const json = JSON.stringify(model)
  await appendIssuedInvoice(db, {
    number, kind: 'B', propertyId: input.propertyId, tenancyId: st.tenancyId, period: input.periodKey, plantId: null,
    issuedAt: input.at, corrects: null, reason: null, fingerprint: modelFingerprint(json), model: json, eInvoice: model.eInvoice,
  })
  let eInvoiceFile: string | null = null
  if (model.eInvoice) {
    const xml = writeCii(cii)
    const id = input.newId()
    eInvoiceFile = documentFileName(id, `E-Rechnung ${number}.xml`)
    fs.mkdirSync(documentsDir(input.dataDir), { recursive: true })
    fs.writeFileSync(path.join(documentsDir(input.dataDir), eInvoiceFile), xml)
    await insertInvoiceDocument(db, { id, kind: 'e-rechnung', file: eInvoiceFile, content: Buffer.from(xml), mimeType: 'application/xml', number, st, propertyId: input.propertyId, issuedOn: input.issuedOn, at: input.at, title: `E-Rechnung ${number}` })
  }
  return { number, invoice: { number, kind: 'B', issuedAt: input.at, corrects: null, eInvoiceFile } }
}

// Ein Dokument zur Rechnung (`e-rechnung` oder `rechnung`), gesperrt wie die Archivzeile.
export async function insertInvoiceDocument(db: Executor, d: { id: string; kind: 'e-rechnung' | 'rechnung'; file: string; content: Buffer; mimeType: string; number: string; st: Pick<Statement, 'tenancyId' | 'unitId' | 'tenantName' | 'unitName'>; propertyId: string; issuedOn: string; at: string; title: string }): Promise<void> {
  const lock = retentionLock(d.issuedOn)
  await db.insert(documents).values({
    id: d.id, propertyId: d.propertyId, unitId: d.st.unitId, tenancyId: d.st.tenancyId, equipmentId: null, workId: null, damageId: null,
    subjectLabel: `${d.st.tenantName}, ${d.st.unitName}`, kind: d.kind, date: d.issuedOn, title: d.title.slice(0, 200),
    file: d.file, originalName: d.file.slice(17), mimeType: d.mimeType, sizeBytes: d.content.length,
    sha256: createHash('sha256').update(d.content).digest('hex'), text: null, issuedInvoiceNumber: d.number,
    lockedUntil: lock.lockedUntil, lockRule: lock.lockRule, retainUntil: null, retainRule: null, inTaxZip: false,
    createdAt: d.at, folderId: null, serial: await nextSerial(db), permanent: defaultPermanent(d.kind), validUntil: null, generatedRef: null,
  })
}

// Die geltende Rechnung je Mietverhältnis eines Zeitraums aus dem Archiv (das Archiv ist die Wahrheit, nicht der
// eingefrorene Stand): die jüngste Zeile der Art B oder K, samt Datei der E-Rechnung.
export async function invoicesOfPeriod(db: Executor, propertyId: string, periodKey: string): Promise<Map<string, StatementInvoice>> {
  const rows = (await readIssuedInvoices(db)).filter((r) => r.propertyId === propertyId && r.period === periodKey && r.plantId === null && (r.kind === 'B' || r.kind === 'K'))
  const files = await db.select({ number: documents.issuedInvoiceNumber, file: documents.file }).from(documents).where(and(eq(documents.kind, 'e-rechnung'), isNotNull(documents.issuedInvoiceNumber)))
  const fileOf = new Map(files.map((f) => [f.number ?? '', f.file]))
  const out = new Map<string, StatementInvoice>()
  for (const r of rows) out.set(r.tenancyId, { number: r.number, kind: r.kind, issuedAt: r.issuedAt, corrects: r.corrects, eInvoiceFile: fileOf.get(r.number) ?? null })
  return out
}

// ---------- Ausstellen beim Abschluss und mit „Rechnung ausstellen“ ----------

export type ContextStock = { settings: Settings; properties: readonly Property[]; tenancies: readonly Tenancy[]; landlordVatStatus?: readonly LandlordVatStep[] }

// Was eine Rechnung an `st` außer der Abrechnung braucht, aus dem Bestand (Spezifikation 5.6, E14, E28).
export function invoiceContextOf(stock: ContextStock, propertyId: string, period: BillingPeriod, st: Pick<Statement, 'tenancyId' | 'tenantName' | 'unitName'>, issuedOn: string): InvoiceContext {
  const property = stock.properties.find((p) => p.id === propertyId) ?? null
  const tenancy = stock.tenancies.find((t) => t.id === st.tenancyId) ?? null
  const landlord = effectiveLandlord(property, stock.settings)
  const taxNumber = clean(property?.taxNumber) ?? (clean(property?.vatId) === null ? clean(stock.settings.taxNumber) : null)
  const vatId = clean(property?.vatId) ?? (clean(property?.taxNumber) === null ? clean(stock.settings.vatId) : null)
  const steps = property?.ownVatEntity ? property.vatStatus : stock.landlordVatStatus
  return {
    landlord: { name: landlord.landlordName ?? '', address: landlord.landlordAddress, taxNumber, vatId, iban: landlord.iban, smallBusiness: landlordStatusAt(steps, issuedOn) === 'smallBusiness', paymentDeadlineDays: landlord.paymentDeadlineDays ?? 30 },
    buyer: { name: tenancy?.tenantName ?? st.tenantName, address: clean(tenancy?.correspondenceAddress) ?? property?.address ?? '' },
    premises: [st.unitName, property?.address].filter(filled).join(', '),
    periodStart: period.from, periodEnd: period.to,
    prepaymentAnswer: prepaymentAnswerAt(tenancy?.prepaymentInvoiced, period.to),
    propertyCode: property?.code ?? null,
  }
}

const isCalendar = (p: BillingPeriod): boolean => p.from.slice(5) === '01-01' && p.to.slice(5) === '12-31' && p.from.slice(0, 4) === p.to.slice(0, 4)

export type { PendingInvoice }
export type IssueOutcome = { statements: Statement[]; issued: string[]; pending: PendingInvoice[] }

// Stellt je Mieter mit Rechnung (`isVatInvoice`) aus, der im Archiv für diesen Zeitraum noch keine hat; eine vorhandene
// gilt weiter (Berichtigung erst S1-7.2). Gibt die Abrechnungen mit `invoice` zurück, wie sie einfrieren.
export async function issueForSettlement(db: Executor, o: { stock: ContextStock; propertyId: string; period: BillingPeriod; statements: readonly Statement[]; at: string; issuedOn: string; dataDir: string; newId: () => string; only?: readonly string[] }): Promise<IssueOutcome> {
  const existing = await invoicesOfPeriod(db, o.propertyId, o.period.key)
  const issued: string[] = []
  const pending: PendingInvoice[] = []
  const statements: Statement[] = []
  for (const st of o.statements) {
    const have = existing.get(st.tenancyId)
    if (!isVatInvoice(st) || have || (o.only !== undefined && !o.only.includes(st.tenancyId))) {
      statements.push(have && isVatInvoice(st) ? { ...st, invoice: have } : st)
      continue
    }
    const r = await issueInvoice(db, {
      statement: st, ctx: invoiceContextOf(o.stock, o.propertyId, o.period, st, o.issuedOn), at: o.at, issuedOn: o.issuedOn,
      propertyId: o.propertyId, periodKey: o.period.key, calendar: isCalendar(o.period), dataDir: o.dataDir, newId: o.newId,
    })
    if ('blockers' in r) {
      pending.push({ tenancyId: st.tenancyId, tenantName: st.tenantName, notices: r.blockers })
      statements.push(st)
    } else {
      issued.push(r.number)
      statements.push({ ...st, invoice: r.invoice })
    }
  }
  return { statements, issued, pending }
}

// Was beim Lesen einer abgeschlossenen Abrechnung noch fehlt: Mieter mit Rechnung ohne Eintrag im Archiv und ihre Sperren.
export function pendingInvoices(stock: ContextStock, propertyId: string, period: BillingPeriod, statements: readonly Statement[], invoices: ReadonlyMap<string, StatementInvoice>, issuedOn: string): PendingInvoice[] {
  return statements.filter((st) => isVatInvoice(st) && !invoices.has(st.tenancyId)).map((st) => ({
    tenancyId: st.tenancyId, tenantName: st.tenantName, notices: invoiceBlockers(st, invoiceContextOf(stock, propertyId, period, st, issuedOn)),
  }))
}

// Die Dokumente einer Rechnung (E-Rechnung und lesbare Fassung).
export async function invoiceDocuments(db: Executor, number: string): Promise<{ kind: string; file: string | null }[]> {
  return db.select({ kind: documents.kind, file: documents.file }).from(documents).where(eq(documents.issuedInvoiceNumber, number))
}

// Die Ansicht für die lesbare Fassung (Plan E8): bei einer E-Rechnung aus der abgelegten XML zurückgelesen, sonst aus dem
// Modell über dieselbe Form (die Rechnung bis 250,00 € ist dann das PDF selbst).
export function invoiceView(model: InvoiceModel, xml: Buffer | null): EInvoiceView | null {
  return viewEInvoice(xml ?? Buffer.from(writeCii(toCii(model)), 'utf8'))
}
