// Seitenfenster „Mieterhöhung“ (#191, PR 2), ohne DOM, damit es prüfbar bleibt (rentIncreaseForm.test.ts). Gerechnet wird
// auf dem Server (server/src/rentIncrease.ts, POST /api/tenancies/:id/rent-increase/plan); hier stehen der Zustand des
// Fensters, Vorgaben, Auswahllisten, der Rumpf der Rechnung mit Meldungen am Feld und die Wörter für den Zustand. Ein
// Schreiben und das Übernehmen in die Staffel kommen mit PR 3.
import type { Property, RentCapAnswer, RentFeature, RentFeatureKind, RentIncreaseKind, RentIncreaseNeed, RentIncreaseRequest, RentIncreaseState, RentIndexValue, Tenancy, Unit } from './types'
import type { Checked, Problem } from './formProblems'
import { parseEuro } from './api'
import { parseNumberDe } from './numbers'
import { parseMonthText } from './monthText'
import { LAW_AS_OF, valueAt } from '../../shared/law/register.ts'
import { bgbRentCap } from '../../shared/law/bgb-betrkv.ts'
import { CURRENT_INDEX_BASE } from './rentKindForm'

// Der Zustand des Fensters (`value` des Drawer), Texte wie eingegeben. Leer heißt: die Vorgabe der Rechnung.
export type RentIncreaseValue = {
  kind: RentIncreaseKind
  receivedOn: string // <input type="date">
  effectiveFrom: string // Monatsfeld
  allStepsEntered: boolean
  residential: boolean
  noThirdPartyFunds: boolean
  rentCap: RentCapAnswer
  rentAtCapDate: string
  rentAtCapDateOn: string // der Tag, den das Feld beim Eingeben nannte (Durchsicht K1); leer, solange keiner bekannt ist
  comparison: string
  // Die Vergleichsmiete, die das Formular selbst aus den drei Vergleichswohnungen eingesetzt hat (#793); leer, wenn keine.
  // Gleicht `comparison` ihr, folgt das Feld den Vergleichswohnungen, sonst bleibt die eigene Eingabe.
  comparisonAuto: string
  rangeLow: string
  rangeHigh: string
  area: string
  operatingCosts: string
  requested: string
  fromMonth: string
  fromValue: string
  fromBase: string
  toMonth: string
  toValue: string
  toBase: string
  // Merkmale der Wohnung mit Zu- oder Abschlag (#831), nur bei der Vergleichsmiete gesendet.
  features: RentFeatureValue[]
}
// Eine Zeile der Merkmale, Texte wie eingegeben; das Vorzeichen kommt aus `direction`.
export type RentFeatureDirection = 'surcharge' | 'deduction'
export type RentFeatureValue = { label: string; direction: RentFeatureDirection; kind: RentFeatureKind; amount: string; byTenant: boolean }
export const emptyFeature = (): RentFeatureValue => ({ label: '', direction: 'surcharge', kind: 'percent', amount: '', byTenant: false })
export type RentFeatureField = `features.${number}.label` | `features.${number}.amount`
type PlainField = Exclude<keyof RentIncreaseValue, 'kind' | 'allStepsEntered' | 'residential' | 'noThirdPartyFunds' | 'rentCap' | 'rentAtCapDateOn' | 'comparisonAuto' | 'features'>
export type RentIncreaseField = PlainField | RentFeatureField

// Immer beide, damit der gespeicherte Wert sichtbar bleibt.
export function featureDirectionOptions(): { value: RentFeatureDirection; label: string }[] {
  return [{ value: 'surcharge', label: 'Zuschlag' }, { value: 'deduction', label: 'Abschlag' }]
}
export function featureKindOptions(): { value: RentFeatureKind; label: string }[] {
  return [{ value: 'percent', label: '% des Ausgangswerts' }, { value: 'perM2', label: '€ je m²' }]
}

