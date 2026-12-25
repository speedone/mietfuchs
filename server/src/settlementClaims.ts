// Was aus einer abgeschlossenen Abrechnung offen ist (#308, #763): **die eine Stelle**. Rein.
//
// Nachzahlung (positiv) oder Guthaben (negativ) je Mietverhältnis und **aktuellem** Abschluss, davon abgezogen die
// Zahlungen der Art „Abrechnung“, ergibt den offenen Rest. Abgeleitet, nie gespeichert. Es lesen: der Vorschlag im
// Kontoauszug (bank/settlementMatch.ts über `bankLedgerOf` in index.ts), das Mietkonto, das Cockpit und die Übersicht
// „Ergebnis je Mieter“ (alle über `GET /api/settlement-claims` bzw. `claimsOfStock`), die Zahlungserinnerung
// (client/src/settlementReminder.ts, aus derselben Antwort). Die Steuer liest nicht den offenen Rest, sondern die
// Zahlungen (Zufluss, § 11 Abs. 1 EStG).
//
// Fachliche Regeln (Issue #308 mit dem Kommentar dazu, #763):
// 1. Es zählt nur der aktuelle Abschluss, also das, was der Mieter bekommen hat. Eine Live-Berechnung kann sich noch
//    ändern; eine wieder geöffnete Abrechnung steht nicht mehr unter den Abschlüssen, und Beträge aus einem alten Stand
//    (`closed_settlement_history`) zählen nie, nur seine Tage (Regel 2, `EarlierClosing`). Nach erneutem Abschluss rechnen schon gebuchte Zahlungen gegen den
//    neuen Stand. Solange sie offen ist, steht eine schon gebuchte Zahlung als „nicht zugeordnet“ da (`unassigned`).
// 2. Offen ist die Nachzahlung (bzw. das Guthaben) abzüglich der Zahlungen der Art „Abrechnung“. Eine Zahlung trägt
//    keinen Zeitraum; sie gehört deshalb zu den Abrechnungen, deren Zeitraum vor ihrem Datum endete, und tilgt davon
//    zuerst, was es bei ihrem Eingang schon gab, die älteste zuerst (§ 366 Abs. 2 BGB, `repaymentOrder`). Eine Zahlung
//    mindert nur Beträge ihrer Richtung: Eine Nachzahlung des Mieters kein Guthaben, eine Auszahlung keine Nachzahlung.
//    Ohne Zuordnung ist das die einzige sichere Lesart (eine Zahlung des Mieters bei einem alten Guthaben ist meist die
//    Nachzahlung einer anderen Abrechnung oder eine falsch eingeordnete Miete). **Ausnahme: eine Zahlung, die ausdrücklich
//    dieser Abrechnung zugeordnet ist** (`designatedSettlement`, § 366 Abs. 1 BGB), zählt immer ganz bei ihr, in jeder
//    Richtung: offen = Ergebnis − Nachgezahltes (Regel 3) − zugeordnete Zahlungen. Wurde die Abrechnung danach wieder
//    geöffnet und ergab ein kleineres oder umgekehrtes Ergebnis, wechselt der Rest das Vorzeichen (ein zu viel ausgezahltes
//    Guthaben ist zurückzufordern, eine zu viel gezahlte Nachzahlung zu erstatten). Ein solcher Posten bleibt auch mit
//    Ergebnis 0 stehen, solange eine zugeordnete Zahlung auf ihn zeigt.
//    Was keiner Abrechnung zuzuordnen ist (eine Zahlung ohne Zuordnung zu einer Abrechnung von vor Mietfuchs, einer
//    wieder geöffneten oder über das Offene hinaus), bleibt als Rest der Zahlung in `unassigned`; er zählt nirgends ein
//    zweites Mal.
// 3. (#790) Rechnet die Abrechnung weniger Vorauszahlungen an, als laut Mietkonto für ihren Zeitraum gezahlt sind (meist
//    das damals Gezahlte, und der Rest ging danach ein), steht der Unterschied dem Mieter zu (`laterPrepaymentCents`,
//    laterPrepayments.ts) und mindert den offenen Rest; `dueCents` bleibt der zugestellte Saldo. Zahlungen des Mieters
//    tilgen die Nachzahlung, Auszahlungen Guthaben und Nachgezahltes; der Rest darf das Vorzeichen wechseln (zahlt der
//    Mieter die ganze Nachzahlung, schuldet der Vermieter das Nachgezahlte).

import { dayOfStamp } from '../../shared/today.ts'
import { plantRules, settledSeparately } from '../../shared/heatingPeriod.ts'
import { periodLabel, periodOfKey, rulesOf } from '../../shared/period.ts'
import { tenantSentAt } from '../../shared/sentAt.ts'
import type { BillingPeriod, HeatingPlant, Payment, PeriodKey, Property, SettlementClaim, SettlementClaims, SettlementClaimSource, SettlementDispatch, SupplementStand, Tenancy, Unit, UnassignedSettlementPayment } from '../../shared/types.ts'
import { compareText } from './apportion.ts'
import { standExtract } from './db/standText.ts'
import { openFrozen } from './frozenStand.ts'
import { archiveFromRows, archivedInvoiceMaps, type ArchiveRow, type ArchivedInvoice } from './invoice.ts'

