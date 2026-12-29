// Kontoauszug in der Datenbank (#188): den Bestand lesen, gegen den bank/importPlan.ts plant, und den Plan schreiben.

import { eq, inArray, isNull, sql } from 'drizzle-orm'
import type { Database, Executor } from './client.ts'
import {
  bankAccounts, bankDays, bankImports, bankOpenLines, bankRefusedStatements, bankTransactionLinks, bankTransactions, payments, properties, settings, tenancies, tenancyPayers, units,
} from './schema.ts'
import { normalizeIban } from '../bank/statement.ts'
import { candidateOf, coverageOf, foreignDaysOf, openDaysOf, openPeriod, withBalancesOf, type Coverage } from '../bank/coverage.ts'
import { duplicatesOf } from '../bank/duplicates.ts'
import type { BankAccount, BankImport, BankStock } from '../bank/model.ts'
import type { ImportWrite } from '../bank/importPlan.ts'
import type { LinkWrite, SetAsideReason } from '../bank/linkPlan.ts'
import { monthInPurpose } from '../bank/purposeMonth.ts'
import { namesReturn } from '../bank/returns.ts'
import { ibanHits, linkedCents, lookupTenancy, openCents, suggestWithSettlement, type MatchContext, type Suggestion } from '../bank/match.ts'
import type { BankTransaction } from '../bank/model.ts'
import { claimsInPurpose } from '../bank/purposeClaims.ts'
import type { BankDuplicates, BankLinkView, BankNoSuggestion, BankForeignDay, BankOpenDays, BankOpenLineInfo, BankPayerView, BankRefusedInfo, BankTransactionView as SharedTransactionView } from '../../../shared/types.ts'
import { compareText } from '../apportion.ts'
import { retitleCurrentGroup } from './journal.ts'
import { readDepositEntries } from './read.ts'
import { readPayments } from './readable.ts'
import { readDay } from '../readableDays.ts'
import { offsetPaymentIds } from './letterOffsets.ts'
import { insertEntityIn } from './repository.ts'
import { keepingArrears } from './rentElsewhere.ts'
import { insertDepositEntriesIn, removeDepositEntry } from './deposits.ts'
import { handOverProblem, handOverQuestion } from '../../../shared/archive.ts'
import { DEPOSIT_WAY } from '../../../shared/tenancyMenu.ts'

export class BankError extends Error {
  status: 400 | 404 | 409
  constructor(status: 400 | 404 | 409, message: string) {
    super(message)
    this.status = status
  }
}

export const RENTAL_CONFIRM_TEXT = 'Ab jetzt wird jeder Umsatz dieses Kontos einzeln gespeichert, auch ein privater.'
export const IMPORT_LINKED_TEXT = 'Zu diesem Auszug sind schon Zahlungen gebucht. Lösen Sie zuerst die Zuordnungen.'

// SQLite nimmt höchstens 32.766 Werte je Anweisung; ein Umsatz hat 19 Spalten.
const CHUNK = 500
async function insertChunked<T>(rows: readonly T[], insert: (part: T[]) => Promise<unknown>): Promise<void> {
  for (let i = 0; i < rows.length; i += CHUNK) await insert(rows.slice(i, i + CHUNK))
}

// Schreibt einen geplanten Import (bank/importPlan.ts) in einer Transaktion. Geprüft hat der Plan; hier wird nur
// geschrieben, in der Reihenfolge der Fremdschlüssel.
export async function applyBankImport(db: Database, writes: ImportWrite): Promise<void> {
  await db.transaction(async (tx) => {
    await insertChunked(writes.accounts, (rows) => tx.insert(bankAccounts).values(rows))
    await insertChunked(writes.imports, (rows) => tx.insert(bankImports).values(rows))
    await insertChunked(writes.days, (rows) => tx.insert(bankDays).values(rows).onConflictDoUpdate({
      target: [bankDays.accountId, bankDays.date, bankDays.importId],
      set: { entryCount: sql`${bankDays.entryCount} + excluded.entry_count`, creditCents: sql`${bankDays.creditCents} + excluded.credit_cents`, debitCents: sql`${bankDays.debitCents} + excluded.debit_cents` },
    }))
    await insertChunked(writes.transactions, (rows) => tx.insert(bankTransactions).values(rows))
    for (const r of writes.replaced) {
      await tx.delete(bankTransactions).where(eq(bankTransactions.id, r.removeId))
      await insertChunked(r.parts, (rows) => tx.insert(bankTransactions).values(rows))
    }
    for (let i = 0; i < writes.openLines.removeIds.length; i += CHUNK) await tx.delete(bankOpenLines).where(inArray(bankOpenLines.id, writes.openLines.removeIds.slice(i, i + CHUNK)))
    await insertChunked(writes.openLines.add, (rows) => tx.insert(bankOpenLines).values(rows))
    if (writes.refused) {
      if (writes.refused.removeIds.length > 0) await tx.delete(bankRefusedStatements).where(inArray(bankRefusedStatements.id, writes.refused.removeIds))
      await insertChunked(writes.refused.add, (rows) => tx.insert(bankRefusedStatements).values(rows))
    }
    await insertChunked(writes.payers, (rows) => tx.insert(tenancyPayers).values(rows))
  })
}

