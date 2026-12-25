// Übersicht der Mieterhöhungen (#1067, Entwurf docs/superpowers/specs/2026-12-20-mieterhoehung-uebersicht-design.md):
// je laufendem Mietverhältnis über Wohnraum der Plan zum frühesten Zugang. **Keine zweite Rechnung**: Fristen,
// Kappungsgrenze, Vergleichsmiete und Höchstbetrag kommen aus `planEarliestRentIncrease` (rentIncrease.ts), derselben
// Rechnung wie das Fenster „Mieterhöhung“; hier steht nur, welche Eingaben die Übersicht annimmt und wie sie den Plan
// zu einem Stand zusammenfasst.
//
// Rein und ohne Datenbank: `rentIncreaseOverviewRows` liest nur Objekt, Wohnungen und Mietverhältnisse eines Objekts und
// lässt sich deshalb am Ausschnitt des Objekts merken (propertyMemo.ts). Die offenen Verlangen stehen nicht im Bestand;
// sie kommen mit `withIncreases` danach dazu.
import { consentMissing } from '../../shared/rentConsent.ts'
import type {
  Property, RentEntry, RentIncrease, RentIncreaseRound, RentIncreaseRoundLetter, RentIncreaseRoundMembers, RentIncreaseNeed, RentIncreaseOverviewRow, RentIncreaseOverviewStatus, RentIncreasePlan,
  RentIncreaseRequest, Tenancy, Unit,
} from '../../shared/types.ts'
import { blockReasonsOf, planEarliestRentIncrease } from './rentIncrease.ts'
import { compareText } from './apportion.ts'
import { rentIncreaseBasisProblem } from '../../shared/rentIncreaseLetter.ts'
import { isNonResidential, kindAt } from '../../shared/unitKind.ts'
import { requireTenancyStarts } from './snapshot.ts'

// Die Eingaben der Übersicht: Bestätigungen angenommen (die Übersicht sagt es, bestätigt wird im Fenster), sonst nichts
// außer der Vergleichsmiete der Übersicht. Kappungsgrenzen-Verordnung wie am Objekt, Fläche der Wohnung, kein Zugang
// (also der früheste), kein Wunschbetrag (also der Höchstbetrag). Bei einer Indexmiete nur die Termine.
export function overviewRequest(rentKind: Tenancy['rentKind'], comparisonCentsPerM2: number | null): RentIncreaseRequest {
  if (rentKind === 'index') return { kind: 'index', allStepsEntered: true, residential: true }
  return {
    kind: 'comparison', allStepsEntered: true, residential: true, noThirdPartyFunds: true,
    ...(comparisonCentsPerM2 !== null ? { comparisonCentsPerM2 } : {}),
  }
}

// Angaben, die die Übersicht nicht fragt und deshalb nicht als fehlend meldet: die Indexwerte einer Anpassung (die
// Übersicht nennt bei einer Indexmiete nur die Termine) und ohne eigene Vergleichsmiete diese samt dem
// Betriebskostenanteil einer Inklusivmiete, der nur zu ihr gehört.
const notAsked = (withComparison: boolean): ReadonlySet<RentIncreaseNeed> =>
  new Set<RentIncreaseNeed>(withComparison ? ['fromIndex', 'toIndex'] : ['fromIndex', 'toIndex', 'comparisonRent', 'operatingCosts'])
// Fehlt die Art der Miete oder die Antwort zum Ausschluss, ist unbekannt, ob § 558 BGB überhaupt gilt: kein Betrag.
const UNKNOWN_BASIS: ReadonlySet<RentIncreaseNeed> = new Set(['rentKind', 'exclusion', 'baseRents'])