export const RENT_INCREASE_STATE_LABELS: Record<RentIncreaseState, string> = {
  possible: 'Möglich',
  notYet: 'Noch nicht möglich',
  incomplete: 'Angaben fehlen',
  blocked: 'Nicht möglich',
  notApplicable: 'Gilt nicht für diese Einheit',
}
// Rot nur, wenn das Gesetz oder der Bestand die Erhöhung ausschließt; fehlende Angaben sind keine Ablehnung (#793).
export const RENT_INCREASE_STATE_BADGES: Record<RentIncreaseState, 'green' | 'amber' | 'red'> = {
  possible: 'green',
  notYet: 'amber',
  incomplete: 'amber',
  blocked: 'red',
  notApplicable: 'amber',
}

// Was am Mietverhältnis fehlt, damit Mietfuchs rechnet: Art der Miete und die Antwort zum Ausschluss (§ 557 Abs. 3 BGB).
// `field` ist das Feld, an dem „Hier beheben → Mietverhältnis“ das Formular öffnet: das erste fehlende (#793).
export type RentTenancyField = 'rentKind' | 'exclusion'
export function tenancyGap(t: Pick<Tenancy, 'rentKind' | 'rentIncreaseExcluded'>): { field: RentTenancyField; title: string; text: string } | null {
  const noKind = t.rentKind == null
  const noAnswer = t.rentIncreaseExcluded == null
  const where = 'Ohne sie rechnet Mietfuchs keine Mieterhöhung; Sie tragen sie im Mietverhältnis unter „Weitere Angaben“ ein.'
  if (noKind && noAnswer) {
    return { field: 'rentKind', title: 'Angaben zum Mietvertrag fehlen', text: `Am Mietverhältnis sind die „Art der Miete“ und die Frage „Schließt der Vertrag Mieterhöhungen aus?“ nicht angegeben. ${where}` }
  }
  if (noKind) return { field: 'rentKind', title: 'Art der Miete fehlt', text: `Am Mietverhältnis ist die „Art der Miete“ nicht angegeben. ${where}` }
  if (noAnswer) {
    return { field: 'exclusion', title: 'Angabe zum Ausschluss fehlt', text: 'Am Mietverhältnis ist die Frage „Schließt der Vertrag Mieterhöhungen aus?“ nicht angegeben. Ohne die Antwort rechnet Mietfuchs keine Mieterhöhung; Sie tragen sie im Mietverhältnis unter „Weitere Angaben“ ein.' }
  }
  // Ein Ausschluss sperrt („Nicht möglich“); ist „Ja“ versehentlich gewählt, führt derselbe Sprung an die Antwort (Bedienprüfung B5).
  if (t.rentIncreaseExcluded === true) {
    return { field: 'exclusion', title: 'Der Vertrag schließt Mieterhöhungen aus', text: 'Am Mietverhältnis ist bei „Schließt der Vertrag Mieterhöhungen aus?“ „Ja“ angegeben; dann ist eine Mieterhöhung nicht möglich (§ 557 Abs. 3 BGB). Stimmt das nicht, ändern Sie die Antwort im Mietverhältnis unter „Weitere Angaben“.' }
  }
  return null
}

export function rentIncreaseKindOptions(): { value: RentIncreaseKind; label: string }[] {
  return [{ value: 'comparison', label: 'Bis zur Vergleichsmiete (§ 558 BGB)' }, { value: 'index', label: 'Indexmiete anpassen (§ 557b BGB)' }]
}

const CAP = valueAt(bgbRentCap, LAW_AS_OF)
// Immer alle drei, damit der gespeicherte bzw. vorbelegte Wert sichtbar bleibt.
export function rentCapOptions(): { value: RentCapAnswer; label: string }[] {
  return [
    { value: 'yes', label: `Ja (${CAP.reducedPercent} %)` },
    { value: 'no', label: `Nein (${CAP.percent} %)` },
    { value: 'unknown', label: `Weiß nicht (gerechnet mit ${CAP.reducedPercent} %)` },
  ]
}
export const RENT_CAP_HINT = 'Gilt am Tag des Zugangs oder des Wirksamwerdens in der Gemeinde eine Verordnung, die die Kappungsgrenze senkt? Vorbelegt mit der Angabe am Objekt; prüfen Sie sie vor jedem Verlangen.'