export type BankAccountView = BankAccount & { coverage: Coverage | null; openDays?: BankOpenDays; foreignDays?: BankForeignDay[]; duplicates?: BankDuplicates[]; openLines?: BankOpenLineInfo[]; refused?: BankRefusedInfo[]; imports: BankImport[] }

export async function readBankAccounts(db: Executor): Promise<BankAccountView[]> {
  const [accounts, imports, days, transactions, links, openLines, refusals] = await Promise.all([
    db.select().from(bankAccounts).orderBy(INSERTION_ORDER),
    db.select().from(bankImports).orderBy(bankImports.fromDate, bankImports.toDate),
    db.select().from(bankDays),
    db.select().from(bankTransactions).orderBy(INSERTION_ORDER),
    db.select().from(bankTransactionLinks),
    db.select().from(bankOpenLines).where(isNull(bankOpenLines.sameAsImportId)).orderBy(bankOpenLines.bookingDate, INSERTION_ORDER),
    db.select().from(bankRefusedStatements).orderBy(bankRefusedStatements.fromDate, bankRefusedStatements.toDate, INSERTION_ORDER),
  ])
  return accounts.map((a) => {
    const own = imports.filter((i) => i.accountId === a.id)
    const duplicates = duplicatesOf(a.id, { imports, days, transactions, links })
    const open = openLines.filter((o) => o.accountId === a.id).map((o) => ({ id: o.id, bookingDate: o.bookingDate, amountCents: o.amountCents, count: o.lineCount, fileName: o.fileName }))
    const balanced = withBalancesOf(own)
    const refused = refusals.filter((r) => r.accountId === a.id).flatMap(({ accountId: _, ...r }) => {
      const open = openPeriod(r, balanced)
      return open ? [{ ...r, ...open }] : []
    })
    const ownDays = days.filter((d) => d.accountId === a.id)
    const openDays = openDaysOf(own, new Set(ownDays.map((d) => d.date)))
    const foreignDays = foreignDaysOf(own)
    // Wozu schon die Meldung über doppelte Umsätze spricht (#1324), dazu sagt die Aussage über die Salden nichts Zweites (#1384)
    const ownTransactions = transactions.filter((t) => t.accountId === a.id)
    const said = coverageOf(own, ownDays, new Set(duplicates.map((d) => d.importId)), ownTransactions)
    // Der Anhaltspunkt zur Differenz braucht die Umsätze selbst, nicht nur die Tagessummen
    const candidate = said && 'unbalanced' in said ? said.unbalanced.candidate ?? candidateOf(said.unbalanced, ownTransactions) : undefined
    const coverage = said && 'unbalanced' in said && candidate ? { ...said, unbalanced: { ...said.unbalanced, candidate } } : said
    return { ...a, coverage, ...(openDays ? { openDays } : {}), ...(foreignDays.length > 0 ? { foreignDays } : {}), ...(duplicates.length > 0 ? { duplicates } : {}), ...(open.length > 0 ? { openLines: open } : {}), ...(refused.length > 0 ? { refused } : {}), imports: own }
  })
}

// Bezeichnung und Art eines Kontos. „Nur für die Vermietung“ verlangt die ausdrückliche Bestätigung und gilt für
// künftige Importe; was vorher als privat nur in die Tagessumme ging, bleibt dort.
export async function updateBankAccount(db: Database, id: string, body: Record<string, unknown>, now: string): Promise<BankAccount> {
  const [current] = await db.select().from(bankAccounts).where(eq(bankAccounts.id, id))
  if (!current) throw new BankError(404, 'Dieses Konto gibt es nicht mehr. Bitte laden Sie die Seite neu.')
  const next = { ...current }
  if (body.label !== undefined) {
    const label = typeof body.label === 'string' ? body.label.trim() : ''
    if (label === '' || label.length > 100) throw new BankError(400, 'Bitte geben Sie dem Konto eine Bezeichnung mit höchstens 100 Zeichen.')
    next.label = label
  }
  if (body.kind !== undefined) {
    if (body.kind !== 'mixed' && body.kind !== 'rental') throw new BankError(400, 'Ein Konto ist ein Mischkonto oder nur für die Vermietung.')
    if (body.kind === 'rental' && current.kind !== 'rental') {
      if (body.confirm !== true) throw new BankError(400, `${RENTAL_CONFIRM_TEXT} Bitte bestätigen Sie das.`)
      next.rentalConfirmedAt = now
    }
    if (body.kind === 'mixed') next.rentalConfirmedAt = null
    next.kind = body.kind
  }
  await db.update(bankAccounts).set({ label: next.label, kind: next.kind, rentalConfirmedAt: next.rentalConfirmedAt }).where(eq(bankAccounts.id, id))
  return next
}

