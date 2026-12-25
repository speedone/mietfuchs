// Kautionsbuchungen lesen und schreiben (#228). Die Prüfungen stehen hier, vor jedem Schreiben: Betrag größer 0, ein
// Kalendertag, der Zweck genau bei einer Verrechnung, und der Stand fällt an keinem Tag unter 0 (`depositProblem` über
// die Buchungen des Mietverhältnisses **nach** der gedachten Änderung, auch beim Ändern und Löschen eines Eingangs).
// Der Stand selbst wird nie gespeichert (shared/deposit.ts). Mietkonto und Steuer lesen diese Tabelle nicht.
//
// Eine Verrechnung mit Mietrückstand oder Nachzahlung (Zweck `rent`/`settlement`) legt in derselben Transaktion eine
// **gebundene Zahlung** an (Entwurf, „Verrechnung … erzeugt eine Zahlung“): Wirtschaftlich hat der Vermieter an dem Tag
// Miete bzw. die Nachzahlung erhalten. Mietkonto und Steuer zählen sie über den vorhandenen Weg der Zahlungen, ohne
// eigene Regel. Die Buchung hält die Zahlung in `payment_id`; Betrag, Datum und Art ändert nur sie (repository.ts,
// `BoundPaymentError`). Fällt die Zahlung weg, fällt die Buchung mit (Fremdschlüssel), und umgekehrt löscht diese
// Datei die Zahlung.
import { eq } from 'drizzle-orm'
import type { Database, Executor } from './client.ts'
import { retitleCurrentGroup } from './journal.ts'
import { linkedTargetRefusal } from './bankGuard.ts'
import { readCostItems, readDepositEntries, readStock } from './read.ts'
import { readDay } from '../readableDays.ts'
import { readClosedHeatingSettlements, readClosedSettlements, readHeatingPlants, readTenancies, rentElsewhereFromOf } from './readable.ts'
import { claimDesignationProblem, insertEntityIn, isCalendarDay, replaceBoundPaymentIn, rulesForProperty } from './repository.ts'
import { bankTransactionLinks, DEPOSIT_ENTRY_KINDS, DEPOSIT_PURPOSES, depositEntries, payments, properties, tenancies, unitNoConnection, units } from './schema.ts'
import { plantRules, servesUnit, settledSeparately } from '../../../shared/heatingPeriod.ts'
import { handOverProblem } from '../../../shared/archive.ts'
import { depositDelta, depositProblem } from '../../../shared/deposit.ts'
import { settlesHeating } from '../../../shared/heatingModel.ts'
import { readSupplements } from './supplements.ts'
import { getsObjectSettlement, getsPlantSettlement, lastHeatingDay, plantItemReaches } from '../settlementRecipients.ts'
import { periodLabel, periodsBetween, settlementDeadline } from '../../../shared/period.ts'
import { germanDate } from '../../../shared/law/register.ts'
import type { DepositEntry, DepositEntryKind, DepositPurpose, DepositStatementInfo, DepositStatementLast, TaxReport } from '../../../shared/types.ts'
import { claimPurposeProblem } from './tenantClaims.ts'
import { keepingArrears } from './rentElsewhere.ts'
import { monthSpanText } from '../../../shared/heatingPeriod.ts'
import { retentionToday } from '../retention.ts'
import { openBeforeElsewhere } from '../rentElsewhere.ts'
import { openFrozen } from '../frozenStand.ts'

// Eine Ablehnung, deren Satz schon für den Nutzer geschrieben ist; die Fehlerbehandlung in index.ts gibt Status und
// Satz weiter.
export class DepositError extends Error {
  status: 400 | 404 | 409
  constructor(status: 400 | 404 | 409, message: string) {
    super(message)
    this.status = status
  }
}

const NOTE_MAX = 500
const euro = (cents: number): string => `${(cents / 100).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`

const fieldOf = (body: unknown, key: string): { given: boolean; value: unknown } =>
  typeof body === 'object' && body !== null && Object.hasOwn(body, key) ? { given: true, value: Reflect.get(body, key) } : { given: false, value: undefined }

