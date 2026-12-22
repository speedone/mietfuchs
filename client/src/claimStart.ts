// „Forderung anlegen“ aus einer Meldung, einem Schaden oder einer Arbeit (#1125), ohne React (claimStart.test.ts). Kein neuer
// Weg fürs Geld: Der Sprung öffnet das gewohnte Formular im Mietkonto vorbelegt, gespeichert wird erst dort.
//
// - **Angeboten** an der Meldung, sobald ein Mietverhältnis feststeht; am Schaden nur bei Ursache „durch den Mieter“, denn für
//   Abnutzung durch vertragsgemäßen Gebrauch haftet er nicht (§ 538 BGB). Eine Arbeit richtet sich nach ihrer Meldung oder
//   ihrem Schaden; ohne beide nach dem, der am Tag der Arbeit allein in der Wohnung wohnt.
// - **Betrag**: die Kostenpositionen aller Arbeiten des Vorgangs, jede einmal, Gutschriften abgezogen, nie negativ. Zieht der
//   Vermieter die Vorsteuer (Mieter steuerpflichtig vermietet), ohne Umsatzsteuer: Sie ist dann kein Schaden.
// - **Schon vorhanden**: Am Schaden steht die Verknüpfung (`damageId`), an der Kleinreparatur die Kostenposition. Eine Meldung
//   nimmt der Server nicht als `damageId`, und eine Arbeit kennt die Forderung nicht; dort zählt derselbe Grund beim selben
//   Mieter. Wer den Grund umschreibt, bekommt die Forderung also noch einmal angeboten.
import { fmtDate, fmtEuro } from './api'
import { soleTenancyOf } from './damageForm'
import { emptyClaimForm, type TenantClaimForm } from './tenantClaimForm'
import { isNotAllocable } from './types'
import { REPAIR_WORK_KINDS, workKindLabel } from './workForm'
import { smallRepairTaxedOn } from '../../shared/smallRepair.ts'
import type { CostItem, Damage, Equipment, Tenancy, TenantClaimView, WorkEntry } from '../../shared/types.ts'

// Wie der Server (server/src/db/tenantClaims.ts, `REASON_MAX`)
const REASON_MAX = 200

export type ClaimStock = {
  works: readonly WorkEntry[]
  costItems: readonly Pick<CostItem, 'id' | 'amountCents' | 'inputVatCents' | 'category'>[]
  damages: readonly Damage[]
  equipment: readonly Pick<Equipment, 'id' | 'unitId'>[]
  tenancies: readonly Pick<Tenancy, 'id' | 'unitId' | 'tenantName' | 'start' | 'end' | 'vat'>[]
  // `null`: nicht geladen
  claims: readonly TenantClaimView[] | null
}
// Woher die Forderung kommt, für den Rückweg nach dem Anlegen
export type ClaimOrigin = { kind: 'damage' | 'work'; id: string; label: string }
export type ClaimCase = {
  origin: ClaimOrigin
  tenancyId: string
  // Nur ein Schaden, nie eine Meldung
  damageId: string | null
  reason: string
  // Ab diesem Tag kann es die Forderung geben
  since: string
  works: readonly WorkEntry[]
}
export type ClaimOffer = { existing: TenantClaimView | null; text: string }
export type ClaimStart = { form: TenantClaimForm; notice: string; origin: ClaimOrigin }

export const LIABILITY_TEXT = 'Der Mieter haftet nur, wenn er den Schaden zu vertreten hat (§ 280 Abs. 1 BGB), nicht für Abnutzung durch vertragsgemäßen Gebrauch (§ 538 BGB).'

export const backToOriginLabel = (kind: ClaimOrigin['kind'], request: boolean): string =>
  kind === 'work' ? 'Zurück zur Arbeit' : request ? 'Zurück zur Meldung' : 'Zurück zum Schaden'

export function claimCaseOfDamage(d: Pick<Damage, 'id' | 'kind' | 'cause' | 'tenancyId' | 'title' | 'noticedOn'>, stock: Pick<ClaimStock, 'works'>): ClaimCase | null {
  const request = d.kind === 'request'
  if (!d.tenancyId || (!request && d.cause !== 'tenant')) return null
  return {
    origin: { kind: 'damage', id: d.id, label: backToOriginLabel('damage', request) }, tenancyId: d.tenancyId, damageId: request ? null : d.id,
    reason: d.title.trim(), since: d.noticedOn, works: stock.works.filter((w) => w.damageId === d.id),
  }
}

