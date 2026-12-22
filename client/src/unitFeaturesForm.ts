// Merkmale der Wohnung in der Oberfläche (#1156): Vorschläge und getippter Text als reine Regel, gezeichnet in
// components/FeatureField.tsx. Was ein Begriff ist, steht in shared/unitFeatures.ts.
import { compareName } from '../../shared/compareName.ts'
import { foldSearch } from '../../shared/search.ts'
import type { UnitFeatureCount } from '../../shared/types.ts'
import { andList } from '../../shared/wording.ts'
import { cleanFeature, FEATURES_PER_UNIT, featureKey, featureProblem, isInvisible, TOO_MANY_FEATURES, uniqueFeatures } from '../../shared/unitFeatures.ts'

// Nur Vorschläge, gespeichert wird keiner davon, bevor ihn jemand übernimmt. Kurz und nur, was an der Wohnung zu sehen
// ist: nichts, was Mieter nach geschützten Merkmalen sortierte (§ 1 AGG).
export const STARTER_FEATURES: readonly string[] = ['Dusche', 'Badewanne', 'Gäste-WC', 'Einbauküche', 'Balkon', 'Terrasse', 'Garten', 'Keller', 'Aufzug', 'barrierearm']

export type FeatureTake = { features: string[]; added: string[]; present: string[]; problem: string | null }
// Der getippte Text als Merkmale; ein Komma trennt. Mit `problem` ist nichts übernommen.
export function takeFeatures(features: readonly string[], text: string, used: readonly UnitFeatureCount[]): FeatureTake {
  const names = uniqueFeatures(text.split(','), [...features, ...used.map((u) => u.name), ...STARTER_FEATURES])
  // Nur Unsichtbares getippt oder eingefügt: ein Satz statt eines Feldes, das sich ohne Folge leert
  if (names.length === 0 && isInvisible(text)) return { features: [...features], added: [], present: [], problem: featureProblem('') }
  const has = new Set(features.map(featureKey))
  const added = names.filter((n) => !has.has(featureKey(n)))
  const problem = added.map(featureProblem).find((p) => p !== null) ?? (added.length > 0 && features.length + added.length > FEATURES_PER_UNIT ? TOO_MANY_FEATURES : null)
  if (problem !== null) return { features: [...features], added: [], present: [], problem }
  return { features: [...features, ...added], added, present: names.filter((n) => has.has(featureKey(n))), problem: null }
}

// Was beim Speichern nur noch getippt dastand und dabei als neuer Begriff entsteht, als Satz für die Meldung: Ein halbes Wort
// („Kel“) würde sonst unbemerkt zum Merkmal. `known`: die Begriffe, die es schon gibt.
export function createdFeaturesText(form: { features: readonly string[]; featureText: string }, known: readonly string[]): string | null {
  const has = new Set(known.map(featureKey))
  const created = takeFeatures(form.features, form.featureText, []).added.filter((n) => !has.has(featureKey(n)))
  if (created.length === 0) return null
  return `${created.length === 1 ? 'Merkmal' : 'Merkmale'} ${andList(created.map((n) => `„${n}“`))} neu angelegt.`
}

export type FeatureOption = { kind: 'used'; name: string; units: number } | { kind: 'start' | 'new'; name: string }
// Zuerst die schon benutzten, häufige vorn, dann die Startliste, zuletzt der getippte Begriff, wenn es ihn noch nicht gibt.
export function featureOptions(text: string, chosen: readonly string[], used: readonly UnitFeatureCount[]): FeatureOption[] {
  const taken = new Set(chosen.map(featureKey))
  const known = new Set(used.map((u) => featureKey(u.name)))
  const wanted = foldSearch(cleanFeature(text))
  const list: FeatureOption[] = [
    ...[...used].sort((a, b) => b.units - a.units || compareName(a.name, b.name)).map((u): FeatureOption => ({ kind: 'used', name: u.name, units: u.units })),
    ...STARTER_FEATURES.filter((n) => !known.has(featureKey(n))).map((name): FeatureOption => ({ kind: 'start', name })),
  ].filter((o) => !taken.has(featureKey(o.name)) && foldSearch(o.name).includes(wanted))
  const key = featureKey(text)
  const isNew = key !== '' && !taken.has(key) && !list.some((o) => featureKey(o.name) === key) && featureProblem(text) === null
  return isNew ? [...list, { kind: 'new', name: cleanFeature(text) }] : list
}

export const unitCountText = (n: number): string => (n === 1 ? '1 Einheit' : `${n} Einheiten`)
