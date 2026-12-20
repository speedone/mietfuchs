// Regeln der Ausstattung (#801, PR 3, Entwurf 2026-12-04-wartung-design.md, 4 und 10), für Server und Oberfläche:
// Grenzen, Beschriftungen, die Form von „Eingebaut seit“, die Fragen des Katalogs mit ihren Antworten, die
// Voreinstellung der Zuständigkeit und der Satz zu den Rauchwarnmeldern nach Landesrecht. Die Arten und welche Art
// welche Frage stellt, stehen im Katalog (shared/maintenance/catalog.ts).
import { kindSpec, EQUIPMENT_KINDS } from './maintenance/catalog.ts'
import { bimschvMeasurementOilGas, gmodgHeatingCheck, SMOKE_ALARM_BY_STATE, SMOKE_ALARM_NATIONWIDE, trinkwvLegionella } from './law/maintenance.ts'
import { type LawParam, valueAt } from './law/register.ts'
import type { LawValue } from './types.ts'
import type {
  Equipment, EquipmentAnswers, EquipmentCondition, EquipmentFuel, EquipmentKind, EquipmentOwnership,
  EnergyCertificateBasis, EnergyClass, EquipmentResponsible, FederalState, PropertyKind, SmokeAlarmMode,
} from './types.ts'

export const EQUIPMENT_LABEL_MAX = 120
export const EQUIPMENT_TEXT_MAX = 120
export const EQUIPMENT_NOTE_MAX = 2000
export const EQUIPMENT_QUANTITY_MAX = 999

export const isEquipmentKind = (k: unknown): k is EquipmentKind => typeof k === 'string' && EQUIPMENT_KINDS.some((s) => s.kind === k)

export const OWNERSHIP_LABELS: Readonly<Record<EquipmentOwnership, string>> = {
  owned: 'Gekauft (Eigentum des Vermieters)',
  rented: 'Gemietet oder geleast',
  tenant: 'Vom Mieter eingebaut',
}
export const RESPONSIBLE_LABELS: Readonly<Record<EquipmentResponsible, string>> = {
  landlord: 'Vermieter',
  community: 'Eigentümergemeinschaft',
  tenant: 'Mieter',
}
export const CONDITION_LABELS: Readonly<Record<EquipmentCondition, string>> = {
  good: 'Gut',
  fair: 'Gebraucht',
  poor: 'Erneuerungsbedürftig',
}
export const FUEL_LABELS: Readonly<Record<EquipmentFuel, string>> = {
  gas: 'Gas',
  oil: 'Heizöl',
  solid: 'Holz, Pellets oder Kohle',
  district: 'Fernwärme',
  electric: 'Strom',
}
export const SMOKE_ALARM_MODE_LABELS: Readonly<Record<SmokeAlarmMode, string>> = {
  A: 'Prüfung vor Ort',
  B: 'Teilweise aus der Ferne geprüft',
  C: 'Vollständig aus der Ferne geprüft (Funkmelder)',
}

// #1052: Angaben aus dem Energieausweis (§ 85 Abs. 1 Nr. 2, Anlage 10 GModG).
export const ENERGY_BASIS_LABELS: Readonly<Record<EnergyCertificateBasis, string>> = {
  demand: 'Bedarfsausweis',
  consumption: 'Verbrauchsausweis',
}
export const ENERGY_CLASSES: readonly EnergyClass[] = ['A+', 'A', 'B', 'C', 'D', 'E', 'F', 'G', 'H']
export const ENERGY_CLASS_LABELS: Readonly<Record<EnergyClass, string>> = Object.fromEntries(ENERGY_CLASSES.map((c) => [c, c])) as Record<EnergyClass, string>

// Die Fragen des Katalogs (Entwurf 4.3) mit der Art ihrer Antwort. Jede kennt „Weiß ich nicht“ (fehlende Antwort);
// dann steht die Pflicht als Frage da, nie als fällig.
// Schwellen der Fragen aus dem Register, in der jüngsten Fassung (eine Frage nennt, was heute gilt).
const latest = <T extends LawValue>(p: LawParam<T, 'eventDate'>): T => p.versions[p.versions.length - 1].value
const LEGIONELLA = latest(trinkwvLegionella)
const MIN_KW = latest(bimschvMeasurementOilGas).minKw
const MIN_UNITS = latest(gmodgHeatingCheck).minUnits

// Fragen, deren Antwort die angelegten Wohnungen geben (Praxisrunde A): Das Formular belegt „Weiß ich nicht“ mit der
// Antwort aus der Zahl der Wohnungen vor (überschreibbar), wie `dutiesOf` ohne Antwort rechnet. Nicht bei einer
// Eigentumswohnung (die Wohnungen des Gebäudes stehen nicht im Objekt).
export const UNIT_COUNT_ANSWERS: Readonly<Partial<Record<'buildingUnits6Plus' | 'buildingUnits3Plus', (units: number) => boolean>>> = {
  buildingUnits6Plus: (units) => units >= MIN_UNITS,
  buildingUnits3Plus: (units) => units > LEGIONELLA.maxUnitsExempt,
}

