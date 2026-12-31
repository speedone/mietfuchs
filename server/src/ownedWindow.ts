// Wie sich eine Position auf Wohnungen und Zeiten verteilt, für die Anlage V: für die Kürzung bei verbilligter Vermietung (cheapRent.ts), für
// den privaten Teil (`splitForTax`, #1434, #1467) und für die Besitzzeit eines Jahres mit Kauf oder Verkauf (#1161, #1167). Sie steht am Objekt (`Snapshot.ownership`), nie an den Mietverhältnissen: Ein leer verkauftes Haus hat
// keine, und wer den Mietbeginn auf den Kauftag setzt, bekommt dasselbe wie mit dem wirklichen Beginn.
//
// **Es wird nicht neu verteilt.** Der Anteil eines Mietverhältnisses kommt aus der unveränderten Abrechnung des Jahres. Jeder
// Empfänger dort (Mieter, Leerstand, Eigennutzung …) zählt mit dem Teil seiner Menge, der in die Besitzzeit fällt: seiner Tage,
// oder wo die Abrechnung nicht nach Tagen teilt, seines gemessenen Verbrauchs, seiner Personentage, Gerätetage, Gradtage
// (`KeyUsage`, gerechnet in calc.ts `keyUsageOf`, #1326, #1327). Auch der Rest einer Zeit, in der keine Einheit der Position
// mitrechnet, hat seine Tage (#1406). Das Verhältnis
// dieser Teile ist der Anteil an der ganzen Position, denn die Kosten eines Jahres mit Kauf oder Verkauf trägt der
// Vermieter für seine Besitzzeit. Bei durchgehend gleichen Mietern kürzt sich die Zeit heraus, bei jedem Schlüssel, und alle
// Anteile zusammen sind nie mehr als die Position.
//
// **Eine Verteilung, viele Summen:** `partsWithin` legt jede Zeile der Abrechnung in Stücke je Wohnung, Mietverhältnis und Grund (`Piece`). Was
// ein Mieter trägt, was seine Wohnung beim Vermieter kostet, was außerhalb, leer oder selbst genutzt ist, summieren die übrigen Funktionen nur.
import type { LandlordPart, LandlordReason } from '../../shared/types.ts'
import type { Snapshot, SnapshotCostItem, SnapshotTenancy, SnapshotUnit } from './snapshot.ts'
import { participantsOf } from '../../shared/allocation.ts'
import { tenancySpan } from '../../shared/monthRate.ts'
import { compareText } from '../../shared/apportion.ts'
import { dayAfter, dayBefore } from '../../shared/time/day.ts'
import { measure } from '../../shared/time/measure.ts'
import { firstDay } from '../../shared/time/month.ts'
import { clip, cut, daysIn as daysWithin, minus, union, type Span } from '../../shared/time/span.ts'
import type { UnitUsage } from '../../shared/types.ts'
import { usageSpans } from '../../shared/unitUsage.ts'
import { kindAt } from '../../shared/unitKind.ts'
import { costSpan, occupancyOf } from './kernel/occupancy.ts'

// `null`, wenn das ganze Jahr zählt; `to` vor `from` heißt: kein Tag. Ein Kauf nach dem Jahr zählt nicht: Kosten davor rechnen
// mit den erfassten Mietverhältnissen des Jahres.
export function ownedWindow(ownership: Snapshot['ownership'], year: number): Span | null {
  const [first, last] = [`${year}-01-01`, `${year}-12-31`]
  const bought = ownership?.from
  const sold = ownership?.transferMonth
  const from = bought !== undefined && bought > first && bought <= last ? bought : first
  const to = sold !== undefined && sold <= `${year}-12` ? dayBefore(firstDay(sold)) : last
  return from === first && to === last ? null : { from, to }
}

// Dasselbe für einen Abrechnungszeitraum, für den privaten Teil (#1434); `null`, wenn er ganz zählt. `later`: Der Zeitraum liegt ganz nach
// dem Verkauf. Dann gilt wie bei der Quote das letzte Jahr im Besitz.
export type OwnedPart = { window: Span; later: boolean }
export function ownedPartOf(ownership: Snapshot['ownership'], period: Span): OwnedPart | null {
  const bought = ownership?.from
  const sold = ownership?.transferMonth
  if (bought !== undefined && bought > period.to) return null
  const last = sold === undefined ? period.to : dayBefore(firstDay(sold))
  const later = last < period.from
  const first = later ? `${last.slice(0, 4)}-01-01` : period.from
  const window = { from: bought !== undefined && bought > first ? bought : first, to: last < period.to ? last : period.to }
  return isEmptyWindow(window) || (window.from === period.from && window.to === period.to) ? null : { window, later }
}
export const isEmptyWindow = (w: Span): boolean => w.to < w.from

const daysIn = (t: { start: string; end: string | null }, r: Span | null): number => (r === null ? 0 : daysWithin(tenancySpan(t), r))
// Die Tage eines Mietverhältnisses in einer Spanne, für Monate und Kostentage. Ein fehlendes Ende ist offen, ein leeres ('')
// ebenso: dieselbe Lesart wie in der Abrechnung (`tenancySpan`). Im Betrieb kommt '' nicht bis hierher, readableDays.ts macht
// daraus beim Lesen „läuft“.
const clipped = (t: { start: string; end: string | null }, r: Span): Span | null => clip(tenancySpan(t), r)

// Wofür die Position gilt: ihr Leistungszeitraum im Jahr, sonst das ganze Jahr (so auch Einzelbeträge des Messdienstes).
// Liegt er ganz außerhalb der Besitzzeit, sagt er nichts über sie, und es bleibt beim Jahr.
function coveredRange(item: Pick<SnapshotCostItem, 'serviceFrom' | 'serviceTo'>, year: Span, owned: Span): Span {
  const service = cut({ from: item.serviceFrom ?? year.from, to: item.serviceTo ?? year.to }, year)
  return service === null || cut(service, owned) === null ? year : service
}

// Der Teil der Zeit eines Mietverhältnisses, der in die Besitzzeit fällt (0 bis 1), gemessen mit `lengthOf`.
type Times = { start: string; end: string | null }
function timeFactor(t: Times, item: Pick<SnapshotCostItem, 'serviceFrom' | 'serviceTo'>, year: Span, owned: Span, lengthOf: (t: Times, r: Span | null) => number): number {
  const service = coveredRange(item, year, owned)
  const range = daysIn(t, service) > 0 ? service : year
  const all = lengthOf(t, range)
  return all === 0 ? 0 : lengthOf(t, cut(range, owned)) / all
}
// Nach Tagen: für den Anteil an einer Position, wo ihr Schlüssel keine Menge misst.
const tenancyFactor = (t: Times, item: Pick<SnapshotCostItem, 'serviceFrom' | 'serviceTo'>, year: Span, owned: Span): number => timeFactor(t, item, year, owned, daysIn)

// Nach Monaten wie Miete und ortsübliche Miete, ein angebrochener nach seinen Kalendertagen (`monthShare`): für die Umlagen in der
// Quote. Nach Tagen gezählt (181/365 statt 6/12), kippte sie allein durch den Tag des Verkaufs (#1330).
const monthsIn = (t: Times, r: Span | null): number => (r === null ? 0 : measure('monthShares', clipped(t, r)))
export const monthFactor = (t: Times, item: Pick<SnapshotCostItem, 'serviceFrom' | 'serviceTo'>, year: Span, owned: Span): number => timeFactor(t, item, year, owned, monthsIn)

// Die Tage einer Wohnung mit dieser Nutzung in einer Spanne.
export const usageRanges = (u: SnapshotUnit, usage: UnitUsage, r: Span): Span[] =>
  (isEmptyWindow(r) ? [] : usageSpans(u, r.from, r.to).filter((s) => s.usage === usage).map(({ from, to }) => ({ from, to })))

// Die Kostentage im Jahr für die Besitzzeit, über `costSpan` wie jeder Aufenthalt der Belegung (kernel/occupancy.ts). Ohne die Wohnung (gelöscht) das
// ganze Mietverhältnis.
export function costDays(t: SnapshotTenancy, u: SnapshotUnit | undefined, year: Span): Span | null {
  const own = clipped(t, year)
  return u ? costSpan(usageRanges(u, 'vermietet', year), own) : own
}

// Alle vermieteten Tage eines Mietverhältnisses im Jahr, auch nach einer Zeit außerhalb: Für sie gilt ein Einzelbetrag.
export const rentedRanges = (t: SnapshotTenancy, u: SnapshotUnit | undefined, year: Span): Span[] => (u ? usageRanges(u, 'vermietet', year).flatMap((r) => clipped(t, r) ?? []) : [])

// Die leeren Tage einer Wohnung in `r`: vermietet, und kein Mietverhältnis hält sie. **Aus der Belegung des Jahres, wie der
// Leerstand der Abrechnung** (`UnitOccupancy.vacant`, #1345). `r` liegt im Jahr.
export function vacantRanges(u: SnapshotUnit, tenancies: readonly SnapshotTenancy[], year: Span, r: Span): Span[] {
  const held = occupancyOf({ period: year, units: [u], tenancies: tenancies.filter((t) => t.unitId === u.id) }).byUnit.get(u.id)
  return held ? held.vacant.flatMap((s) => cut(s, r) ?? []) : []
}

// Wer die Menge trägt; beim Personenschlüssel zählt ein Mieter mit seinen Personen, der Leerstand anders als die Eigennutzung.
export type UsedBy = SnapshotTenancy | 'vacant' | 'self' | 'outside'

