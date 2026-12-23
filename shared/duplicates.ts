// Doppelte Kostenpositionen (Zusammenspiel von #141 und #170): Wann ist eine Rechnung schon
// erfasst? „Aus dem Vorjahr übernehmen“ legt eine Position mit geschätztem Betrag und ohne Beleg
// an; kommt danach die echte Rechnung über die Schnellerfassung, die KI-Auswertung der Kostenseite
// oder den Posteingang, entstünde sonst still eine zweite Position derselben Kostenart, und die
// Abrechnung verteilte dieselben Kosten zweimal. Umgekehrt ebenso: erst die Rechnung per KI, dann
// die Übernahme aus dem Vorjahr.
//
// Alle diese Wege und der Hinweis der Berechnung fragen dieselbe Regel, deshalb steht sie hier,
// wie der gemerkte Schlüssel in allocation.ts. Sie entscheidet nichts, sie findet nur Kandidaten:
// Ob es dieselbe Rechnung ist oder eine zweite, weiß nur der Vermieter.
import type { CostItem, PeriodKey } from './types.ts'
import type { PeriodContext } from './period.ts'
import { BROAD_CATEGORIES } from './allocation.ts'
import { HEATING_CATEGORY } from './heating.ts'
import { heatingKindOf } from './heatingKind.ts'
import { WATER_CATEGORY } from './heatingModel.ts'

export type DuplicateItem = Pick<CostItem, 'id' | 'period' | 'category' | 'description'> &
  Partial<Pick<CostItem, 'propertyId' | 'vendor' | 'invoiceFile' | 'amountCents' | 'sourceId' | 'serviceFrom' | 'serviceTo' | 'key' | 'directUnitId' | 'heatingPart' | 'invoiceDate' | 'fuelDeliveryId'>>

export type CostQuery = {
  propertyId?: string | null
  // Der Abrechnungszeitraum, in dem gesucht wird (#208).
  period: PeriodKey
  category: string
  description?: string
  vendor?: string
  // Der Betrag der gesuchten Position, wenn er bekannt ist: Eine Gutschrift (negativ) ist nie
  // dieselbe Rechnung wie eine Rechnung (positiv), siehe `oppositeSign`. Fehlt er oder ist er 0,
  // zählt jede Position.
  amountCents?: number | null
  // Schlüssel und Wohnung der Direktzuordnung, wenn bekannt (#721, `separateUnits`).
  key?: CostItem['key'] | null
  directUnitId?: string | null
  // Teil der Heizkosten, wenn bekannt (#721, `heatingLinked`).
  heatingPart?: CostItem['heatingPart'] | null
  // Rechnungsdatum, wenn bekannt (Praxistest 0.22, `separateDeliveries`).
  invoiceDate?: string | null
  fuelDeliveryId?: string | null
  // Die Position selbst, wenn nach einer schon gespeicherten gefragt wird
  excludeId?: string
}

// Kostenarten, unter denen ganz verschiedene Rechnungen stehen. Dort zählt eine Position nur
// mit ähnlicher Beschreibung oder vom selben Rechnungssteller: Die Wartung der Hebeanlage und die
// Reinigung der Dachrinne sind beide „Sonstige Betriebskosten“ und doch zwei Rechnungen; ebenso
// Verwaltergebühr und Heizungsreparatur unter „Nicht umlagefähig“, Dach und Fassade unter „Entnahme
// Erhaltungsrücklage“ (#96). Bei jeder anderen Kostenart ist eine zweite Position im selben Jahr
// selten gewollt und deshalb immer eine Rückfrage wert.
export const LOOSE_CATEGORIES: readonly string[] = [...BROAD_CATEGORIES, 'Nicht umlagefähig', 'Entnahme Erhaltungsrücklage']