// Nachzahlung (positiv) oder Guthaben (negativ) eines Mietverhältnisses aus einem Abschluss.
export type ClosedBalance = {
  // Fest je Abrechnung und Mietverhältnis.
  key: string
  tenancyId: string
  // „Abrechnung 2025“, „Abrechnung Heizkosten 2024/2025“ (wie „Heizkosten …“ in `depositStatements`)
  label: string
  // Letzter Tag des Zeitraums: Eine Zahlung davor gehört nicht zu dieser Abrechnung.
  periodTo: string
  sentAt: string | null
  // Tag des Abschlusses (Datumsteil von `closedAt`). Ohne Versanddatum der früheste Tag, an dem ein Umsatz zu dieser
  // Abrechnung gehören kann (Durchsicht PR #654, 1); den Abzug gebuchter Zahlungen begrenzt er nicht, sonst nähme ein
  // erneuter Abschluss sie wieder heraus.
  closedOn: string
  // Gegenteil von `balanceCents` der Mieterabrechnung: positiv schuldet der Mieter.
  dueCents: number
  // Regel 3: gezahlte Vorauszahlungen, die die Abrechnung nicht anrechnet (positiv, sonst fehlend).
  laterPrepaymentCents?: number
  // Eine Zahlung ist diesem Posten zugeordnet (`designationKeysOf`). Dann lässt er sich auch mit Ergebnis 0 bestimmen
  // (zweite Durchsicht, 1: die Rückzahlung einer Auszahlung, die nach dem Wiederöffnen nicht mehr zustand). Sonst fehlend.
  designatedPayment?: true
  // Umsatzsteuer (#316, S1-6b): die Steuer im Saldo (`-charge.balance.vatCents`), nur bei einem Stand mit Steuer.
  dueVatCents?: number
  // Nummer der Rechnung im Stand (`Statement.invoice.number`), nur wenn ausgestellt.
  invoiceNumber?: string
  // Der erste Abschluss und der früheste Versand, wenn die Abrechnung danach wieder geöffnet wurde (#1336); sonst fehlend.
  firstClosedOn?: string
  firstSentAt?: string
  // Nachberechnung (#1021)
  supplement?: true
}

// Woher der Abschluss stammt: Abrechnung des Objekts oder getrennte Heizkostenabrechnung einer Anlage (Weg d).
export type SourcedBalance = ClosedBalance & { source: SettlementClaimSource }

// Ein Teil einer Zahlung der Art „Abrechnung“, angerechnet auf diese Abrechnung (Betrag mit dem Vorzeichen der Zahlung).
export type ClaimPayment = { paymentId: string; date: string; cents: number }

// `rentArrearsOffsetCents` (#790, nach der vierten Durchsicht): Teil eines Betrags zugunsten des Mieters, der sich mit dem
// Rückstand im Mietkonto ausgleicht (`withArrearsOffsets`); fehlt ohne.
export type OpenSettlement = ClosedBalance & { openCents: number; rentArrearsOffsetCents?: number }

// #790, vierte Durchsicht S3: Tilgt eine Miete ohne Monat eine alte, nachgezahlte Vorauszahlung, steht derselbe Betrag als
// Rückstand im Mietkonto und als Betrag zugunsten des Mieters am Posten. Auszuzahlen ist dann nichts, solange der Rückstand
// besteht; ausgeglichen wird höchstens bis zu seiner Höhe, je Mietverhältnis einmal, die jüngste Abrechnung zuerst (wie die
// Liste von `settlementClaimsView`). Die eine Stelle für Posten (Mietkonto, Cockpit) und Kontoauszug. Reihenfolge bleibt.
// **Nur das Nachgezahlte** (fünfte Durchsicht S1): Ein Guthaben aus der Abrechnung gegen einen Rückstand der Miete zu
// verrechnen, wäre eine Aufrechnung, die eine Erklärung braucht (§ 388 BGB); die unterstellt Mietfuchs nicht. Ausgeglichen
// wird also höchstens `laterPrepaymentCents`: dieselbe Vorauszahlung, die die Miete ohne Monat schon getilgt hat.
// Der Ausgleich ist Anzeige (achte Durchsicht): Gebucht wird er nicht; das Verrechnen als Buchung folgt mit der Aufrechnung.
// Zahlt der Vermieter das Guthaben dennoch aus, sinkt das offene Guthaben und mit ihm der Ausgleich.
export function withArrearsOffsets<O extends { key: string; tenancyId: string; periodTo: string; openCents: number; laterPrepaymentCents?: number }>(
  open: readonly O[], arrears: ReadonlyMap<string, number>,
): (O & { rentArrearsOffsetCents?: number })[] {
  const left = new Map(arrears)
  const offsets = new Map<string, number>()
  const order = [...open].sort((a, b) => compareText(b.periodTo, a.periodTo) || compareText(a.key, b.key))
  for (const o of order) {
    const rest = left.get(o.tenancyId) ?? 0
    const offset = Math.min(rest, Math.max(0, -o.openCents), Math.max(0, o.laterPrepaymentCents ?? 0))
    if (offset <= 0) continue
    offsets.set(o.key, offset)
    left.set(o.tenancyId, rest - offset)
  }
  return open.map((o) => {
    const offset = offsets.get(o.key)
    return offset === undefined ? o : { ...o, rentArrearsOffsetCents: offset }
  })
}

type ClosedArchive = { period: PeriodKey; closedAt: string; sentAt: string | null; dispatches?: SettlementDispatch[]; settlement: unknown }

