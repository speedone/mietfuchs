// Gespeicherte Forderungen gegen den Mieter (#900) lesen und schreiben: Schaden, verlorener Schlüssel, Mietrückstand aus
// einem anderen Programm, Sonstiges. Die Prüfungen stehen hier, vor jedem Schreiben. Den Stand je Forderung (gezahlt,
// offen) rechnet server/src/tenantClaims.ts. Entwurf: docs/superpowers/specs/2026-12-19-forderungen-design.md.
//
// Rechtlich ist die Forderung aus einem Schaden ein Anspruch auf Schadensersatz (§ 280 Abs. 1, § 535 BGB, Obhutspflicht
// des Mieters), kein Posten der Betriebskostenabrechnung (§ 1 Abs. 2 Nr. 2 BetrKV: Instandsetzung ist keine
// Betriebskostenart). Den Betrag setzt der Vermieter; einen Abzug „neu für alt“ rechnet Mietfuchs nicht.
import { readDay } from '../../../shared/readDay.ts'
import { isCalendarDay } from '../../../shared/calendarDay.ts'
import { and, asc, eq, gt, notExists } from 'drizzle-orm'
import type { Executor } from './client.ts'
import { readStock } from './read.ts'
import { rentElsewhereFromOf } from './readable.ts'
import { arrearsSuperseded, monthsLedBefore } from '../tenantClaims.ts'
import { damages, depositEntries, installmentPlans, payments, properties, STORED_CLAIM_KINDS, tenancies, tenantClaims, units } from './schema.ts'
import { claimTargetOf, storedClaimDesignation } from '../../../shared/claims.ts'
import { monthSpanText } from '../../../shared/heatingPeriod.ts'
import type { DepositPurpose, StoredClaimKind, StoredTenantClaim, Unit } from '../../../shared/types.ts'

export class TenantClaimError extends Error {
  status: 400 | 404 | 409
  constructor(status: 400 | 404 | 409, message: string) {
    super(message)
    this.status = status
  }
}

export const NO_TENANT_CLAIM = 'Diese Forderung gibt es nicht (mehr). Bitte laden Sie die Seite neu.'
// Ein Mietrückstand aus einem anderen Programm verdoppelte den des Mietkontos (#900, Nachtrag aus #897).
export const ARREARS_FROM_LEDGER = 'Für dieses Objekt führt Mietfuchs ein Mietkonto; der Mietrückstand kommt von dort. Erfassen Sie fehlende Mieten im Mietkonto statt als Forderung.'
export const CLAIM_HAS_PAYMENTS = 'Auf diese Forderung sind Zahlungen erfasst (Mietkonto oder Kaution). Löschen Sie die Forderung erst, wenn Sie diese Zahlungen gelöscht oder einer anderen Forderung zugeordnet haben.'
export const CLAIM_IN_RATES = 'Für diese Forderung gibt es eine Ratenvereinbarung. Um sie zu löschen oder Betrag oder Art zu ändern (von und zu Mietrückstand), löschen Sie zuerst die Vereinbarung (Stammdaten, beim Mietverhältnis unter „Mehr“ bei „Ratenvereinbarung …“).'
const REASON_MAX = 200
const NOTE_MAX = 500

export async function readStoredTenantClaims(db: Executor): Promise<StoredTenantClaim[]> {
  const rows = await db.select().from(tenantClaims).orderBy(asc(tenantClaims.date), asc(tenantClaims.id))
  return rows.map((r): StoredTenantClaim => ({
    id: r.id, tenancyId: r.tenancyId, kind: r.kind, date: r.date, amountCents: r.amountCents, reason: r.reason,
    ...(r.damageId !== null ? { damageId: r.damageId } : {}), taxable: r.taxable, ...(r.note !== null ? { note: r.note } : {}),
  }))
}

const fieldOf = (body: unknown, key: string): { given: boolean; value: unknown } =>
  typeof body === 'object' && body !== null && Object.hasOwn(body, key) ? { given: true, value: Reflect.get(body, key) } : { given: false, value: undefined }

async function propertyOfTenancy(db: Executor, tenancyId: string): Promise<string | null> {
  const [row] = await db.select({ propertyId: units.propertyId }).from(tenancies).innerJoin(units, eq(tenancies.unitId, units.id)).where(eq(tenancies.id, tenancyId))
  return row?.propertyId ?? null
}

