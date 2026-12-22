// Ratenvereinbarungen (#988) lesen und schreiben. Die Prüfungen stehen hier, vor jedem Schreiben: Gestalt des Rumpfs,
// Summen (Raten = Gesamtbetrag = Monate), Raten aufsteigend und nicht vor dem Tag der Vereinbarung, ein Monat bzw. eine
// Abrechnung in höchstens einer Vereinbarung, und höchstens, was beim Anlegen offen ist (`limits`, gerechnet von der Route
// aus Mietkonto und offenen Posten, damit hier keine zweite Rechnung entsteht). Den Stand je Rate rechnet
// server/src/installments.ts.
import { asc, eq, inArray } from 'drizzle-orm'
import type { Executor } from './client.ts'
import { INSTALLMENT_SUBJECTS, installmentPlanMonths, installmentPlanRates, installmentPlans, tenancies, units } from './schema.ts'
import type { InstallmentMonth, InstallmentPlan, InstallmentRate, InstallmentSubject } from '../../../shared/types.ts'

// Eine Ablehnung mit einem Satz für den Nutzer; die Fehlerbehandlung in index.ts gibt Status und Satz weiter.
export class InstallmentError extends Error {
  status: 400 | 404 | 409
  constructor(status: 400 | 404 | 409, message: string) {
    super(message)
    this.status = status
  }
}

export const NO_INSTALLMENT_PLAN = 'Diese Ratenvereinbarung gibt es nicht (mehr). Bitte laden Sie die Seite neu.'
const NOTE_MAX = 500
const MAX_RATES = 120
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/
// Wie `isCalendarDay` in repository.ts; hier eigens, weil read.ts diese Datei liest und repository.ts read.ts.
const isCalendarDay = (v: string): boolean => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return false
  const d = new Date(`${v}T00:00:00Z`)
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v
}
const euro = (cents: number): string => `${(cents / 100).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`
const germanDay = (day: string): string => `${day.slice(8, 10)}.${day.slice(5, 7)}.${day.slice(0, 4)}`

export async function readInstallmentPlans(db: Executor): Promise<InstallmentPlan[]> {
  const plans = await db.select().from(installmentPlans).orderBy(asc(installmentPlans.agreedOn), asc(installmentPlans.id))
  if (plans.length === 0) return []
  const rates = await db.select().from(installmentPlanRates).orderBy(asc(installmentPlanRates.planId), asc(installmentPlanRates.position))
  const months = await db.select().from(installmentPlanMonths).orderBy(asc(installmentPlanMonths.planId), asc(installmentPlanMonths.month))
  return plans.map((p): InstallmentPlan => {
    const own = months.filter((m) => m.planId === p.id).map((m) => ({ month: m.month, cents: m.cents }))
    return {
      id: p.id,
      tenancyId: p.tenancyId,
      subject: p.subject,
      ...(p.designation !== null ? { designation: p.designation } : {}),
      agreedOn: p.agreedOn,
      createdOn: p.createdOn,
      totalCents: p.totalCents,
      rates: rates.filter((r) => r.planId === p.id).map((r) => ({ dueOn: r.dueOn, cents: r.cents })),
      ...(p.subject === 'arrears' ? { months: own } : {}),
      acceleration: p.acceleration,
      ...(p.note !== null ? { note: p.note } : {}),
    }
  })
}

export async function installmentPlansOfProperty(db: Executor, propertyId: string): Promise<InstallmentPlan[]> {
  const inProperty = new Set(
    (await db.select({ id: tenancies.id }).from(tenancies).innerJoin(units, eq(tenancies.unitId, units.id)).where(eq(units.propertyId, propertyId))).map((r) => r.id),
  )
  return (await readInstallmentPlans(db)).filter((p) => inProperty.has(p.tenancyId))
}

const fieldOf = (body: unknown, key: string): { given: boolean; value: unknown } =>
  typeof body === 'object' && body !== null && Object.hasOwn(body, key) ? { given: true, value: Reflect.get(body, key) } : { given: false, value: undefined }

const isCents = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v > 0