// Nimmt einen Import zurück: seine Tage und Umsätze fallen mit ihm (CASCADE), danach lässt sich der Auszug neu
// einlesen. Nicht, solange ein Umsatz daraus zugeordnet ist: Die Zahlung bliebe, und der Umsatz fehlte.
export async function removeBankImport(db: Database, id: string): Promise<void> {
  await db.transaction(async (tx) => {
    const [found] = await tx.select({ id: bankImports.id, accountId: bankImports.accountId }).from(bankImports).where(eq(bankImports.id, id))
    if (!found) throw new BankError(404, 'Diesen Import gibt es nicht mehr. Bitte laden Sie die Seite neu.')
    const transactionIds = (await tx.select({ id: bankTransactions.id }).from(bankTransactions).where(eq(bankTransactions.importId, id))).map((t) => t.id)
    for (let i = 0; i < transactionIds.length; i += CHUNK) {
      const linked = await tx.select({ id: bankTransactionLinks.id }).from(bankTransactionLinks)
        .where(inArray(bankTransactionLinks.transactionId, transactionIds.slice(i, i + CHUNK))).limit(1)
      if (linked.length > 0) throw new BankError(409, IMPORT_LINKED_TEXT)
    }
    // Brachte er zu einem Tag Umsätze, kann darunter eine Buchung in fremder Währung in Euro gewesen sein: Der erledigte Hinweis
    // eines anderen Imports geht wieder auf (#1387)
    const dates = new Set((await tx.select({ date: bankDays.date }).from(bankDays).where(eq(bankDays.importId, id))).map((d) => d.date))
    await tx.delete(bankImports).where(eq(bankImports.id, id))
    await markForeignDays(tx, found.accountId, (day) => dates.has(day), false)
  })
}

// Den Hinweis auf einen abgelehnten Auszug (#1409) erledigen: für den, der die Tage anders eingelesen hat oder nicht braucht.
export async function removeRefusedStatement(db: Database, id: string): Promise<void> {
  const removed = await db.delete(bankRefusedStatements).where(eq(bankRefusedStatements.id, id)).returning({ id: bankRefusedStatements.id })
  if (removed.length === 0) throw new BankError(404, 'Diesen Hinweis gibt es nicht mehr. Bitte laden Sie die Seite neu.')
}

// Entfernt ein Konto, an dem kein Import mehr hängt (#764). Tage und Umsätze gehören immer zu einem Import; ohne ihn gibt es
// keine, also auch keine Zuordnung, die verwaiste. Das Zurücknehmen des letzten Imports lässt das Konto stehen.
export const ACCOUNT_IMPORTS_TEXT = 'An diesem Konto hängen noch eingelesene Auszüge. Nehmen Sie zuerst alle Importe mit „Zurücknehmen …“ zurück.'
export async function removeBankAccount(db: Database, id: string): Promise<void> {
  await db.transaction(async (tx) => {
    const [found] = await tx.select({ id: bankAccounts.id }).from(bankAccounts).where(eq(bankAccounts.id, id))
    if (!found) throw new BankError(404, 'Dieses Konto gibt es nicht mehr. Bitte laden Sie die Seite neu.')
    const [attached] = await tx.select({ id: bankImports.id }).from(bankImports).where(eq(bankImports.accountId, id)).limit(1)
    if (attached) throw new BankError(409, ACCOUNT_IMPORTS_TEXT)
    await tx.delete(bankAccounts).where(eq(bankAccounts.id, id))
  })
}

const INSERTION_ORDER = sql`rowid`

// Gemerkte Zahler für die Karte im Mietkonto im Reiter „Kontoauszug“, je Mietverhältnis in der Reihenfolge des Merkens.
export async function readTenancyPayers(db: Executor): Promise<BankPayerView[]> {
  const rows = await db.select().from(tenancyPayers).orderBy(INSERTION_ORDER)
  return rows.map((p) => ({ id: p.id, tenancyId: p.tenancyId, iban: normalizeIban(p.iban), name: p.name }))
}

// Einen gemerkten Zahler vergessen: Das nächste Einlesen fragt bei seiner IBAN wieder nach (auf einem Mischkonto
// bleibt ein privater Eingang dann wieder nur in der Tagessumme). Gespeicherte Umsätze und Zuordnungen bleiben.
export async function removeTenancyPayer(db: Database, id: string): Promise<void> {
  const removed = await db.delete(tenancyPayers).where(eq(tenancyPayers.id, id)).returning({ id: tenancyPayers.id })
  if (removed.length === 0) throw new BankError(404, 'Diesen gemerkten Zahler gibt es nicht mehr. Bitte laden Sie die Seite neu.')
}

const ibanSet = (values: readonly (string | null)[]): string[] =>
  [...new Set(values.filter((v): v is string => v !== null && v.trim() !== '').map(normalizeIban))]

export async function readBankStock(db: Executor): Promise<BankStock> {
  const [accounts, imports, days, transactions, links, openLines, refused, payers, tenancyRows, settingRows, propertyRows] = await Promise.all([
    db.select().from(bankAccounts).orderBy(INSERTION_ORDER),
    db.select().from(bankImports).orderBy(INSERTION_ORDER),
    db.select().from(bankDays).orderBy(bankDays.accountId, bankDays.date),
    db.select().from(bankTransactions).orderBy(INSERTION_ORDER),
    db.select().from(bankTransactionLinks).orderBy(INSERTION_ORDER),
    db.select().from(bankOpenLines).orderBy(INSERTION_ORDER),
    db.select().from(bankRefusedStatements).orderBy(INSERTION_ORDER),
    db.select().from(tenancyPayers).orderBy(INSERTION_ORDER),
    db.select({ id: tenancies.id, iban: tenancies.iban }).from(tenancies).orderBy(INSERTION_ORDER),
    db.select({ iban: settings.iban }).from(settings),
    db.select({ iban: properties.iban }).from(properties),
  ])
  return {
    accounts,
    imports,
    days,
    transactions,
    links,
    openLines,
    refused,
    payers: payers.map((p) => ({ ...p, iban: normalizeIban(p.iban) })),
    tenancyIbans: tenancyRows.flatMap((t) => (t.iban && t.iban.trim() !== '' ? [{ tenancyId: t.id, iban: normalizeIban(t.iban) }] : [])),
    ownIbans: ibanSet([...settingRows.map((s) => s.iban), ...propertyRows.map((p) => p.iban)]),
  }
}

