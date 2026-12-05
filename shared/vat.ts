// Die eine Auflösung der Umsatzsteuer (#316, Spezifikation 5.3): Aus der Steuerstaffel des Mietverhältnisses, der Art
// der Einheit und dem Status des Vermieters wird die Behandlung eines Monats. Keine andere Stelle entscheidet das
// (Gegenprüfung M4); der Schnappschuss reicht die Monatsliste später herein, shared/monthRate.ts liest keine
// Einstellungen (M3). Stufe 0: noch ohne Aufrufer.
//
// Zustände, die das Modell erlaubt oder ein Backup mitbringt, aber nicht steuerpflichtig sein können, fallen immer auf
// **steuerfrei mit Rückfall** zurück; der Rückfall wird später mit dem Betrag der nicht berechneten Steuer gemeldet:
//
// | Zustand                                    | Ergebnis                         |
// | Status `none`, Stufe `parking`/`opted`      | steuerfrei, `status-missing`     |
// | Status `smallBusiness`, `parking`           | steuerfrei, kein Rückfall (§ 19) |
// | Status `smallBusiness`, `opted`             | steuerfrei, `option-small-business` (§ 19 Abs. 1 Satz 2) |
// | `opted` an einer Art ≠ `gewerbe` (auch ohne Art) | steuerfrei, `option-on-home` |
// | `opted`, Bestätigung des Jahres `no`        | steuerfrei, `option-refused`     |
//
// Den Status eines Objekts mit eigenem Status löst der Aufrufer auf und reicht ihn als `status` herein.
import type { LandlordVatStatus, MonthVat, TenancyVatStep, UnitKind, VatConfirmation, VatFallback } from './types.ts'
import { ustgStandardRate } from './law/ustg.ts'
import { valueAt } from './law/register.ts'

export type VatTenancyInput = { vat?: readonly TenancyVatStep[]; vatConfirmations?: readonly VatConfirmation[] }

// Die Stufe, die im Monat `month` (JJJJ-MM) gilt: die mit dem spätesten Beginn bis dahin, gleich in welcher Reihenfolge
// die Staffel gespeichert ist. Vor der ersten Stufe gibt es keine.
export function vatStepAt(steps: readonly TenancyVatStep[] | undefined, month: string): TenancyVatStep | null {
  let found: TenancyVatStep | null = null
  for (const s of steps ?? []) {
    if (s.from <= month && (found === null || s.from > found.from)) found = s
  }
  return found
}

// Die Bestätigung, die für ein Jahr gilt: die des Jahres, sonst die letzte frühere. Eine spätere gilt nicht zurück.
function confirmationFor(confirmations: readonly VatConfirmation[] | undefined, year: number): VatConfirmation | null {
  let found: VatConfirmation | null = null
  for (const c of confirmations ?? []) {
    if (c.year <= year && (found === null || c.year > found.year)) found = c
  }
  return found
}

// Die Behandlung des Monats `month` (JJJJ-MM). `unitKind` ist die Art der Einheit am Monatsersten (Plan, E5), `status`
// der Status des Vermieters, der für die Einheit gilt. Der Satz kommt aus dem Rechtsregister am Monatsersten und ist
// keine Eingabe; `rate` ist 0, wenn der Monat steuerfrei ist. `wouldBeRate` trägt den Satz, wann immer die Staffel den
// Monat steuerpflichtig vermieten will (Stellplatz oder Option), auch beim Kleinunternehmer; sonst 0. `share` ist in
// Stufe 1 immer 1 (Teiloption erst Stufe 2), deshalb zählt auch die Antwort `partial` hier wie `yes`.
export function vatTreatmentAt(t: VatTenancyInput, unitKind: UnitKind | null, status: LandlordVatStatus, month: string): MonthVat {
  const step = vatStepAt(t.vat, month)
  if (step === null || step.treatment === 'exempt') {
    return { month, taxable: false, rate: 0, share: 1, onTop: step?.onTop ?? 'no', fallback: null, wouldBeRate: 0 }
  }
  const standard = valueAt(ustgStandardRate, `${month}-01`)
  const exempt = (fallback: VatFallback | null): MonthVat => ({ month, taxable: false, rate: 0, share: 1, onTop: step.onTop, fallback, wouldBeRate: standard })
  if (status === 'none') return exempt('status-missing')
  if (status === 'smallBusiness') return exempt(step.treatment === 'opted' ? 'option-small-business' : null)
  if (step.treatment === 'opted') {
    if (unitKind !== 'gewerbe') return exempt('option-on-home')
    if (confirmationFor(t.vatConfirmations, Number(month.slice(0, 4)))?.answer === 'no') return exempt('option-refused')
  }
  return { month, taxable: true, rate: standard, share: 1, onTop: step.onTop, fallback: null, wouldBeRate: standard }
}