async function propertyOfTenancy(db: Executor, tenancyId: string): Promise<string | null> {
  const [row] = await db.select({ propertyId: units.propertyId }).from(tenancies).innerJoin(units, eq(tenancies.unitId, units.id)).where(eq(tenancies.id, tenancyId))
  return row?.propertyId ?? null
}

// Der Rumpf über den bisherigen Stand gelegt (ein Teilrumpf lässt stehen, was er nicht nennt) und geprüft. `paymentId`
// kommt nie aus dem Rumpf: Die gebundene Zahlung legt diese Datei selbst an und hängt sie an.
function mergeEntry(current: DepositEntry | null, id: string, body: unknown): DepositEntry {
  const tenancy = fieldOf(body, 'tenancyId')
  const tenancyId = tenancy.given ? (typeof tenancy.value === 'string' ? tenancy.value : '') : (current?.tenancyId ?? '')
  if (current && tenancyId !== current.tenancyId) {
    throw new DepositError(400, 'Eine Kautionsbuchung wechselt nicht in ein anderes Mietverhältnis. Legen Sie sie dort bitte neu an und löschen Sie diese.')
  }

  const dateField = fieldOf(body, 'date')
  const date = dateField.given ? dateField.value : current?.date
  if (typeof date !== 'string' || !isCalendarDay(date)) throw new DepositError(400, 'Das Datum der Kautionsbuchung fehlt oder ist kein Datum. Bitte wählen Sie es im Kalender.')

  const kindField = fieldOf(body, 'kind')
  const kindRaw = kindField.given ? kindField.value : current?.kind
  const kind: DepositEntryKind | undefined = DEPOSIT_ENTRY_KINDS.find((k) => k === kindRaw)
  if (!kind) throw new DepositError(400, 'Unbekannte Art der Kautionsbuchung. Möglich sind Eingang, Ertrag, Verrechnung, Rückzahlung und Übergabe an den Erwerber.')

  const amountField = fieldOf(body, 'amountCents')
  const amountCents = amountField.given ? amountField.value : current?.amountCents
  if (typeof amountCents !== 'number' || !Number.isInteger(amountCents) || amountCents <= 0) {
    throw new DepositError(400, 'Betrag der Kautionsbuchung ist ein Betrag größer als 0.')
  }

  const purposeField = fieldOf(body, 'purpose')
  const purposeGiven = purposeField.given && purposeField.value !== null && purposeField.value !== undefined && purposeField.value !== ''
  let purpose: DepositPurpose | undefined
  if (kind === 'applied') {
    purpose = DEPOSIT_PURPOSES.find((p) => p === (purposeField.given ? purposeField.value : current?.purpose))
    if (!purpose) throw new DepositError(400, 'Bitte geben Sie an, womit Sie verrechnen.')
  } else if (purposeGiven) {
    throw new DepositError(400, 'Einen Zweck gibt es nur bei einer Verrechnung. Bitte wählen Sie die Art „Verrechnung“ oder lassen Sie den Zweck leer.')
  }

  // #900: Bei Schaden und Sonstigem wahlweise die Forderung, mit der verrechnet wird; bei Mietrückstand der aus einem anderen
  // Programm (#1119, `claimPurposeProblem`). Ob es sie beim Mietverhältnis gibt,
  // prüft die gebundene Zahlung (repository.ts, `claimDesignationProblem`), auf demselben Weg wie eine Zahlung.
  const claimField = fieldOf(body, 'designatedClaim')
  const claimRaw = claimField.given ? claimField.value : current?.designatedClaim
  if (claimRaw !== undefined && claimRaw !== null && typeof claimRaw !== 'string') throw new DepositError(400, 'Die Forderung ist unbekannt. Bitte wählen Sie sie neu.')
  const claimable = kind === 'applied' && purpose !== undefined && purpose !== 'settlement'
  // Wechselt der Zweck zwischen Mietrückstand und Schaden oder Sonstigem, passt die bisherige Forderung nicht mehr (#1119).
  const staleClaim = !claimField.given && (current?.purpose === 'rent') !== (purpose === 'rent')
  const designatedClaim = typeof claimRaw === 'string' && claimRaw !== '' && !staleClaim ? claimRaw : undefined
  if (designatedClaim !== undefined && !claimable && claimField.given) {
    throw new DepositError(400, 'Eine Forderung gibt es nur bei einer Verrechnung mit Mietrückstand, Schaden oder Sonstigem.')
  }

  const noteField = fieldOf(body, 'note')
  const noteRaw = noteField.given ? noteField.value : current?.note
  const note = typeof noteRaw === 'string' ? noteRaw.trim() : ''
  if (note.length > NOTE_MAX) throw new DepositError(400, `Die Notiz ist zu lang (höchstens ${NOTE_MAX} Zeichen).`)

  return {
    id, tenancyId, date, kind, amountCents,
    ...(purpose ? { purpose } : {}),
    ...(designatedClaim !== undefined && claimable ? { designatedClaim } : {}),
    ...(note ? { note } : {}),
  }
}