// Die Menge, nach der die Abrechnung eine Position teilt, für einen Teil des Jahres (`keyUsageOf` in calc.ts).
export type KeyUsage = {
  // Zählt jeder Tag eines Empfängers gleich viel? Dann genügen seine Tage.
  byDays: boolean
  amount: (u: SnapshotUnit, ranges: readonly Span[], by: UsedBy) => number
  // Was die Abrechnung unter „außerhalb der Abrechnungseinheit“ führt: Tage außerhalb, dazu beim Zähler einer Wohnung mit
  // Zimmern der Teil von Zimmern, die an der Position nicht teilnehmen. Ihre leeren Tage sind Leerstand (#1368). Mit `u` nur der Teil
  // dieser Einheit; die Teile aller Einheiten ergeben zusammen das Ganze (#1454).
  outside: (r: Span, u?: SnapshotUnit) => number
  // Die Zeit, in der die Abrechnung nichts verteilt, weil keine Einheit der Position in der Basis ist oder keine davon beim
  // Schlüssel etwas wiegt: Ihr Teil steht in der Abrechnung als Rest unter „Leerstand“ (#1406)
  unassigned: (r: Span) => number
  // Der Teil davon, der nur deshalb niemandem zugeteilt ist, weil alle Einheiten außerhalb sind: eine Seite beim Vorwegabzug für Gewerbe,
  // alle beim verteilten Rest des Hauptzählers.
  unshared?: (r: Span) => number
  // **Rest des Hauptzählers und Zwischenzähler mit eigenem Schlüssel** (Fläche, Einheiten, Personen, eine Wohnung), nur in den Mengen von `within` mit
  // `building`: je Teil sein Anteil an der Position und eine gedachte Position mit diesem Schlüssel und allen genannten Einheiten, auch denen außerhalb. `distribute`
  // vergibt sie wie jede andere Position (#163); in den übrigen Mengen fehlen sie dann.
  // `byArea`: Der Schlüssel misst das ganze Jahr niemanden.
  keyed?: readonly { share: number; item: SnapshotCostItem; usage: KeyUsage; byArea: boolean }[]
  // Eine Einheit außerhalb trägt ihren Verbrauchsanteil an einem Rest im Verhältnis der Zähler, den ihr die Abrechnung nicht gibt.
  joined?: boolean
  // Ob diese Einheit außerhalb überhaupt hinter dem gewählten Bezugszähler hängt, ist offen: Sie hat am Rest keinen Teil.
  apart?: (u: SnapshotUnit) => boolean
  // Davon die ohne Zähler, wenn es einen Rest gibt: Der Rechenweg nennt sie.
  unplaced?: readonly SnapshotUnit[]
  // Dasselbe für einen Abschnitt, den die Abrechnung „ohne Geräte“ nennt (Schlüssel nach Geräten).
  noDevices: (r: Span) => number
  // Der Teil daran, der einer Einheit gehört, weil in dieser Zeit niemand eine Menge hat (keine Person, keine Fläche, `vacancy`): nach Fläche
  // (#1502). Beim Vorwegabzug für Gewerbe je Seite, dort auch ohne Gerät (`noDevices`); die andere Seite geht er nichts an (#1494). `outsideUnit`:
  // der Teil eines Zimmers am Zähler seiner Wohnung, wenn in ihr niemand Personen hat. `mainMeterRest`: der verteilte Rest, wenn sein Schlüssel im
  // ganzen Jahr nichts misst.
  idle?: (r: Span, u: SnapshotUnit, reason: IdleReason) => number
  // Der Teil des Eigenanteils an Tagen, an denen niemand eine Person hat, weil für die eigene Wohnung 0 eingetragen ist (#1421): Die Abrechnung führt ihn
  // ganz dort, für die Steuer gehört er nach Fläche allen (`idle` mit `selfUse`, #1508). Mit `u` nur der Teil, den sie dieser Wohnung gibt.
  empty?: (r: Span, u?: SnapshotUnit) => number
  // Vorwegabzug für Gewerbe: die beiden Seiten in einer Zeit ohne Umbau, jede mit ihrem Teil der Position und allen ihren Einheiten, auch denen
  // außerhalb. `share`: ihr Betrag im Jahr als Teil der Position. `sideCuts`: die Tage eines Umbaus.
  // `kept`: was die Abrechnung davon in dieser Zeit beim Vermieter lässt, weil alle Einheiten der Seite außerhalb sind.
  sides?: (r: Span) => { shop: boolean; share: number; units: SnapshotUnit[]; kept: number }[]
  sideCuts?: readonly string[]
  // Was der Hauptzähler über die Wohnungszähler hinaus misst, und welcher Teil davon in dieser Zeit Eigenanteil ist, von 0 bis 1: nach
  // Fläche und Tagen ohne Messwert wie in der Abrechnung (`ownRestShare`, #1469).
  mainRest: (ranges: readonly Span[]) => number
  ownRest: (r: Span) => number
  // Die Tage ohne Messwert: Bleibt der Rest beim Vermieter, ist er für die Steuer der Verbrauch dieser Wohnungen, auch der eigenen.
  unread?: (u: SnapshotUnit) => readonly Span[]
  // Der Teil des Rests und der Zwischenzähler, dessen Schlüssel für niemanden etwas misst (`idle` mit `mainMeterRest`); er steht nicht in `mainRest`.
  restIdle?: number
  measure: (r: Span) => number
  // **Verteilter Rest des Hauptzählers (#1418):** Wie viel Rest auf einen Tag kommt, hängt davon ab, für welche Zeit er gebildet wird.
  // `within` gibt die Mengen für diese Zeit, ohne es gelten sie für das ganze Jahr; mit `building` tragen auch die Einheiten außerhalb ihren Teil (`keyed`,
  // `joined`), ohne es verteilt sie wie die Abrechnung. `beyond`: Der Teil in der Besitzzeit darf bei
  // jedem Empfänger größer sein als das Ganze, wie beim Rest beim Vermieter (`ratioOf` unten).
  within?: (r: Span, building: boolean) => KeyUsage
  beyond?: boolean
  // Zwischenzähler ohne Wohnung, die der Vermieter trägt oder die sein Eigenanteil sind. Was der Vermieter trägt, gehört nach Fläche allen Einheiten der
  // Position, auch neben Wohnungen ohne Messwert: Der Zwischenzähler sagt, dass es nicht ihr Verbrauch ist.
  landlordMore?: number
  selfMore?: number
  // Fehlt für diese Einheit die Menge (kein abgelesener Zähler trotz Anschluss, kein Miteigentumsanteil)? Eine abgelesene 0 fehlt nicht (#1451),
  // auch nicht die einer eigenen Wohnung, deren Zähler nicht hinter dem Bezugszähler hängt.
  missing: (u: SnapshotUnit) => boolean
  // Schlüssel nach Personen: die Tage dieser Mietverhältnisse, soweit für sie im ganzen Zeitraum keine Personenzahl eingetragen ist (#1617). Nur für
  // gekürzte Mietverhältnisse (`OwnedShareInput.reduced`); `missing` gilt auch dem Eigenanteil und den Nachbarn.
  unasked?: (u: SnapshotUnit, tenancyIds: ReadonlySet<string>) => readonly Span[]
  // Misst ein Hauptzähler das Ganze? Dann ist sein Rest der Verbrauch der Wohnungen ohne Messwert.
  hasMain: boolean
}

type IdleReason = 'noDevices' | 'vacancy' | 'outsideUnit' | 'mainMeterRest' | 'selfUse'

export type OwnedShareInput = {
  item: SnapshotCostItem
  year: Span
  owned: Span
  units: readonly SnapshotUnit[]
  tenancies: readonly SnapshotTenancy[]
  usage: KeyUsage
  // Die Anteile laut Abrechnung in Cent: je Mietverhältnis und je Grund beim Vermieter.
  shares: ReadonlyMap<string, number>
  landlord: readonly LandlordPart[]
  // Überschneidungen sind aufgelöst (`withoutOverlaps`), die Beträge weichen von der Abrechnung ab.
  overlaps?: true
  // Mietverhältnisse, deren Anteil ganz oder zu diesem Teil beim Vermieter steht (Pauschale, nicht vereinbart, selbst erledigt), mit
  // dem Grund, unter dem die Abrechnung ihn führt. Ohne Angabe gelten die Mietverhältnisse ohne Anteil.
  carried?: ReadonlyMap<string, { reason: LandlordReason; part: number }>
  // Was die Einzelbeträge offen lassen, ist der CO₂-Anteil des Vermieters für die übrigen Wohnungen; der für die eigene steckt im Eigenbetrag.
  restOfOthers?: boolean
  // Die Mietverhältnisse, deren Kosten die Steuer wegen verbilligter Miete kürzt. Nur bei ihnen ersetzt die Fläche eine fehlende Personenzahl (#1617):
  // Bei einem gewöhnlich vermieteten Nachbarn senkte sie die Kürzung.
  reduced?: ReadonlySet<string>
}

// Ein Einzelbetrag gilt für alle Tage seines Mietverhältnisses, auch für die außerhalb und danach: Er steht so in der Rechnung, und die Abrechnung
// bucht ihn ganz, obwohl ihre Kostentage mit dem ersten vermieteten Abschnitt enden. Zählten nur die vermieteten, fiele der Betrag eines Mieters
// weg, der in der Besitzzeit außerhalb weiter dort wohnt (#1501). Nur Tage Ihrer Eigennutzung zählen nicht.
function amountFactor(t: SnapshotTenancy, u: SnapshotUnit | undefined, days: Span, item: SnapshotCostItem, year: Span, owned: Span): number {
  const rented = u === undefined ? rentedRanges(t, u, year) : (['vermietet', 'ausgenommen'] as const).flatMap((x) => usageRanges(u, x, year)).flatMap((r) => clipped(t, r) ?? [])
  const service = coveredRange(item, year, owned)
  const within = rented.flatMap((r) => cut(r, service) ?? [])
  const spans = within.length > 0 ? within : rented
  const all = spans.reduce((a, r) => a + daysWithin(r, r), 0)
  return all === 0 ? tenancyFactor({ start: days.from, end: days.to }, item, year, owned) : spans.reduce((a, r) => a + daysWithin(r, owned), 0) / all
}

// Der Teil der Menge eines Mietverhältnisses, der in die Besitzzeit fällt (0 bis 1), nur für den Anteil an der Position.
function usageFactor(t: SnapshotTenancy, item: SnapshotCostItem, input: Pick<OwnedShareInput, 'year' | 'owned' | 'units' | 'usage'> & { ownedUsage: KeyUsage }): number {
  const { year, owned, usage, ownedUsage } = input
  const u = input.units.find((x) => x.id === t.unitId)
  const days = costDays(t, u, year)
  // Kein Tag im Jahr: nichts in der Besitzzeit
  if (days === null) return 0
  // Ein Einzelbetrag misst keine Menge. Er gilt für die Kostentage seines Mietverhältnisses, wie jeder andere Schlüssel (#1413),
  // im Leistungszeitraum der Position, wenn einer eingetragen ist.
  if (item.key === 'amounts') return amountFactor(t, u, days, item, year, owned)
  const range = cut(coveredRange(item, year, owned), days) ?? days
  const all = usage.byDays || !u ? 0 : usage.amount(u, [range], t)
  if (!u || !(all > 0)) return tenancyFactor({ start: days.from, end: days.to }, item, year, owned)
  const inside = cut(range, owned)
  return inside === null ? 0 : Math.min(usage.beyond ? Infinity : 1, Math.max(0, ownedUsage.amount(u, [inside], t) / all))
}

// **Ein Stück einer Position:** was die Abrechnung in einer Zeit unter einem Grund beim Vermieter führt, mit der Wohnung und dem
// Mietverhältnis, zu dem es gehört (`null`: zu keinem, etwa der Rest des Hauptzählers oder echter Leerstand). Jeder Betrag beim
// Vermieter zerfällt genau in seine Stücke; wer den Teil einer Wohnung braucht, summiert sie und rechnet ihn nicht ein zweites Mal aus.
// `aloof`: „außerhalb“, weil ein Zimmer an der Position nicht teilnimmt, nicht weil es außerhalb der Abrechnungseinheit ist.
// `unshared`, `idle`: siehe `KeyUsage`. `common`: ein Zwischenzähler beim Vermieter (`landlordMore`). `mainRest`: der Rest des Hauptzählers, den die
// Abrechnung unter dem Eigenanteil führt; die Anlage V verteilt ihn selbst (`distribute`). `real`: Mit seinen wirklichen Bewohnern wöge das Stück so vielmal so viel (`asHeld`).
type Mark = 'aloof' | 'unshared' | 'mainRest' | 'idle' | 'common'
export type Piece = { reason: LandlordReason; unitId: string | null; tenancyId: string | null; owned: number; mark?: Mark; own?: true; real?: number }
// `total` ist die ganze Position, `owned` je Mietverhältnis und je Stück der Teil dieser Zeit.
type WindowParts = { parts: { id: string; cents: number; owned: number }[]; landlord: Piece[]; total: number; known: boolean }
type Share = { unitId: string | null; tenancyId: string | null; amount: number; mark?: Mark; own?: true }

// `null`: In der Besitzzeit hat kein Empfänger etwas von der Menge, etwa kein Verbrauch an irgendeinem Zähler. Dann sagt der Schlüssel
// nichts über sie, und es gilt die Fläche (#1441). Ein Einzelbetrag nennt seinen Mieter dagegen immer selbst.
export function ownedShares(input: OwnedShareInput): Map<string, number> | null {
  const { parts, landlord, total, known } = partsWithin(input)
  const settled = sumOwned(parts)
  const all = settled + sumOwned(landlord)
  // Zusammen nie mehr als die Position, auch wenn sich Mietverhältnisse überschneiden (dann ist der Leerstand negativ).
  const basis = Math.abs(all) > Math.abs(settled) ? all : settled
  if (basis === 0 && known && total !== 0 && input.item.key !== 'amounts') return null
  return new Map(parts.map((p) => [p.id, basis === 0 ? 0 : (p.owned * total) / basis]))
}