// Je Mietverhältnis die Summe der `balanceCents` seiner Mieterabrechnungen im Archivstück. Vorsichtig gelesen: Eine
// frühere Version kann es geschrieben haben (wie `balanceOf` in db/deposits.ts). `heating`: nur die Mieterabrechnungen der
// Heizkostenabrechnung, sonst nur die übrigen (wie `creditedByTenancy` in ledgerStatements.ts).
export function balancesIn(settlement: unknown, heating: boolean): Map<string, number> {
  const out = new Map<string, number>()
  const stand = openFrozen(settlement)
  if (stand === null) return out
  const statements: unknown = Reflect.get(stand, 'statements')
  if (!Array.isArray(statements)) return out
  for (const st of statements) {
    if (st === null || typeof st !== 'object') continue
    const id: unknown = Reflect.get(st, 'tenancyId')
    const cents: unknown = Reflect.get(st, 'balanceCents')
    if ((Reflect.get(st, 'scope') === 'heating') !== heating) continue
    if (typeof id !== 'string' || typeof cents !== 'number' || !Number.isSafeInteger(cents)) continue
    out.set(id, (out.get(id) ?? 0) + cents)
  }
  return out
}

// Je Mietverhältnis die Steuer im Saldo (`charge.balance.vatCents`, #316 S1-6b), nur wo der Stand sie trägt und sie nicht 0
// ist, und die Rechnungsnummer. N4: Mit Zeile im Archiv (`archive`) die geltende Rechnung, nur wenn der Stand ihr in jedem
// Betrag entspricht (`archivedInvoiceMaps`, dieselbe Regel wie Abrechnung und Anschreiben); sonst keine Nummer. Ohne Zeile
// im Archiv die Nummer im Stand (`invoice.number`, ab S1-7). Den Saldo selbst liest `balancesIn` (gleich
// `charge.balance.grossCents`, I4a). Ein Leser des eingefrorenen Stands über `openFrozen` (READERS in frozen-leser.test.ts).
export function invoiceFactsIn(settlement: unknown, heating: boolean, archive?: ReadonlyMap<string, ArchivedInvoice>): { vat: Map<string, number>; invoice: Map<string, string> } {
  const out = new Map<string, number>()
  const invoice = new Map<string, string>()
  const result = { vat: out, invoice }
  const stand = openFrozen(settlement)
  if (stand === null) return result
  const statements: unknown = Reflect.get(stand, 'statements')
  if (!Array.isArray(statements)) return result
  const current = archive && archive.size > 0 ? archivedInvoiceMaps(statements.filter((st: unknown) => st !== null && typeof st === 'object' && (Reflect.get(st, 'scope') === 'heating') === heating), archive).invoices : null
  for (const st of statements) {
    if (st === null || typeof st !== 'object') continue
    if ((Reflect.get(st, 'scope') === 'heating') !== heating) continue
    const id: unknown = Reflect.get(st, 'tenancyId')
    const inv: unknown = Reflect.get(st, 'invoice')
    const number: unknown = typeof id === 'string' && current?.has(id) ? current.get(id)?.number ?? null : inv !== null && typeof inv === 'object' ? Reflect.get(inv, 'number') : null
    if (typeof id === 'string' && typeof number === 'string' && number !== '') invoice.set(id, number)
    const charge: unknown = Reflect.get(st, 'charge')
    const balance: unknown = charge !== null && typeof charge === 'object' ? Reflect.get(charge, 'balance') : null
    const cents: unknown = balance !== null && typeof balance === 'object' ? Reflect.get(balance, 'vatCents') : null
    if (typeof id !== 'string' || typeof cents !== 'number' || !Number.isSafeInteger(cents) || cents === 0) continue
    out.set(id, (out.get(id) ?? 0) + cents)
  }
  return result
}

// „davon Umsatzsteuer“ je Zahlung (Plan E16): die Steuer des Ergebnisses im Verhältnis des kumulierten Gezahlten, so dass
// die Zahlung, die den Posten ausgleicht, genau den Rest der Steuer trägt (kein Restcent geht verloren). Jede Zahlung
// behält ihr Datum: Die Steuer der Nachzahlung entsteht mit der Zahlung, nicht mit der Abrechnung.
// Integrationsdurchsicht Geld S1-10, M3: Die Zahlungen zählen nach Datum (im Posten stehen zugeordnete vorn), mit
// Vorzeichen, und das Kumulierte gilt nur bis zum Ergebnis und nur in seiner Richtung: Steuer bis heute =
// round(begrenzt(kumuliert) × Steuer / Ergebnis). Was darüber hinaus gezahlt und zurückgezahlt wird, trägt keine Steuer,
// ebenso eine Zahlung gegen die Richtung des Ergebnisses (nach dem Wiederöffnen gilt das jeweils aktuelle Ergebnis; die
// Steuer der früheren Fassung regelt deren Berichtigung). Die Liste kommt in der Reihenfolge der Eingabe zurück.
export function paymentVat(dueCents: number, dueVatCents: number, payments: readonly { cents: number; date: string }[]): number[] {
  const out = payments.map(() => 0)
  if (dueCents === 0) return out
  const order = payments.map((p, i) => ({ p, i })).sort((x, y) => compareText(x.p.date, y.p.date) || x.i - y.i)
  const bounded = (cum: number) => (dueCents > 0 ? Math.min(Math.max(cum, 0), dueCents) : Math.max(Math.min(cum, 0), dueCents))
  const share = (part: number) => { const x = (part * dueVatCents) / dueCents; return Math.sign(x) * Math.round(Math.abs(x)) + 0 }
  let cum = 0
  let before = 0
  for (const { p, i } of order) {
    cum += p.cents
    const now = share(bounded(cum))
    out[i] = now - before
    before = now
  }
  return out
}