// Eine als Miete gebuchte Kaution umbuchen (#228, Hinweis „Ist das die Kaution?“ der Seite Steuer): Die Mietzahlung
// fällt weg, ein Eingang mit Datum, Betrag und Notiz entsteht, in einer Transaktion. Nur ein Mieteingang (Art Miete,
// Betrag über 0, nicht aus einer Verrechnung); `null`, wenn es die Zahlung nicht gibt.
export async function moveToDeposit(db: Database, paymentId: string, newId: () => string): Promise<DepositEntry | null> {
  return db.transaction(async (tx) => {
    const [p] = await tx.select().from(payments).where(eq(payments.id, paymentId))
    if (!p) return null
    const [bound] = await tx.select({ id: depositEntries.id }).from(depositEntries).where(eq(depositEntries.paymentId, paymentId))
    if (p.kind !== 'rent' || p.amountCents <= 0 || bound) throw new DepositError(400, 'Umbuchen lässt sich nur ein Mieteingang.')
    // Hängt die Zahlung an einem Kontoumsatz (#188), wandert die Zuordnung auf den neuen Eingang (Durchsicht C2); sonst
    // nähme der Fremdschlüssel sie mit, und der Umsatz stünde wieder offen als Miete zum Buchen da.
    const [link] = await tx.select().from(bankTransactionLinks).where(eq(bankTransactionLinks.paymentId, paymentId))
    await tx.delete(payments).where(eq(payments.id, paymentId))
    // Die Notiz einer Zahlung ist unbegrenzt, die einer Buchung nicht; gekürzt statt abgelehnt, denn auf der Seite Steuer
    // ließe sie sich nicht ändern (Durchsicht G5).
    const note = p.note ? p.note.trim().slice(0, NOTE_MAX) : ''
    const entry = await insertIn(tx, newId(), { tenancyId: p.tenancyId, date: readDay(p.date) ?? p.date, kind: 'received', amountCents: p.amountCents, ...(note ? { note } : {}) }, await readDepositEntries(tx), newId)
    if (link) await tx.insert(bankTransactionLinks).values({ id: link.id, transactionId: link.transactionId, paymentId: null, depositEntryId: entry.id, created: link.created })
    return entry
  })
}

// Nie negativ: an keinem Tag kann mehr verrechnet oder ausgezahlt sein, als bis dahin eingegangen ist.
function guardBalance(after: readonly DepositEntry[]): void {
  const problem = depositProblem(after)
  if (problem) throw new DepositError(400, `Mehr als die Kaution hergibt: Am ${germanDate(problem.date)} fehlten ${euro(-problem.balanceCents)}.`)
}

const rowOf = (e: DepositEntry) => ({
  id: e.id, tenancyId: e.tenancyId, date: e.date, kind: e.kind, amountCents: e.amountCents,
  purpose: e.purpose ?? null, paymentId: e.paymentId ?? null, note: e.note ?? null,
})

export async function listDepositEntries(db: Executor, propertyId: string): Promise<DepositEntry[]> {
  const inProperty = new Set(
    (await db.select({ id: tenancies.id }).from(tenancies).innerJoin(units, eq(tenancies.unitId, units.id)).where(eq(units.propertyId, propertyId))).map((r) => r.id),
  )
  return (await readDepositEntries(db)).filter((e) => inProperty.has(e.tenancyId))
}