// **Der Vergleichswert beim Vorwegabzug für Gewerbe.** Jede Seite behält in der Besitzzeit ihren Betrag (`perDay` in `distribute`, #1528). `ownedShares`
// legt dagegen beide zusammen auf die Tage, und die Anlage V nennte einen Unterschied, den es nicht gibt (#1601). `null` ohne Vorwegabzug.
export function sidedShares(input: OwnedShareInput): Map<string, number> | null {
  if (!input.usage.sides) return null
  const total = sumOf([...input.shares.values()], (x) => x) + sumOf(input.landlord, (x) => x.cents)
  return new Map([...distribute(input, false, true).held].map(([id, x]) => [id, x.settled * total]))
}

// `building`: für die Vergabe in der Anlage V (`distribute`), sonst nach der Abrechnung
function partsWithin(input: OwnedShareInput, building = false): WindowParts {
  const { item, year, owned, units, tenancies, usage, shares, landlord } = input
  // Nur Einzelbeträge folgen dem Leistungszeitraum. Alle übrigen Schlüssel verteilt die Abrechnung über das ganze Jahr, auch wenn
  // die Rechnung erst nach dem Kauf beginnt; am Leistungszeitraum gemessen, zählte der Leerstand davor sonst mit (Durchsicht).
  const timed: SnapshotCostItem = item.key === 'amounts' ? item : { ...item, serviceFrom: undefined, serviceTo: undefined }
  const range = coveredRange(timed, year, owned)
  const inside = cut(range, owned)
  // Ein verteilter Rest wird für die Besitzzeit eigens gebildet (`KeyUsage.within`).
  const ownedUsage = (inside === null ? undefined : usage.within?.(inside, building)) ?? usage
  const whole = inside === null ? 0 : usage.measure(inside) / Math.max(1, usage.measure(range))
  const parts = tenancies.flatMap((t) => { const cents = shares.get(t.id); return cents === undefined ? [] : [{ id: t.id, cents, owned: cents * usageFactor(t, timed, { ...input, ownedUsage }) }] })
  const sum = parts.reduce((a, p) => a + p.cents, 0)
  // Reste, die keine eigene Zeit haben (Einzelbeträge, CO₂-Anteil), folgen den Mietern derselben Position.
  const average = sum === 0 ? whole : sumOwned(parts) / sum

  const participants = participantsOf(item)
  const affected = item.key === 'direct' ? units.filter((u) => u.id === item.directUnitId)
    : participants ? units.filter((u) => participants.includes(u.id)) : units
  const sumUnits = (of: (u: SnapshotUnit) => number): number => affected.reduce((a, u) => a + of(u), 0)
  const total = sum + landlord.reduce((a, p) => a + p.cents, 0)
  const carried = input.carried ?? new Map(tenancies.filter((t) => (shares.get(t.id) ?? 0) === 0).map((t) => [t.id, null]))
  // Die Tage der Mietverhältnisse einer Wohnung in `spans`, jeder Tag bei höchstens einem.
  const heldIn = (u: SnapshotUnit, spans: readonly Span[]): { t: SnapshotTenancy; days: readonly Span[] }[] => {
    let taken: readonly Span[] = []
    return tenancies.filter((t) => t.unitId === u.id).flatMap((t) => {
      const days = spans.flatMap((s) => { const own = clipped(t, s); return own === null ? [] : minus(own, union([...taken])) })
      taken = [...taken, ...days]
      return days.length > 0 ? [{ t, days }] : []
    })
  }
  // Ein Betrag je Wohnung, aufgeteilt auf ihre Mietverhältnisse und den Rest
  const byHolder = (u: SnapshotUnit, spans: readonly Span[], amountOf: (spans: readonly Span[]) => number): Share[] => {
    const all = amountOf(spans)
    if (all === 0) return []
    const held = heldIn(u, spans).map(({ t, days }) => ({ unitId: u.id, tenancyId: t.id, amount: amountOf(days) }))
    return [...held, { unitId: u.id, tenancyId: null, amount: all - held.reduce((a, x) => a + x.amount, 0) }]
  }
  const none = (amount: number): Share => ({ unitId: null, tenancyId: null, amount })
  const flat = (of: (u: SnapshotUnit) => Share[], among: readonly SnapshotUnit[] = affected): Share[] => among.flatMap(of)
  // Der Teil einer Seite, auf der niemand eine Menge hat, bei ihren Wohnungen: selbst genutzt privat, vermietet beim Mietverhältnis, sonst leer
  const idleShares = (r: Span, usage: KeyUsage, reason: IdleReason): Share[] => { const { idle } = usage; return idle === undefined ? [] : units.flatMap((u) => {
    const of = (spans: readonly Span[]): number => spans.reduce((a, d) => a + idle(d, u, reason), 0)
    const own = of(usageRanges(u, 'eigen', r))
    // Am Zähler einer Wohnung (`outsideUnit`) auch ein Mietverhältnis in einem Zimmer, das nicht beteiligt ist, wie beim gemessenen Teil unten (#1615)
    const spans = [...usageRanges(u, 'vermietet', r), ...(reason === 'outsideUnit' ? usageRanges(u, 'ausgenommen', r) : [])]
    const held = heldIn(u, spans).map(({ t, days }) => ({ unitId: u.id, tenancyId: t.id, amount: of(days), mark: 'idle' as const }))
    return [...held, { unitId: u.id, tenancyId: null, amount: own, own: true as const, mark: 'idle' as const },
      { unitId: u.id, tenancyId: null, amount: of([r]) - own - held.reduce((a, x) => a + x.amount, 0), mark: 'idle' as const }]
  }) }
  const common = (usage: KeyUsage): Share => ({ ...none(usage.landlordMore ?? 0), mark: 'common' })
  const amountOf = (list: readonly Share[]): number => list.reduce((a, x) => a + x.amount, 0)
  const restInSelf = usage.ownRest(year) > 0 && !landlord.some((p) => p.reason === 'mainMeterRest' && p.cents !== 0)
  // Die Stücke eines Grundes in `r`; `null`: Der Grund misst nichts Eigenes und folgt den Mietern derselben Position.
  const sharesOf = (reason: LandlordReason): { of: (r: Span, usage: KeyUsage, all: boolean) => Share[]; beyond?: boolean } | null => {
    switch (reason) {
      case 'selfUse': return {
        of: (r, usage) => [...flat((u) => [{ unitId: u.id, tenancyId: null, amount: usage.amount(u, usageRanges(u, 'eigen', r), 'self') - (usage.empty?.(r, u) ?? 0) }]), ...((usage.empty?.(r) ?? 0) > 0 ? idleShares(r, usage, 'selfUse') : []), none(usage.selfMore ?? 0),
          // Fehlt im Jahr nur der eigenen Wohnung ein Messwert, führt die Abrechnung den ganzen Rest als Eigenanteil, auch für einen Abschnitt, in dem
          // keiner fehlt.
          { ...none((restInSelf ? 1 : usage.ownRest(r)) * usage.mainRest([r])), mark: 'mainRest' as const }],
        beyond: usage.ownRest(year) > 0 || (usage.beyond ?? false),
      }
      case 'outsideUnit': return {
        of: (r, usage) => [...idleShares(r, usage, 'outsideUnit'), ...flat((u) => {
          const all = usage.outside(r, u) - sumOf(units, (x) => (x.parentUnitId === u.id ? usage.idle?.(r, x, 'outsideUnit') ?? 0 : 0))
          if (all === 0) return []
          const of = (spans: readonly Span[]): number => spans.reduce((a, d) => a + usage.outside(d, u), 0)
          // Ein Zimmer, das an der Position nicht teilnimmt, folgt seiner Nutzung: selbst genutzt ist es privat, vermietet gehört es zu seinem
          // Mietverhältnis (#1488).
          const aloof = participants !== null && !participants.includes(u.id)
          const mark = aloof ? { mark: 'aloof' as const } : {}
          const own = aloof ? of(usageRanges(u, 'eigen', r)) : 0
          const held = heldIn(u, [...(aloof ? usageRanges(u, 'vermietet', r) : []), ...usageRanges(u, 'ausgenommen', r)]).map(({ t, days }) => ({ unitId: u.id, tenancyId: t.id, amount: of(days), ...mark }))
          return [...held, { unitId: u.id, tenancyId: null, amount: own, own: true as const, ...mark }, { unitId: u.id, tenancyId: null, amount: all - own - held.reduce((a, x) => a + x.amount, 0), ...mark }]
        }, units)],
      }
      // „Leerstand“ ist in der Abrechnung der Rest beim Vermieter: die leeren Tage, die Tage nach dem abgerechneten Abschnitt eines
      // Mietverhältnisses und die Zeit ganz ohne Basis.
      case 'vacancy': return { of: (r, usage) => {
        const idle = idleShares(r, usage, 'vacancy')
        return [...flat((u) => byHolder(u, vacantRanges(u, tenancies, year, r), (spans) => usage.amount(u, spans, 'vacant'))), ...idle,
          none(usage.unassigned(r) - (usage.unshared?.(r) ?? 0) - amountOf(idle)), { ...none(usage.unshared?.(r) ?? 0), mark: 'unshared' }]
      } }
      case 'flatRate': case 'inclusive': case 'notAgreed': return {
        of: (r, usage, all) => flat((u) => tenancies.filter((t) => t.unitId === u.id).flatMap((t) => {
          const by = carried.get(t.id)
          const own = by === undefined || (by !== null && by.reason !== reason) ? null : costDays(t, u, year)
          if (own === null) return []
          // Ein Einzelbetrag misst keine Menge; hier zählt er selbst, mit dem Teil seiner Tage. Wer keinen hat, trägt nichts.
          const days = cut(own, r)
          const amount = item.key === 'amounts' ? Math.max(0, item.tenancyAmounts?.[t.id] ?? 0) * (all ? 1 : amountFactor(t, u, own, timed, year, owned))
            : days === null ? 0 : usage.amount(u, [days], t)
          return [{ unitId: u.id, tenancyId: t.id, amount: amount * (by?.part ?? 1) }]
        })),
      }
      // „Ohne Geräte“: ein Abschnitt, in dem keine Einheit der Basis ein Gerät hat; er zählt mit seiner eigenen Zeit (#1406).
      case 'noDevices': return { of: (r, usage) => { const idle = idleShares(r, usage, 'noDevices'); return [...idle, { ...none(usage.noDevices(r) - amountOf(idle)), mark: 'unshared' }] } }
      case 'mainMeterRest': return { of: (r, usage) => {
        const idle = idleShares(r, usage, 'mainMeterRest')
        // Misst nur der Schlüssel eines Zwischenzählers niemanden, bleibt daneben der echte Rest der Verbrauch der Wohnungen ohne Messwert.
        return [...idle, none((1 - usage.ownRest(r)) * usage.mainRest([r])), { ...none((usage.restIdle ?? 0) - amountOf(idle)), mark: 'unshared' as const }, common(usage)]
      }, beyond: true }
      default: return null
    }
  }
  // Die Tage in `r`, an denen beim Schlüssel nach Personen wirklich niemand welche hat: weder die eigene Wohnung noch ein Mieter, auch nicht nach seinem
  // abgerechneten Abschnitt, und keine Wohnung ohne Mietverhältnis steht leer. Beim Vorwegabzug zählt nur die Wohnseite, und nur solange `of` auf ihr steht.
  const withoutPersons = (usage: KeyUsage, r: Span, of: SnapshotUnit): Span[] => {
    const isShop = (u: SnapshotUnit, s: Span): boolean => usage.sides?.(s).some((x) => x.shop && x.units.some((y) => y.id === u.id)) ?? false
    const stays = tenancies.flatMap((t) => { const [u, own] = [affected.find((x) => x.id === t.unitId), clipped(t, r)]; return u && own ? [{ t, u, own }] : [] })
    const changes = [...stays.flatMap(({ t, own }) => [own, ...(t.personHistory ?? []).map((h): Span => ({ from: h.from, to: r.to }))]), ...affected.flatMap((u) => (['eigen', 'vermietet'] as const).flatMap((x) => usageRanges(u, x, r))), ...(usage.sideCuts ?? []).map((d): Span => ({ from: d, to: r.to }))]
    return sectionsAt(r, changes).filter((s) => !isShop(of, s) && !affected.some((u) => {
      if (isShop(u, s)) return false
      const [rented, mine] = [usageRanges(u, 'vermietet', s), stays.filter((x) => x.u === u && cut(x.own, s) !== null)]
      return usage.amount(u, usageRanges(u, 'eigen', s), 'self') - (usage.empty?.(s, u) ?? 0) > 1e-9 || (mine.length === 0 ? usage.amount(u, rented, 'vacant') > 0 : mine.some((x) => usage.amount(u, rented, x.t) > 0))
    }))
  }
  // **Tage nach einer Zeit außerhalb** führt die Abrechnung unter „Leerstand“, denn sie bucht nur den ersten vermieteten Abschnitt; bewohnt
  // hat sie der Mieter. Nach Personen zählt Leerstand als eine Person, für die Steuer zählen seine: Sonst änderte ein einziger Tag
  // außerhalb den Anteil für den ganzen Rest des Jahres. Beim Vorwegabzug teilt dann jede Seite ihren eigenen Betrag (`inSides`), dem Gewerbe
  // nehmen sie nichts weg. Beim Rest des Hauptzählers nach Personen bleibt es bei der einen Person: Er ist nur ein Teil des Betrags.
  const asHeld = (reason: LandlordReason, x: Share): number => {
    const [u, t] = [units.find((y) => y.id === x.unitId), tenancies.find((y) => y.id === x.tenancyId)]
    if (item.key !== 'persons' || reason !== 'vacancy' || x.mark === 'idle' || inside === null || !u || !t) return 1
    const days = vacantRanges(u, tenancies, year, inside).flatMap((r) => clipped(t, r) ?? [])
    // An Tagen, an denen auch sonst niemand Personen hat, bleibt es bei der einen Person: Sonst gehörten sie niemandem, und die übrige Zeit trüge sie mit (#1588).
    const nobody = x.amount === 0 ? [] : withoutPersons(ownedUsage, inside, u)
    return x.amount === 0 ? 1 : (ownedUsage.amount(u, days, t) + ownedUsage.amount(u, days.flatMap((r) => nobody.flatMap((s) => cut(r, s) ?? [])), 'vacant')) / x.amount
  }
  // Einzelbeträge, die die Abrechnung nicht bucht, weil ihr Mietverhältnis in ihr keinen Tag hat: Sie stehen dort im offenen Rest. In der Besitzzeit
  // zählen sie wie ein gebuchter nur mit dem Teil ihrer Tage, der in ihr liegt, ganz außerhalb also nicht (#1501).
  const unbooked = item.key !== 'amounts' ? [] : tenancies.flatMap((t) => {
    const [u, cents] = [affected.find((x) => x.id === t.unitId), Math.max(0, item.tenancyAmounts?.[t.id] ?? 0)]
    if (u === undefined || cents === 0 || costDays(t, u, year) !== null) return []
    // Fallen alle seine Tage in Ihre Eigennutzung, zählen diese.
    const [away = []] = (['ausgenommen', 'eigen'] as const).map((x) => usageRanges(u, x, year).flatMap((r) => clipped(t, r) ?? [])).filter((x) => x.length > 0)
    const served = away.flatMap((r) => cut(r, range) ?? [])
    const days = served.length > 0 ? served : away
    return days.length === 0 ? [] : [{ cents, owned: (cents * sumOf(days, (r) => daysWithin(r, owned))) / sumOf(days, (r) => daysWithin(r, r)) }]
  })
  const pieces = landlord.flatMap((p): Piece[] => {
    if (p.reason === 'amountsRest' && unbooked.length > 0) {
      return [{ reason: p.reason, unitId: null, tenancyId: null, owned: Math.max(0, p.cents - sumOf(unbooked, (x) => x.cents)) * average + sumOwned(unbooked) }]
    }
    const measured = p.cents === 0 ? null : sharesOf(p.reason)
    const sum = (list: readonly Share[]): number => list.reduce((a, x) => a + x.amount, 0)
    const all = measured === null ? 0 : sum(measured.of(range, usage, true))
    if (measured === null || !(all > 0)) return [{ reason: p.reason, unitId: null, tenancyId: null, owned: p.cents * (p.reason === 'customRest' ? whole : average) }]
    const list = inside === null ? [] : measured.of(inside, ownedUsage, false)
    const part = sum(list)
    // `beyond`: Der Teil in der Besitzzeit darf größer sein als das Ganze. Das gilt nur für den Rest des Hauptzählers (#1380): Er ist
    // eine Differenz, und liegt der Verbrauch der Wohnungen vor allem außerhalb der Besitzzeit, misst der Hauptzähler in ihr mehr Rest
    // als im ganzen Jahr, wo ein Teil davon gegen die Wohnungszähler aufgeht. Ein negativer Rest zählt als 0 (`mainRest`). Jede andere
    // Menge wächst mit der Zeit, ihr Teil ist nie mehr als das Ganze.
    const owned = part > 0 ? p.cents * (measured.beyond ?? usage.beyond ?? false ? part / all : Math.min(1, part / all)) : 0
    return owned === 0 ? [{ reason: p.reason, unitId: null, tenancyId: null, owned: 0 }]
      : list.flatMap((x) => {
        if (x.amount === 0) return []
        const real = asHeld(p.reason, x)
        return [{ reason: x.mark === 'mainRest' ? 'mainMeterRest' : p.reason, unitId: x.unitId, tenancyId: x.tenancyId, owned: (owned * x.amount) / part, ...(real === 1 ? {} : { real }), ...(x.mark ? { mark: x.mark } : {}), ...(x.own ? { own: x.own } : {}) }]
      })
  })
  if (item.key === 'amounts' && inside !== null) return { ...besideOwnAmount(parts, pieces, landlord, total), total, known: true }
  return { parts, landlord: pieces, total, known: inside !== null }
}