// Die Steuer der Zahlungen aus der Abrechnung je Mietverhältnis, deren Tag im Jahr liegt (#316, S1-6c, Durchsicht M2):
// Nachzahlung plus, ausgezahltes Guthaben minus, je Zahlung nach `paymentVat` (Plan E16). Die Steuerseite zählt sie zur
// vereinnahmten Steuer wie die Zahlung zu den Einnahmen (§ 11 Abs. 1 EStG). Nur Posten mit Steuer, nur Beträge ungleich 0.
export function settlementVatInYear(open: readonly (Pick<ClosedBalance, 'tenancyId' | 'dueCents' | 'dueVatCents'> & { payments: readonly ClaimPayment[] })[], year: number): Map<string, number> {
  const out = new Map<string, number>()
  for (const o of open) {
    if (o.dueVatCents === undefined) continue
    const vats = paymentVat(o.dueCents, o.dueVatCents, o.payments)
    o.payments.forEach((p, i) => {
      if (Number(p.date.slice(0, 4)) !== year) return
      out.set(o.tenancyId, (out.get(o.tenancyId) ?? 0) + (vats[i] ?? 0))
    })
  }
  for (const [k, v] of out) if (v === 0) out.delete(k)
  return out
}

// Saldo, Steuer und Nummer je Mieter aus einem Abschluss des Bestands, je Eintrag einmal gezogen, für beide Arten zugleich
// (#1084, db/standText.ts): Die offenen Posten lesen jeden Abschluss aller Objekte, und den ganzen Stand dafür
// einzufrieren und zu behalten kostete auf dem Messbestand `xl` rund eine halbe Sekunde. Ohne Archiv der Rechnungen, wie
// `invoiceFactsIn` ohne Archiv.
type ClosedFacts = { balances: ReadonlyMap<string, number>; invoice: { vat: ReadonlyMap<string, number>; invoice: ReadonlyMap<string, string> } }
const closedFactsOf = standExtract((stand): { object: ClosedFacts; heating: ClosedFacts } => ({
  object: { balances: balancesIn(stand, false), invoice: invoiceFactsIn(stand, false) },
  heating: { balances: balancesIn(stand, true), invoice: invoiceFactsIn(stand, true) },
}))