// Legt eine Verrechnung eine Zahlung an? Dann mit welcher Art: mit Miete oder Abrechnung immer, mit Schaden oder Sonstigem
// nur, wenn sie einer Forderung gilt; mit einer Forderung nie als Miete (#1119: sonst zählte sie zweimal) (#900; Art „Forderung“, sie mindert deren offenen Betrag und zählt in der Steuer wie
// eine Zahlung darauf, BFH IX R 48/96).
type BoundKind = 'rent' | 'settlement' | 'tenantClaim'
const boundKind = (e: Pick<DepositEntry, 'kind' | 'purpose' | 'designatedClaim'>): BoundKind | null =>
  e.kind !== 'applied' ? null
    : e.designatedClaim !== undefined ? 'tenantClaim'
      : e.purpose === 'rent' || e.purpose === 'settlement' ? e.purpose : null

// Forderung und Zweck passen zusammen, und eine Verrechnung mit „Mietrückstand“ ohne Forderung tilgt etwas (#1119, S2): Führt
// ein anderes Programm die Mieten, höchstens das, was hier aus der Zeit davor offen ist. Beim Ändern nur, wenn sie neu
// Miete wird oder steigt.
async function guardApplied(db: Executor, before: DepositEntry | null, after: DepositEntry): Promise<void> {
  if (after.designatedClaim !== undefined && after.purpose !== undefined && (after.designatedClaim !== before?.designatedClaim || after.purpose !== before.purpose)) {
    const problem = (await claimDesignationProblem(db, after.tenancyId, after.designatedClaim)) ?? (await claimPurposeProblem(db, after.designatedClaim, after.purpose))
    if (problem !== null) throw new DepositError(400, problem)
  }
  if (boundKind(after) !== 'rent' || (before && boundKind(before) === 'rent' && after.amountCents <= before.amountCents)) return
  const propertyId = await propertyOfTenancy(db, after.tenancyId)
  const elsewhereFrom = propertyId === null ? null : await rentElsewhereFromOf(db, propertyId)
  if (propertyId === null || elsewhereFrom === null) return
  const open = openBeforeElsewhere(await readStock(db), propertyId, after.tenancyId, retentionToday(), before?.paymentId)
  if (after.amountCents <= open) return
  throw new DepositError(400, `Die Mieten ziehen Sie ab ${monthSpanText([elsewhereFrom])} in einem anderen Programm ein. Im Mietkonto sind aus der Zeit davor ${euro(open)} offen; mehr lässt sich so nicht verrechnen. ` +
    'Einen Mietrückstand, den das Mietkonto nicht führt, wählen Sie hier bei „Für Forderung“; steht er dort nicht, legen Sie ihn zuerst im Mietkonto mit „+ Forderung anlegen“ an.')
}
export const BOUND_PAYMENT_NOTE = 'Aus der Kaution verrechnet'

// Die gebundene Zahlung anlegen, durch denselben Weg wie POST /api/payments.
async function insertBoundPayment(tx: Executor, e: DepositEntry, kind: BoundKind, newId: () => string): Promise<string> {
  const paymentId = newId()
  await insertEntityIn(tx, 'payments', paymentId, { tenancyId: e.tenancyId, date: e.date, amountCents: e.amountCents, kind, ...(kind === 'tenantClaim' ? { designatedClaim: e.designatedClaim } : {}), note: BOUND_PAYMENT_NOTE })
  return paymentId
}

// Übergabe an den Erwerber (#1169): nur eine neue wird geprüft. Eine gebuchte bleibt änderbar, auch wenn das Objekt inzwischen
// wiederhergestellt ist.
async function guardHandOver(db: Executor, before: DepositEntry | null, after: DepositEntry): Promise<void> {
  if (after.kind !== 'handedOver' || before?.kind === 'handedOver') return
  const [row] = await db.select({ archivedOn: properties.archivedOn, archiveReason: properties.archiveReason }).from(tenancies)
    .innerJoin(units, eq(tenancies.unitId, units.id)).innerJoin(properties, eq(units.propertyId, properties.id)).where(eq(tenancies.id, after.tenancyId))
  const problem = row ? handOverProblem(row) : null
  if (problem !== null) throw new DepositError(400, problem)
}

