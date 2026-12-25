// Die Prüfungen eines Objekts (#801, PR 4, Entwurf 2026-12-04-wartung-design.md, 5 und 10.3): je Gerät die Pflichten
// aus `dutiesOf` mit den gespeicherten Abweichungen (Entwurf E3: berechnet, nur Abweichungen gespeichert), dazu die
// Eichfrist jedes Zählers mit Eichjahr (Entwurf E14: gelesen aus `meters`, nicht gespeichert, dasselbe Ende wie in
// „Demnächst fällig“). Rein, ohne Uhr und Datenzugriff; die Route GET /api/duties und „Demnächst fällig“ stellen den
// Eingang zusammen.
//
// Nicht hier: die einmalige Nachrüstfrist fernablesbarer Erfassung (§ 5 Abs. 3 HeizkostenV, Entwurf 4.4). Sie nennt
// schon die Abrechnung als Hinweis der Heizung; eine zweite Zeile wäre dieselbe Frist zweimal.
import { readDay } from '../../shared/readDay.ts'
import { DUTY_SPECS, kindSpec, type DutyKey } from '../../shared/maintenance/catalog.ts'
import { dutiesOf, type DutyDone, type DutyListItem, type DutySetting } from '../../shared/maintenance/duties.ts'
import { meterDutyId } from '../../shared/dutySettings.ts'
import { LAW_PARAMS } from '../../shared/law/params.ts'
import { messevCalibrationYears } from '../../shared/law/messev.ts'
import type { Equipment, EquipmentDutySetting, FederalState, Meter, PropertyKind, Unit } from '../../shared/types.ts'
import { compareText } from './apportion.ts'

export type DutyListInput = {
  property: { kind: PropertyKind; state: FederalState | null }
  units: readonly Pick<Unit, 'id' | 'name' | 'parentUnitId'>[]
  equipment: readonly Equipment[]
  settings: readonly EquipmentDutySetting[]
  meters: readonly Pick<Meter, 'id' | 'name' | 'type' | 'unitId' | 'calibratedUntil'>[]
  // Erledigte Prüfungen und Wartungen aus den Arbeiten (#801, PR 5, Entwurf 6.4), die jüngste je Gerät und Pflicht.
  worksDone?: readonly WorkDone[]
  // Heute, für „Erstmessung vermutlich erledigt“ (Praxisrunde A); ohne Angabe wie vorher.
  today?: string | null
}

export type WorkDone = { equipmentId: string; dutyKey: string; doneOn: string }

// Erledigt laut Einstellung und laut Arbeit: der spätere Tag. Fälligkeitsmonat und Optimierungsbedarf kennt nur die
// Einstellung; sie gelten weiter, solange sie zum selben oder späteren Tag gehören, sonst fallen sie weg (sie
// beschrieben die frühere Prüfung). Am selben Tag gilt die Einstellung samt ihren Angaben.
export function mergeDone(fromSettings: Readonly<Record<string, DutyDone>>, fromWorks: readonly Pick<WorkDone, 'dutyKey' | 'doneOn'>[]): Record<string, DutyDone> {
  const out: Record<string, DutyDone> = { ...fromSettings }
  for (const w of fromWorks) {
    // Der Tag einer Arbeit kommt, wie er gespeichert ist: gelesen wie an der Grenze (#1374). Lässt er sich nicht lesen,
    // zählt die Arbeit für die Frist nicht; die Pflicht steht dann als „letzte Prüfung fehlt“ da, nicht mit geratener Frist.
    const on = readDay(w.doneOn)
    const own = out[w.dutyKey]
    if (on !== null && (!own || on > own.on)) out[w.dutyKey] = { on }
  }
  return out
}

const NORMS = new Map(LAW_PARAMS.map((p) => [p.id, p.norm]))
export const normOf = (lawParam: string | null): string | null => (lawParam === null ? null : NORMS.get(lawParam) ?? null)