// Führt das Objekt ein Mietkonto? Ja, sobald ein Mietverhältnis eine Mietzahlung über 0 hat (dieselbe Regel wie der Beginn
// der Erfassung im Mietkonto, rentAllocation.ts: vor der ersten Zahlung gilt nichts als offen).
export async function keepsRentLedger(db: Executor, propertyId: string): Promise<boolean> {
  // Eine Zahlung aus einer Verrechnung der Kaution zählt nicht (Durchsicht M1, wie `keepsLedgerIn`).
  const [row] = await db.select({ id: payments.id }).from(payments).innerJoin(tenancies, eq(tenancies.id, payments.tenancyId)).innerJoin(units, eq(units.id, tenancies.unitId))
    .where(and(eq(units.propertyId, propertyId), eq(payments.kind, 'rent'), gt(payments.amountCents, 0), notExists(db.select({ id: depositEntries.id }).from(depositEntries).where(eq(depositEntries.paymentId, payments.id))))).limit(1)
  return row !== undefined
}

// #1119: Führt ab `rentElsewhereFrom` ein anderes Programm die Mieten, gilt dieselbe Regel wie beim Lesen
// (`arrearsSuperseded`): Was dann nicht zählte, wird auch nicht angelegt. Der Satz nennt den Monat.
async function arrearsRefusal(db: Executor, propertyId: string, tenancyId: string, date: string): Promise<string | null> {
  const from = await rentElsewhereFromOf(db, propertyId) ?? undefined
  if (from === undefined) return (await keepsRentLedger(db, propertyId)) ? ARREARS_FROM_LEDGER : null
  const stock = await readStock(db)
  const all: readonly Pick<Unit, 'id' | 'propertyId'>[] = stock.units
  const own = new Set(all.filter((u) => u.propertyId === propertyId).map((u) => u.id))
  const tenancies = stock.tenancies.filter((t) => own.has(t.unitId))
  const fromDeposit = new Set(stock.depositPaymentIds ?? [])
  if (!arrearsSuperseded({ tenancyId, date }, from, stock.payments, tenancies, fromDeposit)) return null
  const led = monthsLedBefore(tenancyId, from, stock.payments, tenancies, fromDeposit)
  const [first, next] = [led?.start ?? from, monthSpanText([from])]
  // Vor dem Mietbeginn gibt es nichts zu fordern; führt das Konto ab dort, bleibt nur „ab“.
  const begins = tenancies.find((t) => t.id === tenancyId)?.start.slice(0, 7) === first
  return `Für ${monthSpanText([first, led?.end ?? from])} führt Mietfuchs die Miete dieses Mietverhältnisses im Mietkonto; ein Rückstand aus dieser Zeit steht dort. Als Forderung tragen Sie nur Rückstände ${begins ? '' : `von vor ${monthSpanText([first])} oder `}ab ${next} ein, mit einem Stand aus dieser Zeit. Ab ${next} ziehen Sie die Mieten in einem anderen Programm ein.`
}

async function paymentsOn(db: Executor, id: string): Promise<number> {
  return (await db.select({ id: payments.id }).from(payments).where(and(eq(payments.kind, 'tenantClaim'), eq(payments.designatedClaim, storedClaimDesignation(id))))).length
}