async function insertIn(db: Executor, id: string, body: unknown, pending: DepositEntry[], newId: () => string): Promise<DepositEntry> {
  const merged = mergeEntry(null, id, body)
  if ((await propertyOfTenancy(db, merged.tenancyId)) === null) {
    throw new DepositError(404, 'Dieses Mietverhältnis gibt es nicht (mehr). Bitte laden Sie die Seite neu; gespeichert wurde nichts.')
  }
  await guardHandOver(db, null, merged)
  pending.push(merged)
  guardBalance(pending.filter((e) => e.tenancyId === merged.tenancyId))
  await guardApplied(db, null, merged)
  const kind = boundKind(merged)
  const after = kind ? { ...merged, paymentId: await insertBoundPayment(db, merged, kind, newId) } : merged
  await db.insert(depositEntries).values(rowOf(after))
  return after
}

// Buchungen mit vorgegebenen Kennungen innerhalb einer laufenden Transaktion (Kontoauszug, #188: die Kennung kommt in
// den Link). Dieselben Prüfungen wie eine einzelne Buchung, der Stand über alle zusammen.
export async function insertDepositEntriesIn(tx: Executor, items: readonly { id: string; body: unknown }[], newId: () => string): Promise<void> {
  const pending = await readDepositEntries(tx)
  for (const { id, body } of items) await insertIn(tx, id, body, pending, newId)
}

export async function createDepositEntry(db: Database, body: unknown, newId: () => string): Promise<DepositEntry> {
  return db.transaction(async (tx) => insertIn(tx, newId(), body, await readDepositEntries(tx), newId))
}

// Mehrere Buchungen in einer Transaktion, ganz oder gar nicht, mit einem Satz im Verlauf (für den Kontoauszug, #188;
// Muster `insertPayments`). Ergibt die Kennungen in der Reihenfolge der Rümpfe.
export async function insertDepositEntries(db: Database, bodies: readonly unknown[], newId: () => string, title: string): Promise<string[]> {
  const ids = bodies.map(() => newId())
  await db.transaction(async (tx) => {
    const pending = await readDepositEntries(tx)
    for (const [i, body] of bodies.entries()) await insertIn(tx, ids[i] ?? newId(), body, pending, newId)
    if (bodies.length > 0) await retitleCurrentGroup(tx, title)
  })
  return ids
}

// Zahlungen und Kautionsbuchungen aus einer Tabelle (#1024), zusammen ganz oder gar nicht, mit denselben Prüfungen wie einzeln und
// einem Eintrag im Verlauf.
export async function insertTablePayments(db: Database, writes: { payments: readonly unknown[]; deposits: readonly unknown[] }, newId: () => string, title: string): Promise<void> {
  await db.transaction((tx) => keepingArrears(tx, async () => {
    for (const body of writes.payments) await insertEntityIn(tx, 'payments', newId(), body)
    await insertDepositEntriesIn(tx, writes.deposits.map((body) => ({ id: newId(), body })), newId)
    if (writes.payments.length + writes.deposits.length > 0) await retitleCurrentGroup(tx, title)
  }))
}