const areaText = (m2: number): string => m2.toLocaleString('de-DE', { maximumFractionDigits: 2 })

// Vorgaben beim Öffnen: Art nach der Art der Miete, Kappungsgrenze vom Objekt, Fläche der Wohnung; Zugang und Monat leer
// (die Rechnung nimmt heute und den frühestmöglichen Monat).
const startKind = (t: Pick<Tenancy, 'rentKind'>): RentIncreaseKind => (t.rentKind === 'index' ? 'index' : 'comparison')

// Eingaben, die über „Hier beheben → Mietverhältnis“ mitgegangen sind, beim Wiederöffnen (Durchsicht S2): Steht die Art
// der Erhöhung noch auf der Vorgabe von damals (`startKind`), folgt sie der Art der Miete, die jetzt gespeichert ist;
// eigens gewählt bleibt sie.
export function keptValue(kept: { value: RentIncreaseValue; startKind: RentIncreaseKind }, t: Pick<Tenancy, 'rentKind'>): RentIncreaseValue {
  if (kept.value.kind !== kept.startKind) return kept.value
  const kind = startKind(t)
  return kind === kept.value.kind ? kept.value : { ...kept.value, kind }
}

export function rentIncreaseStart(t: Pick<Tenancy, 'rentKind'>, unit: Pick<Unit, 'areaM2'> | undefined, property: Pick<Property, 'rentCapReduced'> | null | undefined): RentIncreaseValue {
  const capOf = property?.rentCapReduced
  return {
    kind: startKind(t),
    receivedOn: '', effectiveFrom: '',
    allStepsEntered: false, residential: false, noThirdPartyFunds: false,
    rentCap: capOf === true ? 'yes' : capOf === false ? 'no' : 'unknown',
    rentAtCapDate: '', rentAtCapDateOn: '', comparison: '', comparisonAuto: '', rangeLow: '', rangeHigh: '',
    area: unit && unit.areaM2 > 0 ? areaText(unit.areaM2) : '',
    operatingCosts: '', requested: '',
    fromMonth: '', fromValue: '', fromBase: '', toMonth: '', toValue: '', toBase: '',
    features: [],
  }
}

const FIELD_NAMES: Record<PlainField, string> = {
  receivedOn: 'Zugang beim Mieter', effectiveFrom: 'Wirksam ab', rentAtCapDate: 'Miete am Stichtag', comparison: 'Vergleichsmiete je m²',
  rangeLow: 'Spanne von', rangeHigh: 'Spanne bis', area: 'Wohnfläche', operatingCosts: 'Enthaltene Betriebskosten', requested: 'Verlangte Miete',
  fromMonth: 'Ausgangsindex, Monat', fromValue: 'Ausgangsindex, Wert', fromBase: 'Ausgangsindex, Basisjahr',
  toMonth: 'Neuer Index, Monat', toValue: 'Neuer Index, Wert', toBase: 'Neuer Index, Basisjahr',
}
const problem = (field: PlainField, short: string, text: string): Problem<RentIncreaseField> => ({ field, short, text: `${FIELD_NAMES[field]}: ${text}` })
const isBlankFeature = (f: RentFeatureValue): boolean => f.label.trim() === '' && f.amount.trim() === ''