function ratesOf(raw: unknown): InstallmentRate[] {
  if (!Array.isArray(raw) || raw.length === 0) throw new InstallmentError(400, 'Bitte geben Sie mindestens eine Rate mit Tag und Betrag an.')
  if (raw.length > MAX_RATES) throw new InstallmentError(400, `Höchstens ${MAX_RATES} Raten.`)
  return raw.map((r: unknown, k) => {
    const dueOn = fieldOf(r, 'dueOn').value
    const cents = fieldOf(r, 'cents').value
    if (typeof dueOn !== 'string' || !isCalendarDay(dueOn)) throw new InstallmentError(400, `Der Fälligkeitstag der ${k + 1}. Rate fehlt oder ist kein Datum.`)
    if (!isCents(cents)) throw new InstallmentError(400, `Der Betrag der ${k + 1}. Rate ist ein Betrag größer als 0.`)
    return { dueOn, cents }
  })
}

function monthsOf(raw: unknown): InstallmentMonth[] {
  if (!Array.isArray(raw) || raw.length === 0) throw new InstallmentError(400, 'Bitte wählen Sie mindestens einen Monat mit offener Miete.')
  const out = raw.map((m: unknown) => {
    const month = fieldOf(m, 'month').value
    const cents = fieldOf(m, 'cents').value
    if (typeof month !== 'string' || !MONTH.test(month)) throw new InstallmentError(400, 'Ein Monat der Vereinbarung ist kein Monat.')
    if (!isCents(cents)) throw new InstallmentError(400, 'Der Betrag eines Monats ist ein Betrag größer als 0.')
    return { month, cents }
  }).sort((a, b) => (a.month < b.month ? -1 : a.month > b.month ? 1 : 0))
  if (new Set(out.map((m) => m.month)).size !== out.length) throw new InstallmentError(400, 'Ein Monat steht doppelt in der Vereinbarung.')
  return out
}

// Was sich beim Anlegen vereinbaren lässt (von der Route gerechnet, ohne die Vereinbarung selbst; bei Abrechnung und
// Forderung genau dieser Betrag, je Monat höchstens):
// je Abrechnung der offene Rest der Nachzahlung, je Monat der mahnfähige Rückstand am Tag der Vereinbarung, je Forderung
// (#1036) ihr offener Rest (`TenantClaimView.openCents`; ohne Mietrückstand aus einem anderen Programm).
export type InstallmentLimits = { settlements: ReadonlyMap<string, number>; months: ReadonlyMap<string, number>; claims?: ReadonlyMap<string, number> }