export type QuestionType = 'yesNo' | 'fuel' | 'mode' | 'count' | 'energyBasis' | 'energyClass'
export type QuestionSpec = { readonly text: string; readonly type: QuestionType; readonly max?: number }
export const EQUIPMENT_QUESTIONS: Readonly<Record<keyof EquipmentAnswers, QuestionSpec>> = {
  storageOver400l: { text: `Gibt es einen Warmwasserspeicher mit mehr als ${LEGIONELLA.storageLitres} Litern?`, type: 'yesNo' },
  pipeOver3l: { text: `Fassen die Leitungen zwischen Speicher und einer Zapfstelle mehr als ${LEGIONELLA.pipeLitres} Liter?`, type: 'yesNo' },
  showers: { text: 'Gibt es Duschen, an denen Wasser vernebelt wird?', type: 'yesNo' },
  buildingUnits3Plus: { text: `Hat das Gebäude mehr als ${LEGIONELLA.maxUnitsExempt} Wohnungen?`, type: 'yesNo' },
  fuel: { text: 'Womit wird geheizt?', type: 'fuel' },
  nominalKw4Plus: { text: `Hat die Feuerung eine Nennleistung von mindestens ${MIN_KW} kW?`, type: 'yesNo' },
  condensing: { text: 'Ist es ein Brennwertgerät?', type: 'yesNo' },
  selfCalibrating: { text: 'Kalibriert sich die Verbrennungsregelung selbst?', type: 'yesNo' },
  condensingOverpressureOrSealed: { text: 'Arbeitet die Abgasanlage mit Überdruck oder ist sie raumluftunabhängig?', type: 'yesNo' },
  buildingUnits6Plus: { text: `Hat das Gebäude mindestens ${MIN_UNITS} Wohnungen oder sonstige Nutzungseinheiten?`, type: 'yesNo' },
  gmodgExempt: { text: 'Gilt eine Ausnahme von der Heizungsprüfung (etwa ein Wärmenetz oder eine geprüfte Anlage)?', type: 'yesNo' },
  remoteMonitored: { text: 'Wird die Wärmepumpe aus der Ferne überwacht?', type: 'yesNo' },
  airToAir: { text: 'Ist es eine Luft-Luft-Wärmepumpe?', type: 'yesNo' },
  inspectionMode: { text: 'Wie werden die Melder geprüft?', type: 'mode' },
  litres: { text: 'Wie viele Liter fasst der Tank?', type: 'count', max: 10_000_000 },
  underground: { text: 'Liegt der Tank unterirdisch?', type: 'yesNo' },
  protectedArea: { text: 'Liegt das Grundstück in einem Wasserschutzgebiet?', type: 'yesNo' },
  mainIntervalMonths: { text: 'Welche Frist für die Hauptprüfung hat der Betreiber festgelegt (Monate)?', type: 'count', max: 999 },
  energyBasis: { text: 'Art des Ausweises', type: 'energyBasis' },
  energyKwh: { text: 'Endenergiebedarf bzw. -verbrauch in kWh/(m²·a), auf ganze Zahl gerundet', type: 'count', max: 2000 },
  energyClass: { text: 'Energieeffizienzklasse', type: 'energyClass' },
}
const isQuestion = (k: string): k is keyof EquipmentAnswers => Object.hasOwn(EQUIPMENT_QUESTIONS, k)

// „Eingebaut seit“ (Entwurf 10.2: „Jahr genügt“): 'JJJJ', 'JJJJ-MM' oder ein Kalendertag 'JJJJ-MM-TT'.
export function isPartialDate(value: unknown): value is string {
  if (typeof value !== 'string') return false
  const m = /^(\d{4})(?:-(\d{2})(?:-(\d{2}))?)?$/.exec(value)
  if (!m) return false
  const year = Number(m[1])
  if (year < 1800 || year > 2200) return false
  if (m[2] === undefined) return true
  const month = Number(m[2])
  if (month < 1 || month > 12) return false
  if (m[3] === undefined) return true
  const day = Number(m[3])
  const d = new Date(Date.UTC(year, month - 1, day))
  return d.getUTCMonth() === month - 1 && d.getUTCDate() === day
}
export const isFullDay = (value: string | null | undefined): value is string => typeof value === 'string' && value.length === 10 && isPartialDate(value)