const monthOf = (day: string): string => day.slice(0, 7)
// Der Zugang, den die Rechnung ohne Angabe nimmt: heute, am Monatsersten der Zweite.
const defaultReceipt = (today: string): string => (today.endsWith('-01') ? `${monthOf(today)}-02` : today)
const rentAt = (rents: readonly RentEntry[], month: string): number | null => {
  let found: RentEntry | null = null
  for (const r of rents) if (compareText(r.from, month) <= 0 && (found === null || compareText(r.from, found.from) > 0)) found = r
  return found?.monthlyCents ?? null
}

// Der Satz der Rechnung, wenn der Höchstbetrag nicht über der bisherigen Miete liegt (planComparison in rentIncrease.ts)
const isMaxSentence = (reason: string): boolean => reason.startsWith('Der Höchstbetrag von ')

export type OverviewStatus = { status: RentIncreaseOverviewStatus; needs: RentIncreaseNeed[]; reason: string | null; increaseCents: number | null; amountKnown: boolean }

// Der Stand einer Zeile aus dem Plan, ohne etwas neu zu prüfen. „Nicht möglich“ am Betrag: Höchstbetrag (ohne
// Vergleichsmiete die Kappungsgrenze) nicht über der bisherigen Miete; das ist auch ohne Vergleichsmiete eine Aussage,
// denn mehr als die Kappungsgrenze geht nie.
export function statusOf(plan: RentIncreasePlan, rentKind: Tenancy['rentKind'], today: string, withComparison: boolean): OverviewStatus {
  const needs = plan.needs.filter((n) => !notAsked(withComparison).has(n))
  const amountKnown = rentKind !== 'index' && !needs.some((n) => UNKNOWN_BASIS.has(n))
  const current = plan.currentCents
  const limit = plan.maxCents ?? plan.cap?.limitCents ?? null
  // Nie ein negativer Betrag (Integrationsdurchsicht S1): nicht über der bisherigen Miete heißt 0
  const increaseCents = !amountKnown || limit === null || current === null ? null : Math.max(0, limit - current)
  if (plan.state === 'blocked') {
    const reasons = blockReasonsOf(plan)
    // „Nicht möglich“ am Betrag nur, wenn der Höchstbetrag die einzige Sperre ist (Integrationsdurchsicht S1): Eine andere
    // (Ausschluss im Vertrag, Ende vor dem Wirksamwerden) bleibt „ausgeschlossen“ mit ihrem Satz, auch wenn die
    // Rechnung danach einen Höchstbetrag unter der bisherigen Miete ergibt.
    const notAbove = plan.maxCents !== null && current !== null && plan.maxCents <= current && reasons.length > 0 && reasons.every(isMaxSentence)
    // Ausgeschlossen heißt: kein Betrag, auch wenn die Rechnung nach der Sperre weiterrechnet (Durchsicht M1)
    if (!notAbove) return { status: 'excluded', needs, reason: reasons[0] ?? null, increaseCents: null, amountKnown: false }
    return { status: 'notAbove', needs, reason: reasons.at(-1) ?? null, increaseCents, amountKnown }
  }
  if (needs.length > 0) return { status: 'missing', needs, reason: null, increaseCents, amountKnown }
  if (rentKind === 'index') return { status: 'index', needs, reason: null, increaseCents, amountKnown }
  if (increaseCents !== null && increaseCents <= 0) return { status: 'notAbove', needs, reason: null, increaseCents, amountKnown }
  const later = compareText(plan.receivedOn, defaultReceipt(today)) > 0
  return { status: later ? 'later' : 'now', needs, reason: null, increaseCents, amountKnown }
}

export type OverviewSource = {
  today: string
  property: Pick<Property, 'id' | 'name' | 'rentCapReduced' | 'state' | 'tightMarket'>
  units: readonly Unit[]
  tenancies: readonly Tenancy[]
  comparisonCentsPerM2: number | null
}