// Der Rumpf über den bisherigen Stand gelegt und geprüft. Mietverhältnis und Gegenstand wechseln nicht. `today` wird beim
// Anlegen der Tag des Anlegens (`createdOn`); ein `createdOn` im Rumpf zählt nie, beim Ändern bleibt der gespeicherte.
export function mergeInstallmentPlan(current: InstallmentPlan | null, id: string, body: unknown, others: readonly InstallmentPlan[], limits: InstallmentLimits, today: string): InstallmentPlan {
  const createdOn = current?.createdOn ?? today
  const tenancy = fieldOf(body, 'tenancyId')
  const tenancyId = current?.tenancyId ?? (typeof tenancy.value === 'string' ? tenancy.value : '')
  if (tenancyId === '') throw new InstallmentError(400, 'Bitte wählen Sie das Mietverhältnis.')
  if (current && tenancy.given && tenancy.value !== current.tenancyId) throw new InstallmentError(400, 'Eine Ratenvereinbarung wechselt nicht in ein anderes Mietverhältnis. Legen Sie sie dort bitte neu an.')

  const subjectRaw = fieldOf(body, 'subject')
  const subject: InstallmentSubject | undefined = current?.subject ?? INSTALLMENT_SUBJECTS.find((s) => s === subjectRaw.value)
  if (!subject) throw new InstallmentError(400, 'Bitte wählen Sie, worüber die Raten vereinbart sind: Nachzahlung aus einer Abrechnung, Mietrückstand oder sonstige Forderung.')
  if (current && subjectRaw.given && subjectRaw.value !== current.subject) throw new InstallmentError(400, 'Der Gegenstand einer Ratenvereinbarung ändert sich nicht. Legen Sie bitte eine neue an.')

  const agreed = fieldOf(body, 'agreedOn')
  const agreedOn = agreed.given ? agreed.value : current?.agreedOn
  if (typeof agreedOn !== 'string' || !isCalendarDay(agreedOn)) throw new InstallmentError(400, 'Der Tag der Vereinbarung fehlt oder ist kein Datum.')

  const ratesField = fieldOf(body, 'rates')
  const rates = ratesField.given ? ratesOf(ratesField.value) : (current?.rates ?? ratesOf(undefined))
  for (const [k, r] of rates.entries()) {
    if (r.dueOn < agreedOn) throw new InstallmentError(400, `Die ${k + 1}. Rate ist vor dem Tag der Vereinbarung fällig (${germanDay(r.dueOn)}).`)
    const prev = rates[k - 1]
    if (prev && r.dueOn < prev.dueOn) throw new InstallmentError(400, 'Bitte ordnen Sie die Raten nach dem Fälligkeitstag.')
  }
  const totalCents = rates.reduce((a, r) => a + r.cents, 0)
  // Beim Ändern bleiben Betrag, Abrechnung und Monate: Was offen war, wissen die Raten selbst nicht mehr (der Mieter hat
  // inzwischen gezahlt). Geändert werden Tag, Raten, Verfallklausel und Notiz.
  if (current) {
    if (totalCents !== current.totalCents) throw new InstallmentError(400, `Die Raten ergeben ${euro(totalCents)}, vereinbart sind ${euro(current.totalCents)}. Für einen anderen Betrag legen Sie bitte eine neue Vereinbarung an.`)
    if (fieldOf(body, 'months').given && JSON.stringify(monthsOf(fieldOf(body, 'months').value)) !== JSON.stringify(current.months ?? [])) {
      throw new InstallmentError(400, 'Die Monate einer Ratenvereinbarung ändern sich nicht. Legen Sie bitte eine neue an.')
    }
  }
  const sameTenancy = others.filter((p) => p.tenancyId === tenancyId && p.id !== id)

  let designation: string | undefined
  let months: InstallmentMonth[] | undefined
  if (subject === 'settlement' || subject === 'claim') {
    const claim = subject === 'claim'
    const s = fieldOf(body, 'designation')
    designation = current?.designation ?? (typeof s.value === 'string' && s.value !== '' ? s.value : undefined)
    if (designation === undefined) throw new InstallmentError(400, claim ? 'Bitte wählen Sie die Forderung, die in Raten gezahlt wird.' : 'Bitte wählen Sie die Abrechnung, deren Nachzahlung in Raten gezahlt wird.')
    if (current && s.given && s.value !== current.designation) throw new InstallmentError(400, `${claim ? 'Die Forderung' : 'Die Abrechnung'} einer Ratenvereinbarung ändert sich nicht. Legen Sie bitte eine neue an.`)
    if (sameTenancy.some((p) => p.subject === subject && p.designation === designation)) throw new InstallmentError(409, `Für diese ${claim ? 'Forderung' : 'Nachzahlung'} gibt es schon eine Ratenvereinbarung. Bitte ändern Sie diese.`)
    const open = current ? Infinity : (claim ? limits.claims : limits.settlements)?.get(designation)
    if (open === undefined) throw new InstallmentError(400, claim ? 'Diese Forderung ist nicht offen oder gehört nicht zu diesem Mietverhältnis.' : 'Für diese Abrechnung ist keine Nachzahlung offen.')
    if (totalCents > open) throw new InstallmentError(400, `Die Raten ergeben ${euro(totalCents)}, offen sind ${claim ? 'aus dieser Forderung' : 'aus dieser Abrechnung'} ${euro(open)}.`)
    // Durchsicht #1036, S1: immer der ganze offene Rest. Bliebe ein Teil außerhalb, tilgte jede Zahlung zuerst ihn, und die
    // Rate, für die der Mieter zahlt, stünde weiter als offen da.
    if (!current && totalCents < open) throw new InstallmentError(400, `Die Raten ergeben ${euro(totalCents)}, offen sind ${claim ? 'aus dieser Forderung' : 'aus dieser Abrechnung'} ${euro(open)}. Vereinbart wird der ganze offene Rest; zahlt der Mieter einen Teil sofort, legen Sie ihn als erste Rate an.`)
  } else {
    const m = fieldOf(body, 'months')
    months = m.given ? monthsOf(m.value) : (current?.months ?? monthsOf(undefined))
    const taken = new Set(sameTenancy.flatMap((p) => (p.months ?? []).map((x) => x.month)))
    const twice = months.find((x) => taken.has(x.month))
    if (twice) throw new InstallmentError(409, `Der Monat ${twice.month.slice(5, 7)}/${twice.month.slice(0, 4)} steht schon in einer anderen Ratenvereinbarung.`)
    for (const x of current ? [] : months) {
      const open = limits.months.get(x.month) ?? 0
      if (x.cents > open) throw new InstallmentError(400, `Für ${x.month.slice(5, 7)}/${x.month.slice(0, 4)} sind am Tag der Vereinbarung ${euro(open)} offen, nicht ${euro(x.cents)}.`)
    }
    const monthsTotal = months.reduce((a, x) => a + x.cents, 0)
    if (monthsTotal !== totalCents) throw new InstallmentError(400, `Die Raten ergeben ${euro(totalCents)}, die gewählten Monate ${euro(monthsTotal)}. Beides muss gleich sein.`)
  }

  const accel = fieldOf(body, 'acceleration')
  const acceleration = accel.given ? accel.value === true : (current?.acceleration ?? false)
  const noteField = fieldOf(body, 'note')
  const noteRaw = noteField.given ? noteField.value : current?.note
  if (noteRaw !== undefined && noteRaw !== null && typeof noteRaw !== 'string') throw new InstallmentError(400, 'Die Notiz ist ein Text.')
  const note = typeof noteRaw === 'string' ? noteRaw.trim() : ''
  if (note.length > NOTE_MAX) throw new InstallmentError(400, `Die Notiz hat höchstens ${NOTE_MAX} Zeichen.`)

  return {
    id, tenancyId, subject, ...(designation !== undefined ? { designation } : {}), agreedOn, createdOn, totalCents, rates,
    ...(months !== undefined ? { months } : {}), acceleration, ...(note !== '' ? { note } : {}),
  }
}