// Eine gebundene Zahlung folgt ihrer Verrechnung: Betrag, Datum und Art ziehen mit; wird aus der Verrechnung mit Miete
// oder Abrechnung eine mit Schaden oder Sonstigem (oder eine andere Art), fällt die Zahlung weg; umgekehrt entsteht sie.
export async function updateDepositEntry(db: Database, id: string, body: unknown, newId: () => string): Promise<DepositEntry | null> {
  return db.transaction((tx) => keepingArrears(tx, async () => {
    const all = await readDepositEntries(tx)
    const before = all.find((e) => e.id === id)
    if (!before) return null
    const merged = mergeEntry(before, id, body)
    await guardHandOver(tx, before, merged)
    guardBalance(all.filter((e) => e.tenancyId === merged.tenancyId).map((e) => (e.id === id ? merged : e)))
    // Einem Kontoumsatz zugeordnet (#188): senken ja, über den Umsatz heben, die Richtung wechseln oder umhängen nicht.
    const refusal = await linkedTargetRefusal(tx, { depositEntryId: id }, before, { tenancyId: merged.tenancyId, kind: merged.kind, cents: depositDelta(merged) })
    if (refusal) throw new DepositError(409, refusal)
    await guardApplied(tx, before, merged)
    const kind = boundKind(merged)
    let after: DepositEntry = merged
    if (before.paymentId && kind) {
      // Jede Bestimmung, die zur neuen Art nicht passt, fällt weg (repository.ts lehnt sie sonst ab): der Monat laut
      // Verwendungszweck außer bei Miete, „Für Abrechnung“ außer bei der Abrechnung (Integrationsdurchsicht 0.27). Die
      // Forderung folgt der Verrechnung (#900).
      await replaceBoundPaymentIn(tx, before.paymentId, {
        date: merged.date, amountCents: merged.amountCents, kind, ...(kind !== 'rent' ? { designatedMonth: null } : {}),
        ...(kind !== 'settlement' ? { designatedSettlement: null } : {}),
        designatedClaim: kind === 'tenantClaim' ? (merged.designatedClaim ?? null) : null,
      })
      after = { ...merged, paymentId: before.paymentId }
    } else if (!before.paymentId && kind) {
      after = { ...merged, paymentId: await insertBoundPayment(tx, merged, kind, newId) }
    }
    const { id: _id, ...rest } = rowOf(after)
    await tx.update(depositEntries).set(rest).where(eq(depositEntries.id, id))
    // Erst nach dem Lösen des Verweises: Sonst nähme der Fremdschlüssel die Buchung mit.
    if (before.paymentId && !kind) await tx.delete(payments).where(eq(payments.id, before.paymentId))
    return after
  }))
}

export async function removeDepositEntry(db: Executor, id: string): Promise<boolean> {
  const all = await readDepositEntries(db)
  const before = all.find((e) => e.id === id)
  if (!before) return false
  guardBalance(all.filter((e) => e.tenancyId === before.tenancyId && e.id !== id))
  // Mit der gebundenen Zahlung: Ihr Löschen nimmt die Buchung über den Fremdschlüssel mit, beides in einem Schritt.
  if (before.paymentId) await db.delete(payments).where(eq(payments.id, before.paymentId))
  else await db.delete(depositEntries).where(eq(depositEntries.id, id))
  return true
}

