// Die Auswahl der Ausstattung der Wohnung im Fenster „Mieterhöhung“ (#1052, Entwurf
// docs/superpowers/specs/2026-12-20-mieterhoehung-ausstattung-design.md), ohne DOM. Was zur Wahl steht und welche
// Zu- oder Abschläge abgelehnt werden, sagt shared/rentEquipment.ts für beide Seiten; gerendert wird in
// components/RentEquipmentSection.tsx. Gewählt sind Kennungen (`RentLetterValue.equipmentIds`); den Text friert der
// Server beim Anlegen ein.
import type { Equipment } from '../../shared/types.ts'
import { rentEquipmentFeatureProblem, type RentEquipmentChoice, type RentEquipmentPlace } from '../../shared/rentEquipment.ts'
import { emptyFeature, type RentFeatureValue } from './rentIncreaseForm'

export const toggleChoice = (ids: readonly string[], id: string, on: boolean): string[] =>
  on ? (ids.includes(id) ? [...ids] : [...ids, id]) : ids.filter((x) => x !== id)

// Nur, was am Tag des Wirksamwerdens zur Wahl steht (das Datum kann sich nach dem Anhaken ändern).
export const selectedIn = (ids: readonly string[], choices: readonly RentEquipmentChoice[]): string[] => ids.filter((id) => choices.some((c) => c.id === id))

const same = (a: string, b: string): boolean => a.trim().toLocaleLowerCase('de') === b.trim().toLocaleLowerCase('de')
// Die Bezeichnung des Merkmals zu einem Punkt; beim Energieausweis das, wofür ein Zu- oder Abschlag steht (Durchsicht).
const featureLabelOf = (c: RentEquipmentChoice): string => (c.kind === 'energyCertificate' ? 'Energetische Beschaffenheit' : c.label)
export const featureFor = (c: RentEquipmentChoice): RentFeatureValue => ({ ...emptyFeature(), label: featureLabelOf(c) })
export const hasFeatureFor = (features: readonly RentFeatureValue[], c: RentEquipmentChoice): boolean => features.some((f) => same(f.label, featureLabelOf(c)))

export function choiceNote(c: RentEquipmentChoice): string | null {
  if (c.byTenant) return 'vom Mieter eingebaut, bleibt außer Betracht'
  const notes = [...(c.atHouse ? ['am Haus'] : []), ...(c.expired ? ['älter als zehn Jahre (§ 79 Abs. 3 GModG)'] : [])]
  return notes.length > 0 ? notes.join(', ') : null
}

// Durchsicht S6: Gewählte Punkte, die am Tag nicht zur Wahl stehen (anderes Wirksamwerden, ausgebaut, gelöscht), mit
// Bezeichnung; das Fenster nennt sie, statt sie still fallen zu lassen.
export function staleChoices(ids: readonly string[], choices: readonly RentEquipmentChoice[], all: readonly Equipment[]): string[] {
  return ids.filter((id) => !choices.some((c) => c.id === id)).map((id) => all.find((e) => e.id === id)?.label.trim() ?? 'ein gelöschter Punkt')
}

// Durchsicht S7: der Tag, an dem die Ausstattung bestehen muss, wie auf dem Server: der Erste des Monats des
// Wirksamwerdens (eingegeben, sonst aus der Rechnung, sonst der laufende Monat).
export function equipmentDay(entered: string, planned: string | null | undefined, today: string): string {
  const month = /^\d{4}-\d{2}$/.test(entered) ? entered : planned ?? today.slice(0, 7)
  return `${month}-01`
}

// Der Satz des Servers schon vor dem Anlegen; Merkmale ohne Bezeichnung zählen noch nicht.
export function choiceFeatureProblem(features: readonly RentFeatureValue[], all: readonly Equipment[], at: RentEquipmentPlace, ids: readonly string[]): string | null {
  const named = features.filter((f) => f.label.trim() !== '').map((f) => ({ label: f.label, kind: f.kind, amount: 1, byTenant: f.byTenant }))
  return rentEquipmentFeatureProblem(named, all, at, ids)
}

export const EQUIPMENT_CHOICE_HINT = 'Haken Sie an, was das Schreiben als Ausstattung der Wohnung nennen soll. Ohne Betrag ist es nur eine Aufzählung; das genügt, wenn die Wohnung dem Standard der Vergleichswohnungen entspricht. Weicht sie ab, klicken Sie neben dem angehakten Punkt auf „Zu- oder Abschlag“; das legt oben ein Merkmal an, dessen Betrag Sie eintragen. Geräte und Anlagen (etwa Rauchwarnmelder) nennt das Schreiben nur zur Übersicht. Das Schreiben übernimmt die Angaben beim Anlegen; spätere Änderungen in „Ausstattung & Wartung“ ändern es nicht.'