// Der Rumpf über den bisherigen Stand gelegt und geprüft. Das Mietverhältnis wechselt nicht (Zahlungen hängen daran).
export async function mergeTenantClaim(db: Executor, current: StoredTenantClaim | null, id: string, body: unknown): Promise<StoredTenantClaim> {
  const tenancy = fieldOf(body, 'tenancyId')
  const tenancyId = current?.tenancyId ?? (typeof tenancy.value === 'string' ? tenancy.value : '')
  if (tenancyId === '') throw new TenantClaimError(400, 'Bitte wählen Sie das Mietverhältnis.')
  if (current && tenancy.given && tenancy.value !== current.tenancyId) {
    throw new TenantClaimError(400, 'Eine Forderung wechselt nicht in ein anderes Mietverhältnis. Legen Sie sie dort bitte neu an.')
  }
  const propertyId = await propertyOfTenancy(db, tenancyId)
  if (propertyId === null) throw new TenantClaimError(404, 'Dieses Mietverhältnis gibt es nicht (mehr). Bitte laden Sie die Seite neu; gespeichert wurde nichts.')

  const kindField = fieldOf(body, 'kind')
  const kind: StoredClaimKind | undefined = STORED_CLAIM_KINDS.find((k) => k === (kindField.given ? kindField.value : current?.kind))
  if (!kind) throw new TenantClaimError(400, 'Bitte wählen Sie die Art der Forderung: Schaden, Schlüssel, Mietrückstand oder Sonstiges.')

  const dateField = fieldOf(body, 'date')
  const date = dateField.given ? dateField.value : current?.date
  if (typeof date !== 'string' || !isCalendarDay(date)) throw new TenantClaimError(400, 'Der Tag der Forderung fehlt oder ist kein Datum. Bitte wählen Sie ihn im Kalender.')

  const amountField = fieldOf(body, 'amountCents')
  const amountCents = amountField.given ? amountField.value : current?.amountCents
  if (typeof amountCents !== 'number' || !Number.isInteger(amountCents) || amountCents <= 0) throw new TenantClaimError(400, 'Der Betrag der Forderung ist ein Betrag größer als 0.')

  const reasonField = fieldOf(body, 'reason')
  const reasonRaw = reasonField.given ? reasonField.value : current?.reason
  const reason = typeof reasonRaw === 'string' ? reasonRaw.trim() : ''
  if (reason === '') throw new TenantClaimError(400, 'Bitte nennen Sie den Grund der Forderung, etwa „Brandfleck im Parkett, Wohnzimmer“.')
  if (reason.length > REASON_MAX) throw new TenantClaimError(400, `Der Grund hat höchstens ${REASON_MAX} Zeichen.`)

  const noteField = fieldOf(body, 'note')
  const noteRaw = noteField.given ? noteField.value : current?.note
  if (noteRaw !== undefined && noteRaw !== null && typeof noteRaw !== 'string') throw new TenantClaimError(400, 'Die Notiz ist ein Text.')
  const note = typeof noteRaw === 'string' ? noteRaw.trim() : ''
  if (note.length > NOTE_MAX) throw new TenantClaimError(400, `Die Notiz hat höchstens ${NOTE_MAX} Zeichen.`)

  const taxField = fieldOf(body, 'taxable')
  if (taxField.given && typeof taxField.value !== 'boolean') throw new TenantClaimError(400, 'Ob die Zahlung als Einnahme zählt, ist ja oder nein.')
  const taxable = taxField.given && typeof taxField.value === 'boolean' ? taxField.value : (current?.taxable ?? true)

  const damageField = fieldOf(body, 'damageId')
  const damageRaw = damageField.given ? damageField.value : current?.damageId
  if (damageRaw !== undefined && damageRaw !== null && typeof damageRaw !== 'string') throw new TenantClaimError(400, 'Der Schaden ist unbekannt. Bitte wählen Sie ihn neu.')
  // Ein Mietrückstand hat keinen Schaden (Durchsicht S2): Ein beim Wechsel der Art stehen gebliebener fällt weg, sonst hielte
  // er das Mietverhältnis im Objekt fest, ohne dass das Fenster ihn zeigt.
  const damageId = kind !== 'arrears' && typeof damageRaw === 'string' && damageRaw !== '' ? damageRaw : undefined
  if (damageId !== undefined && (!current || damageId !== current.damageId)) {
    const [d] = await db.select({ propertyId: damages.propertyId, kind: damages.kind }).from(damages).where(eq(damages.id, damageId))
    if (!d) throw new TenantClaimError(400, 'Diesen Schaden gibt es nicht (mehr). Bitte wählen Sie ihn neu oder keinen.')
    // Durchsicht S5: ein Anliegen des Mieters (Meldung) ist kein Schaden.
    if (d.kind === 'request') throw new TenantClaimError(400, 'Das ist eine Meldung, kein Schaden. Bitte wählen Sie einen Schaden oder keinen.')
    // Durchsicht S4: nur ein Schaden desselben Objekts.
    if (d.propertyId !== propertyId) throw new TenantClaimError(400, 'Der Schaden gehört zu einem anderen Objekt. Bitte wählen Sie einen Schaden dieses Objekts.')
  }

  // Bedienprüfung #1036, M1: Mit Vereinbarung bleibt der Betrag fest. Weniger sähe wie eine gezahlte Rate aus, mehr stünde
  // in keiner Rate, und einen Tippfehler nach oben könnte man nicht zurücknehmen (Gegenprüfung #1142).
  if (current && amountCents !== current.amountCents && (await inInstallments(db, id))) throw new TenantClaimError(409, CLAIM_IN_RATES)

  // #1119, Teil 2: Ein Mietrückstand steht in der Steuer in eigener Zeile, und seine Verrechnung läuft unter „Mietrückstand“.
  // Mit Zahlungen oder Raten darauf bleibt es deshalb dabei, in beide Richtungen.
  if (current && (current.kind === 'arrears') !== (kind === 'arrears')) {
    if (await inInstallments(db, id)) throw new TenantClaimError(409, CLAIM_IN_RATES)
    if ((await paymentsOn(db, id)) > 0) throw new TenantClaimError(409, 'Auf diese Forderung sind Zahlungen erfasst. Aus einem Mietrückstand wird dann keine andere Forderung und umgekehrt; legen Sie sie bitte eigens an.')
  }
  if (kind === 'arrears') {
    // Neu oder zum Rückstand gemacht: nur ohne Mietkonto. Eine gespeicherte bleibt änderbar (Stand nachziehen), auch
    // wenn das Mietkonto inzwischen begonnen hat; sie zählt dann in keiner Summe (`superseded`).
    // Ohne lesbaren bisherigen Tag (#1395) zählte sie schon nicht mit: Der wahre Tag lässt sich immer eintragen.
    const refusal = await arrearsRefusal(db, propertyId, tenancyId, date)
    if (refusal !== null && (!current || current.kind !== 'arrears' || (current.date !== date && readDay(current.date) !== null && (await arrearsRefusal(db, propertyId, tenancyId, current.date)) === null))) throw new TenantClaimError(409, refusal)
  }

  return {
    id, tenancyId, kind, date, amountCents, reason, ...(damageId !== undefined ? { damageId } : {}), taxable, ...(note !== '' ? { note } : {}),
  }
}

