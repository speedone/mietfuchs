// Bezugszähler und verteilter Rest (#98, Entwurf docs/superpowers/specs/2026-11-04-virtuelle-zaehler-design.md,
// Abschnitt „Rechnung“, Schritte 1 bis 3): die Planung des Rests in Mengen, ohne Geld und ohne Rundung. calc.ts
// sammelt die Mengen, fragt hier, ob und wie sich der Rest bilden lässt, und verteilt danach den Betrag einmal
// (#202). Eine reine Funktion, damit #573 (Wohnung und Zimmer) denselben Baustein nutzt; sie importiert nichts aus
// calc.ts.
import type { MeterRest, MeterRestTarget } from '../../shared/types.ts'

export type RestInput = {
  // Verbrauch des Bezugszählers im Zeitraum; `null`: Er deckt den Zeitraum nicht (oder es gibt ihn nicht).
  reference: number | null
  // Die Zähler hinter dem Bezugszähler: in der Gruppe des Rests, in der Verteilbasis der Position, Verbrauch.
  behind: { unitId: string | null; inGroup: boolean; inBasis: boolean; value: number }[]
  // Zwischenzähler ohne Wohnung; `value: null`: Er deckt den Zeitraum nicht.
  subs: { meterId: string; value: number | null; target: MeterRestTarget }[]
  // Die Einheiten, die den Rest bekommen. `measured`: mit einem Zähler hinter dem Bezug, im Zeitraum abgelesen;
  // `occupied`: bewohnt und mit Anschluss der Sparte. Nur eine bewohnte Einheit ohne Zähler ist ungemessen.
  group: { unitId: string; measured: boolean; occupied: boolean }[]
  // Bewohnte Einheiten ohne Zähler hinter dem Bezug, die nicht in der Gruppe sind: Ihr Verbrauch steckt im Rest.
  unmeteredOutside: string[]
  key: MeterRest['key']
  // Der Rest des Hauptzählers nach #116 (`consumptionFor` in calc.ts), Zahl für Zahl wie vor #98 (Entwurf, „Bestehende
  // Logik“): Ziel `selfUse`, ohne Zwischenzähler. Er fällt auch mit Einheiten ohne Zähler nach den Zählern zurück (mit
  // Warnung statt Fehler; so verteilt #116 seit jeher), und Rechenrauschen bleibt stehen, denn #116 vergleicht genau.
  asMainMeterRest?: boolean
}

type RestAmounts = {
  // Die Verteilbasis: Bezug minus `excluded`. Im Rückfall die Summe der Zähler.
  total: number
  // Zähler hinter dem Bezug, deren Einheit in der Verteilbasis liegt.
  measuredIn: number
  // Zähler hinter dem Bezug außerhalb der Verteilbasis (an den Vermieter, Grund außerhalb).
  outside: number
  rest: number
  subs: { meterId: string; value: number; target: MeterRestTarget }[]
}

// `reason` sagt, welcher Satz zum Fehler gehört (der Entwurf verlangt bei `rest-mixed` je Fall einen eigenen).
// `detail`: bei `rest-mixed` die Einheiten, bei `sub-incomplete` die Zwischenzähler, bei `rest-unavailable` leer.
export type RestPlan =
  | { kind: 'error'; code: 'meter.rest-mixed'; reason: 'mixed' | 'outside' | 'meter-key'; detail: string[] }
  | { kind: 'error'; code: 'meter.rest-unavailable'; reason: 'main-partial' | 'negative'; detail: string[] }
  | { kind: 'error'; code: 'meter.sub-incomplete'; reason: 'sub-incomplete'; detail: string[] }
  // Nur bei ganz gemessener Gruppe: verteilt wird nach den Zählern (samt Zwischenzählern), der Rest ist 0.
  | ({ kind: 'fallback'; reason: 'main-partial' | 'negative' } & RestAmounts)
  | ({ kind: 'plan' } & RestAmounts)

// Ein Rest, der nur durch Rechenrauschen der Tagesanteile unter oder über 0 liegt, ist 0. Die Grenze ist relativ
// zum Bezug: Zählerstände haben höchstens drei Nachkommastellen.
const NOISE = 1e-9

