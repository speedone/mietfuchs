// Einrichtung Schritt 7: eigene Heizkostenabrechnung (Heizung PR 10, Entwurf 11.2), ohne DOM prüfbar
// (heatingSelfForm.test.ts). Was der Server prüft, prüft er weiter; hier stehen die Sätze, bevor
// gesendet wird, und die Auswahl, die zum Gespeicherten passt.
import type { AreaBasisHeat, CaptureMethod, HeatingEnergy, HeatingPart, HeatingPlant, HeatingTarget, HotWater, InsulationRule } from './types'
import { hkvConsumptionShare, hkvConsumptionShareForced } from '../../shared/law/heizkostenv.ts'
import { LAW_AS_OF, valueAt } from '../../shared/law/register.ts'
import { EVAPORATOR_DEADLINE } from './hcaForm'
import { billingEnergy } from '../../shared/heatDelivery.ts'
import { parseNumberDe } from './numbers'
import { basisValueRequired } from './heatingForm'
import { plantUnitValues } from '../../shared/heatingPeriod.ts'

export type SelfItemRow = { id: string; description: string; amountCents: number; heatingPart: HeatingPart | ''; heatingTarget: HeatingTarget | '' }
export type SelfSetupForm = {
  period: string
  hotWater: HotWater | ''
  capture: CaptureMethod
  share: string
  // Anteil beim Warmwasser, eine eigene Wahl (§ 8 Abs. 1, Abweichung 14)
  waterShare: string
  insulation: InsulationRule | ''
  // Mehr als 70 % nach Verbrauch sind mit den Mietern vereinbart (§ 10 HeizkostenV, Heizung PR 14).
  above70Agreed: boolean
  areaBasisHeat: AreaBasisHeat
  // #322: je Wohnung die beheizte Fläche bzw. der umbaute Raum, wie eingetippt (nur bei diesen Maßstäben gesendet).
  unitValues: Record<string, string>
  dhwHeatMeter: boolean
  totalHeatMeter: boolean
  items: SelfItemRow[]
}
export type SelfSetupBody = {
  period: string
  heatConsumptionPct: number
  waterConsumptionPct: number | null
  insulationRule: InsulationRule
  above70Agreed: boolean
  hotWater: HotWater
  capture: CaptureMethod
  areaBasisHeat: AreaBasisHeat
  unitValues?: ({ unitId: string; heatedAreaM2: number } | { unitId: string; volumeM3: number })[]
  dhwHeatMeter: boolean
  totalHeatMeter: boolean
  items: { id: string; heatingPart: HeatingPart; heatingTarget: HeatingTarget }[]
}

// #322: Maßstab der Grundkosten der Heizung (§ 7 Abs. 1 Satz 5 HeizkostenV). Beim Warmwasser gilt immer die Wohnfläche
// (§ 8 Abs. 1). Wer den umbauten Raum als Maßstab bestimmt oder vereinbart hat, wählt ihn hier.
export const AREA_BASIS_OPTIONS: { value: AreaBasisHeat; label: string }[] = [
  { value: 'area', label: 'Wohnfläche' },
  { value: 'heatedArea', label: 'beheizter Fläche' },
  { value: 'volume', label: 'umbautem Raum' },
]
export const areaBasisHint = (basis: AreaBasisHeat): string =>
  basis === 'volume'
    ? 'Je Wohnung der umbaute Raum in m³, wie Sie ihn als Maßstab bestimmt oder vereinbart haben (des ganzen Raums oder der beheizten Räume). Die Grundkosten des Warmwassers gehen weiter nach der Wohnfläche (§ 8 Abs. 1 HeizkostenV).'
    : basis === 'heatedArea'
      ? 'Je Wohnung die beheizte Fläche in m². Die Grundkosten des Warmwassers gehen weiter nach der Wohnfläche (§ 8 Abs. 1 HeizkostenV).'
      : 'Die Grundkosten von Heizung und Warmwasser gehen nach der Wohnfläche.'
const valueText = (n: number | null | undefined): string => (n === null || n === undefined ? '' : n.toLocaleString('de-DE', { maximumFractionDigits: 2, useGrouping: false }))