// Die Zeilen eines Objekts, ohne offene Verlangen (`openIncrease: null`, `comparableIn: 0`). Nur Mietverhältnisse über
// Einheiten des Objekts (der Ausschnitt in propertyMemo.ts kann fremde führen). Laufend heißt: begonnen und nicht vor
// heute beendet; ein gekündigtes bleibt drin, die Rechnung sperrt, wenn es vor dem Wirksamwerden endet.
export function rentIncreaseOverviewRows(src: OverviewSource): { rows: RentIncreaseOverviewRow[]; notResidential: number } {
  const { today, property } = src
  const withComparison = src.comparisonCentsPerM2 !== null
  const unitById = new Map(src.units.filter((u) => u.propertyId === property.id).map((u) => [u.id, u]))
  // Ohne lesbaren Einzug der eine Satz statt einer Auswertung, in der die Wohnung still als leer gilt (#1374)
  requireTenancyStarts(src.tenancies.filter((t) => unitById.has(t.unitId)), [...unitById.values()])
  const rows: RentIncreaseOverviewRow[] = []
  let notResidential = 0
  for (const t of src.tenancies) {
    const unit = unitById.get(t.unitId)
    if (!unit || compareText(t.start, today) > 0 || (t.end !== null && compareText(t.end, today) < 0)) continue
    const parent = unit.parentUnitId ? unitById.get(unit.parentUnitId) : undefined
    const kind = kindAt(unit, today, parent)
    if (isNonResidential(kind)) {
      notResidential++
      continue
    }
    const rentKind = t.rentKind ?? null
    const plan = planEarliestRentIncrease({ today, tenancy: t, unit, ...(parent ? { parent } : {}), property, request: overviewRequest(rentKind, src.comparisonCentsPerM2) })
    const s = statusOf(plan, rentKind, today, withComparison)
    rows.push({
      tenancyId: t.id,
      propertyId: property.id,
      propertyName: property.name,
      unitId: unit.id,
      unitName: unit.name,
      areaM2: unit.areaM2,
      unitKind: kind,
      room: Boolean(unit.parentUnitId),
      ...(unit.parentUnitId ? { parentUnitId: unit.parentUnitId } : {}),
      tenantName: t.tenantName,
      rentKind,
      inclusive: t.costModel === 'inclusive' || t.heatingModel === 'inclusive',
      rentTodayCents: rentAt(t.baseRents, monthOf(today)),
      currentCents: plan.currentCents,
      currentSince: plan.currentSince,
      receivedOn: plan.receivedOn,
      earliestReceivedOn: plan.earliestReceivedOn,
      effectiveFrom: plan.effectiveFrom,
      cap: s.amountKnown ? plan.cap : null,
      // Durchsicht S3: ohne Angabe am Objekt rechnet die Kappungsgrenze sicher mit dem gesenkten Satz
      rentCapUnknown: property.rentCapReduced == null,
      comparisonLimitCents: s.amountKnown ? plan.comparison?.limitCents ?? null : null,
      maxCents: s.amountKnown ? plan.maxCents : null,
      increaseCents: s.increaseCents,
      staggeredLastFrom: plan.staggered?.lastFrom ?? null,
      status: s.status,
      needs: s.needs,
      reason: s.reason,
      openIncrease: null,
      comparableIn: 0,
    })
  }
  return { rows, notResidential }
}