// ---------- Zuordnen und Buchen (Teil 2) ----------

export type BankTransactionView = BankTransaction & SharedTransactionView

// Umsätze mit offenem Rest, Verknüpfungen und Vorschlag, dazu der Zusammenhang, gegen den geplant wird. Das Monats-Soll,
// das Mietkonto und die offenen Beträge der Abrechnungen (#308) kommen von außen (index.ts), hier wird nichts davon neu
// gerechnet.
export async function readBankState(db: Executor, ledger: Pick<MatchContext, 'monthlySollCents' | 'monthlyParkingCents' | 'openSettlements' | 'rentAccount' | 'monthChangesNothing' | 'openTenantClaims'>, blocked: ReadonlySet<string> = new Set()): Promise<{ ctx: MatchContext; views: BankTransactionView[] }> {
  const stock = await readBankStock(db)
  const [tenancyRows, paymentList, deposits, offsets] = await Promise.all([
    db.select({ id: tenancies.id, iban: tenancies.iban, start: tenancies.start, end: tenancies.end, depositCents: tenancies.depositCents, depositStatus: tenancies.depositStatus, depositForm: tenancies.depositForm, archivedOn: properties.archivedOn, archiveReason: properties.archiveReason }).from(tenancies)
      .innerJoin(units, eq(tenancies.unitId, units.id)).innerJoin(properties, eq(units.propertyId, properties.id)).orderBy(sql`${tenancies}.rowid`),
    readPayments(db),
    readDepositEntries(db),
    offsetPaymentIds(db),
  ])
  const paymentById = new Map(paymentList.map((p) => [p.id, p]))
  const depositById = new Map(deposits.map((d) => [d.id, d]))
  // Eine Zahlung aus einer Verrechnung der Kaution (#228) ist kein Geldeingang und nie die erfasste Zahlung eines Umsatzes
  // (Durchsicht C1): Sonst verschwände eine echte Überweisung hinter der Verrechnung.
  // Ebenso die Buchungen der Aufrechnung im Anschreiben (#1013, Durchsicht M2): Dort fließt kein Geld.
  const bound = new Set([...deposits.flatMap((d) => (d.paymentId ? [d.paymentId] : [])), ...offsets])
  const ctx: MatchContext = {
    tenancies: tenancyRows.map((t) => ({ id: t.id, iban: t.iban, start: readDay(t.start) ?? t.start, end: readDay(t.end), ...(t.depositCents !== null ? { depositCents: t.depositCents } : {}), ...(t.depositStatus !== null ? { depositStatus: t.depositStatus } : {}), ...(t.depositForm !== null ? { depositForm: t.depositForm } : {}), handOverProblem: handOverProblem(t), handOverDoubt: handOverQuestion(t, t) !== null })),
    payers: stock.payers,
    payments: paymentList.filter((p) => !bound.has(p.id)),
    linkedPaymentIds: new Set(stock.links.flatMap((l) => (l.paymentId ? [l.paymentId] : []))),
    depositEntries: deposits,
    linkedDepositEntryIds: new Set(stock.links.flatMap((l) => (l.depositEntryId ? [l.depositEntryId] : []))),
    ...ledger,
  }
  const linksOf = new Map<string, BankLinkView[]>()
  for (const l of stock.links) {
    const target = l.paymentId ? paymentById.get(l.paymentId) : l.depositEntryId ? depositById.get(l.depositEntryId) : undefined
    const view: BankLinkView = { id: l.id, paymentId: l.paymentId, depositEntryId: l.depositEntryId, created: l.created, cents: target ? linkedCents(target) : 0, tenancyId: target?.tenancyId ?? null }
    linksOf.set(l.transactionId, [...(linksOf.get(l.transactionId) ?? []), view])
  }
  // #769, Stufe 3: wohin frühere Umsätze gebucht sind, aus denselben Verknüpfungen; nichts wird dafür gespeichert.
  ctx.bookedHistory = stock.transactions.map((tx) => ({
    id: tx.id, bookingDate: tx.bookingDate, counterpartyIban: tx.counterpartyIban, amountCents: tx.amountCents, setAside: tx.setAside !== null, purpose: tx.purpose,
    links: (linksOf.get(tx.id) ?? []).map((l) => ({ tenancyId: l.tenancyId, rent: l.paymentId !== null && paymentById.get(l.paymentId)?.kind === 'rent', cents: l.cents })),
  }))
  // In zeitlicher Folge: Eine erfasste Zahlung, die ein Umsatz schon vorschlägt, schlägt kein späterer noch einmal vor;
  // sonst scheiterte „alle grünen übernehmen“ am zweiten (zwei Mieten von 850 € neben einer erfassten).
  // Ebenso nimmt der erste Umsatz, dem der Vorschlag eine offene Nachzahlung oder ein Guthaben zuordnet, diesen Betrag;
  // ein späterer gleicher Höhe bekommt keinen Vorschlag am Betrag mehr (#308, Durchsicht PR #654, 2).
  const reserved = new Set(ctx.linkedPaymentIds)
  const takenSettlements = new Set<string>()
  const allOpen = ctx.openSettlements
  const openSettlements = allOpen ? (tenancyId: string) => allOpen(tenancyId).filter((o) => !takenSettlements.has(o.key)) : undefined
  // #1035 (Durchsicht S1): ebenso eine sonstige Forderung, je Mietverhältnis und Bestimmung. Vom Offenen geht nur ab, was der
  // Umsatz zahlt (Durchsicht zu PR #1229): Eine zweite Rate im selben Auszug trifft die Forderung sonst nicht.
  //
  // Nennt ein Umsatz die Forderung im Zweck, geht er einem vor, der nur im Betrag passt, auch einem älteren: `namedClaims`
  // hält vorab je Umsatz, was er auf genannte Forderungen vorschlägt, in zeitlicher Folge. Ein nennender Umsatz sieht davon
  // ab, was frühere nennende nehmen, jeder andere, was alle nennenden nehmen, und die übrigen vor ihm (`takenClaims`).
  const takenClaims = new Map<string, number>()
  const namedClaims: { txId: string; key: string; cents: number }[] = []
  const leftOf = (open: number, taken: number): number => (open < 0 ? Math.min(0, open - taken) : Math.max(0, open - taken))
  const allClaims = ctx.openTenantClaims
  // Die Forderungen des Mietverhältnisses, die der Zweck nennt; je Umsatz und Mietverhältnis nur einmal gesucht
  const nameMemo = new Map<string, ReadonlySet<string>>()
  const claimNames = (tx: BankTransaction, tenancyId: string): ReadonlySet<string> => {
    const key = `${tx.id}|${tenancyId}`
    const known = nameMemo.get(key)
    if (known) return known
    const names = new Set(tx.amountCents > 0 ? claimsInPurpose(tx.purpose ?? '', allClaims?.(tenancyId) ?? [])?.claims.map((c) => c.designation) ?? [] : [])
    nameMemo.set(key, names)
    return names
  }
  const claimsFor = (tx: BankTransaction) => allClaims ? (tenancyId: string) => {
    const claims = allClaims(tenancyId)
    const named = claimNames(tx, tenancyId)
    const own = namedClaims.findIndex((n) => n.txId === tx.id)
    return claims.map((c) => {
      const key = `${tenancyId}|${c.designation}`
      const before = named.has(c.designation) && own >= 0 ? namedClaims.slice(0, own) : namedClaims
      const taken = before.filter((n) => n.key === key).reduce((a, n) => a + n.cents, 0) + (named.has(c.designation) && own >= 0 ? 0 : takenClaims.get(key) ?? 0)
      const left = leftOf(c.openCents, taken)
      return { ...c, openCents: left, ...(c.openCents - left !== 0 ? { proposedCents: Math.abs(c.openCents - left) } : {}) }
    })
  } : undefined
  // Was ein Vorschlag auf Forderungen bucht
  const claimPartsOf = (suggestion: Suggestion | null, open: number) =>
    (suggestion ? suggestion.parts ?? [{ amountCents: open, target: suggestion.target }] : []).flatMap((part) =>
      (suggestion && part.target.type === 'newPayment' && part.target.kind === 'tenantClaim' && part.target.designatedClaim
        ? [{ tenancyId: ('tenancyId' in part && part.tenancyId) || suggestion.tenancyId, designation: part.target.designatedClaim, cents: part.amountCents }] : []))
  // #693 (Durchsicht): `monthChangesNothing` rechnet gegen die gebuchten Zahlungen. Andere offene Umsätze desselben
  // Mietverhältnisses am selben oder einem früheren Tag können im selben Lauf gebucht werden. Ist ihr eigener Vorschlag
  // eine Mietzahlung ohne Monat und ohne Aufteilung, gehen sie als solche mit in die Rechnung (ein Kontoauszug über ein
  // ganzes Jahr bleibt so grün). Jeder andere offene Umsatz davor macht den Monat wirksam (gelb mit Vorschlag): eine
  // verknüpfte erfasste Zahlung (stünde doppelt da), Kaution, Nachzahlung, Aufteilung, ein eigener Monat, ein Ausgang
  // (Rücklastschrift), einer ohne Vorschlag und einer desselben Tages, der in der Folge erst danach kommt. Spätere Umsätze
  // ändern an einem früheren nichts.
  const openTxs: { id: string; bookingDate: string; amountCents: number; counterpartyIban: string | null }[] = []
  for (const tx of stock.transactions) {
    const open = openCents(tx, (linksOf.get(tx.id) ?? []).map((l) => l.cents))
    if (tx.setAside !== null || open === 0) continue
    openTxs.push({ id: tx.id, bookingDate: tx.bookingDate, amountCents: open, counterpartyIban: tx.counterpartyIban })
  }
  // Die Vorschläge der Umsätze, die in der zeitlichen Folge schon dran waren, und die Gründe derer ohne.
  const decided = new Map<string, Suggestion | null>()
  const whyNone = new Map<string, BankNoSuggestion>()
  const plainRent = (sg: Suggestion | null | undefined): boolean =>
    sg != null && sg.parts === undefined && sg.target.type === 'newPayment' && sg.target.kind === 'rent' && sg.target.designatedMonth === undefined
  const changes = ctx.monthChangesNothing
  // Die Mietverhältnisse eines offenen Umsatzes: bei einem schon entschiedenen die des Vorschlags (auch jedes Teils einer
  // Aufteilung, #769), ohne Vorschlag bei mehrdeutiger IBAN jedes, bei dem sie steht; sonst wie der Vorschlag es fände, mit
  // den bis jetzt vorgeschlagenen erfassten Zahlungen (`reserved`; Durchsicht #769, K7), bei mehrdeutiger IBAN ebenso
  // jedes. Lieber eines zu viel: Ein offener Umsatz, der kein reiner Mieteingang ist, macht den Monat nur gelb.
  const tenanciesOfOpen = (o: (typeof openTxs)[number]): readonly string[] => {
    if (decided.has(o.id)) {
      const sg = decided.get(o.id)
      if (sg) return [sg.tenancyId, ...(sg.parts ?? []).flatMap((p) => (p.tenancyId ? [p.tenancyId] : []))]
      const why = whyNone.get(o.id)
      return why?.reason === 'ambiguous' || why?.reason === 'returned' ? why.tenancyIds : []
    }
    const found = lookupTenancy(o, { ...ctx, linkedPaymentIds: reserved })
    return found.tenancy ? [found.tenancy.id] : found.why.reason === 'ambiguous' ? found.why.tenancyIds : []
  }
  const monthChangesNothingFor = (self: string): MatchContext['monthChangesNothing'] => changes === undefined ? undefined
    : (tenancyId, t, month) => {
      const before = openTxs.filter((o) => o.id !== self && o.bookingDate <= t.bookingDate && tenanciesOfOpen(o).includes(tenancyId))
      return before.every((o) => o.amountCents > 0 && plainRent(decided.get(o.id)))
        && changes(tenancyId, t, month, before.map((o) => ({ date: o.bookingDate, amountCents: o.amountCents })))
    }
  // Rückgaben (#1512) am selben Tag zuletzt: Ihre Miete kann in der Datei danach stehen
  const isReturn = (tx: BankTransaction): boolean => tx.amountCents < 0 && (tx.reversal || namesReturn(tx.purpose ?? ''))
  const ordered = [...stock.transactions].sort((a, b) => compareText(a.bookingDate, b.bookingDate) || Number(isReturn(a)) - Number(isReturn(b)))
  // Der Vorlauf für `namedClaims`: nur Mietverhältnisse, deren Forderung ein offener Umsatz mit ihrer IBAN nennt, dort aber jeder
  // offene Umsatz, denn auch einer ohne Nennung kann eine erfasste Zahlung nehmen (`reserved`), die ein nennender sonst bekäme.
  if (allClaims) {
    const tenanciesOf = new Map<string, readonly string[]>()
    const hitsOf = (iban: string | null): readonly string[] => {
      if (iban === null) return []
      const hits = tenanciesOf.get(iban) ?? ibanHits({ counterpartyIban: iban }, ctx).map((t) => t.id)
      tenanciesOf.set(iban, hits)
      return hits
    }
    const open = ordered.map((tx) => ({ tx, cents: openCents(tx, (linksOf.get(tx.id) ?? []).map((l) => l.cents)), hits: hitsOf(tx.counterpartyIban) })).filter((o) => o.cents !== 0)
    const concerned = new Set(open.flatMap((o) => o.hits.filter((id) => claimNames(o.tx, id).size > 0)))
    const reservedHere = new Set(ctx.linkedPaymentIds)
    for (const { tx, cents, hits } of open) {
      if (!hits.some((id) => concerned.has(id))) continue
      const openTenantClaims = claimsFor(tx)
      const { suggestion } = suggestWithSettlement({ ...tx, amountCents: cents }, { ...ctx, linkedPaymentIds: reservedHere, ...(openTenantClaims ? { openTenantClaims } : {}) })
      for (const target of [suggestion?.target, ...(suggestion?.parts ?? []).map((p) => p.target)]) if (target?.type === 'existingPayment') reservedHere.add(target.paymentId)
      for (const p of claimPartsOf(suggestion, cents)) {
        if (claimNames(tx, p.tenancyId).has(p.designation)) namedClaims.push({ txId: tx.id, key: `${p.tenancyId}|${p.designation}`, cents: p.cents })
      }
    }
  }
  // `blocked` (#1374): Mietverhältnisse eines Objekts, das sich nicht rechnen lässt (unlesbarer Einzug). Für sie gibt es kein
  // Soll und damit keinen Vorschlag. **Kein falscher Vorschlag, weil ein Mieter fehlt**: Trägt eines von ihnen die IBAN des
  // Umsatzes (selbst oder als gemerkter Zahler), könnte er ihm gehören; dann bekommt auch kein anderes einen Vorschlag.
  const blockedFor = (tx: BankTransaction, suggestion: Suggestion | null): string[] => {
    if (blocked.size === 0) return []
    const iban = tx.counterpartyIban ? normalizeIban(tx.counterpartyIban) : null
    const byIban = iban === null ? [] : [...ctx.tenancies.filter((t) => t.iban && normalizeIban(t.iban) === iban).map((t) => t.id), ...ctx.payers.filter((p) => p.iban === iban).map((p) => p.tenancyId)]
    const aimed = suggestion ? [suggestion.tenancyId, ...(suggestion.parts ?? []).flatMap((p) => (p.tenancyId ? [p.tenancyId] : []))] : []
    return [...new Set([...byIban, ...aimed])].filter((id) => blocked.has(id))
  }
  // #1512: Was die bisherigen Umsätze als neue Zahlung vorschlagen; eine Rückgabe im selben Auszug findet hier ihre Miete
  const proposedPayments: NonNullable<MatchContext['proposedPayments']>[number][] = []
  const proposedDeposits = new Map<string, number>()
  const views = ordered
    .map((tx) => {
      const links = linksOf.get(tx.id) ?? []
      const open = openCents(tx, links.map((l) => l.cents))
      const monthChangesNothing = monthChangesNothingFor(tx.id)
      const openTenantClaims = claimsFor(tx)
      const suggested: { suggestion: Suggestion | null; settlementKey: string | null; noSuggestion: BankNoSuggestion | null } = open !== 0
        ? suggestWithSettlement({ ...tx, amountCents: open }, { ...ctx, linkedPaymentIds: reserved, proposedPayments, proposedDepositCents: (id) => proposedDeposits.get(id) ?? 0, ...(openSettlements ? { openSettlements } : {}), ...(openTenantClaims ? { openTenantClaims } : {}), ...(monthChangesNothing ? { monthChangesNothing } : {}) })
        : { suggestion: null, settlementKey: null, noSuggestion: null }
      const unreadable = open !== 0 ? blockedFor(tx, suggested.suggestion) : []
      const { suggestion, settlementKey, noSuggestion } = unreadable.length > 0 ? { suggestion: null, settlementKey: null, noSuggestion: { reason: 'unreadableStart' as const, tenancyIds: unreadable } } : suggested
      if (suggestion?.target.type === 'existingPayment') reserved.add(suggestion.target.paymentId)
      for (const p of suggestion?.parts ?? []) if (p.target.type === 'existingPayment') reserved.add(p.target.paymentId)
      decided.set(tx.id, suggestion)
      if (noSuggestion !== null) whyNone.set(tx.id, noSuggestion)
      if (settlementKey !== null) takenSettlements.add(settlementKey)
      if (suggestion !== null) for (const p of suggestion.parts ?? [{ amountCents: open, target: suggestion.target, tenancyId: suggestion.tenancyId }]) {
        const tenancyId = p.tenancyId ?? suggestion.tenancyId
        if (p.target.type === 'deposit' && p.target.kind === 'received') proposedDeposits.set(tenancyId, (proposedDeposits.get(tenancyId) ?? 0) + p.amountCents)
        if (p.target.type === 'newPayment') proposedPayments.push({ tenancyId, date: tx.bookingDate, amountCents: p.amountCents, kind: p.target.kind, month: p.target.designatedMonth ?? monthInPurpose(tx.purpose, tx.bookingDate) })
      }
      for (const p of claimPartsOf(suggestion, open)) {
        const key = `${p.tenancyId}|${p.designation}`
        if (!namedClaims.some((n) => n.txId === tx.id && n.key === key)) takenClaims.set(key, (takenClaims.get(key) ?? 0) + p.cents)
      }
      return { ...tx, openCents: open, links, suggestion, ...(suggestion === null && noSuggestion !== null ? { noSuggestion } : {}) }
    })
  // Ein doppelt gespeicherter Umsatz (#1324) ist nie grün, sonst buchte „Alle grünen übernehmen“ die Miete ein zweites Mal
  const doubled = new Set(stock.accounts.flatMap((a) => duplicatesOf(a.id, stock)).flatMap((d) => d.transactions.flatMap((t) => t.ids)))
  return {
    ctx,
    views: views.map((v) => (v.suggestion?.light === 'green' && doubled.has(v.id)
      ? { ...v, suggestion: { ...v.suggestion, light: 'yellow' as const, reason: `Steht vielleicht doppelt da, siehe Hinweis unter „Konten“; ${v.suggestion.reason}` } } : v)),
  }
}