// **Der Eigenbetrag bleibt auch im Kauf- oder Verkaufsjahr, wie er eingetragen ist** (#1434). Was er übrig lässt, teilen die übrigen im Verhältnis ihrer
// Beträge in der Besitzzeit (#1507): Zählte er im Vergleich mit ihnen nur mit seinen Tagen, ergäben beide Teile nicht die Position. Hat in der
// Besitzzeit keiner einen Betrag, ist alles übrige offen.
function besideOwnAmount<T extends { owned: number }>(parts: readonly T[], pieces: readonly Piece[], landlord: readonly LandlordPart[], total: number): { parts: T[]; landlord: Piece[] } {
  const own = sumOf(landlord, (p) => (p.reason === 'selfUse' ? p.cents : 0))
  if (own === 0) return { parts: [...parts], landlord: [...pieces] }
  const others = pieces.filter((x) => x.reason !== 'selfUse')
  const [left, sum] = [total - own, sumOwned(parts) + sumOwned(others)]
  const scaled = <X extends { owned: number }>(x: X): X => ({ ...x, owned: sum === 0 ? 0 : (x.owned * left) / sum })
  return { parts: parts.map(scaled), landlord: [{ reason: 'selfUse', unitId: null, tenancyId: null, owned: own }, ...others.map(scaled),
    ...(sum === 0 && left !== 0 ? [{ reason: 'amountsRest' as const, unitId: null, tenancyId: null, owned: left }] : [])] }
}

// Der vereinbarte Anteil einer Wohnung. Er gilt absolut, die Abrechnung legt ihn also auch für eine Wohnung außerhalb nicht auf die übrigen um.
// Ein leeres Feld zählt hier als 0; ob die Anteile gelten, sagt `sharesAgreed`.
export const agreedPortion = (item: AgreedItem, unitId: string): number => agreedPercent(item, unitId) / Math.max(100, sumOf(Object.keys(item.customShares ?? {}), (id) => agreedPercent(item, id)))
type AgreedItem = { key: string; customShares?: Record<string, number> | null }
const agreedPercent = (item: AgreedItem, unitId: string): number => (item.key === 'custom' ? Math.max(0, Number(item.customShares?.[unitId]) || 0) : 0)
// Gelten die vereinbarten Anteile für alle diese Einheiten (#1497)? Ja, wenn jede einen hat, auch 0 %, oder die eingetragenen schon 100 %
// ergeben: Für ein leeres Feld bleibt dann nichts. Sonst fehlt einer. Ist gar nichts vereinbart, zählen auch die Nullen nicht.
export function sharesAgreed(item: AgreedItem, unitIds: readonly string[]): boolean {
  const all = sumOf(unitIds, (id) => agreedPercent(item, id))
  return all > 0 && (all > 99.9999 || unitIds.every((id) => Object.hasOwn(item.customShares ?? {}, id)))
}
// **Vorwegabzug für Gewerbe, und die Abrechnung verteilt nichts, weil auf einer Seite das ganze Jahr niemand eine Menge hat (#1494):** Der
// Vorwegabzug sagt trotzdem, was jeder Seite gehört. Hier die Zeilen, die eine Abrechnung mit diesen Mengen hätte; `distribute` vergibt sie wie bei
// einem Umbau im Jahr, damit ein Tag Umbau nur seinen Teil ändert. `null` in jeder anderen Lage: Dann gilt die Fläche.
export function sidesOf(input: OwnedShareInput): OwnedShareInput | null {
  const { item, usage, units, year } = input
  const { idle } = usage
  if (!item.commercialShare || idle === undefined || !units.some((u) => idle(year, u, 'noDevices') + idle(year, u, 'vacancy') > 0)) return null
  return rowsOf(input)
}
// Welche Seiten des Vorwegabzugs es in dieser Zeit gibt
export const sidesWithin = (usage: KeyUsage, window: Span): { shop: boolean; rest: boolean } => {
  const found = usage.sides ? sectionsAt(window, (usage.sideCuts ?? []).map((d): Span => ({ from: d, to: window.to }))).flatMap(usage.sides) : []
  return { shop: found.some((x) => x.shop), rest: found.some((x) => !x.shop) }
}
// Misst der Schlüssel nach Personen nur deshalb niemanden, weil die Personenzahl der eigenen Wohnung fehlt (#1424)? Eine eingetragene 0 ist eine Angabe.
export const missesOwnPersons = (usage: KeyUsage, units: readonly SnapshotUnit[], year: Span): boolean =>
  units.some((u) => usage.amount(u, usageRanges(u, 'eigen', year), 'self') - (usage.empty?.(year, u) ?? 0) > 1e-9)
