// Die Abrechnungen eines Objekts, wie das Mietkonto sie für die Abrechnungsreife liest (#281, Entwurf
// docs/superpowers/specs/2026-10-30-mietkonto-uebertrag-design.md, E5). calc.ts bleibt rein: Diese Datei baut aus dem
// Schnappschuss und den Abschlüssen die `LedgerStatement`s, die `rentLedger` mit `statements` bekommt; die Route
// /api/rentledger reicht sie hinein.
//
// Je Abrechnung (kalte Abrechnung je Zeitraum des Objekts, getrennte Heizkostenabrechnung je Heizperiode nach Weg d):
// - die Monate, die sie anrechnet, Bezeichnung und Frist (`settlementDeadline`, § 556 Abs. 3 Satz 2 BGB, Fassung am
//   Beginn des Zeitraums wie in der Abrechnung);
// - ob sie abgeschlossen ist und ihr Versanddatum (`sentAt`), aus den Abschlusstabellen;
// - die eingefrorene Anrechnung der Vorauszahlungen je Mietverhältnis (`prepaymentCents` der Mieterabrechnungen im
//   Archivstück; bei einer Jahreskorrektur das Gezahlte, sonst das Soll);
// - welche Vorauszahlung eines Monats sie anrechnet (`covers`): die kalte immer die Abrechnung des Objekts, die
//   Heizvorauszahlung die Heizkostenabrechnung der getrennten Heizperiode, die den Monat enthält, sonst ebenfalls die
//   des Objekts (`separateOwner`, shared/heatingPeriod.ts, die eine Stelle für diese Regel).
import { periodLabel, periodMonths, periodsBetween, rulesOf, settlementDeadline } from '../../shared/period.ts'
import { plantRules, separateOwner, servesUnit, settledSeparately } from '../../shared/heatingPeriod.ts'
import type { BillingPeriod, PeriodKey, SettlementDispatch } from '../../shared/types.ts'
import { tenantSentAt } from '../../shared/sentAt.ts'
import { creditedByTenancy, creditedOf } from './absorbedPrepayments.ts'
import { compareText } from './apportion.ts'
import type { LedgerStatement } from './calc.ts'
import { unitsById } from './kernel/context.ts'
import { wayOf, type Snapshot } from './snapshot.ts'

export type ClosedForLedger = { period: PeriodKey; sentAt: string | null; dispatches?: SettlementDispatch[]; settlement: unknown; closedAt?: string }

// Versand je Mieter (#699): nur mit Angaben je Mieter, sonst gilt `sentAt` für alle.
const sentAtOfIn = (c: ClosedForLedger | undefined): Pick<LedgerStatement, 'sentAtOf'> =>
  (c?.dispatches === undefined ? {} : { sentAtOf: (tenancyId) => tenantSentAt(c, tenancyId) })

// Die Abschlüsse, wie der Bestand sie führt (db/read.ts): kalt je Objekt, Heizkosten je Anlage.
export type LedgerClosedSource = {
  closedSettlements: readonly (ClosedForLedger & { propertyId: string })[]
  closedHeatingSettlements?: readonly (ClosedForLedger & { plantId: string })[]
}

// Die abgeschlossenen Abrechnungen eines Objekts, wie das Mietkonto eines Kalenderjahrs sie liest (bis zum 31.12. des
// Jahres): die eine Stelle für Mietkonto, Rückstand und Kontoauszug (#790, siebte Durchsicht S1); nur das Nachgezahlte
// sieht bis zum Ende des Folgejahrs (`computeLedgerFacts` in index.ts). `source` darf der Ausschnitt des Objekts sein
// (propertyMemo.ts): Gelesen werden nur die Abschlüsse des Objekts und die Heizkostenabrechnungen seiner Anlagen.
export function ledgerStatementsOfYear(source: LedgerClosedSource, snapshot: Parameters<typeof ledgerStatementsFor>[0], propertyId: string, span: Pick<BillingPeriod, 'to'>): LedgerStatement[] {
  const plantIds = new Set((snapshot.heatingPlants ?? []).map((p) => p.id))
  return ledgerStatementsFor(snapshot, source.closedSettlements.filter((c) => c.propertyId === propertyId), (source.closedHeatingSettlements ?? []).filter((c) => plantIds.has(c.plantId)), span.to)
}