export function closedBalancesOf(input: {
  properties: readonly Pick<Property, 'id' | 'periodRules'>[]
  heatingPlants: readonly Pick<HeatingPlant, 'id' | 'propertyId' | 'periodStartMonth' | 'periodChanges' | 'separateSpans'>[]
  closed: readonly (ClosedArchive & { propertyId: string })[]
  closedHeating: readonly (ClosedArchive & { plantId: string })[]
  // Regel 3, je Schlüssel des Postens.
  laterPrepayments?: ReadonlyMap<string, number>
  // Schlüssel der Posten, auf die eine zugeordnete Zahlung zeigt (`designationKeysOf`): Sie bleiben auch mit Ergebnis 0
  // (Durchsicht des Zweigs, B4: wieder geöffnet und neu ausgeglichen, die Auszahlung von vorher gehört weiter dazu).
  designated?: ReadonlySet<string>
  // N4: das Archiv der ausgestellten Rechnungen; ohne die Angabe gilt die Nummer im Stand.
  issuedInvoices?: readonly ArchiveRow[]
  // Nachberechnungen (#1021), je Abrechnung die älteste zuerst
  supplements?: readonly SupplementArchive[]
  earlierClosings?: readonly EarlierClosing[]
}): SourcedBalance[] {
  const earlier = new Map<string, EarlierClosing[]>()
  for (const c of input.earlierClosings ?? []) earlier.set(`${c.owner}|${c.period}`, [...(earlier.get(`${c.owner}|${c.period}`) ?? []), c])
  const firstDays = (about: string, tenancyId: string): Pick<ClosedBalance, 'firstClosedOn' | 'firstSentAt'> => {
    const own = (earlier.get(about) ?? []).filter((c) => c.tenancyIds.includes(tenancyId))
    const closed = own.map((c) => dayOfStamp(c.closedAt)).sort(compareText)[0]
    const sent = own.flatMap((c) => tenantSentAt(c, tenancyId) ?? []).sort(compareText)[0]
    return { ...(closed === undefined ? {} : { firstClosedOn: closed }), ...(sent === undefined ? {} : { firstSentAt: sent }) }
  }
  const out: SourcedBalance[] = []
  const archiveOf = (propertyId: string, period: string, plantId: string | null): Map<string, ArchivedInvoice> | undefined =>
    input.issuedInvoices === undefined ? undefined : archiveFromRows(input.issuedInvoices, propertyId, period, plantId)
  const rulesOfProperty = (id: string) => rulesOf(input.properties.find((p) => p.id === id))
  const add = (owner: string, c: ClosedArchive, p: BillingPeriod, source: SettlementClaimSource) => {
    const heating = source.kind === 'heating'
    const archive = archiveOf(source.propertyId, c.period, source.kind === 'heating' ? source.plantId : null)
    const facts = closedFactsOf(c)
    // Mit Zeilen im Archiv entscheidet es über die Nummer; dafür braucht es den ganzen Stand.
    const { vat, invoice } = archive !== undefined && archive.size > 0 ? invoiceFactsIn(c.settlement, heating, archive) : heating ? facts.heating.invoice : facts.object.invoice
    for (const [tenancyId, cents] of heating ? facts.heating.balances : facts.object.balances) {
      const key = `${owner}|${c.period}|${tenancyId}`
      const later = input.laterPrepayments?.get(key) ?? 0
      if (cents === 0 && later <= 0 && !input.designated?.has(key)) continue
      const label = heating ? `Abrechnung Heizkosten ${periodLabel(p)}` : `Abrechnung ${periodLabel(p)}`
      out.push({
        key, tenancyId, label, periodTo: p.to, sentAt: tenantSentAt(c, tenancyId), closedOn: dayOfStamp(c.closedAt), dueCents: cents === 0 ? 0 : -cents, source,
        ...firstDays(`${owner}|${c.period}`, tenancyId),
        ...(later > 0 ? { laterPrepaymentCents: later } : {}),
        ...(input.designated?.has(key) ? { designatedPayment: true as const } : {}),
        ...(vat.has(tenancyId) ? { dueVatCents: -(vat.get(tenancyId) ?? 0) } : {}),
        ...(invoice.has(tenancyId) ? { invoiceNumber: invoice.get(tenancyId) ?? '' } : {}),
      })
    }
  }
  for (const c of input.closed) {
    const p = periodOfKey(rulesOfProperty(c.propertyId), c.period)
    if (p !== null) add(`objekt:${c.propertyId}`, c, p, { kind: 'property', propertyId: c.propertyId, period: c.period })
  }
  // Je Nachberechnung ein eigener Posten neben dem der Abrechnung, die ihren Saldo behält. Bestimmt wird er über ihre Nummer:
  // Gelöscht wird nur die letzte, und eine neu angelegte steht wieder an derselben Stelle.
  const numbers = new Map<string, number>()
  for (const c of input.supplements ?? []) {
    const p = periodOfKey(rulesOfProperty(c.propertyId), c.period)
    const about = `${c.propertyId}|${c.period}`
    const supplement = (numbers.get(about) ?? 0) + 1
    numbers.set(about, supplement)
    if (p === null) continue
    for (const { tenancyId, balanceCents } of c.stand.statements) {
      const key = `${supplementDesignation(c.propertyId, c.period, supplement)}|${tenancyId}`
      const designated = input.designated?.has(key) === true
      if (balanceCents === 0 && !designated) continue
      out.push({
        key, tenancyId, label: `Nachberechnung zur Abrechnung ${periodLabel(p)}${supplement > 1 ? ` (${supplement}.)` : ''}`, periodTo: p.to, sentAt: c.sentAt, closedOn: dayOfStamp(c.createdAt),
        dueCents: balanceCents === 0 ? 0 : -balanceCents, source: { kind: 'property', propertyId: c.propertyId, period: c.period, supplement }, supplement: true, ...(designated ? { designatedPayment: true as const } : {}),
      })
    }
  }
  // Eine Heizperiode zählt nur, solange sie getrennt abgerechnet wird (wie `depositStatements` in db/deposits.ts).
  for (const c of input.closedHeating) {
    const plant = input.heatingPlants.find((x) => x.id === c.plantId)
    if (!plant) continue
    const objectRules = rulesOfProperty(plant.propertyId)
    const h = periodOfKey(plantRules(plant, objectRules), c.period)
    if (h !== null && settledSeparately(plant, objectRules, h)) add(`anlage:${c.plantId}`, c, h, { kind: 'heating', plantId: c.plantId, propertyId: plant.propertyId, period: c.period })
  }
  return out
}

// Ein früherer Abschluss (Verlauf nach dem Wiederöffnen), nur mit seinen Tagen und den Mietern, die damals eine Abrechnung
// bekamen: Seitdem gibt es die Forderung (#1336). Beträge daraus zählen nie (Regel 1). `owner` wie im Schlüssel des Postens.
export type EarlierClosing = { owner: string; period: PeriodKey; closedAt: string; sentAt: string | null; dispatches?: SettlementDispatch[]; tenancyIds: string[] }
type SupplementArchive = { propertyId: string; period: PeriodKey; createdAt: string; sentAt: string | null; stand: Pick<SupplementStand, 'statements'> }
// `objekt:<Objekt>|supplement-<Nummer>|<Zeitraum>`: Die Bedingung der Spalte (`objekt:…|JJJJ-MM`) gilt auch dafür, und sortiert
// steht der Posten nach dem der Abrechnung.
export const supplementDesignation = (propertyId: string, period: string, supplement: number): string => `objekt:${propertyId}|supplement-${supplement}|${period}`
export const SETTLEMENT_DESIGNATION = /^(objekt|anlage):[^|]+\|\d{4}-\d{2}$|^objekt:[^|]+\|supplement-[1-9]\d*\|\d{4}-\d{2}$/
export const supplementNumberOf = (part: string | undefined): number | null => { const m = /^supplement-([1-9]\d*)$/.exec(part ?? ''); return m ? Number(m[1]) : null }

type SettlementPayment = Pick<Payment, 'id' | 'tenancyId' | 'date' | 'amountCents' | 'kind'> & Partial<Pick<Payment, 'designatedSettlement'>>

// Die Schlüssel der Posten, auf die eine Zahlung der Art „Abrechnung“ mit Zuordnung zeigt (für `closedBalancesOf`).
export const designationKeysOf = (payments: readonly SettlementPayment[]): Set<string> =>
  new Set(payments.flatMap((p) => (p.kind === 'settlement' && p.amountCents !== 0 && p.designatedSettlement ? [`${p.designatedSettlement}|${p.tenancyId}`] : [])))