// Was `dutiesOf` aus den Einstellungen eines Geräts liest: erledigt (letzte Prüfung, Fälligkeitsmonat,
// Optimierungsbedarf) und Abweichung (Abstand, Termin aus dem Bescheid, ausgeschaltet).
export function dutyInputsOf(settings: readonly EquipmentDutySetting[]): { done: Record<string, DutyDone>; settings: Record<string, DutySetting> } {
  const done: Record<string, DutyDone> = {}
  const own: Record<string, DutySetting> = {}
  for (const s of settings) {
    const on = readDay(s.lastDoneOn)
    if (on !== null) done[s.dutyKey] = { on, optimizationNeeded: s.optimizationNeeded ?? null, dueMonth: s.lastDueMonth ?? null }
    own[s.dutyKey] = { intervalMonths: s.intervalMonths ?? null, dueOverride: s.dueOverride ?? null, disabled: s.disabledReason ?? null }
  }
  return { done, settings: own }
}

// Wohnungen und sonstige selbständige Nutzungseinheiten; Zimmer liegen in einer Wohnung und zählen nicht (Entwurf 4.3).
export const unitCountOf = (units: DutyListInput['units']): number => units.filter((u) => !u.parentUnitId).length

export function propertyDuties(input: DutyListInput): DutyListItem[] {
  const unitName = (id: string | null): string | null => (id === null ? null : input.units.find((u) => u.id === id)?.name ?? null)
  const unitCount = unitCountOf(input.units)
  const rows: DutyListItem[] = []
  for (const eq of input.equipment) {
    const own = input.settings.filter((s) => s.equipmentId === eq.id)
    const inputs = dutyInputsOf(own)
    const done = mergeDone(inputs.done, (input.worksDone ?? []).filter((w) => w.equipmentId === eq.id))
    for (const d of dutiesOf(eq, { property: input.property, unitCount, done, settings: inputs.settings, today: input.today ?? null })) {
      rows.push({
        ...d,
        equipmentLabel: eq.label,
        kindLabel: kindSpec(eq.kind).label,
        unitId: eq.unitId,
        unitName: unitName(eq.unitId),
        meterId: null,
        norm: normOf(d.lawParam),
        setting: own.find((s) => s.dutyKey === d.dutyKey) ?? null,
      })
    }
  }
  for (const m of input.meters) {
    if (m.calibratedUntil === null || m.calibratedUntil === undefined) continue
    rows.push({
      id: meterDutyId(m.id),
      equipmentId: null,
      dutyKey: 'meter.calibration',
      title: 'Eichfrist',
      rank: 'due',
      lawParam: messevCalibrationYears.id,
      applies: 'yes',
      intervalMonths: null,
      calendarYears: true,
      lastDoneOn: null,
      nextDue: calibrationDue(m.calibratedUntil),
      latestDue: null,
      responsible: 'landlord',
      costCategory: null,
      note: null,
      lastDoneMissing: false,
      equipmentLabel: m.name,
      kindLabel: 'Zähler',
      unitId: m.unitId ?? null,
      unitName: unitName(m.unitId ?? null),
      meterId: m.id,
      norm: messevCalibrationYears.norm,
      setting: null,
    })
  }
  return rows
}

// Das Ende der Eichfrist aus dem Jahr am Zähler: der 31.12. (§ 34 Abs. 2 MessEV), wie in „Demnächst fällig“.
export const calibrationDue = (year: number): string => `${year}-12-31`

// Eine Pflicht, die es im Katalog gibt (die Einstellung nennt sie über ihren Schlüssel).
export const isDutyKey = (key: unknown): key is DutyKey => typeof key === 'string' && Object.hasOwn(DUTY_SPECS, key)

// Reihenfolge der Liste: nach Termin, ohne Termin zuletzt, dann Kennung.
export const byNextDue = (a: DutyListItem, b: DutyListItem): number =>
  (a.nextDue === null ? 1 : 0) - (b.nextDue === null ? 1 : 0) || compareText(a.nextDue ?? '', b.nextDue ?? '') || compareText(a.id, b.id)