// Die Anrechnung je Mietverhältnis aus einem Archivstück: steht in absorbedPrepayments.ts (ohne Kreis mit snapshot.ts).
export { creditedByTenancy }

// Alle Abrechnungen, die Monate ab dem ersten Mietbeginn des Objekts bis `until` anrechnen. `propertyId` nur für die nicht
// angerechneten gezahlten Vorauszahlungen (#790): Dann trägt jede abgeschlossene Abrechnung `owner`.
export function ledgerStatementsFor(
  snapshot: Pick<Snapshot, 'tenancies' | 'units' | 'heatingPlants' | 'objectRules' | 'property'>,
  closed: readonly ClosedForLedger[],
  closedHeating: readonly (ClosedForLedger & { plantId: string })[],
  until: string,
  propertyId?: string,
): LedgerStatement[] {
  const first = snapshot.tenancies.map((t) => t.start).reduce<string | null>((a, b) => (a === null || compareText(b, a) < 0 ? b : a), null)
  if (first === null || compareText(first, until) > 0) return []
  const rules = snapshot.objectRules ?? rulesOf(null)
  const plants = (snapshot.heatingPlants ?? []).map((p) => ({ plant: p, way: wayOf(p) }))
  const unitById = unitsById(snapshot.units)
  const tenancyById = new Map(snapshot.tenancies.map((t) => [t.id, t]))
  // Die Anlage, die die Wohnung eines Mietverhältnisses versorgt (wie im Hinweis `prepayment.arrears` in calc.ts).
  const plantOf = (tenancyId: string) => {
    const t = tenancyById.get(tenancyId)
    const unit = t ? unitById.get(t.unitId) : undefined
    return unit ? plants.find((p) => servesUnit(p.plant, unit)) : undefined
  }
  const separateOf = (tenancyId: string, month: string) => {
    const p = plantOf(tenancyId)
    return p ? { plantId: p.plant.id, period: separateOwner(p.way, rules, month) } : null
  }

  const out: LedgerStatement[] = []
  for (const p of periodsBetween(rules, first, until)) {
    const c = closed.find((x) => x.period === p.key)
    out.push({
      label: periodLabel(p),
      months: periodMonths(p),
      deadline: settlementDeadline(p),
      closed: c !== undefined,
      ...(c?.closedAt !== undefined ? { closedAt: c.closedAt } : {}),
      sentAt: c?.sentAt ?? null,
      ...sentAtOfIn(c),
      credited: c ? creditedOf(c, false) : null,
      covers: (tenancyId, month, component) => component === 'prepayment' || (separateOf(tenancyId, month)?.period ?? null) === null,
      ...(c !== undefined && propertyId !== undefined ? { owner: `objekt:${propertyId}|${p.key}` } : {}),
    })
  }
  for (const { plant, way } of plants) {
    if (way.periodStartMonth === null) continue
    for (const h of periodsBetween(plantRules(way, rules), first, until)) {
      if (!settledSeparately(way, rules, h)) continue
      const c = closedHeating.find((x) => x.plantId === plant.id && x.period === h.key)
      out.push({
        label: periodLabel(h),
        months: periodMonths(h),
        deadline: settlementDeadline(h),
        closed: c !== undefined,
        ...(c?.closedAt !== undefined ? { closedAt: c.closedAt } : {}),
        sentAt: c?.sentAt ?? null,
        ...sentAtOfIn(c),
        credited: c ? creditedOf(c, true) : null,
        ...(c !== undefined && propertyId !== undefined ? { owner: `anlage:${plant.id}|${h.key}` } : {}),
        covers: (tenancyId, month, component) => {
          if (component !== 'heatingPrepayment') return false
          const owner = separateOf(tenancyId, month)
          return owner !== null && owner.plantId === plant.id && owner.period?.key === h.key
        },
      })
    }
  }
  return out
}