// Die offenen Verlangen dazu: am eigenen Mietverhältnis (Stand `open`, das Fenster ließe kein neues zu) und als
// Vergleichswohnung in einem Verlangen eines anderen Mietverhältnisses (dieselbe Regel wie `comparableUses`,
// rentComparables.ts).
export function withIncreases(rows: readonly RentIncreaseOverviewRow[], increases: readonly RentIncrease[]): RentIncreaseOverviewRow[] {
  const open = increases.filter((x) => x.status === 'draft' || x.status === 'sent')
  const ownOpen = new Map(open.map((x) => [x.tenancyId, x]))
  const usedAs = new Map<string, number>()
  for (const x of open) {
    if (x.kind !== 'comparison') continue
    const letter: unknown = (x.basis as { letter?: unknown } | null)?.letter
    const list: unknown = letter && typeof letter === 'object' ? (letter as { comparables?: unknown }).comparables : null
    if (!Array.isArray(list)) continue
    const units = new Set(list.flatMap((c: unknown) => {
      const id = typeof c === 'object' && c !== null ? (c as { unitId?: unknown }).unitId : undefined
      return typeof id === 'string' ? [id] : []
    }))
    for (const id of units) usedAs.set(`${x.tenancyId}|${id}`, 1)
  }
  return rows.map((r) => {
    const own = ownOpen.get(r.tenancyId)
    let comparableIn = 0
    for (const x of open) if (x.tenancyId !== r.tenancyId && usedAs.has(`${x.tenancyId}|${r.unitId}`)) comparableIn++
    if (!own && comparableIn === 0) return r
    return {
      ...r,
      comparableIn,
      ...(own ? { status: 'open' as const, openIncrease: { status: own.status === 'sent' ? 'sent' as const : 'draft' as const, effectiveFrom: own.effectiveFrom } } : {}),
    }
  })
}

// ---------- Runden (#1154) ----------

// Die Runden für die Übersicht: je Runde Mietverhältnis und Stand ihrer Schreiben. Wie die offenen Verlangen danach dazu
// und nicht mit den Zeilen gemerkt. `undefined`, wenn es keine gibt: Dann fehlt das Feld, und niemand merkt etwas davon.
export function roundMembers(rounds: readonly RentIncreaseRound[], roundOf: ReadonlyMap<string, string>, increases: readonly RentIncrease[]): RentIncreaseRoundMembers[] | undefined {
  if (rounds.length === 0) return undefined
  return rounds.map((r) => ({ ...r, letters: increases.filter((x) => roundOf.get(x.id) === r.id).map((x) => ({ tenancyId: x.tenancyId, status: x.status })) }))
}

// Alle Schreiben aller Objekte für die Ansicht der Runde, auch die Ausgezogener und archivierter Objekte: Eine Runde ist ein
// vergangener Vorgang. Das Objekt ist das, in dem die Wohnung heute steht. Stand und Beträge sind die des Schreibens, die
// Fristen die eingefrorenen der versandten Fassung (rentIncreaseSave.ts); gerechnet wird hier nichts.
export function roundLetters(stock: { properties: readonly Property[]; units: readonly Unit[]; tenancies: readonly Tenancy[] }, increases: readonly RentIncrease[], roundOf: ReadonlyMap<string, string>): RentIncreaseRoundLetter[] {
  const tenancies = new Map(stock.tenancies.map((t) => [t.id, t]))
  const units = new Map(stock.units.map((u) => [u.id, u]))
  const properties = new Map(stock.properties.map((p) => [p.id, p]))
  return increases.flatMap((x) => {
    const t = tenancies.get(x.tenancyId)
    const unit = t ? units.get(t.unitId) : undefined
    const property = unit ? properties.get(unit.propertyId) : undefined
    if (!t || !unit || !property) return []
    // Solange Zustimmung fehlt, auch nach Ablehnung und Teilzustimmung (#1178). Eine Grundlage aus einer anderen Fassung
    // trägt keine lesbare Frist
    const consent = consentMissing(x) !== null && rentIncreaseBasisProblem(x.basis) === null ? (x.basis.sentPlan ?? x.basis.plan).consent : null
    return [{
      id: x.id, tenancyId: x.tenancyId, kind: x.kind, createdOn: x.createdOn, receivedOn: x.receivedOn, effectiveFrom: x.effectiveFrom,
      fromCents: x.fromCents, toCents: x.toCents, status: x.status, agreedCents: x.agreedCents, decidedOn: x.decidedOn,
      roundId: roundOf.get(x.id) ?? null, tenantName: t.tenantName, unitName: unit.name, propertyId: property.id, propertyName: property.name,
      tenancyEnd: t.end, archivedOn: property.archivedOn ?? null,
      consent,
    }]
  })
}