// **Dann verteilt die Abrechnung nichts, und ihre Zeit ist ganz privat, auch neben einer Einheit außerhalb (#1585):** Deren Teil geht zuerst nach Fläche ab.
// `null` in jeder anderen Lage. Nur für eine Position mit `selfWithoutBasisCents`: Ohne Verteilung kann auch
// der Vorwegabzug ohne Gewerbeeinheit sein, und dann haben die Bewohner Personen. `nobody`: die Mengen, wenn auch Leerstand keine Person zählt.
export function ownPersonsOf(input: OwnedShareInput, nobody: () => KeyUsage): OwnedShareInput | null {
  const { item, units, year } = input
  const participants = participantsOf(item)
  if (item.key !== 'persons') return null
  // Beim Vorwegabzug zählen die Tage der eigenen Wohnung erst in den Mengen ohne Personen (`commercialUsage`).
  const usage = input.usage.sides ? nobody() : input.usage
  return missesOwnPersons(usage, units.filter((u) => participants === null || participants.includes(u.id)), year) ? rowsOf({ ...input, usage: input.usage.sides ? usage : nobody() }) : null
}
// Die Zeilen, die eine Abrechnung mit den Mengen von `input.usage` hätte
function rowsOf(input: OwnedShareInput): OwnedShareInput {
  const { item, usage, units, tenancies, year } = input
  const participants = participantsOf(item)
  const among = units.filter((u) => (item.key === 'direct' ? u.id === item.directUnitId : participants === null || participants.includes(u.id)))
  const cents = (amount: number): number => amount * item.amountCents
  const shares = new Map(tenancies.map((t): [string, number] => {
    const u = among.find((x) => x.id === t.unitId)
    const days = costDays(t, u, year)
    return [t.id, u === undefined || days === null ? 0 : cents(usage.amount(u, [days], t))]
  }))
  const landlord: LandlordPart[] = [
    { reason: 'selfUse', cents: cents(sumOf(among, (u) => usage.amount(u, usageRanges(u, 'eigen', year), 'self'))) },
    { reason: 'outsideUnit', cents: cents(usage.outside(year)) },
    { reason: 'vacancy', cents: cents(sumOf(among, (u) => usage.amount(u, vacantRanges(u, tenancies, year, year), 'vacant')) + usage.unassigned(year)) },
    { reason: 'noDevices', cents: cents(usage.noDevices(year)) },
  ]
  return { ...input, shares, landlord, carried: new Map() }
}
// **Eine Wohnung zählt an jedem Tag einmal, auch wenn sich zwei Mietverhältnisse überschneiden (#1514).** Die Abrechnung bucht diese Tage bei beiden, zu
// Lasten der übrigen; hier gehören sie dem, das früher begann. `null`: Es gibt keine Überschneidung, oder sie zählt wirklich doppelt: Nach Personen wohnen
// beide dort, und ein Einzelbetrag steht für sich.
export function withoutOverlaps(item: SnapshotCostItem, tenancies: readonly SnapshotTenancy[], year: Span): SnapshotTenancy[] | null {
  if (item.key === 'persons' || item.key === 'amounts' || (item.key === 'meter' && (item.meterRest?.key === 'persons' || item.roomSplit === 'persons'))) return null
  const until = new Map<string, string>()
  const kept = new Map<string, SnapshotTenancy | null>()
  for (const t of tenancies.toSorted((a, b) => compareText(a.start, b.start))) {
    if (clipped(t, year) === null) continue
    const [end, last] = [until.get(t.unitId), t.end || year.to]
    if (end !== undefined && t.start <= end) kept.set(t.id, last <= end ? null : { ...t, start: dayAfter(end) })
    if (end === undefined || last > end) until.set(t.unitId, last)
  }
  return kept.size === 0 ? null : tenancies.flatMap((t) => { const x = kept.get(t.id); return x === null ? [] : [x ?? t] })
}
const REST_REASONS: readonly LandlordReason[] = ['mainMeterRest', 'amountsRest', 'customRest']
// Die Abschnitte von `window` zwischen den Grenzen dieser Spannen
function sectionsAt(window: Span, spans: readonly Span[]): Span[] {
  const starts = spans.flatMap((r) => [r.from, dayAfter(r.to)]).filter((d) => d > window.from && d <= window.to)
  const from = [window.from, ...[...new Set(starts)].sort(compareText)]
  return from.map((d, i): Span => { const next = from[i + 1]; return { from: d, to: next === undefined ? window.to : dayBefore(next) } })
}
const sumOwned = (list: readonly { owned: number }[]): number => list.reduce((a, x) => a + x.owned, 0)
const sumOf = <T>(list: readonly T[], of: (x: T) => number): number => list.reduce((a, x) => a + of(x), 0)

// Der Teil eines Mietverhältnisses, jeder als Bruchteil der Position: `settled` trägt es laut Abrechnung, `aside` führt die Abrechnung für seine
// Wohnung beim Vermieter, `area` geht nach Fläche. `nominal`: der Teil nach Fläche und Tagen allein; `area` weicht davon ab, wo eine Angabe
// fehlt und der Rest der Abrechnung mitzählt.
// `rest`: sein Teil an dem, was weder ein Anteil noch ein Betrag oder Zähler jemandem zuordnet (#1509).
// `idle`: was davon in `aside` auf eine Zeit entfällt, in der der Schlüssel niemanden misst (#1589).
export type HeldShare = { settled: number; aside: number; area: number; nominal: number; rest: number; missing: boolean; aloof: boolean; idle: number }
export type Distribution = {
  held: Map<string, HeldShare>
  // Der Eigenanteil: laut Abrechnung und nach Fläche an den Tagen mit einer Einheit außerhalb oder ohne Einzelbetrag. `idle`: der Teil von
  // `settled`, den die Abrechnung nicht als Eigenanteil führt, weil auf der Seite der Wohnung niemand eine Menge hat
  self: { settled: number; area: number; idle: number; rest: number }
  // Eigene Wohnungen ohne Einzelbetrag, die vom offenen Rest nichts bekommen, weil für sie keine Fläche eingetragen ist, für eine andere aber doch
  unsized: SnapshotUnit[]
  // Einheiten ohne Messwert und ohne Fläche, die am Rest des Hauptzählers mit der durchschnittlichen Fläche der übrigen zählen (#1605, #1613)
  estimated: SnapshotUnit[]
  // Dasselbe, wo alles oder ein Teil ohne Wohnung nach Fläche geht (`estimatedAreas`, #1609): die ergänzten Flächen, wenn sie etwas teilen
  sizes: ReadonlyMap<string, number>
  // Einheiten ohne Messwert, die den Rest des Hauptzählers zu gleichen Teilen tragen, weil für keine eine Fläche eingetragen ist (#1609)
  evened: SnapshotUnit[]
  // Einheiten außerhalb ohne Zähler, die am Rest eines gewählten Bezugszählers keinen Teil haben (`KeyUsage.apart`)
  unplaced: readonly SnapshotUnit[]
  // Selbst genutzte Einheiten, die nicht teilnehmen und deren Teil trotzdem privat zählt (`aloof`): Der Rechenweg nennt nur sie (#1600)
  beside: ReadonlySet<string>
  // Der Teil der Zeit, in dem eine Einheit der Position außerhalb ist
  outside: number
  // Die Abrechnung sagt für diese Zeit nichts, etwa ohne Verbrauch; alles geht nach Fläche (#1441).
  empty: boolean
  // Der private Teil weicht von der Abrechnung ab, weil Tage ohne Personen allen gehören (#1508)
  shared: boolean
  // Der private Teil weicht von der Abrechnung ab, weil sie einen Teil des Rests am Hauptzähler als Eigenanteil führt und hier Fläche und Tage gelten
  restMoved: boolean
  // Ebenso, weil eine Einheit außerhalb am Rest oder an einem Zwischenzähler einen Teil hat
  joined: boolean
  // Vorwegabzug mit einer Einheit außerhalb: nach Fläche je Seite
  sided: boolean
  // Kein Anteil weicht von der Abrechnung ab: Es gelten ihre Cent.
  plain: boolean
  // Es gibt einen Grund, aus dem ein Anteil von der Abrechnung abweicht. Ohne ihn ist ein Unterschied von einem Cent nur das Runden, etwa im Jahr
  // eines Kaufs, und kein Hinweis (#1601).
  moved: boolean
  // Vereinbarte Anteile statt der Fläche
  agreed: boolean
  // Warum ein Anteil abweicht, ohne dass etwas nach Fläche geht
  reason?: 'residents' | 'unshared' | 'overlap'
}

// **Nach Verbrauch, und der Schlüssel hilft nicht weiter:** Die Abrechnung verteilt nichts, oder ein Teil gehört zu keiner Wohnung. Dann gilt die Fläche, und
// eine bewohnte Einheit ohne eingetragene Fläche zählt mit der durchschnittlichen der übrigen (#1609), wie beim Rest des Hauptzählers (#1605). Sonst trügen
// die anderen ihren Verbrauch mit. Hier die ergänzten Flächen; leer, wenn keine fehlt oder keine eingetragen ist. Zeitweise als „Wohnung“ geführt zählt sie immer,
// auch leer: Die Art ist nie voreingestellt. Ohne Anschluss, die ganze Zeit als Stellplatz oder Lager, ohne Personen im Mietverhältnis und als eigene Einheit neben einer eigenen Wohnung mit Fläche (#1556) ist sie vermutlich eine Garage und bleibt bei 0 m².
// Zimmer ergänzt `withRoomEstimates`.
export function estimatedAreas(item: SnapshotCostItem, units: readonly SnapshotUnit[], tenancies: readonly SnapshotTenancy[], window: Span): ReadonlyMap<string, number> {
  const participants = participantsOf(item)
  const type = item.meterType
  if (item.key !== 'meter' || !type) return new Map()
  const takes = (u: SnapshotUnit): boolean => participants === null || participants.includes(u.id)
  const roomsOf = (u: SnapshotUnit): SnapshotUnit[] => units.filter((x) => x.parentUnitId === u.id)
  const flats = units.filter((u) => !u.parentUnitId)
  const areas = flats.map((u) => { const rooms = roomsOf(u); return rooms.length > 0 ? sumOf(rooms.filter(takes), (x) => x.areaM2 || 0) : takes(u) ? u.areaM2 || 0 : 0 }).filter((x) => x > 0)
  if (areas.length === 0) return new Map()
  const own = (u: SnapshotUnit): boolean => usageRanges(u, 'eigen', window).length > 0
  const peopled = (t: SnapshotTenancy): boolean => clipped(t, window) !== null && ((t.personHistory ?? []).length > 0 ? t.personHistory.some((h) => h.persons > 0) : (t.persons ?? 1) > 0)
  const average = sumOf(areas, (x) => x) / areas.length
  return new Map(flats.filter((u) => {
    const kinds = [window.from, ...(u.kindChanges ?? []).map((c) => c.from).filter((d) => d > window.from && d <= window.to)].map((d) => kindAt(u, d))
    if (!takes(u) || u.areaM2 > 0 || roomsOf(u).length > 0 || (u.noConnection ?? []).includes(type) || kinds.every((x) => x === 'stellplatz' || x === 'lager')) return false
    return kinds.includes('wohnung') || tenancies.some((t) => t.unitId === u.id && peopled(t)) || (own(u) && ((u.selfPersons ?? 0) > 0 || !units.some((x) => takes(x) && x.areaM2 > 0 && own(x))))
  }).map((u) => [u.id, average]))
}

