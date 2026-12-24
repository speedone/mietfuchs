// Wer eine getrennte Heizkostenabrechnung bekommt (#1233)
import { allocationModel } from '../../shared/heatingModel.ts'
import { servesUnit } from '../../shared/heatingPeriod.ts'
import type { BillingPeriod, HeatingPlant, Tenancy, Unit } from '../../shared/types.ts'
import { compareText } from './apportion.ts'

export type RecipientUnit = Pick<Unit, 'id'> & Partial<Pick<Unit, 'noConnection' | 'parentUnitId'>>
type Span = Pick<BillingPeriod, 'from' | 'to'>

export const livesIn = (t: Pick<Tenancy, 'start' | 'end'>, p: Span): boolean => compareText(t.start, p.to) <= 0 && (t.end === null || compareText(t.end, p.from) >= 0)
export const plantServes = (plant: Pick<HeatingPlant, 'units'>, u: RecipientUnit): boolean =>
  servesUnit(plant, { id: u.id, noConnection: u.noConnection ?? [], parentUnitId: u.parentUnitId ?? null })

// Die getrennte Heizkostenabrechnung bekommt nur, wessen Heizung abgerechnet wird, auch „Mieter heizt selbst“; Pauschale und
// Heizung in der Miete nicht, auch wenn die kalten Kosten abgerechnet werden. `unit` versorgt die Anlage (`plantServes`).
export const getsHeatingSettlement = (t: Pick<Tenancy, 'heatingModel'>): boolean => allocationModel(t.heatingModel) === 'settlement'