// Der Schlüssel, mit dem eine Zahlung eine Abrechnung bestimmt (`Payment.designatedSettlement`): der Schlüssel des
// Postens ohne Mietverhältnis, also `objekt:<Objekt>|<Zeitraum>` bzw. `anlage:<Anlage>|<Heizperiode>`.
export const designationOf = (b: Pick<ClosedBalance, 'key' | 'tenancyId'>): string => b.key.slice(0, b.key.length - b.tenancyId.length - 1)

const earliest = (...days: (string | null | undefined)[]): string => days.filter((d) => d !== null && d !== undefined).sort(compareText)[0] ?? ''
// Seit wann Mietfuchs den Posten kennt: der erste Abschluss bzw. das Anlegen der Nachberechnung.
const knownSince = (o: ClosedBalance): string => earliest(o.closedOn, o.firstClosedOn)
// Seit wann es die Forderung gibt: Fällig wird sie mit dem Zugang der Abrechnung (BGH, Urteil vom 28.05.2008, VIII ZR 261/07).
// Dafür steht der Versand; ohne Datum oder bei früherem Abschluss der Abschluss. Oft ist außerhalb verschickt und hier später
// abgeschlossen.
const existsSince = (o: ClosedBalance): string => earliest(knownSince(o), o.sentAt, o.firstSentAt)
// Die Reihenfolge, in der eine Zahlung ohne Bestimmung tilgt, **eine Regel für Abrechnung, Heizkostenabrechnung und
// Nachberechnung** (#1021, #1336):
// 1. was beim Eingang schon abgeschlossen war, das früher Entstandene zuerst (§ 366 Abs. 2 BGB: die fällige Schuld, unter gleichen
//    die ältere),
// 2. was da schon versandt war, hier aber erst später abgeschlossen wurde. Rechtlich stünde es bei 1. Dahinter steht es, damit ein
//    nachgetragener Abschluss eine schon bezahlte Abrechnung nicht wieder öffnet; anders ordnet die Bestimmung an der Zahlung.
// 3. was es noch nicht gab (vorausgezahlt oder überzahlt).
// Bei 2 und 3 das zuerst Abgeschlossene zuerst: So stellt sich ein neuer Posten hinten an. Entstanden mehrere am selben Tag (die
// Einrichtung mit allen Jahren), entscheidet das Ende des Zeitraums.
function repaymentOrder<O extends ClosedBalance>(open: readonly O[], date: string): O[] {
  return open.map((o) => {
    const [known, exists] = [knownSince(o), existsSince(o)]
    const rank = compareText(known, date) <= 0 ? 1 : compareText(exists, date) <= 0 ? 2 : 3
    return { o, rank, since: rank === 1 ? exists : known }
  }).sort((a, b) => a.rank - b.rank || compareText(a.since, b.since) || compareText(a.o.periodTo, b.o.periodTo) || compareText(a.o.key, b.o.key)).map((x) => x.o)
}

export type UnassignedPart = ClaimPayment & { tenancyId: string }