export const bookedTitle = (count: number): string =>
  count === 1 ? '1 Umsatz aus dem Kontoauszug gebucht' : `${count} Umsätze aus dem Kontoauszug gebucht`

// Schreibt einen geplanten Buchungslauf (bank/linkPlan.ts) in einer Transaktion: Zahlungen über denselben Weg wie
// POST /api/payments (mit `guardPayment`), Kautionsbuchungen mit den Prüfungen der Kaution, je Ziel ein Link.
export async function applyBankLinks(db: Database, writes: LinkWrite, newId: () => string): Promise<void> {
  const touched = new Set([...writes.payments, ...writes.depositEntries, ...writes.existing, ...writes.existingDeposits, ...writes.setAside].map((w) => w.transactionId))
  await db.transaction((tx) => keepingArrears(tx, async () => {
    for (const { transactionId, ...body } of writes.payments) {
      const paymentId = newId()
      await insertEntityIn(tx, 'payments', paymentId, body)
      await tx.insert(bankTransactionLinks).values({ id: newId(), transactionId, paymentId, depositEntryId: null, created: true })
    }
    const deposits = writes.depositEntries.map(({ transactionId, ...body }) => ({ id: newId(), transactionId, body }))
    await insertDepositEntriesIn(tx, deposits, newId)
    for (const d of deposits) await tx.insert(bankTransactionLinks).values({ id: newId(), transactionId: d.transactionId, paymentId: null, depositEntryId: d.id, created: true })
    for (const e of writes.existing) await tx.insert(bankTransactionLinks).values({ id: newId(), transactionId: e.transactionId, paymentId: e.paymentId, depositEntryId: null, created: false })
    for (const e of writes.existingDeposits) await tx.insert(bankTransactionLinks).values({ id: newId(), transactionId: e.transactionId, paymentId: null, depositEntryId: e.depositEntryId, created: false })
    for (const a of writes.setAside) await tx.update(bankTransactions).set({ setAside: a.reason }).where(eq(bankTransactions.id, a.transactionId))
    if (touched.size > 0) await retitleCurrentGroup(tx, bookedTitle(touched.size))
  }))
}