export async function writeTenantClaim(db: Executor, claim: StoredTenantClaim, isNew: boolean): Promise<void> {
  const row = { tenancyId: claim.tenancyId, kind: claim.kind, date: claim.date, amountCents: claim.amountCents, reason: claim.reason, damageId: claim.damageId ?? null, taxable: claim.taxable, note: claim.note ?? null }
  if (isNew) await db.insert(tenantClaims).values({ id: claim.id, ...row })
  else await db.update(tenantClaims).set(row).where(eq(tenantClaims.id, claim.id))
}

// Ob eine Ratenvereinbarung (#1036) die Forderung nennt: Ohne sie zeigte die Vereinbarung alle Raten als bezahlt.
async function inInstallments(db: Executor, id: string): Promise<boolean> {
  const rows = await db.select({ id: installmentPlans.id }).from(installmentPlans)
    .where(and(eq(installmentPlans.subject, 'claim'), eq(installmentPlans.designation, storedClaimDesignation(id))))
  return rows.length > 0
}

// Nur ohne Zahlungen darauf (auch keine aus der Kaution verrechnete): Sonst zeigten sie ins Leere.
export async function removeTenantClaim(db: Executor, id: string): Promise<boolean> {
  const [found] = await db.select({ id: tenantClaims.id }).from(tenantClaims).where(eq(tenantClaims.id, id))
  if (!found) return false
  if ((await paymentsOn(db, id)) > 0) throw new TenantClaimError(409, CLAIM_HAS_PAYMENTS)
  if (await inInstallments(db, id)) throw new TenantClaimError(409, CLAIM_IN_RATES)
  await db.delete(tenantClaims).where(eq(tenantClaims.id, id))
  return true
}

async function rentsElsewhere(db: Executor, tenancyId: string): Promise<boolean> {
  const propertyId = await propertyOfTenancy(db, tenancyId)
  return propertyId !== null && (await rentElsewhereFromOf(db, propertyId)) !== null
}
async function arrearsPayable(db: Executor, tenancyId: string, date: string): Promise<boolean> {
  const propertyId = await propertyOfTenancy(db, tenancyId)
  if (propertyId === null) return false
  return (await rentElsewhereFromOf(db, propertyId)) !== null && (await arrearsRefusal(db, propertyId, tenancyId, date)) === null
}