// Regel 2: der offene Rest je Abrechnung, die angerechneten Teile jeder Zahlung und der Rest, der keiner Abrechnung
// zuzuordnen ist. Jede Zahlung zählt genau einmal: Summe ihrer Teile plus Rest gleich ihrem Betrag.
// **Bestimmung des Mieters zuerst** (§ 366 Abs. 1 BGB, Durchsicht M1): Eine Zahlung, die für eine Abrechnung bestimmt ist
// (`designatedSettlement`), zählt ganz bei deren Posten dieses Mietverhältnisses, in jeder Richtung (Regel 2); sie
// tilgt nie still einen anderen Posten, und zu viel Gezahltes ist dort zu erstatten bzw. zurückzufordern. Erst danach tilgen die
// Zahlungen ohne Bestimmung nach § 366 Abs. 2 BGB (`repaymentOrder`). Gibt es den bestimmten Posten nicht
// (wieder geöffnet, Zeitraum gelöscht, anderes Mietverhältnis), gilt die Zahlung als unbestimmt (`stale`).
export function settlementLedgerOf<B extends ClosedBalance>(balances: readonly B[], payments: readonly SettlementPayment[]): {
  open: (B & { openCents: number; payments: ClaimPayment[] })[]
  unassigned: UnassignedPart[]
  stale: { paymentId: string; designatedSettlement: string }[]
} {
  // Je Posten zwei Seiten (#790, dritte Durchsicht M1): was der Mieter noch zahlen kann (die Nachzahlung) und was der
  // Vermieter noch auszahlen kann (das Guthaben und die nachgezahlten Vorauszahlungen, Regel 3). Eine Zahlung des Mieters
  // tilgt nur die erste, eine Auszahlung nur die zweite; offen ist der Unterschied. So wechselt der Rest das Vorzeichen,
  // wenn der Mieter die ganze Nachzahlung zahlt und die Vorauszahlung dazu (der Vermieter schuldet sie dann), und ohne
  // Regel 3 bleibt alles wie vorher.
  const open = balances.map((b) => ({ ...b, openCents: b.dueCents - (b.laterPrepaymentCents ?? 0), payments: [] as ClaimPayment[] }))
  const room = new Map(open.map((o) => [o, { byTenant: Math.max(0, o.dueCents), toTenant: Math.max(0, -o.dueCents) + (o.laterPrepaymentCents ?? 0) }]))
  const byTenancy = new Map<string, typeof open>()
  for (const o of open) byTenancy.set(o.tenancyId, [...(byTenancy.get(o.tenancyId) ?? []), o])
  const byKey = new Map(open.map((o) => [o.key, o]))
  const settlementPayments = payments.filter((p) => p.kind === 'settlement' && p.amountCents !== 0)
    .sort((a, b) => compareText(a.date, b.date) || compareText(a.id, b.id))
  const unassigned: UnassignedPart[] = []
  const stale: { paymentId: string; designatedSettlement: string }[] = []
  // Ein Teil einer Zahlung beim Posten; ein zweiter Teil derselben Zahlung kommt zum ersten.
  const book = (o: (typeof open)[number], p: SettlementPayment, cents: number) => {
    o.openCents -= cents
    const part = o.payments.find((x) => x.paymentId === p.id)
    if (part) part.cents += cents
    else o.payments.push({ paymentId: p.id, date: p.date, cents })
  }
  const take = (o: (typeof open)[number], p: SettlementPayment, sign: number, rest: number): number => {
    const r = room.get(o)
    if (r === undefined) return rest
    const cents = Math.min(rest, sign > 0 ? r.byTenant : r.toTenant)
    if (cents === 0) return rest
    if (sign > 0) r.byTenant -= cents
    else r.toTenant -= cents
    book(o, p, sign * cents)
    return rest - cents
  }
  const undesignated: SettlementPayment[] = []
  // Eine zugeordnete Zahlung zählt immer ganz bei ihrem Posten, in jeder Richtung (Durchsicht des Zweigs, B1): Sie ist
  // ausdrücklich für diese Abrechnung bestimmt (§ 366 Abs. 1 BGB). Wurde die Abrechnung danach wieder geöffnet und ergab
  // ein kleineres oder umgekehrtes Ergebnis, wechselt der Rest das Vorzeichen: Ein zu viel ausgezahltes Guthaben ist
  // zurückzufordern, eine zu viel gezahlte Nachzahlung zu erstatten. Nichts davon steht als nicht zugeordnet da.
  const designatedSum = new Map<(typeof open)[number], { byTenant: number; toTenant: number }>()
  for (const p of settlementPayments) {
    const d = p.designatedSettlement
    if (d === undefined || d === null) { undesignated.push(p); continue }
    const o = byKey.get(`${d}|${p.tenancyId}`)
    if (o === undefined) { stale.push({ paymentId: p.id, designatedSettlement: d }); undesignated.push(p); continue }
    book(o, p, p.amountCents)
    const sum = designatedSum.get(o) ?? { byTenant: 0, toTenant: 0 }
    if (p.amountCents > 0) sum.byTenant += p.amountCents
    else sum.toTenant -= p.amountCents
    designatedSum.set(o, sum)
  }
  // Was danach noch je Seite zu tilgen bleibt, für die Zahlungen ohne Zuordnung: aus den Summen, also unabhängig von der
  // Reihenfolge. Geht eine Seite unter null, gehört das der anderen (der Rest hat das Vorzeichen gewechselt).
  for (const [o, sum] of designatedSum) {
    const r = room.get(o)
    if (r === undefined) continue
    let by = r.byTenant - sum.byTenant
    let to = r.toTenant - sum.toTenant
    if (by < 0) { to -= by; by = 0 }
    if (to < 0) { by -= to; to = 0 }
    r.byTenant = by
    r.toTenant = to
  }
  for (const p of undesignated) {
    const sign = Math.sign(p.amountCents)
    let rest = Math.abs(p.amountCents)
    for (const o of repaymentOrder((byTenancy.get(p.tenancyId) ?? []).filter((x) => compareText(x.periodTo, p.date) < 0), p.date)) {
      if (rest === 0) break
      rest = take(o, p, sign, rest)
    }
    if (rest > 0) unassigned.push({ paymentId: p.id, tenancyId: p.tenancyId, date: p.date, cents: sign * rest })
  }
  return { open, unassigned, stale }
}

// Nur der offene Rest, für den Vorschlag im Kontoauszug.
export function openSettlementsOf<B extends ClosedBalance>(balances: readonly B[], payments: readonly SettlementPayment[]): (B & { openCents: number })[] {
  return settlementLedgerOf(balances, payments).open
}

// Aus dem ganzen Bestand (Abschlüsse beider Arten, alle Zahlungen): was `GET /api/settlement-claims`, das Cockpit und der
// Kontoauszug lesen. Ausdrücklich die Abschlüsse der Datenbank, nie die Live-Berechnung.
export function claimsOfStock(stock: {
  properties: readonly Pick<Property, 'id' | 'periodRules'>[]
  heatingPlants: readonly Pick<HeatingPlant, 'id' | 'propertyId' | 'periodStartMonth' | 'periodChanges' | 'separateSpans'>[]
  closedSettlements: readonly (ClosedArchive & { propertyId: string })[]
  closedHeatingSettlements: readonly (ClosedArchive & { plantId: string })[]
  payments: readonly SettlementPayment[]
  // Regel 3 (index.ts, `laterPrepaymentsOfStock`); ohne die Angabe keine.
  laterPrepayments?: ReadonlyMap<string, number>
  issuedInvoices?: readonly ArchiveRow[]
  supplements?: readonly SupplementArchive[]
  earlierClosings?: readonly EarlierClosing[]
}) {
  return settlementLedgerOf(closedBalancesOf({
    properties: stock.properties,
    heatingPlants: stock.heatingPlants,
    closed: stock.closedSettlements,
    closedHeating: stock.closedHeatingSettlements,
    ...(stock.laterPrepayments ? { laterPrepayments: stock.laterPrepayments } : {}),
    designated: designationKeysOf(stock.payments),
    ...(stock.issuedInvoices ? { issuedInvoices: stock.issuedInvoices } : {}),
    ...(stock.supplements ? { supplements: stock.supplements } : {}),
    ...(stock.earlierClosings ? { earlierClosings: stock.earlierClosings } : {}),
  }), stock.payments)
}