// Für die Aufstellung zum Auszug (#228): je Mietverhältnis des Objekts die jüngste abgeschlossene Abrechnung, in der es
// steht, mit ihrem Saldo, und die Zeiträume seiner Wohnzeit, die noch nicht abgeschlossen sind und deren
// Abrechnungsfrist (§ 556 Abs. 3 Satz 2 BGB, `settlementDeadline`) heute noch läuft. Für ältere ist eine Nachforderung
// in der Regel ausgeschlossen (§ 556 Abs. 3 Satz 3 BGB, außer die Verspätung ist nicht zu vertreten); sie als „steht noch aus“ zu nennen, läse sich auf dem Blatt für den Mieter wie eine offene Forderung
// (Durchsicht W1: Einzug 2012, erst seit Kurzem mit Mietfuchs abgerechnet). Gelesen aus dem
// eingefrorenen Stand, also das, was der Mieter bekommen hat; nichts wird neu gerechnet.
//
// Getrennt abgerechnete Heizperioden einer Anlage (Weg d, docs/heizung.md) haben eigene Abrechnung, Frist und Abschluss;
// sie stehen als „Heizkosten …“ unter dem Ausstehenden und mit ihrem Saldo in `lastHeating`, wenn die Anlage die Wohnung
// versorgt und der Mieter die Heizung abgerechnet bekommt. `openRent`: was laut Mietkonto heute offen ist, je
// Mietverhältnis (index.ts rechnet es mit dem Mietkonto des laufenden Jahres). `openClaims` (#791): der offene Rest je
// Posten der offenen Posten (`claimsOfStock`, Schlüssel `objekt:<Objekt>|<Zeitraum>|<Mietverhältnis>` bzw. `anlage:…`), im
// Vorzeichen des Saldos, mit Nachgezahltem und Ausgleich (Durchsicht S-b, K-d); fehlt ein Posten, gilt der volle Saldo als offen.
export type OpenClaimInfo = { openCents: number; laterCents?: number; offsetCents?: number }
export async function depositStatements(db: Executor, propertyId: string, today: string, openRent: ReadonlyMap<string, number> = new Map(), openClaims: ReadonlyMap<string, OpenClaimInfo> = new Map()): Promise<DepositStatementInfo[]> {
  const lastOf = (label: string, balance: number, key: string): DepositStatementLast => ({ label, balanceCents: balance, ...(openClaims.get(key) ?? { openCents: balance }) })
  const rules = await rulesForProperty(db, propertyId)
  const closed = (await readClosedSettlements(db)).filter((c) => c.propertyId === propertyId)
  const plants = (await readHeatingPlants(db)).filter((p) => p.propertyId === propertyId)
  const closedHeating = await readClosedHeatingSettlements(db)
  const supplements = (await readSupplements(db)).filter((x) => x.propertyId === propertyId)
  const noHeat = new Set((await db.select({ unitId: unitNoConnection.unitId }).from(unitNoConnection).where(eq(unitNoConnection.meterType, 'waerme'))).map((r) => r.unitId))
  const rows = await db.select({ id: tenancies.id, start: tenancies.start, end: tenancies.end, costModel: tenancies.costModel, heatingModel: tenancies.heatingModel, unitId: units.id, parentUnitId: units.parentUnitId }).from(tenancies)
    .innerJoin(units, eq(tenancies.unitId, units.id)).where(eq(units.propertyId, propertyId))
  // Die Vorauszahlungen und die Heizpositionen des Objekts, für den Restfall „Mieter heizt selbst“ und die getrennt
  // abgerechnete Heizung (`getsObjectSettlement`, #756, #1239)
  const full = new Map((await readTenancies(db)).map((t) => [t.id, t]))
  const items = (await readCostItems(db)).filter((c) => c.propertyId === propertyId)
  const homes = (await db.select({ id: units.id, parentUnitId: units.parentUnitId }).from(units).where(eq(units.propertyId, propertyId)))
    .map((u) => ({ ...u, ...(noHeat.has(u.id) ? { noConnection: ['waerme' as const] } : {}) }))
  return rows.map((r) => ({ ...r, start: full.get(r.id)?.start ?? r.start, end: full.get(r.id)?.end ?? null })).map((t) => {
    // Bekommt der Mieter gar keine Abrechnung (Pauschale oder Inklusivmiete für Kaltes und Heizung), steht nichts aus
    // (Abschlussdurchsicht W1). Die Regel ist die der Berechnung (`getsSettlement`, #756): „Mieter heizt selbst“ zählt
    // als Abrechnung, im Restfall (Kaltes nicht abgerechnet) nur mit Anlass im Zeitraum (`getsObjectSettlement`). Die getrennte
    // Heizkostenabrechnung je Anlage (unten) folgt `settlesHeating`. #761: Trägt ein Selbstversorger fälschlich eine Position
    // der Anlage (`co2.self-supply-mixed`, Fehler der Berechnung), rechnet die Berechnung ihn dort mit; dann steht diese
    // Heizkostenabrechnung auch für ihn aus (`plantItemReaches`, bewusst weit wie `hasHeatingCost`).
    const heatingSettles = settlesHeating(t.heatingModel)
    const selfSupplied = t.heatingModel === 'selfSupply'
    const to = t.end ?? today
    const unit = { id: t.unitId, parentUnitId: t.parentUnitId, ...(noHeat.has(t.unitId) ? { noConnection: ['waerme' as const] } : {}) }
    let last: DepositStatementInfo['last'] = null
    const pending: string[] = []
    // Ohne lesbaren Einzug gibt es keinen Zeitraum (#1374); das Mietkonto und die Abrechnung sagen es
    if (!isCalendarDay(t.start)) return { tenancyId: t.id, last, lastHeating: null, pending, openRentCents: openRent.get(t.id) ?? 0 }
    // Nach dem Auszug auch der Zeitraum, in dem die Heizperiode des Auszugs endet (#1241)
    for (const p of periodsBetween(rules, t.start, t.end === null ? to : lastHeatingDay(t.end, { rules, plants }))) {
      const frozen = closed.find((c) => c.period === p.key)
      if (!frozen) {
        const whole = full.get(t.id)
        if (whole && getsObjectSettlement(whole, p, { rules, units: homes, plants, costItems: items }) && settlementDeadline(p) >= today) pending.push(periodLabel(p))
        continue
      }
      const balance = balanceOf(frozen.settlement, t.id)
      // #1021: Ergebnis samt Nachberechnungen
      const added = supplements.filter((x) => x.period === p.key).flatMap((x) => x.stand.statements.filter((st) => st.tenancyId === t.id).map((st) => st.balanceCents))
      if (balance !== null) last = lastOf(`${periodLabel(p)}${added.length > 0 ? ' mit Nachberechnung' : ''}`, added.reduce((a, b) => a + b, balance), `objekt:${propertyId}|${p.key}|${t.id}`)
    }
    let lastHeating: DepositStatementInfo['lastHeating'] = null
    let lastHeatingTo = ''
    for (const plant of plants) {
      const serves = servesUnit(plant, unit)
      for (const h of periodsBetween(plantRules(plant, rules), t.start, to)) {
        if (!settledSeparately(plant, rules, h)) continue
        const frozen = closedHeating.find((c) => c.plantId === plant.id && c.period === h.key)
        if (!frozen) {
          // Ohne Anschluss nur, wenn eine Position der Anlage die Wohnung trotzdem trifft (#1239)
          const whole = full.get(t.id)
          const stock = { units: homes, costItems: items }
          const borne = !serves ? !!whole && getsPlantSettlement(whole, plant, h, stock) : heatingSettles || (selfSupplied && !!whole && plantItemReaches(whole, plant, h, stock))
          if (borne && settlementDeadline(h) >= today) pending.push(`Heizkosten ${periodLabel(h)}`)
          continue
        }
        const balance = balanceOf(frozen.settlement, t.id)
        if (balance !== null && h.to > lastHeatingTo) {
          lastHeating = lastOf(periodLabel(h), balance, `anlage:${plant.id}|${h.key}|${t.id}`)
          lastHeatingTo = h.to
        }
      }
    }
    return { tenancyId: t.id, last, lastHeating, pending, openRentCents: openRent.get(t.id) ?? 0 }
  })
}