// Die Merkmale als Rumpf (#831): Prozent mit höchstens zwei Nachkommastellen (in Hundertstel), Euro je m² in Cent.
// Leere Zeilen zählen nicht; eine halbe Zeile ist eine Meldung an ihrem Feld.
function featuresOf(list: RentFeatureValue[], problems: Problem<RentIncreaseField>[]): RentFeature[] {
  const out: RentFeature[] = []
  list.forEach((f, i) => {
    if (isBlankFeature(f)) return
    const at = (part: 'label' | 'amount', short: string, text: string) =>
      problems.push({ field: `features.${i}.${part}`, short, text: `Merkmal ${i + 1}, ${part === 'label' ? 'Bezeichnung' : 'Zu- oder Abschlag'}: ${text}` })
    const label = f.label.trim()
    if (label === '') at('label', 'Bezeichnung fehlt', 'Nennen Sie das Merkmal, etwa „Balkon“ oder „Einfachverglasung“.')
    let amount: number | null = null
    // Was der Mieter selbst geschaffen hat, zählt nicht: Der Wert darf fehlen und geht als 0 mit (Durchsicht S3).
    if (f.amount.trim() === '' && f.byTenant) amount = 0
    else if (f.amount.trim() === '') at('amount', 'Wert fehlt', f.kind === 'percent' ? 'Geben Sie den Zu- oder Abschlag in Prozent ein, etwa „5“.' : 'Geben Sie den Zu- oder Abschlag in Euro je m² ein, etwa „0,30“.')
    else if (f.kind === 'percent') {
      const n = parseNumberDe(f.amount)
      const hundredths = n === null ? 0 : Math.round(n * 100)
      if (n === null || hundredths <= 0 || hundredths > 10000 || Math.abs(n * 100 - hundredths) > 1e-6) at('amount', 'Kein Prozentwert', 'Geben Sie einen Prozentwert über 0 bis 100 mit höchstens zwei Nachkommastellen ein, etwa „2,5“.')
      else amount = hundredths
    } else {
      const c = parseEuro(f.amount)
      if (c === null || c <= 0) at('amount', 'Kein Betrag', 'Geben Sie einen Betrag in Euro je m² über 0 ein, etwa „0,30“.')
      else amount = c
    }
    if (label !== '' && amount !== null) out.push({ label, kind: f.kind, amount: f.direction === 'deduction' ? -amount : amount, byTenant: f.byTenant })
  })
  return out
}