// Klein geschrieben, Jahreszahlen und Satzzeichen entfernt: „Grundsteuer 2025“ und „Grundsteuer
// 2026“ sind dieselbe Beschreibung, so wie die Übernahme aus dem Vorjahr die Jahreszahl ersetzt.
export function normalizedText(s: string | undefined | null): string {
  // NFC zuerst: macOS liefert Dateinamen zerlegt („u“ und Trema), das gehört zum Buchstaben.
  return (s ?? '')
    .normalize('NFC')
    .toLowerCase()
    .replace(/(^|[^0-9])(19|20)\d{2}(?=[^0-9]|$)/g, '$1 ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
}

// Gleich, oder die eine fängt mit der anderen an („Stadtwerke“ und „Stadtwerke Musterstadt
// GmbH“). Sehr kurze Angaben treffen nichts, sonst passte „a“ zu allem.
function similar(a: string | undefined | null, b: string | undefined | null): boolean {
  const x = normalizedText(a)
  const y = normalizedText(b)
  if (Math.min(x.length, y.length) < 3) return false
  return x.startsWith(y) || y.startsWith(x)
}

// Gutschrift gegen Rechnung (Befund gegen 0.10.0-rc.1): Der Hinweis der Abrechnung paarte eine
// Gutschrift mit der Rechnung derselben Kostenart und riet, die ohne Beleg zu löschen; befolgt
// zahlten die Mieter die Gutschrift nicht gutgeschrieben oder die Rechnung gar nicht. Zwei
// Gutschriften derselben Art können dagegen dieselbe sein, ebenso zwei Rechnungen.
function oppositeSign(a: number | null | undefined, b: number | null | undefined): boolean {
  return a != null && b != null && ((a < 0 && b > 0) || (a > 0 && b < 0))
}

// Zwei Positionen, die verschiedenen Wohnungen direkt zugeordnet sind, sind zwei Rechnungen (#721): die Wartung der
// Therme je Wohnung, der Bescheid je Eigentumswohnung. Die Rückfrage kam sonst bei jeder weiteren Wohnung. Nur wenn beide
// Seiten die Direktzuordnung und ihre Wohnung kennen; die Schätzung aus dem Vorjahr behält Schlüssel und Wohnung und
// trifft die Rechnung derselben Wohnung weiter, und wer ohne Schlüssel fragt (Belegbuchung, Posteingang), fragt wie bisher.
function separateUnits(i: DuplicateItem, q: CostQuery): boolean {
  return i.key === 'direct' && q.key === 'direct' && !!i.directUnitId && !!q.directUnitId && i.directUnitId !== q.directUnitId
}

// Unter „Heizung und Warmwasser“ stehen regelmäßig mehrere Rechnungen im Jahr: Brennstoff, Wartung, Reparatur,
// Schornsteinfeger, Betriebsstrom, Messdienst (#721), bei der eigenen Heizkostenabrechnung oft mehrere desselben Teils
// (#757 Punkt 3: Wartung und Reparatur, Ablesedienst und Gerätemiete). Die Kostenart zählt deshalb wie eine breite:
// Erst ähnliche Beschreibung oder derselbe Rechnungssteller verbindet. Dazu kommen zwei Verbindungen, die die echte
// Doppelerfassung halten, wo Beschreibung und Steller fehlen oder abweichen: derselbe Betrag (dieselbe Rechnung von
// Hand und aus dem Beleg) und zwei Brennstoff- oder Energierechnungen (Durchsicht von #721, M2: Abschläge gegen
// Jahresrechnung, brutto gegen netto, die Schätzung aus dem Vorjahr gegen die Rechnung heißen oft verschieden). Brennstoff
// heißt Teil „Brennstoff“ oder, ohne Teil, eine Beschreibung der Art Brennstoff (`heatingKindOf`).
// Durchsicht von #757 (Muss 1): Auch Brennstoff gegen eine Position unbekannter Art und zwei Positionen unbekannter Art
// verbinden. Unbekannt heißt: kein Teil und keine Art nach der Beschreibung („Abschläge“, „Rechnung 4711“,
// „Jahresverbrauchsabrechnung“). Die Belegbuchung fragt ohne Betrag und legt Heizpositionen ohne Teil an, die Art hängt
// dann am Wortlaut; im Zweifel fragt Mietfuchs lieber einmal zu viel, als Brennstoff doppelt zu verteilen. Still bleibt
// nur, was erkennbar keine Brennstoffrechnung ist (Wartung, Schornsteinfeger, Messdienst, Betriebsstrom, ein anderer Teil).
// Nicht `LOOSE_CATEGORIES`: Die Liste nennt die Kostenarten ohne diese Verbindungen.
const mayBeFuel = (part: CostItem['heatingPart'] | null | undefined, description: string | null | undefined): boolean => {
  if (part) return part === 'fuel'
  const kind = heatingKindOf(description)
  return kind === null || kind === 'fuel'
}
// Praxistest 0.22: Ein gelieferter Brennstoff (Heizöl, Pellets, Flüssiggas, Holz, Kohle) kommt oft mehrmals im Jahr, vom
// selben Lieferanten und unter derselben Beschreibung. Zwei solche Positionen mit verschiedenem Betrag sind zwei
// Lieferungen, wenn beide ein Rechnungsdatum tragen und es verschieden ist, oder wenn sie mit verschiedenen Lieferungen
// der Seite Heizkosten verknüpft sind; dann verbindet nichts außer demselben Betrag. Die Schätzung aus dem Vorjahr hat
// weder Datum noch Lieferung, dieselbe Rechnung brutto gegen netto dasselbe Datum, und Gas oder Fernwärme (Abschläge gegen
// Jahresrechnung) sind keine Lieferung: Dort bleibt es bei der Rückfrage. Die Menge im Text zählt nicht, denn die
// Schätzung aus dem Vorjahr trägt die Menge des Vorjahres.
const DELIVERED = /heizöl|(^|[^\p{L}])öl|pellet|flüssiggas|propan|hackschnitzel|scheitholz|brennholz|(^|[^\p{L}])holz|kohle|(^|[^\p{L}])koks/u
function separateDeliveries(i: DuplicateItem, q: CostQuery): boolean {
  const delivered = (d: string | null | undefined) => DELIVERED.test((d ?? '').normalize('NFC').toLowerCase())
  if (!delivered(i.description) || !delivered(q.description)) return false
  if (i.amountCents == null || q.amountCents == null || i.amountCents === q.amountCents) return false
  const otherDate = !!i.invoiceDate && !!q.invoiceDate && i.invoiceDate !== q.invoiceDate
  const otherDelivery = !!i.fuelDeliveryId && !!q.fuelDeliveryId && i.fuelDeliveryId !== q.fuelDeliveryId
  return otherDate || otherDelivery
}
function heatingLinked(i: DuplicateItem, q: CostQuery): boolean {
  if (separateDeliveries(i, q)) return false
  if (similar(i.description, q.description) || similar(i.vendor, q.vendor)) return true
  if (i.amountCents != null && q.amountCents != null && i.amountCents !== 0 && i.amountCents === q.amountCents) return true
  return mayBeFuel(i.heatingPart, i.description) && mayBeFuel(q.heatingPart, q.description)
}

// Unter „Wasser/Abwasser“ stehen meist zwei Rechnungen je Zeitraum (#895, Diskussion #867): Schmutzwasser (oft mit
// Niederschlagswasser) nach Fläche auf dem Gebührenbescheid und Kaltwasser nach Zähler, nicht selten vom selben Versorger.
// Die Rückfrage kam bei jeder zweiten, bei 60 Objekten 60 Mal. Wie bei der Heizung verbindet deshalb nur etwas
// Gemeinsames, in dieser Reihenfolge: derselbe Betrag (≠ 0), ähnliche Beschreibung, dieselbe erkennbare Leistung, zuletzt
// derselbe Rechnungssteller. Nur diese letzte Verbindung heben erkennbar verschiedene Leistungen (Schmutzwasser gegen
// Kaltwasser vom selben Versorger) und ein verschiedener Schlüssel, wenn beide ihn kennen (die Belegbuchung und die
// KI-Auswertung fragen ohne), wieder auf. Durchsicht von #895: Gingen die Ausschlüsse vor, verteilte jede falsch erkannte
// Leistung und jeder Wechsel des Schlüssels (neue Wasserzähler: die Schätzung aus dem Vorjahr nach Fläche gegen die
// Rechnung nach Zähler) still doppelt. Die Leistung kommt aus der Beschreibung: Eine Position, die Schmutz- und
// Niederschlagswasser nennt, ist eine Leistung „Abwasser“ und trifft beide; ein Ergänzungsstrich („Frisch- und
// Abwasser“) nennt beide Teile; ein alleinstehendes „Wasser“ („Wasser/Abwasser“, die Schätzung „Wasser 2026“) trifft
// jede. Ohne erkennbare Leistung („Gebührenbescheid“, „Rechnung 4711“) verbinden nur Betrag, Beschreibung und Steller.
type WaterService = 'fresh' | 'sewage' | 'rain'
function waterServices(description: string | null | undefined): Set<WaterService> | null {
  const s = (description ?? '').normalize('NFC').toLowerCase()
  if (/(^|[^\p{L}])wasser($|[^\p{L}])/u.test(s)) return new Set(['fresh', 'sewage', 'rain'])
  const out = new Set<WaterService>()
  if (/frischwasser|kaltwasser|trinkwasser|(frisch|kalt|trink)\s*-|wasserbezug|wasserverbrauch|wasserversorgung|wasserlieferung/.test(s)) out.add('fresh')
  if (/schmutz|abwasser|kanal|entwässer|entwaesser|siel/.test(s)) out.add('sewage')
  if (/niederschlag|regenwasser|oberflächenwasser/.test(s)) out.add('rain')
  return out.size > 0 ? out : null
}
function waterLinked(i: DuplicateItem, q: CostQuery): boolean {
  if (i.amountCents != null && q.amountCents != null && i.amountCents !== 0 && i.amountCents === q.amountCents) return true
  if (similar(i.description, q.description)) return true
  const a = waterServices(i.description)
  const b = waterServices(q.description)
  if (a && b && [...a].some((x) => b.has(x))) return true
  // Nur noch der Rechnungssteller könnte verbinden.
  if (a && b) return false
  if (i.key && q.key && i.key !== q.key) return false
  return similar(i.vendor, q.vendor)
}

// Die schon erfassten Positionen, die dieselbe Rechnung sein könnten: dasselbe Objekt, derselbe
// Zeitraum, dieselbe Kostenart, bei einer breiten Kostenart zusätzlich ähnliche Beschreibung oder
// gleicher Rechnungssteller, und nie eine Gutschrift zu einer Rechnung oder umgekehrt. Nicht dazu
// zählen Direktzuordnungen an verschiedene Wohnungen (`separateUnits`) und, bei der Heizung und bei
// Wasser/Abwasser, was nichts verbindet (`heatingLinked`, `waterLinked`). In der Reihenfolge der Liste.
// Ohne Kostenart (#1207, eine offene Zeile) unter allen Kostenarten: ähnliche Beschreibung, derselbe Steller oder derselbe
// Betrag verbindet, sonst würde die Rechnung nach der Wahl der Kostenart unbemerkt ein zweites Mal gebucht.
export function sameCostCandidates<T extends DuplicateItem>(items: readonly T[], q: CostQuery): T[] {
  const open = q.category === ''
  const loose = open || LOOSE_CATEGORIES.includes(q.category)
  const sameAmount = (i: DuplicateItem) => open && i.amountCents != null && i.amountCents !== 0 && i.amountCents === q.amountCents
  const heating = q.category === HEATING_CATEGORY
  const water = q.category === WATER_CATEGORY
  return items.filter((i) =>
    i.id !== q.excludeId &&
    i.period === q.period &&
    (open || i.category === q.category) &&
    !oppositeSign(i.amountCents, q.amountCents) &&
    !separateUnits(i, q) &&
    (!heating || heatingLinked(i, q)) &&
    (!water || waterLinked(i, q)) &&
    (q.propertyId == null || i.propertyId == null || i.propertyId === q.propertyId) &&
    (!loose || sameAmount(i) || similar(i.description, q.description) || similar(i.vendor, q.vendor)))
}

const isCredit = (i: DuplicateItem): boolean => (i.amountCents ?? 0) < 0

// Zwei Rechnungen, deren Leistungszeiträume sich nicht überschneiden, sind zwei Rechnungen (#455, Durchsicht von PR 3,
// I3): die Versicherung von Juli bis Juni, zwei Jahre nacheinander, jede in zwei Teile geteilt. Jeder Teil trägt den
// ganzen Leistungszeitraum seiner Rechnung, der Teil im Zeitraum genügt also. Fehlt einer der beiden der
// Leistungszeitraum, bleibt es bei der Regel oben.
export function separateService(a: DuplicateItem, b: DuplicateItem): boolean {
  if (!a.serviceFrom || !a.serviceTo || !b.serviceFrom || !b.serviceTo) return false
  return a.serviceTo < b.serviceFrom || b.serviceTo < a.serviceFrom
}

// Die Rechnung, zu der eine Position gehört (#455): Die Teile einer Quelle sind eine Rechnung, jede andere Position
// ist ihre eigene.
export const invoiceOf = (i: DuplicateItem): string => (i.sourceId ? `q:${i.sourceId}` : `p:${i.id}`)
const invoiceCount = (items: readonly DuplicateItem[]): number => new Set(items.map(invoiceOf)).size
// Eine Rechnung gilt als belegt, wenn einer ihrer Teile den Beleg trägt.
const withReceipt = (items: readonly DuplicateItem[], receipted: ReadonlySet<string> = new Set()): Set<string> =>
  new Set(items.filter((i) => i.invoiceFile || (i.sourceId && receipted.has(i.sourceId))).map(invoiceOf))

// Die Quellen, von denen irgendein Teil, gleich in welchem Zeitraum, einen Beleg trägt.
export function receiptedSources(items: readonly DuplicateItem[]): Set<string> {
  return new Set(items.filter((i) => i.sourceId && i.invoiceFile).map((i) => i.sourceId as string))
}

// Eine Gruppe möglicher Doppelungen je Rechnung (#455), für den Text des Hinweises: die Teile jeder Rechnung in der
// Reihenfolge der Gruppe, und ob sie belegt ist (ein Teil trägt den Beleg).
//
// `receipted` sind die Quellen, deren Beleg in irgendeinem Zeitraum hängt (`receiptedSources`): Eine Rechnung ist belegt,
// wenn ein Teil in einem anderen Zeitraum den Beleg trägt, so zählen auch Belegabdeckung und Abzeichen.
export function invoicesOf<T extends DuplicateItem>(group: readonly T[], receipted: ReadonlySet<string> = new Set()): { parts: T[]; hasReceipt: boolean }[] {
  const out = new Map<string, { parts: T[]; hasReceipt: boolean }>()
  for (const i of group) {
    const key = invoiceOf(i)
    const inv = out.get(key) ?? { parts: [], hasReceipt: false }
    inv.parts.push(i)
    inv.hasReceipt ||= !!i.invoiceFile || (!!i.sourceId && receipted.has(i.sourceId))
    out.set(key, inv)
  }
  return [...out.values()]
}

const queryOf = (i: DuplicateItem, period: PeriodKey = i.period): CostQuery => ({
  propertyId: i.propertyId, period, category: i.category, description: i.description, vendor: i.vendor, amountCents: i.amountCents, excludeId: i.id,
  key: i.key, directUnitId: i.directUnitId, heatingPart: i.heatingPart, invoiceDate: i.invoiceDate, fuelDeliveryId: i.fuelDeliveryId,
})

// Die Gruppen möglicher Doppelungen eines Zeitraums, für den Hinweis der Abrechnung: zwei oder mehr
// Rechnungen (die Teile einer Quelle zählen als eine, #455), die nach der Regel oben zusammengehören,
// mindestens eine davon ohne Beleg, und dazu (a) mindestens eine mit Beleg, also der Fall „übernommen
// und dann aus dem Beleg erfasst“, oder (b) ein Vorzeitraum mit Positionen dieser Art, und in diesem
// sind es mehr. Ohne Vorzeitraum und ganz ohne Belege bleibt es still: Zwei von Hand erfasste
// Versicherungen sind zwei Rechnungen, und der Hinweis färbte die Ampel sonst dauerhaft (zweite
// Durchsicht). Ebenso still bleiben Restmüll und Biomüll, beide aus dem Vorjahr übernommen: Das ist
// die Gliederung des Hauses.
export function possibleDuplicates<T extends DuplicateItem>(items: readonly T[], at: PeriodContext, previous: readonly DuplicateItem[] = [], receipted: ReadonlySet<string> = new Set()): T[][] {
  const own = items.filter((i) => i.period === at.key)
  const groupOf = new Map<string, T[]>()
  const groups: T[][] = []
  for (const i of own) {
    // Gruppiert wird je Seite: Gutschriften für sich, alles übrige für sich. Eine Position mit 0 €
    // oder ohne Betrag passt nach `oppositeSign` zu beiden Seiten und verband sonst eine Gutschrift
    // mit einer Rechnung zu einer Gruppe (N1 der Durchsicht von #201). Sie zählt zur Seite der
    // Rechnungen, denn so steht eine aus dem Vorjahr übernommene Schätzung ohne Betrag da.
    const linked = sameCostCandidates(own, queryOf(i))
      .filter((c) => isCredit(c) === isCredit(i) && !separateService(c, i))
      .map((c) => groupOf.get(c.id)).filter((g): g is T[] => !!g)
    const target = linked[0] ?? []
    if (!linked[0]) groups.push(target)
    // Verbindet die Position zwei bisher getrennte Gruppen, gehen sie in der ersten auf.
    for (const other of linked.slice(1)) {
      if (other === target) continue
      for (const x of other) { target.push(x); groupOf.set(x.id, target) }
      other.length = 0
    }
    target.push(i)
    groupOf.set(i.id, target)
  }
  // Gezählt wird je Rechnung (#455): Die Teile einer Quelle im selben Zeitraum melden einander nicht, und eine
  // Rechnung ist belegt, wenn einer ihrer Teile den Beleg trägt. Gemeldet wird eine Gruppe mit allen ihren Positionen.
  return groups
    .filter((g) => {
      const belegt = withReceipt(g, receipted)
      return invoiceCount(g) >= 2 && g.some((i) => !belegt.has(invoiceOf(i)))
    })
    .map((g) => own.filter((i) => g.includes(i)))
    .filter((g) => {
      if (g.some((i) => i.invoiceFile || (i.sourceId && receipted.has(i.sourceId)))) return true
      const before = previous.filter((p) => g.some((i) => sameCostCandidates([p], queryOf(i, at.previous)).length > 0))
      return before.length > 0 && invoiceCount(g) > invoiceCount(before)
    })
}