export const HOT_WATER_OPTIONS: { value: HotWater; label: string }[] = [
  { value: 'combined', label: 'Ja, auch das Warmwasser' },
  { value: 'separate', label: 'Nein, das Warmwasser hat eine eigene Anlage, deren Kosten getrennt erfasst sind' },
  { value: 'none', label: 'Es gibt kein zentrales Warmwasser' },
]
export const CAPTURE_SELF_OPTIONS: { value: CaptureMethod; label: string; later: boolean }[] = [
  { value: 'heatMeter', label: 'Wärme- und Warmwasserzähler je Wohnung', later: false },
  { value: 'hca', label: 'Heizkostenverteiler an den Heizkörpern, die ich selbst ablese', later: false },
  { value: 'serviceValues', label: 'Werte eines Ablesedienstes (auch Verdunster und Funk)', later: false },
]
// Was die Erfassung bedeutet (Heizung PR 12, Abweichung 8): Bei Heizkostenverteilern und beim Ablesedienst
// legt die Einrichtung keine Wärmezähler an.
export function captureHint(capture: CaptureMethod): string {
  if (capture === 'hca') return 'Die Heizkostenverteiler legen Sie danach auf der Seite Zähler je Heizkörper an, mit Skala und Bewertungsfaktor. Einen Wärmezähler an einer Wohnung daneben darf es dann nicht geben (§ 5 Abs. 7 HeizkostenV).'
  if (capture === 'serviceValues') return `Die bewerteten Werte je Wohnung und Nutzungszeitraum tragen Sie danach auf der Seite Heizkosten ein, so wie der Ablesedienst sie nennt; damit sind auch Verdunster abgedeckt. ${EVAPORATOR_DEADLINE}`
  return 'Je Wohnung ein Wärmezähler und, wenn die Heizung das Warmwasser bereitet, ein Warmwasserzähler.'
}
export const PART_OPTIONS: { value: HeatingPart; label: string }[] = [
  { value: 'fuel', label: 'Brennstoff' },
  { value: 'operating', label: 'Betrieb (Strom, Wartung, Reinigung, Messung der Abgase)' },
  { value: 'metering', label: 'Erfassung (Miete der Zähler, Ablesung)' },
]
const TARGET_LABELS: Record<HeatingTarget, string> = { both: 'Heizung und Warmwasser', heating: 'nur Heizung', water: 'nur Warmwasser' }

// Die Ziele, die zur Warmwasserbereitung passen (dieselbe Regel wie `targetProblem` im Server).
export function targetOptions(hotWater: HotWater | '', part: HeatingPart | ''): { value: HeatingTarget; label: string }[] {
  const values: HeatingTarget[] = hotWater === '' ? []
    : hotWater === 'none' ? ['heating']
    : hotWater === 'separate' ? ['heating', 'water']
      : part === 'fuel' ? ['both'] : ['both', 'heating', 'water']
  return values.map((value) => ({ value, label: TARGET_LABELS[value] }))
}

export const shareBounds = (): { min: number; max: number } => valueAt(hkvConsumptionShare, LAW_AS_OF)
// § 7 Abs. 1 Satz 2 (Abweichung 13: Flüssiggas zählt als Gas).
export function forcedShare(energy: HeatingEnergy, insulation: InsulationRule | ''): number | null {
  return insulation === 'applies' && ['oil', 'gas', 'lpg'].includes(energy) ? valueAt(hkvConsumptionShareForced, LAW_AS_OF) : null
}

export function emptySelfSetup(plant: Pick<HeatingPlant, 'energy' | 'hotWater' | 'capture' | 'areaBasisHeat'> & { contracting?: boolean; units?: HeatingPlant['units']; basisValues?: HeatingPlant['basisValues'] }, period: string): SelfSetupForm {
  const basis = plant.areaBasisHeat ?? 'area'
  return {
    period,
    // Heizung PR 11: Verbundenes Warmwasser geht bei jeder Energie; bei Brennstoff in Litern, Kilogramm oder
    // Kubikmetern rechnet Mietfuchs mit dem Heizwert laut Rechnung (§ 9 Abs. 3 HeizkostenV).
    hotWater: plant.hotWater ?? 'combined',
    capture: plant.capture ?? 'heatMeter',
    share: '',
    waterShare: '',
    insulation: '',
    above70Agreed: false,
    areaBasisHeat: basis,
    unitValues: Object.fromEntries(plantUnitValues({ units: plant.units ?? null, basisValues: plant.basisValues }).map((u) => [u.unitId, valueText(basis === 'heatedArea' ? u.heatedAreaM2 : u.volumeM3)])),
    dhwHeatMeter: true,
    // Heizung PR 16: bei Contracting wie bei Fernwärme.
    totalHeatMeter: billingEnergy(plant) === 'heatPump' || billingEnergy(plant) === 'districtHeating',
    items: [],
  }
}