// Erster und letzter Tag eines Teildatums (Entwurf 4.1: ein Einbau zählt ab dem Ersten, ein Ausbau bis zum Letzten). Server
// und Oberfläche vergleichen damit gleich (Durchsicht S2). Der letzte Tag eines Monats ist hier immer der 31., denn
// verglichen wird nur als Text.
export const startOf = (d: string): string => (d.length === 4 ? `${d}-01-01` : d.length === 7 ? `${d}-01` : d)
export const endOf = (d: string): string => (d.length === 4 ? `${d}-12-31` : d.length === 7 ? `${d}-31` : d)

// Der Tag davor ('JJJJ-MM-TT'), für „Erneuern“: Die alte Zeile endet am Tag vor dem Einbau der neuen.
export function dayBefore(day: string): string {
  const d = new Date(`${day}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() - 1)
  return d.toISOString().slice(0, 10)
}

// Ausgebaut ist eine Zeile, deren `removedOn` vor heute liegt. Ein Jahr oder Monat gilt als dessen Ende.
export function isRemoved(eq: Pick<Equipment, 'removedOn'>, today: string): boolean {
  const r = eq.removedOn
  if (!r) return false
  return endOf(r) < today
}

// Die Antworten prüfen (Entwurf 4.3): nur Fragen, die die Art stellt, und nur Werte ihrer Art. `null` heißt
// „Weiß ich nicht“ und fällt weg. Liefert die bereinigten Antworten oder einen Satz.
export function answersOf(kind: EquipmentKind, raw: unknown): { answers: EquipmentAnswers } | { problem: string } {
  if (raw === undefined || raw === null) return { answers: {} }
  if (typeof raw !== 'object' || Array.isArray(raw)) return { problem: 'Die Antworten zur Ausstattung sind unlesbar. Bitte laden Sie die Seite neu.' }
  const allowed = kindSpec(kind).questions
  const out: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!isQuestion(key) || !allowed.includes(key)) {
      return { problem: `Die Frage „${key}“ stellt Mietfuchs für ${kindSpec(kind).label} nicht. Bitte laden Sie die Seite neu.` }
    }
    if (value === null || value === undefined) continue
    const spec = EQUIPMENT_QUESTIONS[key]
    const fits = spec.type === 'yesNo' ? typeof value === 'boolean'
      : spec.type === 'fuel' ? typeof value === 'string' && Object.hasOwn(FUEL_LABELS, value)
        : spec.type === 'mode' ? typeof value === 'string' && Object.hasOwn(SMOKE_ALARM_MODE_LABELS, value)
          : spec.type === 'energyBasis' ? typeof value === 'string' && Object.hasOwn(ENERGY_BASIS_LABELS, value)
            : spec.type === 'energyClass' ? typeof value === 'string' && Object.hasOwn(ENERGY_CLASS_LABELS, value)
          : typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= (spec.max ?? Number.MAX_SAFE_INTEGER)
    if (!fits) return { problem: `Die Antwort auf „${spec.text}“ passt nicht zur Frage.` }
    out[key] = value
  }
  return { answers: out as EquipmentAnswers }
}

// Wer Prüfung und Wartung veranlasst, wenn nichts angegeben ist (Entwurf 4.1): vom Mieter Eingebautes der Mieter, am
// Gemeinschaftsbereich einer vermieteten Eigentumswohnung die Gemeinschaft, sonst der Vermieter.
export function effectiveResponsible(eq: Pick<Equipment, 'responsible' | 'ownership' | 'unitId'>, propertyKind: PropertyKind | null | undefined): EquipmentResponsible {
  return eq.responsible
    ?? (eq.ownership === 'tenant' ? 'tenant' : propertyKind === 'etw' && eq.unitId === null ? 'community' : 'landlord')
}

// Der Satz zu den Rauchwarnmeldern nach dem Land des Objekts (Entwurf 3.2, 10.2): welche Räume das Landesgesetz nennt
// und wer die Betriebsbereitschaft sicherstellt. Ohne Land der Satz für alle Länder.
export function smokeAlarmLawSentence(state: FederalState | null | undefined, day: string): string {
  if (!state) return SMOKE_ALARM_NATIONWIDE
  const param = SMOKE_ALARM_BY_STATE[state]
  const v = valueAt(param, day)
  // Doppelpunkt statt Satzbau (Durchsicht M1): Die Registertexte sind Aufzählungen im Wortlaut der Gesetze, mit Einschüben
  // („es sei denn …“) und in Einzahl oder Mehrzahl; nur so trägt jeder Text den Satz.
  const operation = v.operation === null
    ? 'Wer für die Betriebsbereitschaft sorgt, regelt das Gesetz nicht.'
    : `Für die Betriebsbereitschaft sorgen: ${v.operation}.`
  return `${v.norm}: Rauchwarnmelder verlangt für: ${v.rooms}. ${operation}`
}
