// Forderungen und Ratenvereinbarungen mit einem gespeicherten Tag, den es nicht gibt (#1395). Der bereinigte Bestand
// (readableDays.ts) lässt sie weg oder kürzt sie, denn der Rechenkern kann mit ihnen nicht zählen. Der Vermieter muss sie
// trotzdem sehen, sonst verschwindet eine Forderung still. Deshalb trägt der gelesene Bestand sie hier daneben mit, wie sie
// gespeichert sind; die Ansichten (Mietkonto, Ratenvereinbarung, „Demnächst fällig“) zeigen sie mit dem gespeicherten Wert.
// **Gerechnet wird damit keine Frist**: Eine Rate ohne lesbaren Tag ist nie fällig und nie überfällig.
import { readDay } from '../../shared/readDay.ts'
import { dayAfter } from '../../shared/time/day.ts'
import { storedClaimDesignation } from '../../shared/claims.ts'
import type { InstallmentPlan, InstallmentPlanView, Payment, StoredTenantClaim, Tenancy, UndatedClaim, Unit } from '../../shared/types.ts'

export type UnreadableEntries = { tenantClaims: readonly StoredTenantClaim[]; installmentPlans: readonly InstallmentPlan[] }
const NONE: UnreadableEntries = Object.freeze({ tenantClaims: Object.freeze([]), installmentPlans: Object.freeze([]) })
type Source = { tenantClaims?: readonly StoredTenantClaim[]; installmentPlans?: readonly InstallmentPlan[] }

const planFits = (p: InstallmentPlan): boolean => readDay(p.agreedOn) !== null && p.rates.every((r) => readDay(r.dueOn) !== null)

// Der bereinigte Bestand `source` mit dem, was beim Lesen von `stored` wegfiel; ohne solche Einträge derselbe Gegenstand.
// Je Bestand einmal gebildet: Was an ihm gemerkt ist (stockMemo.ts), hängt am Gegenstand.
const made = new WeakMap<object, object>()
export function withUnreadable<S extends Source>(stored: Source, source: S): S {
  if (stored === source) return source
  const known = made.get(source)
  if (known) return known as S
  const unreadable: UnreadableEntries = {
    tenantClaims: Object.freeze((stored.tenantClaims ?? []).filter((c) => readDay(c.date) === null)),
    installmentPlans: Object.freeze((stored.installmentPlans ?? []).filter((p) => !planFits(p))),
  }
  if (unreadable.tenantClaims.length + unreadable.installmentPlans.length === 0) return source
  const out = { ...source, unreadable: Object.freeze(unreadable) }
  const result = Object.isFrozen(source) ? Object.freeze(out) : out
  if (Object.isFrozen(source)) made.set(source, result)
  return result
}
// Nicht im Typ des Bestands: Der Rechenkern soll sie nicht sehen. Ein Ausschnitt (`{ ...stock }`) trägt sie weiter mit.
export const unreadableOf = (stock: object): UnreadableEntries => (Reflect.get(stock, 'unreadable') as UnreadableEntries | undefined) ?? NONE

// Der Bestand für die Steuer (#1397): dazu die Forderungen ohne lesbaren Tag, denn ob eine Zahlung Einnahme ist, hängt an ihrem
// Merkmal „steuerbar“ und nicht am Tag. Ohne Mietrückstände (`arrears`): Sie sind immer Einnahme, und ihren Monat liest der
// Rechenkern. Je Bestand einmal gebildet, damit das Gemerkte daran hängen bleibt; ohne solche Forderungen derselbe Gegenstand.
const forTaxes = new WeakMap<object, object>()
export function stockForTaxes<S extends Source>(stock: S): S {
  const extra = unreadableOf(stock).tenantClaims.filter((c) => c.kind !== 'arrears')
  if (extra.length === 0) return stock
  const known = forTaxes.get(stock)
  if (known) return known as S
  const out = { ...stock, tenantClaims: Object.freeze([...(stock.tenantClaims ?? []), ...extra]) }
  const result = Object.isFrozen(stock) ? Object.freeze(out) : out
  if (Object.isFrozen(stock)) forTaxes.set(stock, result)
  return result
}

// Welche davon den Hinweis „nicht steuerbare Forderungen“ des Jahres betreffen, damit die Steuerseite sie nennt (#1397). Eine
// Verrechnung mit der Kaution zählt immer als Einnahme und gehört nicht dazu, wie in `claimIncome`.
type TaxStock = Source & { claimPayments?: readonly Pick<Payment, 'id' | 'date' | 'designatedClaim'>[]; depositPaymentIds?: readonly string[]; tenancies: readonly Pick<Tenancy, 'id' | 'unitId' | 'tenantName'>[]; units: readonly Pick<Unit, 'id' | 'propertyId'>[] }
export function undatedNotTaxed(stock: TaxStock, propertyId: string, year: number): UndatedClaim[] {
  return unreadableOf(stock).tenantClaims.flatMap((c) => {
    const t = stock.tenancies.find((x) => x.id === c.tenancyId)
    const here = stock.units.some((u) => u.id === t?.unitId && u.propertyId === propertyId)
    const paid = (stock.claimPayments ?? []).some((p) => p.designatedClaim === storedClaimDesignation(c.id) && p.date.startsWith(`${year}-`) && !stock.depositPaymentIds?.includes(p.id))
    return t && here && paid && !c.taxable && c.kind !== 'arrears' ? [{ tenantName: t.tenantName, reason: c.reason, stored: c.date }] : []
  })
}

// Die Vereinbarungen für die Ansichten, die unlesbaren vollständig. Damit sich mit ihnen rechnen lässt, steht für den Tag einer
// unlesbaren Rate der von morgen (weder fällig noch überfällig) und für ein unlesbares „Vereinbart am“ der Tag des Anlegens;
// `withStoredDays` setzt danach den gespeicherten Text wieder ein. Monate wie im bereinigten Bestand.
export function plansToShow(stock: Source, today: string): InstallmentPlan[] {
  const clean = stock.installmentPlans ?? []
  const { installmentPlans } = unreadableOf(stock)
  if (installmentPlans.length === 0) return [...clean]
  const full = new Map(installmentPlans.map((p) => [p.id, countable(p, clean.find((c) => c.id === p.id), today)]))
  return [...clean.map((p) => full.get(p.id) ?? p), ...[...full.values()].filter((p) => !clean.some((c) => c.id === p.id))]
}
function countable(p: InstallmentPlan, clean: InstallmentPlan | undefined, today: string): InstallmentPlan {
  const createdOn = readDay(p.createdOn) ?? today
  const months = clean?.months ?? p.months?.filter((m) => readDay(`${m.month}-01`) !== null)
  return {
    ...p, createdOn, agreedOn: readDay(p.agreedOn) ?? createdOn, ...(months === undefined ? {} : { months }),
    rates: p.rates.map((r) => ({ ...r, dueOn: readDay(r.dueOn) ?? dayAfter(today) })),
  }
}
export function withStoredDays(stock: object, views: readonly InstallmentPlanView[]): InstallmentPlanView[] {
  const stored = new Map(unreadableOf(stock).installmentPlans.map((p) => [p.id, p]))
  return views.map((v) => {
    const p = stored.get(v.id)
    if (!p) return v
    return {
      ...v, ...(readDay(p.agreedOn) === null ? { agreedOn: p.agreedOn, agreedOnUnreadable: true as const } : {}),
      rates: v.rates.map((r, k) => { const day = p.rates[k]?.dueOn; return day === undefined || readDay(day) !== null ? r : { ...r, dueOn: day, dueOnUnreadable: true as const } }),
    }
  })
}