export async function writeInstallmentPlan(db: Executor, plan: InstallmentPlan, isNew: boolean): Promise<void> {
  const row = { tenancyId: plan.tenancyId, subject: plan.subject, designation: plan.designation ?? null, agreedOn: plan.agreedOn, createdOn: plan.createdOn, totalCents: plan.totalCents, acceleration: plan.acceleration, note: plan.note ?? null }
  if (isNew) await db.insert(installmentPlans).values({ id: plan.id, ...row })
  else await db.update(installmentPlans).set(row).where(eq(installmentPlans.id, plan.id))
  await db.delete(installmentPlanRates).where(eq(installmentPlanRates.planId, plan.id))
  await db.insert(installmentPlanRates).values(plan.rates.map((r, position) => ({ planId: plan.id, position, dueOn: r.dueOn, cents: r.cents })))
  await db.delete(installmentPlanMonths).where(eq(installmentPlanMonths.planId, plan.id))
  if (plan.months && plan.months.length > 0) await db.insert(installmentPlanMonths).values(plan.months.map((m) => ({ planId: plan.id, month: m.month, cents: m.cents })))
}

export async function removeInstallmentPlan(db: Executor, id: string): Promise<boolean> {
  const [found] = await db.select({ id: installmentPlans.id }).from(installmentPlans).where(eq(installmentPlans.id, id))
  if (!found) return false
  await db.delete(installmentPlans).where(inArray(installmentPlans.id, [id]))
  return true
}