// Die Liste aus der Antwort 409 (`{ error, items }`), oder null, wenn die Antwort keine hat.
export function itemsFromConflict(data: Record<string, unknown>): SelfItemRow[] | null {
  if (!Array.isArray(data.items)) return null
  return data.items.flatMap((x: unknown): SelfItemRow[] => {
    if (x === null || typeof x !== 'object') return []
    const r = x as Record<string, unknown>
    if (typeof r.id !== 'string') return []
    const part = r.heatingPart === 'fuel' || r.heatingPart === 'operating' || r.heatingPart === 'metering' ? r.heatingPart : ''
    return [{ id: r.id, description: typeof r.description === 'string' ? r.description : r.id, amountCents: typeof r.amountCents === 'number' ? r.amountCents : 0, heatingPart: part, heatingTarget: '' }]
  })
}

// Die Felder der Einrichtung, an denen eine Meldung stehen kann (#346, Schritt 3); je Heizposition Teil und Ziel.
export type SelfSetupField = 'capture' | 'hotWater' | 'insulation' | 'share' | 'waterShare' | `part:${string}` | `target:${string}` | `unit:${string}`
// `problems` nennt alle Angaben auf einmal (#346, Schritt 3); `error`, `field` und `short` sind die erste davon.
type SelfSetupProblem = { text: string; field: SelfSetupField; short: string }
type SelfSetupError = { error: string; field: SelfSetupField; short: string; problems: SelfSetupProblem[] }