export function planMeterRest(input: RestInput): RestPlan {
  // 'standard' (wie ohne Angabe, #116) prüft wie der Vermieter keine Gruppe: Ganz gemessen verteilt es nach den Zählern,
  // sonst trägt der Vermieter den Rest (oder er ist Eigenanteil); den Weg wählt calc.ts. Den Rückfall nach den Zählern
  // gibt es wie bei #116 auch mit Einheiten ohne Zähler.
  const standard = input.key === 'standard'
  const byLandlord = input.key === 'landlord' || input.key === 'selfUse' || standard
  const unmeasured = input.group.filter((u) => u.occupied && !u.measured).map((u) => u.unitId)
  const anyMeasured = input.group.some((u) => u.measured)
  // Ganz gemessen: keine bewohnte Einheit ohne Zähler, und wenigstens eine mit. Eine Gruppe ganz ohne Zähler und
  // ohne Bewohner hat keine Messung, deren Differenz der Rest sein könnte; sie zählt als ungemessen.
  const groupMeasured = unmeasured.length === 0 && anyMeasured
  // Schritt 1: Wer den Rest bekommt, muss ganz gemessen oder ganz ungemessen sein. Trägt ihn der Vermieter, gibt es
  // keine Gruppe, die zu viel zahlen könnte.
  if (!byLandlord) {
    if (unmeasured.length > 0 && anyMeasured) return { kind: 'error', code: 'meter.rest-mixed', reason: 'mixed', detail: unmeasured }
    if (input.unmeteredOutside.length > 0) return { kind: 'error', code: 'meter.rest-mixed', reason: 'outside', detail: [...input.unmeteredOutside] }
    if (input.key === 'meter' && !groupMeasured) return { kind: 'error', code: 'meter.rest-mixed', reason: 'meter-key', detail: unmeasured }
  }
  // Schritt 2: kein stiller Teilverbrauch eines Zwischenzählers.
  const incomplete = input.subs.filter((s) => s.value === null).map((s) => s.meterId)
  if (incomplete.length > 0) return { kind: 'error', code: 'meter.sub-incomplete', reason: 'sub-incomplete', detail: incomplete }
  const subs = input.subs.flatMap((s) => (s.value === null ? [] : [{ meterId: s.meterId, value: s.value, target: s.target }]))
  const counted = subs.filter((s) => s.target !== 'excluded').reduce((a, s) => a + s.value, 0)
  const excluded = subs.filter((s) => s.target === 'excluded').reduce((a, s) => a + s.value, 0)
  const measuredIn = input.behind.filter((m) => m.inBasis).reduce((a, m) => a + m.value, 0)
  const outside = input.behind.filter((m) => !m.inBasis).reduce((a, m) => a + m.value, 0)
  // Ganz gemessen heißt beim Vermieter: Niemand ohne Zähler hängt am Bezug.
  const fallbackAllowed = input.asMainMeterRest === true || standard || (byLandlord ? unmeasured.length === 0 && input.unmeteredOutside.length === 0 : groupMeasured)
  // Schritt 3: Lässt sich der Rest nicht bilden, nach den Zählern (gemessen) oder gar nicht (ungemessen).
  const fallback = (reason: 'main-partial' | 'negative'): RestPlan => (fallbackAllowed
    ? { kind: 'fallback', reason, total: measuredIn + outside + counted, measuredIn, outside, rest: 0, subs }
    : { kind: 'error', code: 'meter.rest-unavailable', reason, detail: [] })
  if (input.reference === null) return fallback('main-partial')
  const total = input.reference - excluded
  let rest = total - measuredIn - outside - counted
  if (input.asMainMeterRest !== true && Math.abs(rest) <= NOISE * Math.max(1, Math.abs(input.reference))) rest = 0
  if (rest < 0) return fallback('negative')
  return { kind: 'plan', total: measuredIn + outside + rest + counted, measuredIn, outside, rest, subs }
}

// **Welcher Teil des Rests Eigenanteil ist** (`key: 'selfUse'` und der Rest des Hauptzählers nach #116, consumptionFor in
// kernel/context.ts): Im Rest steckt der Verbrauch an den Tagen, für die bewohnten Einheiten hinter dem Bezug ein Messwert fehlt,
// weil sie keinen Zähler haben oder weil er eine Lücke hat. Liegen diese Tage alle in eigener Zeit, ist der Rest ganz Eigenanteil
// (privat); hat dort nur ein Mieter gewohnt, bleibt er beim Vermieter, abziehbar (`mainMeterRest`). **Trifft beides zu, wird er
// nach Fläche mal Tagen ohne Messwert geteilt** (#1469), eine Schätzung: So kippt kein einzelner Tag ohne Ablesung den ganzen Rest,
// und der Vermieter trägt auch nicht privat, was ein Mieter verbraucht hat (#116). Eine Einheit ohne Fläche
// zählt mit der durchschnittlichen der übrigen (je Tag ohne Messwert), damit auch sie mit einem Tag nur einen Tag wiegt; hat keine eine,
// zählen die Tage. Ohne eine Einheit mit fehlendem Messwert ist der Rest eine Messdifferenz und kein Eigenanteil.
export type MeterGap = {
  unitId: string
  areaM2: number
  // Tage ohne Messwert, an denen die Einheit selbstgenutzt ist, und die übrigen, an denen dort ein Mieter wohnt.
  ownDays: number
  otherDays: number
}
// `all`/`none`: Der Rest ist ganz oder gar nicht Eigenanteil; `split`: geschätzt geteilt, `byArea`, ob nach Fläche;
// `none-unmetered`: Messdifferenz.
export type OwnRest = { share: number; reason: 'all' | 'none' | 'split' | 'none-unmetered'; byArea: boolean }

export function ownRestShare(gaps: readonly MeterGap[]): OwnRest {
  const open = gaps.filter((g) => g.ownDays + g.otherDays > 0)
  if (open.length === 0) return { share: 0, reason: 'none-unmetered', byArea: false }
  if (open.every((g) => g.otherDays === 0)) return { share: 1, reason: 'all', byArea: false }
  if (open.every((g) => g.ownDays === 0)) return { share: 0, reason: 'none', byArea: false }
  const total = (list: readonly MeterGap[], of: (g: MeterGap) => number): number => list.reduce((a, g) => a + of(g), 0)
  const days = (g: MeterGap): number => g.ownDays + g.otherDays
  const known = open.filter((g) => g.areaM2 > 0)
  const byArea = open.length > 1 && known.length > 0
  const average = byArea ? total(known, (g) => g.areaM2 * days(g)) / total(known, days) : 1
  const size = (g: MeterGap): number => (byArea && g.areaM2 > 0 ? g.areaM2 : average)
  const own = total(open, (g) => size(g) * g.ownDays)
  return { share: own / (own + total(open, (g) => size(g) * g.otherDays)), reason: 'split', byArea }
}