// Die Antwort von `GET /api/settlement-claims` für ein Objekt: die Posten seiner Abschlüsse (auch der getrennten
// Heizkostenabrechnung seiner Anlagen) mit Namen, dazu die nicht zugeordneten Teile von Zahlungen seiner Mietverhältnisse.
// Sortiert nach Ende des Zeitraums (jüngste zuerst), dann Wohnung und Mieter.
// `ledger`: `claimsOfStock` desselben Bestands, wenn der Aufrufer es schon hat (#1079: die Übersicht aller Objekte fragt
// je Objekt, und jedes Mal über alle Abschlüsse und Zahlungen der Installation zu rechnen, kostete bei 50 Objekten
// Sekunden). Es wird nur gelesen.
export function settlementClaimsView(stock: Parameters<typeof claimsOfStock>[0] & {
  tenancies: readonly Pick<Tenancy, 'id' | 'unitId' | 'tenantName' | 'end'>[]
  units: readonly Pick<Unit, 'id' | 'name' | 'propertyId'>[]
  // #790, vierte Durchsicht S3: mahnfähiger Rückstand heute je Mietverhältnis (index.ts, `rentArrearsOfStock`)
  rentArrears?: ReadonlyMap<string, number>
}, propertyId: string, ledger: ReturnType<typeof claimsOfStock> = claimsOfStock(stock)): SettlementClaims {
  const unitOf = new Map(stock.units.map((u) => [u.id, u]))
  const tenancyOf = new Map(stock.tenancies.map((t) => [t.id, t]))
  const names = (tenancyId: string) => {
    const t = tenancyOf.get(tenancyId)
    return { tenantName: t?.tenantName ?? '', unitName: (t && unitOf.get(t.unitId)?.name) ?? '', tenancyEnd: t?.end ?? null, propertyId: t ? unitOf.get(t.unitId)?.propertyId ?? null : null }
  }
  const { open, unassigned, stale } = ledger
  const claims: SettlementClaim[] = open.filter((o) => o.source.propertyId === propertyId && tenancyOf.has(o.tenancyId)).map((o) => {
    const n = names(o.tenancyId)
    // #316, S1-6b: „davon Umsatzsteuer“ je Zahlung und im offenen Rest, nur bei einem Stand mit Steuer.
    const vats = o.dueVatCents === undefined ? null : paymentVat(o.dueCents, o.dueVatCents, o.payments)
    const payments = vats === null ? o.payments : o.payments.map((p, i) => ({ ...p, vatCents: vats[i] ?? 0 }))
    return {
      key: o.key, designation: designationOf(o), tenancyId: o.tenancyId, tenantName: n.tenantName, unitName: n.unitName, tenancyEnd: n.tenancyEnd, label: o.label,
      source: o.source, periodTo: o.periodTo, sentAt: o.sentAt, closedOn: o.closedOn, dueCents: o.dueCents,
      ...(o.laterPrepaymentCents !== undefined ? { laterPrepaymentCents: o.laterPrepaymentCents } : {}), openCents: o.openCents, payments,
      ...(o.designatedPayment ? { designatedPayment: true as const } : {}),
      ...(o.dueVatCents === undefined || vats === null ? {} : { dueVatCents: o.dueVatCents, openVatCents: o.dueVatCents - vats.reduce((a, v) => a + v, 0) }),
      ...(o.invoiceNumber === undefined ? {} : { invoiceNumber: o.invoiceNumber }),
    }
  }).sort((a, b) => compareText(b.periodTo, a.periodTo) || compareText(a.unitName, b.unitName) || compareText(a.tenantName, b.tenantName) || compareText(a.key, b.key))
  // #790, vierte Durchsicht S3: der Ausgleich mit dem Rückstand im Mietkonto (`withArrearsOffsets`).
  const offset = new Map(withArrearsOffsets(claims, stock.rentArrears ?? new Map()).flatMap((c) => c.rentArrearsOffsetCents ? [[c.key, c.rentArrearsOffsetCents] as const] : []))
  for (const c of claims) {
    const cents = offset.get(c.key)
    if (cents !== undefined) c.rentArrearsOffsetCents = cents
  }
  const rest: UnassignedSettlementPayment[] = unassigned.flatMap((u) => {
    const n = names(u.tenancyId)
    return n.propertyId === propertyId ? [{ paymentId: u.paymentId, tenancyId: u.tenancyId, tenantName: n.tenantName, unitName: n.unitName, date: u.date, cents: u.cents }] : []
  })
  if (stale.length === 0) return { claims, unassigned: rest, staleDesignations: [] }
  const paymentTenancy = new Map(stock.payments.map((p) => [p.id, p.tenancyId]))
  const staleHere = stale.filter((x) => names(paymentTenancy.get(x.paymentId) ?? '').propertyId === propertyId)
  return { claims, unassigned: rest, staleDesignations: staleHere }
}