// **Wem eine Position in der Anlage V gehört.** Jeder Abschnitt der Zeit wiegt so viel wie seine Tage (bei „nur Heizung“ seine Gradtage),
// alle zusammen 1, und in jedem ergeben die Teile aller Einheiten von vornherein sein Gewicht. Nichts wird danach gekappt oder aufgefüllt.
//
// - **Ohne Einheit außerhalb** gilt das Verhältnis der Abrechnung, über alle diese Tage zusammen: Ein Tag außerhalb ändert so nur seinen Teil.
// - **Mit einer Einheit außerhalb** zählt das ganze Gebäude (#163): Ihr Teil geht nach Fläche (oder vereinbartem Anteil), den Rest teilen die
//   übrigen, auch der Eigenanteil, im Verhältnis der Abrechnung in diesem Abschnitt (#1442). Eine eigene Wohnung zählt so genau wie eine unentgeltlich vermietete. Beim Verbrauch und bei Einzelbeträgen steht der Teil
//   einer Wohnung außerhalb schon in der Abrechnung; dort gibt es diesen Fall nicht.
// - **Fehlt einer Wohnung die Menge** (#1451), bekommt sie, was die Abrechnung niemandem zuordnet: hinter einem Hauptzähler genau dessen Rest,
//   sonst mindestens ihren Teil nach Fläche und Tagen.
// - **Was Einzelbeträge offen lassen**, geht nach Fläche und Tagen an alle Zeiten ohne Betrag (`openAmounts`): Eigennutzung ist privat, Leerstand
//   bleibt abziehbar (#1493). Hat jede Zeit einen Betrag, bleibt der Rest beim Vermieter.
// - **Misst der Schlüssel in einem Abschnitt nichts**, geht er nach Fläche (#1441).
// `asBilled`: wie die Abrechnung, also ohne den Teil von Einheiten außerhalb und ohne Ersatz für fehlende Angaben; nur zum Vergleich (`sidedShares`).
export function distribute(input: OwnedShareInput, byAreaOnly = false, asBilled = false): Distribution {
  const { item, units, tenancies, owned: window } = input
  const usage: KeyUsage = asBilled ? { ...input.usage, missing: () => false, unasked: undefined } : input.usage
  const participants = participantsOf(item)
  const area = sumOf(units, (u) => (participants === null || participants.includes(u.id) ? u.areaM2 || 0 : 0))
  const areaPortion = (u: SnapshotUnit): number => (item.key === 'direct' ? (u.id === item.directUnitId ? 1 : 0)
    // Hat keine beteiligte Einheit eine Fläche, zu gleichen Teilen (#1502)
    : area === 0 ? (takesPart(u) ? 1 / units.filter(takesPart).length : 0)
    : area > 0 && (participants === null || participants.includes(u.id)) ? (u.areaM2 || 0) / area : 0)
  // Dasselbe mit den ergänzten Flächen: für alles, was nach Verbrauch zu keiner Wohnung gehört (#1609)
  const sizes = estimatedAreas(item, units, tenancies, window)
  const sizedArea = area + sumOf([...sizes.values()], (x) => x)
  const sizedPortion = (u: SnapshotUnit): number => (sizes.size === 0 ? areaPortion(u) : participants === null || participants.includes(u.id) ? (sizes.get(u.id) ?? (u.areaM2 || 0)) / sizedArea : 0)
  let sizesUsed = false
  const byBuilding = item.key !== 'meter' && item.key !== 'amounts'
  // Auch eine Einheit ohne eingetragene Fläche ist außerhalb (#163); eine Wohnung mit Zimmern ist keine, nur ihre Zimmer zählen (#1453).
  const takesPart = (u: SnapshotUnit): boolean => (item.key === 'direct' ? u.id === item.directUnitId : participants === null || participants.includes(u.id)) && !units.some((x) => x.parentUnitId === u.id)
  const awayUnits = units.filter((u) => !asBilled && byBuilding && takesPart(u) && usageRanges(u, 'ausgenommen', window).length > 0)
  // Ein Maßstab für alle Einheiten (#1497): die vereinbarten Anteile (`sharesAgreed`), sonst für alle die Fläche. Aus beiden gemischt ergäben sie nicht 1. Über 100 % verteilt die Abrechnung nichts, dann sagen die Anteile nichts.
  const over = byAreaOnly && Object.values(item.customShares ?? {}).reduce((a, x) => a + Math.max(0, Number(x) || 0), 0) > 100.0001
  const agreed = !over && sharesAgreed(item, units.filter(takesPart).map((u) => u.id))
  const portion = (u: SnapshotUnit): number => (agreed ? agreedPortion(item, u.id) : areaPortion(u))
  const length = usage.measure(window)
  const timeOf = (spans: readonly Span[]): number => (length === 0 ? 0 : sumOf(spans, (r) => usage.measure(r)) / length)
  const within = (spans: readonly Span[], s: readonly Span[]): Span[] => spans.flatMap((r) => s.flatMap((x) => cut(r, x) ?? []))

  const held = new Map<string, HeldShare>()
  const of = (id: string): HeldShare => { const x = held.get(id) ?? { settled: 0, aside: 0, area: 0, nominal: 0, rest: 0, missing: false, aloof: false, idle: 0 }; held.set(id, x); return x }
  const self = { settled: 0, area: 0, idle: 0, rest: 0 }
  const unsized = new Set<SnapshotUnit>()
  const estimated = new Set<SnapshotUnit>()
  const evened = new Set<SnapshotUnit>()
  const beside = new Set<string>()
  let [shifted, empty, lacking, spread, shared, sided, leftover]: [Distribution['reason'], boolean, boolean, boolean, boolean, boolean, boolean] = [input.overlaps ? 'overlap' : undefined, false, false, false, false, false, false]
  let [restMoved, joined, caused] = [false, false, false]

  // Der Teil einer Einheit nach Fläche, auf die Mietverhältnisse ihrer Tage gelegt; was keines hält, ist Leerstand und bleibt abziehbar.
  // `by`: der Teil einer Einheit an der Position, sonst `portion`
  type AreaShare = { u: SnapshotUnit; days: readonly Span[]; nominal: number; weight: number; own?: boolean }
  const areaShares = (spans: readonly Span[], test: (u: SnapshotUnit) => boolean, usages: readonly UnitUsage[], by = portion): AreaShare[] => sharesOf(units.filter((u) => by(u) > 0 && test(u)), spans, usages, by)
  const sharesOf = (list: readonly SnapshotUnit[], spans: readonly Span[], usages: readonly UnitUsage[], by = portion): AreaShare[] => list.flatMap((u) => {
    const days = within(usages.flatMap((x) => usageRanges(u, x, window)), spans)
    return days.length === 0 ? [] : [{ u, days, nominal: by(u) * timeOf(days), weight: by(u) }]
  })
  // Hat keine davon eine Fläche, zu gleichen Teilen (#1502)
  const evenly = <T extends AreaShare>(list: readonly T[]): T[] => { const some = list.filter((x) => x.weight > 0)
    return some.length > 0 ? some : list.map((x) => ({ ...x, weight: 1, nominal: timeOf(x.days) })) }
  // **Der Rest des Hauptzählers: Eine Einheit ohne Fläche zählt mit der durchschnittlichen der übrigen**, nach fehlenden Tagen gewichtet wie in der
  // Abrechnung (`ownRestShare`), eine fremde (#1605) wie die eigene (#1613). Sonst fiele ihr Verbrauch den anderen zu.
  const averaged = (list: readonly AreaShare[]): readonly AreaShare[] => {
    const known = list.filter((x) => x.weight > 0)
    const weight = known.length === 0 ? 0 : sumOf(known, (x) => x.nominal) / sumOf(known, (x) => timeOf(x.days))
    return weight === 0 ? list : list.map((x) => (x.weight > 0 ? x : { ...x, weight, nominal: weight * timeOf(x.days) }))
  }
  const heldShares = (list: readonly AreaShare[]): { t: SnapshotTenancy; days: Span[]; weight: number }[] => list.flatMap(({ u, days, weight }) => {
    let taken: Span[] = []
    return tenancies.flatMap((t) => {
      if (t.unitId !== u.id) return []
      const own = days.flatMap((d) => { const r = clipped(t, d); return r === null ? [] : minus(r, union(taken)) })
      taken = [...taken, ...own]
      return own.length === 0 ? [] : [{ t, days: own, weight }]
    })
  })
  const placeByArea = (list: readonly AreaShare[], factor: number, missing = false): void => {
    for (const { t, days, weight } of heldShares(list)) {
      const x = of(t.id)
      const nominal = weight * timeOf(days)
      x.nominal += nominal
      x.area += nominal * factor
      x.missing ||= missing
    }
  }
  // Dasselbe mit der Eigennutzung: Ihr Teil ist privat.
  const ownArea = (spans: readonly Span[], test: (u: SnapshotUnit) => boolean, by = portion): AreaShare[] => areaShares(spans, test, ['eigen'], by).map((x) => ({ ...x, own: true }))
  const placeAll = (list: readonly AreaShare[], factor: number, missing = false): void => {
    self.area += factor * sumOf(list, (x) => (x.own ? x.nominal : 0))
    placeByArea(list.filter((x) => !x.own), factor, missing)
  }
  // **Was niemandem zugeordnet ist, gehört nach Fläche und Tagen allen beteiligten Einheiten** (#1509), auch der eigenen und denen außerhalb. Dass es nicht
  // umgelegt wird, sagt nur etwas über die Abrechnung der Mieter. Der Teil leerer Tage bleibt abziehbar.
  const placeLeftover = (spans: readonly Span[], amount: number, test: (u: SnapshotUnit) => boolean = () => true): void => {
    const days = item.key === 'amounts' ? within(spans, [coveredRange(item, input.year, window)]) : spans
    const among = units.filter((u) => takesPart(u) && test(u))
    const others = sharesOf(among, days, ['vermietet', 'ausgenommen'], sizedPortion)
    const own = input.restOfOthers && others.length > 0 ? [] : sharesOf(among, days, ['eigen'], sizedPortion)
    const list = evenly([...own.map((x) => ({ ...x, own: true })), ...others.map((x) => ({ ...x, own: false }))])
    const nominal = sumOf(list, (x) => x.nominal)
    if (nominal === 0) return
    leftover = true
    sizesUsed ||= amount !== 0 && list.some((x) => sizes.has(x.u.id))
    self.rest += (amount * sumOf(list, (x) => (x.own ? x.nominal : 0))) / nominal
    for (const { t, days: own, weight } of heldShares(list.filter((x) => !x.own))) of(t.id).rest += (weight * timeOf(own) * amount) / nominal
  }
  // Beim Vorwegabzug der Teil einer Einheit nach Fläche an ihrer Seite, in einer Zeit ohne Umbau. `share`: was die Seite an einem Tag trägt, die ganze
  // Position auf alle Tage der Besitzzeit gelegt ist 1.
  type Side = { shop: boolean; share: number; kept: number; ids: ReadonlySet<string> | null; by: (u: SnapshotUnit) => number }
  const rebuilds = (usage.sideCuts ?? []).map((d): Span => ({ from: d, to: window.to }))
  // **Der Betrag einer Seite liegt wie in der Abrechnung gleichmäßig auf den Tagen des Jahres, an denen es sie gibt (#1528).** In der Besitzzeit zählen ihre
  // Tage darin, gemessen an höchstens so vielen, wie die Besitzzeit hat: Gibt es beide Seiten an jedem Tag der Besitzzeit, trägt jede genau ihren Betrag, und
  // mehr trägt eine nur, wenn die andere in der Besitzzeit Tage ohne sich hat. Zusammen ist es immer die ganze Position.
  const perDay = usage.sides === undefined ? null : ((sides: NonNullable<KeyUsage['sides']>) => {
    const daysWith = (spans: readonly Span[], shop: boolean): number => sumOf(spans.filter((s) => sides(s).some((x) => x.shop === shop)), usage.measure)
    const [owned, year] = [sectionsAt(window, rebuilds), sectionsAt(input.year, (usage.sideCuts ?? []).map((d): Span => ({ from: d, to: input.year.to })))]
    const list = [true, false].map((shop) => {
      const days = daysWith(owned, shop)
      const amount = sumOf(owned.flatMap(sides).filter((x) => x.shop === shop).slice(0, 1), (x) => x.share)
      return { shop, days, weight: days === 0 ? 0 : (amount * days) / Math.min(daysWith(year, shop), length) }
    }).filter((x) => x.days > 0)
    const sum = sumOf(list, (x) => x.weight)
    return new Map(list.map((x) => [x.shop, ((sum === 0 ? 1 / list.length : x.weight / sum) * length) / x.days]))
  })(usage.sides)
  const sidesIn = (s: Span): Side[] => usage.sides?.(s).map((x) => {
    const [ids, size, share] = [new Set(x.units.map((u) => u.id)), sumOf(x.units, (u) => u.areaM2 || 0), perDay?.get(x.shop) ?? 0]
    return { shop: x.shop, share, kept: x.kept, ids, by: (u) => (!ids.has(u.id) ? 0 : (share * (size > 0 ? u.areaM2 || 0 : 1)) / (size > 0 ? size : ids.size)) }
  }) ?? [{ shop: false, share: 1, kept: 0, ids: null, by: portion }]
  const all = (spans: readonly Span[]): void => {
    sizesUsed ||= sizes.size > 0
    for (const s of usage.sides ? spans.flatMap((x) => sectionsAt(x, rebuilds)) : spans) for (const { by: bySide, ids } of sidesIn(s)) {
      const by = sizes.size > 0 ? sizedPortion : bySide
      sided ||= ids !== null
      self.area += sumOf(areaShares([s], () => true, ['eigen'], by), (x) => x.nominal)
      placeByArea(areaShares([s], () => true, ['vermietet', 'ausgenommen'], by), 1)
    }
    const rest = timeOf(spans) * (1 - sumOf(units.filter(takesPart), portion))
    if (agreed && rest > 1e-9) placeLeftover(spans, rest)
  }

  // Die Stücke der Abrechnung in diesen Spannen. `owned` zählt mit den wirklichen Bewohnern, `said` ist der Betrag der Abrechnung. Was sie niemandem
  // zuteilt, weil alle Einheiten außerhalb sind oder keine ein Gerät hat (`unshared`), gehört zu den Wohnungen, die sonst etwas tragen.
  type Item = { unitId: string | null; tenancyId: string | null; owned: number; said: number; self: boolean; rest: boolean; part: boolean; aloof: boolean; idle: boolean; unshared: boolean; shared: boolean; mark?: Mark }
  const itemsIn = (spans: readonly Span[], whole: boolean): Item[] => spans.flatMap((s) => {
    const w = partsWithin({ ...input, owned: s }, true)
    return [
      ...w.parts.map((x): Item => ({ unitId: tenancies.find((t) => t.id === x.id)?.unitId ?? null, tenancyId: x.id, owned: x.owned, said: x.owned, self: false, rest: false, part: true, aloof: false, idle: false, unshared: false, shared: false })),
      // Im Abschnitt mit einer Einheit außerhalb steht ihr Teil nach Fläche fest.
      ...w.landlord.filter((x) => whole || x.mark === 'aloof' || x.reason !== 'outsideUnit')
        .map((x): Item => ({ unitId: x.unitId, tenancyId: x.tenancyId, owned: x.owned * (asBilled ? 1 : x.real ?? 1), said: x.owned, self: (x.reason === 'selfUse' && x.mark !== 'idle') || x.own === true, rest: REST_REASONS.includes(x.reason) && x.mark !== 'unshared' && x.mark !== 'common' && x.unitId === null && x.tenancyId === null, part: false, aloof: x.mark === 'aloof', idle: x.mark === 'idle', unshared: x.mark === 'unshared' && !asBilled, shared: x.reason === 'selfUse' && x.mark === 'idle', ...(x.mark ? { mark: x.mark } : {}) })),
    ].filter((x) => x.said !== 0)
  })
  // Fehlt der Einheit die Menge, und kennt die Abrechnung auch sonst keinen Teil von ihr?
  const lacks = (u: SnapshotUnit, items: readonly Item[]): boolean => (participants === null || participants.includes(u.id)) && usage.missing(u) && !items.some((x) => x.unitId === u.id && !x.self)
  // **Einzelbeträge: die Zeiten jeder Wohnung, für die keiner eingetragen ist**, im Leistungszeitraum (#1451, #1493). Ein Betrag deckt die Tage seines
  // Mietverhältnisses, auch die außerhalb; bucht ihn die Abrechnung nicht, weil es in ihr keinen Tag hat, deckt er nichts. Der Eigenbetrag deckt die Eigennutzung.
  // Haben offene Zeiten nur Wohnungen ohne eingetragene Fläche, zählen sie zu gleichen Teilen (#1502).
  const openAmounts = (spans: readonly Span[]): (AreaShare & { own: boolean })[] => evenly(openTimes(spans))
  const openTimes = (spans: readonly Span[]): (AreaShare & { own: boolean })[] => units.filter(takesPart).flatMap((u) => {
    const covered = tenancies.flatMap((t) => (t.unitId === u.id && Object.hasOwn(item.tenancyAmounts ?? {}, t.id) && costDays(t, u, input.year) !== null ? clipped(t, window) ?? [] : []))
    const service = within(spans, [coveredRange(item, input.year, window)])
    const used = (usages: readonly UnitUsage[]): Span[] => within(usages.flatMap((x) => usageRanges(u, x, window)), service)
    const open = used(['vermietet', 'ausgenommen']).flatMap((r) => minus(r, union(covered)))
    const own = Object.hasOwn(item.selfAmounts ?? {}, u.id) ? [] : used(['eigen'])
    return [{ u, days: open, own: false }, { u, days: own, own: true }].flatMap((x) => (x.days.length === 0 ? [] : [{ ...x, nominal: portion(u) * timeOf(x.days), weight: portion(u) }]))
  })

  // Die Tage ohne Personenzahl in diesen Spannen, nach Fläche (#1617)
  const unasked = (spans: readonly Span[], by: (u: SnapshotUnit) => number): AreaShare[] => {
    const [ask, ids] = [usage.unasked, input.reduced]
    return ask === undefined || ids === undefined ? [] : units.flatMap((u) => (by(u) > 0 ? sharesOf([u], within(spans, ask(u, ids)), ['vermietet'], by) : []))
  }
  // `weight` auf die Stücke, ohne das, was schon feststeht
  const settle = (spans: readonly Span[], items: readonly Item[], weight: number, whole: boolean, by = portion, nobody = unasked(spans, by)): void => {
    const own = sumOf(items, (x) => (x.self ? x.owned : 0))
    const others = items.filter((x) => !x.self && !x.unshared)
    const [parts, sum, spare] = [sumOf(others.filter((x) => x.part), (x) => x.owned), sumOf(others, (x) => x.owned), sumOf(items, (x) => (x.unshared ? x.said : 0))]
    // Nie mehr als die Position, auch wenn sich Mietverhältnisse überschneiden (dann ist der Leerstand negativ)
    const overlap = Math.abs(sum) < Math.abs(parts)
    const rest = overlap ? 0 : sumOf(others.filter((x) => x.rest), (x) => x.owned)
    const common = overlap ? 0 : sumOf(others.filter((x) => x.mark === 'common'), (x) => x.owned)
    restMoved ||= items.some((x) => x.mark === 'mainRest')
    const base = overlap ? parts : sum
    if (others.some((x) => x.owned !== x.said)) shifted ??= 'residents'
    shared ||= items.some((x) => x.shared)
    if (spare !== 0 && base !== 0 && item.key === 'meter') shifted ??= 'unshared'
    spread ||= spare !== 0
    caused ||= spare !== 0
    // Was außer dem Eigenanteil übrig bleibt. Ohne Kauf, Verkauf und Zeit außerhalb steht der Eigenanteil in der Abrechnung fest, außer sie bucht Tage
    // nach einer Unterbrechung als Leerstand: Dann ändern die wirklichen Bewohner das Verhältnis, wie im Kaufjahr (#1588).
    // Sonst teilen alle, auch der Eigenanteil, was niemandem zugeteilt ist, im Verhältnis ihrer Anteile.
    const free = keepsSelf && !overlap ? base + spare : base
    const total = free + own
    const open = item.key === 'amounts' ? openAmounts(spans) : null
    // Hinter einem Hauptzähler geht der ganze Rest nach Fläche und bewohnten Tagen an die Wohnungen ohne Messwert, auch wenn keine davon eine Fläche
    // hat; eine leere verbraucht kaum etwas. Ob ihn die Abrechnung beim Vermieter oder zum Teil als Eigenanteil führt, ändert daran nichts: Es ist derselbe Verbrauch.
    // Ist ein Rest zu vergeben, zählt nur, ob ein Messwert fehlt: Was eine Wohnung an einem Zwischenzähler trägt, sagt nichts über ihren Verbrauch, auch nicht, wenn sie leer steht.
    const unmeasured = (u: SnapshotUnit): boolean => lacks(u, items) || (rest !== 0 && usage.missing(u))
    const lived = (u: SnapshotUnit, among: readonly Span[]): Span[] => within(among, union([...usageRanges(u, 'eigen', window), ...tenancies.flatMap((t) => (t.unitId === u.id ? clipped(t, window) ?? [] : []))]))
    const behind = (own: boolean): AreaShare[] => units.filter(takesPart).flatMap((u) => sharesOf([u], usage.apart?.(u) ? [] : unmeasured(u) ? lived(u, spans) : within(spans, usage.unread?.(u) ?? []), own ? ['eigen'] : ['vermietet', 'ausgenommen']).map((x) => ({ ...x, own })))
    const unread = usage.hasMain && open === null ? [...behind(false), ...behind(true)] : []
    const sized = averaged(unread)
    const absent: readonly AreaShare[] = open ?? (usage.hasMain ? evenly(sized)
      : areaShares(spans, (u) => lacks(u, items), byBuilding ? ['vermietet'] : ['vermietet', 'ausgenommen']).concat(whole ? [] : ownArea(spans, (u) => lacks(u, items)), nobody))
    const nominal = sumOf(absent, (x) => x.nominal)
    const placeAbsent = (factor: number): void => {
      placeAll(open ?? absent, factor, true)
    }
    if (total === 0) {
      if (open !== null) {
        if (nominal > 0) { lacking = true; placeAbsent(weight / nominal) }
        return
      }
      if (whole && by !== portion) {
        self.area += sumOf(areaShares(spans, () => true, ['eigen'], by), (x) => x.nominal)
        placeByArea(areaShares(spans, () => true, ['vermietet', 'ausgenommen'], by), 1)
        return
      }
      if (whole && keyed.length > 0) { placeLeftover(spans, weight); return }
      if (whole) { empty = true; all(spans); return }
      // Niemand der übrigen trägt nach dem Schlüssel etwas
      const present = [...areaShares(spans, () => true, ['vermietet'], by), ...ownArea(spans, () => true, by)]
      const sumPresent = sumOf(present, (x) => x.nominal)
      if (sumPresent > 0) placeAll(present, weight / sumPresent)
      return
    }
    self.settled += (weight * own) / total
    for (const x of items) if (x.self && x.aloof && x.owned !== 0 && x.unitId !== null) beside.add(x.unitId)
    self.idle += (weight * sumOf(items, (x) => (x.self && x.idle ? x.owned : 0))) / total
    const room = (weight * free) / total
    const loose = base === 0 ? 0 : (room * rest) / base
    // Tage, an denen niemand eine Menge hat, sind schon nach Fläche geteilt: Was wegen einer fehlenden Personenzahl nach Fläche geht, mindert sie nicht (#1617).
    const resting = nobody.length === 0 || base === 0 ? 0 : sumOf(others, (x) => (x.idle && !x.rest ? x.owned : 0))
    const still = resting === 0 ? 0 : (room * resting) / base
    const most = item.key === 'amounts' || usage.hasMain ? loose : Math.max(Math.min(nominal, room - still), loose)
    const placed = nominal > 0 ? most : 0
    if (nominal > 0) { lacking = true; placeAbsent(placed / nominal) }
    if (placed !== 0 && open !== null) for (const x of openTimes(spans)) if (x.own === true && !absent.some((y) => y.own === true && y.u === x.u)) unsized.add(x.u)
    if (placed !== 0 && open === null) for (const [i, x] of sized.entries()) if (x !== unread[i]) estimated.add(x.u)
    if (placed !== 0 && open === null && new Set(unread.map((x) => x.u)).size > 1 && unread.every((x) => !(x.weight > 0))) for (const x of unread) evened.add(x.u)
    // Neben einer Einheit außerhalb und nach Fläche statt nach vereinbarten Anteilen ist das Gewicht hier schon der Teil der übrigen: Dann gehört ihnen auch der Rest.
    if (nominal === 0 && loose !== 0) {
      if (whole || agreed || by !== portion) placeLeftover(spans, loose, (u) => !usage.apart?.(u))
      else {
        const present = [...areaShares(spans, () => true, ['vermietet']), ...ownArea(spans, () => true)]
        const sum = sumOf(present, (x) => x.nominal)
        if (sum > 0) placeAll(present, loose / sum)
      }
    }
    const ofAll = base === 0 ? 0 : (room * common) / base
    if (ofAll !== 0) placeLeftover(spans, ofAll)
    const carriers = base - rest - common
    if (carriers === 0) return
    for (const x of others) {
      if (x.rest || x.mark === 'common' || x.tenancyId === null || (overlap && !x.part)) continue
      const h = of(x.tenancyId)
      const share = resting !== 0 && x.idle ? (room * x.owned) / base : x.owned === 0 ? 0 : ((room - still - ofAll - (nominal > 0 ? placed : loose)) * x.owned) / (carriers - resting)
      if (x.part) h.settled += share
      else h.aside += share
      h.aloof ||= x.aloof
      if (x.idle) h.idle += share
    }
  }

  const wholeYear = window.from === input.year.from && window.to === input.year.to
  const keepsSelf = wholeYear && awayUnits.length === 0
  const away = union(awayUnits.flatMap((u) => usageRanges(u, 'ausgenommen', window)))
  // Rest und Zwischenzähler mit eigenem Schlüssel zuerst, jeder wie eine eigene Position; das Übrige unten
  const inWindow = byAreaOnly ? undefined : usage.within?.(window, true)
  const keyed = inWindow?.keyed ?? []
  joined ||= inWindow?.joined ?? false
  for (const { share, item: part, usage: ofPart, byArea } of keyed) {
    const d = distribute(rowsOf({ ...input, item: part, usage: ofPart }), byArea)
    for (const [id, x] of d.held) {
      const h = of(id)
      const own = share * (x.settled + x.area + x.rest)
      // Misst der Schlüssel dieses Teils niemanden, ist alles davon die Zeit ohne Menge, auch neben gemessenem Verbrauch (#1589).
      const unmeasured = d.empty ? own : 0
      // Was ein Mietverhältnis laut Abrechnung nicht trägt (Pauschale, nicht vereinbart, zum Teil selbst erledigt), steht dort beim Vermieter.
      const kept = input.carried?.get(id)?.part ?? ((input.shares.get(id) ?? 0) === 0 ? 1 : 0)
      h.settled += (own - unmeasured) * (1 - kept)
      h.aside += (own - unmeasured) * kept + unmeasured + share * x.aside
      h.idle += unmeasured + share * x.idle
    }
    self.settled += share * (d.self.settled + d.self.area + d.self.rest)
    self.idle += share * (d.self.idle + (d.empty ? d.self.area : 0))
    shared ||= d.shared
    joined ||= d.outside > 0
    // Kauf oder Verkauf allein ist kein Grund: Die Zeit nennt der Rechenweg ohnehin. Eine Einheit außerhalb ändert den Anteil, heißt aber nicht,
    // dass niemand den Rest trug (`unshared`): Dafür gilt der allgemeine Satz an der Karte.
    shifted ??= d.reason
    spread ||= !d.plain
    caused ||= d.moved || d.self.rest !== 0 || [...d.held.values()].some((x) => x.rest !== 0)
  }
  spread ||= joined
  const left = 1 - sumOf(keyed, (x) => x.share)
  if (byAreaOnly) { empty = true; all([window]) } else if (left > 1e-9) {
    const inside = minus(window, away)
    // Eine Seite des Vorwegabzugs über die Zeiten zwischen den Umbauten, `amount` für ihre Einheiten in der Abrechnung
    const settleSide = (pieces: readonly { days: readonly Span[]; side: Side; items: readonly Item[] }[], amount: number, whole: boolean): void => {
      const items = pieces.flatMap((x) => x.items.filter((i) => i.unitId !== null && x.side.ids?.has(i.unitId)))
      if (asBilled) {
        const [carried, kept] = [sumOwned(items), sumOf(pieces, (x) => x.side.kept) * item.amountCents]
        if (carried !== 0) settle(pieces.flatMap((x) => x.days), items, (amount * carried) / (carried + kept), whole)
        return
      }
      if (items.some((x) => x.owned !== 0)) { settle(pieces.flatMap((x) => x.days), items, amount, whole, portion, pieces.flatMap((x) => unasked(x.days, x.side.by))); return }
      // Die Seite misst in dieser Zeit nichts: nach Fläche an ihre Einheiten
      const list = pieces.flatMap((x) => areaShares(x.days, () => true, whole ? ['vermietet', 'ausgenommen'] : ['vermietet'], x.side.by).concat(ownArea(x.days, () => true, x.side.by)))
      const nominal = sumOf(list, (x) => x.nominal)
      if (nominal > 0) placeAll(list, amount / nominal)
    }
    const awaySections = (): Span[] => sectionsAt(window, units.filter((u) => portion(u) > 0 || awayUnits.includes(u)).flatMap((u) => usageRanges(u, 'ausgenommen', window)))
    // Was von einem Stück bleibt, wenn der Teil der Einheiten außerhalb vergeben ist
    const besideOutside = (days: readonly Span[], side: Side): number => {
      sided ||= side.ids !== null
      const out = areaShares(days, () => true, ['ausgenommen'], side.by)
      placeByArea(out, 1)
      return Math.max(0, side.share * timeOf(days) - sumOf(out, (x) => x.nominal))
    }
    // **Nach Personen teilt die Abrechnung über die ganze Zeit**, nicht je Abschnitt wie bei Fläche oder Einheiten: Ein Personentag kostet im Januar so viel
    // wie im Juli, und ein Tag ohne Personen wiegt so viel wie ein durchschnittlicher des Jahres. Deshalb geht erst in jedem Abschnitt der Teil der Einheiten
    // außerhalb ab, dann teilen alle Personentage zusammen den Rest (#1592, #1593). Beim Vorwegabzug gilt das für die Wohnseite, die Läden teilen nach Fläche.
    // `false`: Es ist nie eine Einheit außerhalb, oder niemand hat eine Menge.
    const placePersons = (): boolean => {
      if (item.key !== 'persons' || away.length === 0) return false
      const pieces = awaySections().flatMap((s) => sectionsAt(s, rebuilds)).flatMap((r) => sidesIn(r).filter((side) => !side.shop).map((side) => {
        // Sind an diesen Tagen alle außerhalb, trägt von den übrigen niemand etwas.
        const here = units.some((u) => takesPart(u) && (side.ids === null || side.ids.has(u.id)) && (['vermietet', 'eigen'] as const).some((x) => usageRanges(u, x, r).length > 0))
        return { days: [r], side, items: here ? itemsIn([r], false).filter((x) => side.ids === null || (x.unitId !== null && side.ids.has(x.unitId))) : [] }
      }))
      const items = pieces.flatMap((x) => x.items)
      if (!items.some((x) => x.owned !== 0)) return false
      const amount = sumOf(pieces, (x) => besideOutside(x.days, x.side))
      settle(pieces.flatMap((x) => x.days), items, amount, false, portion, pieces.flatMap((x) => unasked(x.days, x.side.by)))
      return true
    }
    // **Die Läden teilen den Vorwegabzug über alle Tage, an denen dieselben von ihnen außerhalb sind.** Sonst änderte ein Stellplatz außerhalb ihre Beträge,
    // sobald im selben Jahr ein Laden zur Wohnung wird (#1592). Ohne Umbau ergibt jeder Abschnitt dasselbe Verhältnis.
    const placeShops = (): boolean => {
      if (away.length === 0 || rebuilds.length === 0) return false
      const pieces = awaySections().flatMap((s) => sectionsAt(s, rebuilds)).flatMap((r) => sidesIn(r).filter((side) => side.shop).map((side) => ({ days: [r], side, items: itemsIn([r], false),
        gone: JSON.stringify(units.filter((u) => side.ids?.has(u.id) && usageRanges(u, 'ausgenommen', r).length > 0).map((u) => u.id)) })))
      for (const gone of new Set(pieces.map((x) => x.gone))) { const group = pieces.filter((x) => x.gone === gone); settleSide(group, sumOf(group, (x) => besideOutside(x.days, x.side)), false) }
      return true
    }
    // Auf jeder Seite des Vorwegabzugs teilen die Mengen aller ihrer Tage, auch wenn sich Personen oder Geräte in ihr im Jahr ändern (#1519).
    // Dasselbe, wenn jemandem die Personenzahl fehlt: Sein Teil nach Fläche geht nur seine Seite an (#1617). Ebenso die wirklichen Bewohner
    // nach einer Unterbrechung (#1588).
    const inSides = inside.length > 0 && usage.sides && (!keepsSelf || unasked(inside, portion).length > 0 || itemsIn(inside, true).some((x) => x.owned !== x.said))
      ? sectionsAt(window, rebuilds).flatMap((s) => { const days = within(inside, [s]); return days.length === 0 ? [] : sidesIn(s).map((side) => ({ days, side, items: itemsIn(days, true) })) }) : []
    // Welche Seiten schon ganz vergeben sind
    const done = new Set([...(placePersons() ? [false] : []), ...(placeShops() ? [true] : [])])
    if (new Set(inSides.map((x) => x.side.shop)).size > 1) {
      for (const shop of [true, false].filter((x) => !done.has(x))) {
        const pieces = inSides.filter((x) => x.side.shop === shop)
        settleSide(pieces, sumOf(pieces, (x) => x.side.share * timeOf(x.days)), true)
      }
    } else if (inside.length > 0 && !((done.has(false) || inSides.length > 0) && inSides.every((x) => done.has(x.side.shop)))) settle(inside, itemsIn(inside, true), inSides.length > 0 && !keepsSelf ? sumOf(inSides, (x) => x.side.share * timeOf(x.days)) : left * timeOf(inside), true)
    // Auch eine Einheit außerhalb ohne eingetragene Fläche setzt Grenzen, sonst zählte ihr Abschnitt zusätzlich zu `inside`.
    // Beim Vorwegabzug zuerst die Seiten, dann die Fläche in ihnen: Was dem Gewerbe gehört, hängt nicht daran, ob eine Wohnung außerhalb ist.
    // Weder ein Umbau noch ein Wechsel der Eigennutzung ist eine Grenze: Jede Seite gibt erst Tag für Tag den Teil der Einheiten außerhalb ab, den Rest
    // teilen ihre Mengen im Verhältnis der Abrechnung. Sonst änderte eine winzige Garage außerhalb die Beträge aller (#1528, #1592).
    if (away.length > 0) for (const s of awaySections()) {
      if (!away.some((r) => cut(r, s) !== null)) continue
      // Fehlt ein vereinbarter Anteil, gilt für alle die Fläche (#1497)
      if (item.key === 'custom' && !agreed) { all([s]); continue }
      const pieces = sectionsAt(s, rebuilds).flatMap((r) => { const items = itemsIn([r], false); return sidesIn(r).filter((side) => !done.has(side.shop)).map((side) => ({ days: [r], side, items })) })
      const kept = pieces.map(({ days, side }) => besideOutside(days, side))
      if (rebuilds.length === 0) for (const [i, { days, side: { ids, by }, items }] of pieces.entries()) settle(days, ids === null ? items : items.filter((x) => x.unitId !== null && ids.has(x.unitId)), kept[i] ?? 0, false, by)
      else settleSide(pieces, sumOf(kept, (x) => x), false)
    }
  }
  // Der Teil am nicht umgelegten Rest (`rest`) steht für sich und ändert den Anteil laut Abrechnung nicht.
  const moved = empty || lacking || away.length > 0 || caused || joined || shifted !== undefined
  return { held, self, unsized: [...unsized], estimated: [...estimated], sizes: sizesUsed ? sizes : new Map(), evened: [...evened], beside, unplaced: inWindow?.unplaced ?? [], outside: timeOf(away), empty, shared, restMoved, joined, sided, agreed, moved, plain: wholeYear && !moved && !leftover && !spread, ...(shifted ? { reason: shifted } : {}) }
}