export function claimCaseOfWork(w: WorkEntry, stock: Omit<ClaimStock, 'claims' | 'costItems'>): ClaimCase | null {
  if (w.damageId !== null) {
    const damage = stock.damages.find((d) => d.id === w.damageId)
    return damage ? claimCaseOfDamage(damage, stock) : null
  }
  if (!REPAIR_WORK_KINDS.includes(w.kind)) return null
  const unitId = w.unitId ?? stock.equipment.find((e) => e.id === w.equipmentId)?.unitId ?? null
  const tenancyId = soleTenancyOf(stock.tenancies, unitId, w.doneOn)
  if (tenancyId === '') return null
  return {
    origin: { kind: 'work', id: w.id, label: backToOriginLabel('work', false) }, tenancyId, damageId: null,
    reason: (w.description?.trim() || `${workKindLabel(w.kind)} vom ${fmtDate(w.doneOn)}`).slice(0, REASON_MAX), since: w.doneOn, works: [w],
  }
}

const sameReason = (a: string | undefined, b: string): boolean => a !== undefined && a.trim().toLocaleLowerCase('de') === b.trim().toLocaleLowerCase('de')

export function claimOffer(c: ClaimCase, stock: Pick<ClaimStock, 'claims'>): ClaimOffer {
  if (stock.claims === null) return { existing: null, text: 'Ob es dazu schon eine Forderung gibt, ließ sich nicht prüfen; sehen Sie im Mietkonto nach.' }
  const items = new Set(c.works.flatMap((w) => w.costItemIds))
  const existing = stock.claims.find((x) =>
    (x.costItemId !== undefined && items.has(x.costItemId))
    || (c.damageId !== null
      ? x.damageId === c.damageId
      : x.claimId !== undefined && x.kind !== 'arrears' && x.tenancyId === c.tenancyId && x.date >= c.since && sameReason(x.reason, c.reason))) ?? null
  if (!existing) return { existing, text: 'Soll der Mieter die Kosten ersetzen, legen Sie hier die Forderung an; sie steht dann im Mietkonto.' }
  const state = existing.openCents > 0 ? `davon offen ${fmtEuro(existing.openCents)}` : 'beglichen'
  return { existing, text: `Dazu steht schon eine Forderung im Mietkonto: ${existing.label}, ${fmtEuro(existing.amountCents)}, ${state}.` }
}

function suggestedAmount(c: ClaimCase, stock: Pick<ClaimStock, 'costItems' | 'tenancies'>): { cents: number; text: string } {
  const tenancy = stock.tenancies.find((t) => t.id === c.tenancyId)
  const seen = new Set<string>()
  let costs = 0
  let credits = 0
  let withoutVat = false
  let allocated = false
  let works = 0
  for (const w of c.works) {
    const own = stock.costItems.filter((i) => w.costItemIds.includes(i.id))
    if (own.length > 0) works += 1
    for (const i of own) {
      if (seen.has(i.id)) continue
      seen.add(i.id)
      const vat = tenancy && smallRepairTaxedOn(tenancy, w.doneOn) ? i.inputVatCents ?? 0 : 0
      if (vat !== 0) withoutVat = true
      if (!isNotAllocable(i.category)) allocated = true
      const net = i.amountCents - vat
      if (net < 0) credits -= net
      else costs += net
    }
  }
  if (seen.size === 0) return { cents: 0, text: 'Es ist noch keine Rechnung als Kostenposition verknüpft; tragen Sie den Betrag selbst ein.' }
  const cents = Math.max(0, costs - credits)
  if (cents === 0) return { cents, text: 'Die Gutschriften decken die verknüpften Kosten; ein Betrag ist deshalb nicht vorgeschlagen.' }
  const from = seen.size === 1 ? 'aus der verknüpften Kostenposition' : `aus ${seen.size} verknüpften Kostenpositionen${works > 1 ? ` von ${works} Arbeiten` : ''}`
  return {
    cents,
    text: `Der Betrag ist ein Vorschlag ${from}: ${fmtEuro(costs)}${credits > 0 ? ` abzüglich ${fmtEuro(credits)} Gutschriften` : ''}${withoutVat ? ', ohne die Umsatzsteuer, die Sie als Vorsteuer abziehen' : ''}.${
      allocated ? ' Mindestens eine Position tragen die Mieter schon über die Betriebskosten; verlangen Sie sie nicht zweimal.' : ''}`,
  }
}

export function claimStart(c: ClaimCase, stock: Pick<ClaimStock, 'costItems' | 'tenancies'>, today: string): ClaimStart {
  const { cents, text } = suggestedAmount(c, stock)
  return {
    form: {
      ...emptyClaimForm(c.tenancyId, today), kind: c.damageId !== null ? 'damage' : '', damageId: c.damageId ?? '', reason: c.reason,
      amount: cents > 0 ? fmtEuro(cents).replace(/\s?€$/, '') : '',
    },
    notice: `${text} ${LIABILITY_TEXT}`,
    origin: c.origin,
  }
}