// Gilt für eine von Hand erfasste und für eine, deren Zuordnung gelöst und neu verknüpft wurde (#1522): `created` sagt nur,
// ob diese Verknüpfung sie anlegte, nicht, woher sie stammt.
export const OWN_PAYMENT_TEXT = 'Diese Zahlung stand schon im Mietkonto, als Sie den Umsatz mit ihr verknüpft haben. Löschen Sie sie bitte im Mietkonto unter „Zahlungen“.'
export const OWN_DEPOSIT_TEXT = `Diese Kautionsbuchung gab es schon, als Sie den Umsatz mit ihr verknüpft haben. Löschen Sie sie bitte ${DEPOSIT_WAY}.`

// Löst eine Zuordnung; der Umsatz ist danach wieder offen. Mit `deleteTarget` fällt auch die Zahlung bzw. Kautionsbuchung,
// aber nur, wenn sie aus dem Umsatz entstand: Eine selbst erfasste gehört ins Mietkonto.
export async function removeBankLink(db: Database, id: string, deleteTarget: boolean): Promise<void> {
  await db.transaction(async (tx) => {
    const [link] = await tx.select().from(bankTransactionLinks).where(eq(bankTransactionLinks.id, id))
    if (!link) throw new BankError(404, 'Diese Zuordnung gibt es nicht mehr. Bitte laden Sie die Seite neu.')
    if (deleteTarget && !link.created) throw new BankError(400, link.depositEntryId ? OWN_DEPOSIT_TEXT : OWN_PAYMENT_TEXT)
    await tx.delete(bankTransactionLinks).where(eq(bankTransactionLinks.id, id))
    if (!deleteTarget) return
    const { paymentId } = link
    if (paymentId) await keepingArrears(tx, async () => { await tx.delete(payments).where(eq(payments.id, paymentId)) })
    else if (link.depositEntryId) await removeDepositEntry(tx, link.depositEntryId)
  })
}