// Passt die Forderung zum Zweck der Verrechnung mit der Kaution (#1119)? „Mietrückstand“ und die Forderung „Mietrückstand aus
// einem anderen Programm“ gehören zusammen, jede andere zu Schaden oder Sonstigem. Als Satz oder null.
export async function claimPurposeProblem(db: Executor, designation: string, purpose: DepositPurpose): Promise<string | null> {
  const target = claimTargetOf(designation)
  const [row] = target?.kind === 'stored' ? await db.select({ kind: tenantClaims.kind }).from(tenantClaims).where(eq(tenantClaims.id, target.claimId)) : []
  if (target?.kind === 'stored' && !row) return null // den Satz dazu hat `storedClaimProblemIn`
  const arrears = row?.kind === 'arrears'
  if (arrears === (purpose === 'rent')) return null
  return arrears
    ? 'Diese Forderung ist ein Mietrückstand. Wählen Sie bei „Verrechnet mit“ „Mietrückstand“ oder eine andere Forderung.'
    : 'Mit „Mietrückstand“ verrechnen Sie nur einen Mietrückstand aus einem anderen Programm. Wählen Sie bei „Verrechnet mit“ „Schaden“ oder „Sonstiges“ oder eine andere Forderung.'
}

// #1395: Ohne lesbaren Tag nimmt ein Mietrückstand aus einem anderen Programm nichts an, auch nicht mehr auf eine schon gebuchte
// Zahlung (`claimIncreaseProblem`).
async function undatedArrearsProblem(db: Executor, tenancyId: string, row: { kind: string; date: string }): Promise<string | null> {
  if (row.kind !== 'arrears' || readDay(row.date) !== null || !(await rentsElsewhere(db, tenancyId))) return null
  return `Bei diesem Mietrückstand ist als Datum „${row.date}“ gespeichert, und diesen Tag gibt es nicht. Vielleicht enthält ihn das Mietkonto schon, dann stünde der Betrag doppelt da. Tragen Sie zuerst das Datum der Forderung im Mietkonto über „✎ Bearbeiten“ neu ein.`
}
export async function claimIncreaseProblem(db: Executor, tenancyId: string, designation: string): Promise<string | null> {
  const target = claimTargetOf(designation)
  if (target?.kind !== 'stored') return null
  const [row] = await db.select({ kind: tenantClaims.kind, date: tenantClaims.date }).from(tenantClaims).where(eq(tenantClaims.id, target.claimId))
  return row ? undatedArrearsProblem(db, tenancyId, row) : null
}

// Ob eine gespeicherte Forderung eine Zahlung des Mietverhältnisses annimmt, als Satz oder null (repository.ts,
// `claimDesignationProblem`). Auf einen Mietrückstand aus einem anderen Programm nur mit der Angabe am
// Objekt, dass die Mieten dort eingezogen werden (#1119), und nur, solange er zählt (dieselbe Regel wie `payable`).
export async function storedClaimProblemIn(db: Executor, tenancyId: string, claimId: string): Promise<string | null> {
  const [row] = await db.select({ tenancyId: tenantClaims.tenancyId, kind: tenantClaims.kind, date: tenantClaims.date }).from(tenantClaims).where(eq(tenantClaims.id, claimId))
  if (!row) return 'Diese Forderung gibt es nicht (mehr). Wählen Sie bei „Für Forderung“ eine andere.'
  if (row.tenancyId !== tenancyId) return 'Diese Forderung gehört zu einem anderen Mietverhältnis. Wählen Sie das Mietverhältnis der Forderung oder eine andere Forderung.'
  const undated = await undatedArrearsProblem(db, tenancyId, row)
  if (undated !== null) return undated
  if (row.kind === 'arrears' && !(await arrearsPayable(db, tenancyId, row.date))) return 'Auf einen Mietrückstand aus einem anderen Programm erfassen Sie hier keine Zahlung; ändern Sie stattdessen Betrag und Stand der Forderung. Zahlungen nimmt er nur an, wenn am Objekt „Die Mieten ziehe ich in einem anderen Programm ein“ angegeben ist und das Mietkonto den Rückstand nicht schon führt.'
  return null
}