// Der Rumpf der Rechnung, oder die Meldungen am Feld. Der Server prüft dasselbe noch einmal. `stepBase` ist das Basisjahr
// des Indexwerts der bisherigen Stufe (Durchsicht K2): Trägt sie eine andere Basis als die aktuelle Reihe, gilt ein leeres
// Basisjahr des Ausgangsindex nicht still als die aktuelle.
export function rentIncreaseRequest(v: RentIncreaseValue, ctx: { stepBase?: number | null } = {}): Checked<RentIncreaseRequest, RentIncreaseField> {
  const problems: Problem<RentIncreaseField>[] = []
  const body: RentIncreaseRequest = { kind: v.kind }
  if (v.receivedOn.trim() !== '') {
    if (/^\d{4}-\d{2}-\d{2}$/.test(v.receivedOn)) body.receivedOn = v.receivedOn
    else problems.push(problem('receivedOn', 'Kein Datum', 'Geben Sie das Datum ein, an dem das Schreiben beim Mieter ankommt.'))
  }
  const month = (field: PlainField, text: string): string | undefined => {
    const m = parseMonthText(text)
    if (m.kind === 'month') return m.key
    if (m.kind === 'invalid') problems.push(problem(field, m.short, m.text))
    return undefined
  }
  const effective = month('effectiveFrom', v.effectiveFrom)
  if (effective) body.effectiveFrom = effective
  body.allStepsEntered = v.allStepsEntered
  body.residential = v.residential
  const cents = (field: PlainField, text: string): number | undefined => {
    if (text.trim() === '') return undefined
    const c = parseEuro(text)
    if (c === null || c < 0) {
      problems.push(problem(field, 'Kein Betrag', 'Geben Sie einen Betrag in Euro ein, etwa „8,50“.'))
      return undefined
    }
    return c
  }
  if (v.kind === 'comparison') {
    body.noThirdPartyFunds = v.noThirdPartyFunds
    body.rentCap = v.rentCap
    const entries: [PlainField, 'rentAtCapDateCents' | 'comparisonCentsPerM2' | 'rangeLowCentsPerM2' | 'rangeHighCentsPerM2'][] = [
      ['rentAtCapDate', 'rentAtCapDateCents'], ['comparison', 'comparisonCentsPerM2'], ['rangeLow', 'rangeLowCentsPerM2'], ['rangeHigh', 'rangeHighCentsPerM2'],
    ]
    for (const [field, key] of entries) {
      const c = cents(field, v[field])
      if (c !== undefined) body[key] = c
    }
    if (body.rentAtCapDateCents !== undefined && /^\d{4}-\d{2}-\d{2}$/.test(v.rentAtCapDateOn)) body.rentAtCapDateOn = v.rentAtCapDateOn
    if (v.area.trim() !== '') {
      const a = parseNumberDe(v.area)
      if (a === null || !(a > 0)) problems.push(problem('area', 'Keine Fläche', 'Geben Sie die tatsächliche Wohnfläche in m² ein, etwa „61,5“.'))
      else body.areaM2 = a
    }
    const operating = cents('operatingCosts', v.operatingCosts)
    if (operating !== undefined) body.operatingCostsCents = operating
    const requested = cents('requested', v.requested)
    if (requested !== undefined) body.requestedCents = requested
    const features = featuresOf(v.features, problems)
    if (features.length > 0) body.features = features
  } else {
    const index = (prefix: 'from' | 'to'): RentIndexValue | undefined => {
      const monthField = `${prefix}Month` as const
      const valueField = `${prefix}Value` as const
      const baseField = `${prefix}Base` as const
      if (v[monthField].trim() === '' && v[valueField].trim() === '') return undefined
      const m = month(monthField, v[monthField])
      if (v[monthField].trim() === '') problems.push(problem(monthField, 'Monat fehlt', 'Geben Sie den Monat des Indexwerts ein, etwa „10.2026“.'))
      const value = parseNumberDe(v[valueField])
      const tenths = value === null ? 0 : Math.round(value * 10)
      if (value === null || tenths <= 0 || Math.abs(value * 10 - tenths) > 1e-6) problems.push(problem(valueField, 'Kein Indexwert', 'Geben Sie den Wert mit höchstens einer Nachkommastelle ein, etwa „106,1“.'))
      const stepBase = prefix === 'from' && ctx.stepBase != null && String(ctx.stepBase) !== CURRENT_INDEX_BASE ? ctx.stepBase : null
      if (v[baseField].trim() === '' && stepBase !== null) {
        problems.push(problem(baseField, 'Basisjahr fehlt', `Die bisherige Stufe nennt die Basis ${stepBase}, leer hieße die aktuelle Reihe (Basis ${CURRENT_INDEX_BASE}). Geben Sie das Basisjahr des Werts ein.`))
        return undefined
      }
      const baseText = v[baseField].trim() === '' ? CURRENT_INDEX_BASE : v[baseField].trim()
      const base = /^\d{4}$/.test(baseText) ? Number(baseText) : null
      if (base === null) problems.push(problem(baseField, 'Kein Jahr', 'Geben Sie das Basisjahr der Reihe ein, etwa „2020“; leer heißt die aktuelle Reihe.'))
      return m && value !== null && tenths > 0 && base !== null ? { month: m, value: tenths / 10, base } : undefined
    }
    const from = index('from')
    const to = index('to')
    if (from) body.fromIndex = from
    if (to) body.toIndex = to
  }
  return problems.length > 0 ? { problems } : { body }
}

// Welche Felder eine Angabe brauchen, die die Rechnung vermisst (zum Hervorheben).
export const NEED_FIELDS: Partial<Record<RentIncreaseNeed, RentIncreaseField>> = {
  rentAtCapDate: 'rentAtCapDate', comparisonRent: 'comparison', operatingCosts: 'operatingCosts', fromIndex: 'fromValue', toIndex: 'toValue',
}

export const FEATURES_HINT = 'Weicht die Wohnung von den Wohnungen ab, aus denen die Vergleichsmiete stammt, tragen Sie oben den Ausgangswert ein und hier je Merkmal einen Zu- oder Abschlag. Was der Mieter auf eigene Kosten geschaffen hat, bleibt außer Betracht, außer Sie haben ihm die Kosten erstattet; das Schreiben nennt es. Auch der Ausgangswert, etwa die Einordnung im Mietspiegel, muss die Wohnung ohne diese Ausstattung beschreiben; das prüft Mietfuchs nicht.'