// Setzt `done` an allen Hinweisen eines Kontos zu den gemeinten Tagen; `false`, wenn es keinen gibt
async function markForeignDays(tx: Executor, accountId: string, meant: (day: string) => boolean, done: boolean): Promise<boolean> {
  const own = (await tx.select().from(bankImports).where(eq(bankImports.accountId, accountId))).filter((i) => i.skippedDays?.some((s) => s.foreign && meant(s.day)))
  for (const i of own) {
    const skippedDays = (i.skippedDays ?? []).map(({ done: before, ...s }) => ({ ...s, ...((s.foreign && meant(s.day) ? done : before) ? { done: true as const } : {}) }))
    if (JSON.stringify(skippedDays) !== JSON.stringify(i.skippedDays)) await tx.update(bankImports).set({ skippedDays }).where(eq(bankImports.id, i.id))
  }
  return own.length > 0
}

// Den Hinweis zu Buchungen in fremder Währung an einem Tag (#1387) erledigen oder wieder öffnen. Es steht am Import und fällt mit ihm.
export async function setForeignDayDone(db: Database, accountId: string, day: string, done: boolean): Promise<void> {
  await db.transaction(async (tx) => {
    if (!await markForeignDays(tx, accountId, (d) => d === day, done)) throw new BankError(404, 'Diesen Hinweis gibt es nicht mehr. Bitte laden Sie die Seite neu.')
    if (!done) await retitleCurrentGroup(tx, 'Hinweis zu fremder Währung wieder geöffnet')
  })
}

// Einen Umsatz beiseitelegen oder zurückholen (`null`).
export async function setTransactionAside(db: Database, id: string, reason: SetAsideReason | null): Promise<void> {
  const [found] = await db.select({ id: bankTransactions.id }).from(bankTransactions).where(eq(bankTransactions.id, id))
  if (!found) throw new BankError(404, 'Diesen Umsatz gibt es nicht mehr. Bitte laden Sie die Seite neu.')
  await db.transaction(async (tx) => {
    await tx.update(bankTransactions).set({ setAside: reason }).where(eq(bankTransactions.id, id))
    if (reason !== null) await retitleCurrentGroup(tx, 'Umsatz beiseitegelegt')
  })
}