// `units`: die Wohnungen der Anlage; nach beheizter Fläche oder umbautem Raum braucht jede ihren Wert (#322).
export function selfSetupBody(form: SelfSetupForm, energy: HeatingEnergy, units: readonly { id: string; name: string; areaM2?: number; parentUnitId?: string | null }[] = []): { body: SelfSetupBody } | SelfSetupError {
  const { min, max } = shareBounds()
  const problems: SelfSetupProblem[] = []
  if (CAPTURE_SELF_OPTIONS.find((o) => o.value === form.capture)?.later) {
    problems.push({ text: 'Heizkostenverteiler und Werte eines Ablesedienstes kommen mit einer späteren Version. Bis dahin rechnet Mietfuchs mit Wärmezählern und Warmwasserzählern.', field: 'capture', short: 'Noch nicht möglich' })
  }
  if (form.hotWater === '') problems.push({ text: 'Bitte beantworten Sie, ob die Heizung auch das Warmwasser bereitet.', field: 'hotWater', short: 'Antwort fehlt' })
  // Die Frage zum Wärmeschutz nur bei Öl- oder Gasheizung (Durchsicht von #239, M1); sonst gilt § 7 Abs. 1 Satz 2 nicht.
  const asked = ['oil', 'gas', 'lpg'].includes(energy)
  if (asked && form.insulation === '') problems.push({ text: 'Bitte beantworten Sie die Frage zum Wärmeschutz; „Weiß ich nicht“ ist eine Antwort.', field: 'insulation', short: 'Antwort fehlt' })
  const insulationRule: InsulationRule = asked && form.insulation !== '' ? form.insulation : 'notApplies'
  // Vorgeschrieben (§ 7 Abs. 1 Satz 2): das Feld zeigt den Pflichtanteil und ist gesperrt; gesendet
  // wird, was angezeigt ist.
  const forced = forcedShare(energy, form.insulation)
  // Höchstens zwei Nachkommastellen (Durchsicht von #239, M9); anderes gilt als nicht angegeben.
  const percent = (text: string): number | null => {
    const t = text.trim().replace(',', '.')
    return /^\d+(\.\d{1,2})?$/.test(t) ? Number(t) : null
  }
  // Ein vereinbarter höherer Anteil geht dem Pflichtanteil vor (§ 10 HeizkostenV), nie ein niedrigerer.
  const typed = percent(form.share)
  const share = forced !== null && !(form.above70Agreed && typed !== null && typed > forced) ? forced : typed
  if (share === null || !Number.isFinite(share)) problems.push({ text: `Bitte geben Sie den Anteil nach Verbrauch an, zwischen ${min} und ${max} %, mit höchstens zwei Nachkommastellen.`, field: 'share', short: 'Anteil fehlt' })
  // § 8 Abs. 1: beim Warmwasser eine eigene Wahl; ohne zentrales Warmwasser keine (Abweichung 14). Das Feld steht
  // da, solange die Frage zum Warmwasser offen ist, und ist dann ebenso Pflicht.
  const water = form.hotWater === 'none' ? null : percent(form.waterShare)
  if (form.hotWater !== 'none' && (water === null || !Number.isFinite(water))) {
    problems.push({ text: `Bitte geben Sie auch den Anteil nach Verbrauch beim Warmwasser an, zwischen ${min} und ${max} % (§ 8 Abs. 1 HeizkostenV); er darf von dem der Heizung abweichen.`, field: 'waterShare', short: 'Anteil fehlt' })
  }
  const shares: (readonly ['share' | 'waterShare', number | null])[] = [['share', share], ['waterShare', form.hotWater === 'none' || form.hotWater === '' ? null : water]]
  for (const [field, v] of shares) {
    if (v === null || !Number.isFinite(v)) continue
    if (v < min) problems.push({ text: `Die Heizkostenverordnung verlangt mindestens ${min} % nach Verbrauch (§ 7 Abs. 1, § 8 Abs. 1).`, field, short: `Mindestens ${min} %` })
    else if (v > 100) problems.push({ text: 'Nach Verbrauch verteilt werden höchstens 100 % der Kosten.', field, short: 'Höchstens 100 %' })
    else if (v > max && !form.above70Agreed) problems.push({ text: `Mehr als ${max} % nach Verbrauch gehen nur, wenn es mit den Mietern vereinbart ist (§ 10 HeizkostenV). Ist es vereinbart, setzen Sie das Häkchen „vereinbart“.`, field, short: `Über ${max} % nur vereinbart` })
  }
  const items: SelfSetupBody['items'] = []
  for (const row of form.items) {
    if (row.heatingPart === '') {
      problems.push({ text: `„${row.description}“: Bitte wählen Sie den Teil (Brennstoff, Betrieb oder Erfassung).`, field: `part:${row.id}`, short: 'Teil fehlt' })
      continue
    }
    if (row.heatingTarget === '' || !targetOptions(form.hotWater, row.heatingPart).some((o) => o.value === row.heatingTarget)) {
      problems.push({ text: `„${row.description}“: Bitte wählen Sie das Ziel (Heizung und Warmwasser, nur Heizung oder nur Warmwasser).`, field: `target:${row.id}`, short: 'Ziel fehlt' })
      continue
    }
    items.push({ id: row.id, heatingPart: row.heatingPart, heatingTarget: row.heatingTarget })
  }
  const unitValues: NonNullable<SelfSetupBody['unitValues']> = []
  if (form.areaBasisHeat !== 'area') {
    const volume = form.areaBasisHeat === 'volume'
    for (const u of units) {
      const v = parseNumberDe(form.unitValues[u.id] ?? '')
      if (v === null || !(v > 0)) {
        // Zimmer einer Wohnung (#573): dieselbe Regel wie am Server.
        if (!basisValueRequired(u, units, (id) => parseNumberDe(form.unitValues[id] ?? ''))) continue
        problems.push(volume
          ? { text: `${u.name}: Bitte tragen Sie den umbauten Raum in m³ ein, eine Zahl über 0.`, field: `unit:${u.id}`, short: 'Rauminhalt fehlt' }
          : { text: `${u.name}: Bitte tragen Sie die beheizte Fläche in m² ein, eine Zahl über 0.`, field: `unit:${u.id}`, short: 'Fläche fehlt' })
        continue
      }
      unitValues.push(volume ? { unitId: u.id, volumeM3: v } : { unitId: u.id, heatedAreaM2: v })
    }
  }
  const first = problems[0]
  if (first) return { error: first.text, field: first.field, short: first.short, problems }
  if (share === null || form.hotWater === '') return { error: '', field: 'share', short: '', problems }
  return {
    body: {
      period: form.period, heatConsumptionPct: share, waterConsumptionPct: water, insulationRule, above70Agreed: form.above70Agreed, hotWater: form.hotWater, capture: form.capture,
      areaBasisHeat: form.areaBasisHeat, ...(form.areaBasisHeat !== 'area' && units.length > 0 ? { unitValues } : {}), dhwHeatMeter: form.hotWater === 'combined' && form.dhwHeatMeter, totalHeatMeter: form.totalHeatMeter, items,
    },
  }
}