// Der Hinweis „Ist das die Kaution?“ der Steuer (calc.ts, `possibleDeposits`) kennt die Kautionsbuchungen nicht. Eine
// Mietzahlung, die aus einer Verrechnung stammt, ist sicher nicht die Kaution; sie fällt hier heraus, bevor die Seite
// sie zum Umbuchen anbietet (das endete sonst mit einer Meldung).
export async function withoutBoundDeposits(db: Executor, report: TaxReport): Promise<TaxReport> {
  const received = report.income.received
  if (!received || received.possibleDeposits.length === 0) return report
  const bound = new Set((await readDepositEntries(db)).flatMap((e) => (e.paymentId ? [e.paymentId] : [])))
  return { ...report, income: { ...report.income, received: { ...received, possibleDeposits: received.possibleDeposits.filter((d) => !bound.has(d.paymentId)) } } }
}

// Der Saldo eines Mietverhältnisses im eingefrorenen Stand, vorsichtig gelesen: Er kann aus einer älteren Version stammen.
export function balanceOf(settlement: unknown, tenancyId: string): number | null {
  const stand = openFrozen(settlement)
  const statements = stand !== null ? Reflect.get(stand, 'statements') : null
  if (!Array.isArray(statements)) return null
  let sum: number | null = null
  for (const st of statements) {
    if (st === null || typeof st !== 'object' || Reflect.get(st, 'tenancyId') !== tenancyId) continue
    const b = Reflect.get(st, 'balanceCents')
    if (typeof b === 'number') sum = (sum ?? 0) + b
  }
  return sum
}
