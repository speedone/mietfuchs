// Verbilligte Vermietung nach § 21 Abs. 2 EStG (#257). Nur für die Steuerübersicht (`taxReport` in calc.ts); die
// Abrechnung an die Mieter liest nichts davon.
//
// **Die Quote** je Mietverhältnis und Kalenderjahr: Entgelt durch ortsübliche Warmmiete derselben Monate.
// - Ortsüblich ist die Kaltmiete laut Mietspiegel (jeder Wert innerhalb der Spanne) zuzüglich der nach der BetrKV
//   umlagefähigen Kosten, auch der, die der Mieter unmittelbar an Dritte zahlt (BFH, Urteil vom 22.02.2021, IX R 7/20,
//   Rz. 12 bis 14 und 21). Diesen Wert trägt der Vermieter an der Wohnung ein (`Unit.localRents`), mit Quelle und Datum.
// - **Entgelt ist die vereinbarte Kaltmiete** (BFH, IX R 7/20, Rz. 11: „Entgelt ist die vereinbarte Miete“; BFH,
//   Urteil vom 28.01.1997, IX R 88/94), also das Soll der Staffel und nicht das Gezahlte, **zuzüglich der gezahlten
//   Umlagen** (BMF-Schreiben vom 08.10.2004, BStBl I S. 933, Rz. 11: „Kaltmiete und gezahlte Umlagen“; OFD Frankfurt am
//   Main, Rundverfügung vom 17.06.2025, S 2253 A - 00115 - 0357 - St 24, Tz. 3: „Bezogen auf die vereinbarte Miete,
//   sind alle umlagefähigen Kosten in die Vergleichsberechnung einzubeziehen, die tatsächlich gezahlt worden sind“).
//   Die Umlagen nimmt Mietfuchs deshalb aus der Abrechnung des Kalenderjahres (der Anteil des Mieters an den Kosten,
//   also Vorauszahlung plus Nachzahlung oder minus Guthaben); gibt es keine Abrechnung über genau das Kalenderjahr
//   (eigener Rhythmus) oder keine für das Mietverhältnis, das Soll der Vorauszahlungen. Die Pauschale zählt immer mit
//   ihrem Soll. Welche Quelle gilt, steht an der Zeile (`chargesSource`).
// - Zahlt der Mieter umlagefähige Kosten unmittelbar an Dritte, gehören sie nach IX R 7/20, Rz. 21 und der OFD Frankfurt
//   (Tz. 3) auf beide Seiten: in die ortsübliche Warmmiete (Eintrag an der Wohnung) und ins Entgelt
//   (`Tenancy.directCharges`, Staffel je Monat, gerechnet mit derselben Monatsregel). Sie gehen nie in die
//   Werbungskosten oder die Abrechnung. Heizt der Mieter selbst und ist dort nichts eingetragen, ist die Quote nur eine
//   Untergrenze; unter der Grenze von Satz 2 kürzt Mietfuchs dann nicht, sondern sagt es (`lowerBound`). Ebenso, wenn die Wohnung
//   zeitweise nicht zur Abrechnung gehörte und die Umlagen dieser Zeit fehlen, es sei denn, auch die höchsten denkbaren ändern nichts (#1423).
//
// **Die Folge** (Grenzen aus dem Rechtsregister, `estg.cheap-rent`): unter der Grenze von Satz 1 werden die
// Werbungskosten der Wohnung auf den entgeltlichen Teil gekürzt; zwischen den Grenzen entscheidet nach
// Verwaltungsauffassung eine Totalüberschussprognose, die Mietfuchs nicht rechnet, also nur ein Hinweis; ab der Grenze
// von Satz 2 entgeltlich.
//
// **Welche Werbungskosten zur Wohnung gehören** (Auslegung): eine Position, die ihr direkt zugeordnet ist, ganz;
// Gebäudekosten nach dem Verhältnis der Wohnfläche über die betroffenen Einheiten (Teilnehmer, sonst das ganze Objekt),
// derselbe Maßstab wie bei teilweiser Eigennutzung (BFH, Urteil vom 24.06.2008, IX R 26/06; für Schuldzinsen
// ebenso als Regel BFH, Urteil vom 01.04.2009, IX R 35/08, Leitsatz 1). Gilt die Verbilligung nur
// einen Teil des Jahres (Mieterwechsel, Leerstand), wird nach Tagen gekürzt: entgeltlicher Anteil = 1 − Σ (1 − Quote) ×
// Tage / Tage des Jahres; Leerstand zählt als entgeltlich (Vermietungsabsicht). Abgeleitete Zeilen (Ausgleich beim
// Betriebsstrom, ausgezahlte CO₂-Erstattung) kürzt Mietfuchs nicht, ebenso wenig einen Abzug des Betriebsstroms beim
// Allgemeinstrom und eine Heizposition, die auch in der Stromrechnung steckt: Beide sind Ausschnitte derselben bezahlten
// Stromrechnung (#268), die mit ihrem Gewicht gekürzt wird; sonst wäre sie um den Ausschnitt zu wenig oder doppelt gekürzt
// (Durchsicht).
//
// **Ändert sich die Miete im Jahr, zählt der Durchschnitt des Jahres: eine Auslegung.** § 21 Abs. 2 EStG nennt weder das Jahr noch den
// einzelnen Abschnitt, und eine Fundstelle dafür oder dagegen wurde nicht gefunden. Beispiel bei gleicher ortsüblicher Miete: 45 % bis Juni,
// 70 % ab Juli ergeben 57,5 %, also keine Kürzung; je Abschnitt wären für das erste Halbjahr 55 % der Kosten nicht abziehbar. Läge ein
// Abschnitt allein unter der Grenze, sagen Karte und Rechenweg es (`averaged`).
//
// **Kauf oder Verkauf im Jahr** (#1161, #1167): Quote und Zeitanteile zählen nur die Besitzzeit, aus dem Objekt und ohne
// neue Verteilung (ownedWindow.ts). **Der Zeitmaßstab der Quote ist eine Auslegung**: Miete, ortsübliche
// Miete und Umlagen zählen alle je Monat, ein angebrochener nach Tagen, auch wo der Anteil an der Position dem Verbrauch oder den
// Gradtagen folgt; sonst hinge die Quote bei unverändertem Mietverhältnis am Tag des Kaufs oder Verkaufs (#1330). Deshalb entscheidet
// dort der ungerundete Wert: Ein Rundungscent im Monat des Kaufs hebt oder senkt keine Quote über die Grenze. Eine Fundstelle zu
// diesem Jahr wurde nicht gefunden. Kosten nach einem Verkauf in einem früheren Jahr folgen der Quote des letzten Jahres im Besitz
// (`afterSale`).
//
// **Keine Doppelkürzung**: Die Wohnung ist vermietet und nicht selbstgenutzt, ihr Anteil am Betrag ist also nicht im
// privaten Teil. Die Kürzung wird trotzdem auf den abziehbaren Rest geklemmt, damit privat + unentgeltlich + abziehbar
// immer genau den Betrag ergeben (Invariante in invariant-steuer-verbilligt.test.ts).
//
// Rechtszahlen stehen hier nicht (law-literals.test.ts), sie kommen aus shared/law/estg.ts.
import type { CalcStep, CheapRentReport, CheapRentTenancy, CheapRentUnit, CheapRentVerdict, CostKey, LocalRentEntry, RentLedgerRow, Statement, Unit } from '../../shared/types.ts'
import { participantsOf } from '../../shared/allocation.ts'
import { estgCheapRent } from '../../shared/law/estg.ts'
import { agreedPortion, isEmptyWindow, usageRanges } from './ownedWindow.ts'
import { coversDate, createLawLog, germanDate, law, yearStart } from '../../shared/law/register.ts'
import { dayAfter } from '../../shared/time/day.ts'
import { lastDay, monthOf } from '../../shared/time/month.ts'
import { monthShare, rateInMonth, tenancySpan } from '../../shared/monthRate.ts'
import { andList } from '../../shared/wording.ts'
import { roundShare } from '../../shared/numbers.ts'
import { clip, days as spanDays, daysIn, minus, union, type Span } from '../../shared/time/span.ts'
import { selfUsedThroughout, usageDays } from '../../shared/unitUsage.ts'

type CheapUnit = { id: string; name: string; areaM2: number; participates: boolean; selfUsed?: boolean; localRents?: LocalRentEntry[]; usageChanges?: Unit['usageChanges'] }
type CheapTenancy = { id: string; unitId: string; tenantName: string; start: string; end: string | null; heatingModel?: string; baseRents?: readonly { from: string; monthlyCents: number }[]; costModel?: string; directCharges?: readonly { from: string; monthlyCents: number }[] }
type CheapItem = { id: string; description: string; key: CostKey; directUnitId?: string | null; participantUnitIds?: string[] | null; customShares?: Record<string, number> | null; amountCents: number }

// Die Quoten des letzten Jahres im Besitz, für Kosten nach dem Verkauf.
export type LastOwned = { year: number; units: readonly CheapRentUnit[] }

export type CheapRentInput = {
  year: number
  units: readonly CheapUnit[]
  tenancies: readonly CheapTenancy[]
  ledgerRows: readonly RentLedgerRow[]
  // Bei Kauf oder Verkauf im Jahr (#1161, #1167): die Besitzzeit (ownedWindow.ts). Quote und Zeitanteile zählen nur ihre Tage,
  // die übrigen sind kein Leerstand. `to` vor `from`: kein Tag im Besitz, dann gilt `lastOwned`.
  owned?: Span
  lastOwned?: LastOwned
  // Die Quoten eines anderen Jahres, für Mietverhältnisse, die es im Steuerjahr nicht gab (#1604); `null` ohne eingetragene ortsübliche Miete.
  quotesOf?: (year: number) => CheapRentReport | null
  // Die Mieterzeilen der Abrechnung über genau das Kalenderjahr, sonst `null`.
  statements: readonly Statement[] | null
  items: readonly CheapItem[]
  // Der abziehbare Teil einer Position nach der Aufteilung bei Eigennutzung.
  deductible: (costItemId: string) => number | undefined
  // Wem eine umlagefähige Position nach der Abrechnung gehört, die sie verteilt (`PlacedItem`), auch der einer getrennten Heizkostenabrechnung (#1604),
  // oder `null`, wenn keine etwas über sie sagt (nicht umlagefähig). Dann gilt die Fläche.
  // Mit `reduced` (den gekürzten Mietverhältnissen) geht der Teil derer, denen die Personenzahl fehlt, nach Fläche (#1617); `null`, wenn das niemanden betrifft.
  placed?: (costItemId: string, reduced?: ReadonlySet<string>) => PlacedItem | null
  // Die Tage, für die die Abrechnung diesem Mietverhältnis Kosten zubucht
  billedDays?: (tenancyId: string) => Span | null
  // Die Umlagen einer Mieterzeile ohne verrechnete CO₂-Erstattung (`recurringShareCents` in calc.ts, K4); mit `owned` der
  // Teil, der auf die Besitzzeit entfällt.
  chargesOf?: (statement: Statement) => number
}
type WorkUnit = CheapRentUnit & { unpaid: number; averaged?: string; splits: Split[] }
// `earlier`: Die Quote stammt aus diesem Jahr, nicht aus dem Steuerjahr.
type Split = { tenancyId: string; tenantName: string; rate: number; days: number; earlier?: { year: number; quotePercent: number | null } }
// Der Teil eines Mietverhältnisses. `said`: sein Anteil laut Abrechnung, `share`: was davon zählt (meist dasselbe); `aside`: was die Abrechnung
// für diese Wohnung beim Vermieter führt, `asideKind` sagt, warum: `carried` trägt der Mieter nicht, `later` die Tage nach einer Zeit außerhalb,
// `measured` dort gemessen, `aloof` eine Wohnung oder ein Zimmer, das nicht teilnimmt, `idle` die Zeit, in der auf seiner Seite des Vorwegabzugs niemand eine Menge hat, `nobody` dasselbe ohne Vorwegabzug, `side` die andere Seite, wenn die Abrechnung deshalb nichts verteilt. `area`: was nach Fläche geht, als Bruchteil der Position, `nominal` nach
// Fläche und Tagen allein. `compare`: womit Hinweis und Rechenweg `share` vergleichen, wenn nicht mit `said` (Vorwegabzug, `sidedShares`). `idle`: was von `aside` auf eine Zeit entfällt, in der niemand eine Menge hat; `asideKind` gilt dann nur dem Übrigen (#1589). `rest`: sein Teil am nicht umgelegten Rest in Cent (#1509). `missing`: Ihm fehlt eine Angabe. `silent`: Seine Abrechnung nennt die Position ohnehin nicht.
export type Placed = { said: number; compare?: number; share: number; aside: number; asideKind: 'carried' | 'later' | 'measured' | 'aloof' | 'side'; idle?: { cents: number; kind: 'idle' | 'nobody' }; area: number; nominal: number; rest?: number; missing?: true; silent?: true }
// `all`: Alles geht nach Fläche, weil die Abrechnung die Position nicht verteilt hat oder ihr Schlüssel in der Besitzzeit nichts misst; Karte
// und Rechenweg sagen es (#1441). `period`: die Zeit, die an der Abrechnung zählt, wenn sie nicht über das Steuerjahr geht; `partly`: nur ihr Teil im Besitz, `later`: Sie liegt ganz nach dem Verkauf, gezählt ist das letzte Jahr im Besitz. `agreed`: nach dem vereinbarten Anteil statt der Fläche, `sided`: nach Fläche auf der Seite der Einheit beim Vorwegabzug. `reason`: warum `share` sonst abweicht.
export type PlacedItem = { of: ReadonlyMap<string, Placed>; agreed: boolean; moved: boolean; period?: Span & { partly: boolean; later?: true }; sided?: true; sizes?: ReadonlyMap<string, number>; all?: 'undistributed' | 'noQuantity'; reason?: 'residents' | 'unshared' | 'overlap' }

// Warum die Kürzung nicht einfach dem Anteil laut Abrechnung folgt. An der Karte steht je Grund ein Satz mit allen Positionen, im Rechenweg
// derselbe mit der einen.
type CutReason = 'undistributed' | 'unread' | 'noQuantity' | 'missing' | 'carried' | 'alongside' | 'agreed' | 'shifted' | 'residents' | 'unshared' | 'idle' | 'side' | 'nobody' | 'rest' | 'overlap' | 'otherYear' | 'sold'
const CUT_REASONS: Record<CutReason, (unitName: string) => string> = {
  undistributed: () => 'Die Betriebskostenabrechnung hat diese Kosten nicht verteilt. Damit Sie nicht zu viel abziehen, kürzt Mietfuchs trotzdem, nach Wohnfläche und Tagen.',
  side: () => 'Die Betriebskostenabrechnung hat diese Kosten nicht verteilt, weil der Schlüssel auf einer Seite des Vorwegabzugs für Gewerbe nichts misst. Der Vorwegabzug sagt trotzdem, welcher Teil dem Gewerbe und welcher den übrigen Einheiten gehört; danach kürzt Mietfuchs.',
  nobody: (u) => `Zeitweise misst der Schlüssel für keine beteiligte Einheit etwas, etwa weil niemand mit Personen eingetragen ist. Die Betriebskostenabrechnung lässt den Teil dieser Zeit bei Ihnen. Mietfuchs rechnet ihn nach Wohnfläche und Tagen den beteiligten Einheiten zu, auch ${u}.`,
  rest: (u) => `Ein Teil dieser Kosten ist in der Betriebskostenabrechnung keiner Wohnung zugeordnet und bleibt dort bei Ihnen, etwa weil die vereinbarten Anteile unter 100 % oder die Einzelbeträge unter dem Rechnungsbetrag liegen oder der Hauptzähler mehr misst als die Wohnungszähler. Angefallen ist er trotzdem für alle beteiligten Einheiten. Mietfuchs teilt ihn nach Wohnfläche und Tagen auf, auch auf ${u}.`,
  overlap: (u) => `Zwei Mietverhältnisse in derselben Wohnung überschneiden sich. Die Betriebskostenabrechnung bucht diese Tage bei beiden. Für die Steuer zählt die Wohnung an jedem Tag einmal, bei dem Mietverhältnis, das früher begann; für ${u} kann deshalb ein anderer Betrag gelten als der Anteil laut Abrechnung.`,
  otherYear: (u) => `Die Abrechnung dieser Kosten liegt nicht ganz im Steuerjahr, und ein Teil gehört zu einem früheren oder späteren Mietverhältnis in ${u}. Diesen Teil kürzt Mietfuchs mit der Quote des nächstgelegenen Jahres, in dem es bestand und eine Quote feststeht.`,
  sold: () => 'Die Betriebskostenabrechnung für die Zeit nach dem Verkauf sagt nichts über Ihre Besitzzeit. Gekürzt ist deshalb nach Wohnfläche und Tagen.',
  unread: () => 'Die Betriebskostenabrechnung hat diese Kosten nicht verteilt, etwa weil Zählerstände fehlen oder kein Verbrauch gemessen ist. Damit Sie nicht zu viel abziehen, kürzt Mietfuchs trotzdem, nach Wohnfläche und Tagen.',
  noQuantity: () => 'Für Ihre Besitzzeit gibt es nichts, wonach sich diese Kosten verteilen ließen, etwa keinen gemessenen Verbrauch. Damit Sie nicht zu viel abziehen, kürzt Mietfuchs trotzdem, nach Wohnfläche und Tagen.',
  missing: (u) => `Für ${u} fehlt eine Angabe, etwa der Zählerstand, die Personenzahl, der Miteigentumsanteil oder der Einzelbetrag. In der Betriebskostenabrechnung stehen dafür 0 €. Damit Sie nicht zu viel abziehen, kürzt Mietfuchs trotzdem, nach Wohnfläche und Tagen; gibt es einen Hauptzähler, zählt dessen Rest, bei Einzelbeträgen, was sie vom Rechnungsbetrag offen lassen.`,
  carried: (u) => `Für ${u} trägt der Mieter diese Kosten nicht nach der Abrechnung: Sie sind nicht vereinbart, stecken in Pauschale oder Miete, oder er erledigt die Arbeit selbst. Zur Wohnung gehören sie trotzdem; Mietfuchs nimmt den Anteil, den die Abrechnung dafür bei Ihnen führt.`,
  alongside: (u) => `Für ${u} stehen diese Kosten nicht oder nur für einen Teil des Jahres in der Betriebskostenabrechnung. Diesen Teil setzt Mietfuchs nach Wohnfläche und Tagen an, den Rest nach den Anteilen laut Abrechnung.`,
  agreed: (u) => `Für ${u} stehen diese Kosten nicht oder nur für einen Teil des Jahres in der Betriebskostenabrechnung. Diesen Teil setzt Mietfuchs nach dem vereinbarten Anteil und nach Tagen an.`,
  shifted: (u) => `Die Betriebskostenabrechnung legt auch Kosten einer Wohnung um, die nicht oder nur zeitweise dazugehört oder für die eine Angabe fehlt. Diesen Teil rechnet Mietfuchs nach Wohnfläche und Tagen heraus; für ${u} zählt deshalb ein anderer Betrag als der Anteil laut Abrechnung.`,
  residents: (u) => `Wohnte ein Mieter nach einer Zeit weiter in der Wohnung, in der Sie sie selbst nutzten oder sie nicht zur Abrechnung gehörte, zählt die Betriebskostenabrechnung diese Tage als Leerstand mit einer Person. Für die Steuer zählt Mietfuchs die wirklichen Bewohner; für ${u} gilt deshalb ein anderer Betrag als der Anteil laut Abrechnung.`,
  idle: (u) => `Beim Vorwegabzug für Gewerbe misst der Schlüssel ganz oder zeitweise auf der Seite von ${u} nichts, etwa weil dort kein Gerät dieser Art ist. Die Betriebskostenabrechnung lässt diesen Teil bei Ihnen. Mietfuchs rechnet ihn nach Wohnfläche und Tagen den Einheiten dieser Seite zu.`,
  unshared: (u) => `Zeitweise gehörte keine der Wohnungen zur Abrechnung, die den Rest des Hauptzählers tragen sollen; für diese Zeit trägt ihn dort niemand. Mietfuchs teilt ihn nach Wohnfläche und Tagen auf diese Wohnungen auf; für ${u} zählt deshalb mehr als der Anteil laut Abrechnung.`,
}
const reasonText = (reason: CutReason, unitName: string, descriptions: Iterable<string>): string =>
  `${[...new Set(descriptions)].map((d) => `„${d}“`).join(', ')}: ${CUT_REASONS[reason](unitName)} Das ist eine Auslegung.`
export type CheapRentCut = { cents: number; steps: CalcStep[] }

const pad = (n: number): string => String(n).padStart(2, '0')
const fmtCents = (cents: number): string => `${(cents / 100).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`
const fmtNum = (n: number): string => n.toLocaleString('de-DE', { maximumFractionDigits: 2 })
const fmtPct = (x: number): string => `${(x * 100).toLocaleString('de-DE', { maximumFractionDigits: 2 })} %`
// Die Quote in Prozent auf zwei Stellen **abgeschnitten** (Durchsicht S3): 49,999 % ist unter 50 % und soll nicht als
// „50 %“ dastehen. Die kleine Zugabe fängt Gleitkommareste wie 0,66 × 10.000 = 6.600,000…1 ab, nach unten wie oben.
const floor2 = (q: number): number => Math.floor(q * 10000 + 1e-9) / 100

// Das Soll der Zeile in der Besitzzeit: ihre Monate, ein angebrochener nach Tagen. `exactCents` ist die Summe ohne Runden.
type SollFields = Pick<RentLedgerRow, 'baseRentYearCents' | 'parkingRentYearCents' | 'prepaymentYearCents' | 'heatingPrepaymentYearCents' | 'flatRateYearCents'>
type LedgerMonth = RentLedgerRow['months'][number]
function sollWithin(row: RentLedgerRow, t: CheapTenancy, own: { start: string; end: string | null }, year: number, prepayments: boolean): SollFields & { exactCents: number } {
  const parts = row.months.map((m) => {
    const month = `${year}-${pad(m.month)}`
    const [all, inside] = [monthShare(t, month).days, monthShare(own, month).days]
    return { m, inside, all }
  })
  const sum = (of: (m: LedgerMonth) => number): number => parts.reduce((a, { m, inside, all }) => a + (all === 0 ? 0 : roundShare((of(m) * inside) / all)), 0)
  return {
    baseRentYearCents: sum((m) => m.baseRentCents), prepaymentYearCents: sum((m) => m.prepaymentCents), flatRateYearCents: sum((m) => m.flatRateCents),
    ...(row.parkingRentYearCents !== undefined ? { parkingRentYearCents: sum((m) => m.parkingRentCents ?? 0) } : {}),
    ...(row.heatingPrepaymentYearCents !== undefined ? { heatingPrepaymentYearCents: sum((m) => m.heatingPrepaymentCents ?? 0) } : {}),
    exactCents: parts.reduce((a, { m, inside, all }) => a + (all === 0 ? 0 : ((m.baseRentCents + (m.parkingRentCents ?? 0) + m.flatRateCents
      + (prepayments ? m.prepaymentCents + (m.heatingPrepaymentCents ?? 0) : 0)) * inside) / all), 0),
  }
}

const monthEnd = (day: string): string => lastDay(monthOf(day))
// Was in den Tagen `r` direkt gezahlt ist, nur aus Beträgen, die ab dem Monat `from` und vor dem Monat `before` beginnen
const directSince = (t: CheapTenancy, from: string, r: Span, year: number, before = '9999-12'): number => {
  const steps = t.directCharges ?? []
  return Array.from({ length: 12 }, (_, i) => `${year}-${pad(i + 1)}`).reduce((a, month) => {
    const valid = steps.reduce<string>((x, e) => (e.from <= month && e.from > x ? e.from : x), '')
    return a + (valid >= from && valid < before ? rateInMonth(steps, { start: r.from, end: r.to }, month) : 0)
  }, 0)
}

export function cheapRentOf(input: CheapRentInput): { report: CheapRentReport; cuts: Map<string, CheapRentCut> } | null {
  const { year } = input
  // Jede Wohnung, die nicht selbst genutzt wird, auch eine vermietete außerhalb der Abrechnungseinheit (Durchsicht K3):
  // Ob sie vermietet ist, sagen ihre Mietverhältnisse im Jahr, nicht das Kennzeichen der Abrechnung.
  // Mit Nutzungswechsel (#259): ausgenommen ist nur eine Wohnung, die an jedem Tag des Jahres selbstgenutzt ist.
  const from = yearStart(year)
  const to = `${year}-12-31`
  const checked = input.units.filter((u) => !selfUsedThroughout(u, from, to) && (u.localRents ?? []).length > 0)
  if (!input.units.some((u) => (u.localRents ?? []).length > 0)) return null
  const cuts = new Map<string, CheapRentCut>()
  if (!coversDate(estgCheapRent, yearStart(year))) return checked.length === 0 ? null : { report: { law: null, units: [] }, cuts }
  const version = estgCheapRent.versions.find((v) => (v.validFrom ?? '') <= from && (v.validTo ?? '9999') >= from)
  const limits = law(estgCheapRent, { period: { from, to } }, createLawLog())
  // Die Tage des Jahres, bei Kauf oder Verkauf nur die der Besitzzeit
  const owned = input.owned ?? { from, to }
  // Nach dem Verkauf sagt die Nutzung im Steuerjahr nichts mehr; welche Wohnung zählt, sagt das Blatt des letzten Jahres im Besitz.
  if (isEmptyWindow(owned)) return afterSale(input, checked, { split: limits.split, paid: limits.paid, cite: version?.source.cite ?? estgCheapRent.norm, text: estgCheapRent.describe(limits) })
  const ownedDays = spanDays(owned)
  const rowOf = new Map(input.ledgerRows.map((r) => [r.tenancyId, r]))

  // Je Wohnung die Mietverhältnisse des Jahres und daraus der entgeltliche Anteil.
  const units: WorkUnit[] = checked.map((u) => {
    const schedule = u.localRents ?? []
    const tenancies: CheapRentTenancy[] = []
    const splits: { tenancyId: string; tenantName: string; rate: number; days: number }[] = []
    let unpaid = 0
    const averaged: string[] = []
    for (const t of input.tenancies.filter((x) => x.unitId === u.id)) {
      const row = rowOf.get(t.id)
      if (!row) continue
      // Das Mietverhältnis in der Besitzzeit: Ein Beginn am Kauftag und einer davor ergeben dasselbe.
      // Ein leerer Auszug ('') ist offen, dieselbe Lesart wie in der Abrechnung (`tenancySpan`). Im Betrieb kommt '' nicht bis
      // hierher, readableDays.ts macht daraus beim Lesen „läuft“.
      const end = t.end === '' ? null : t.end
      const own = input.owned ? { start: t.start > owned.from ? t.start : owned.from, end: end !== null && end < owned.to ? end : owned.to } : { start: t.start, end }
      if (own.end !== null && own.end < own.start) continue
      const statement = input.statements?.find((s) => s.tenancyId === t.id && s.scope !== 'heating')
      const exact = input.owned ? sollWithin(row, t, own, year, statement === undefined) : null
      const soll = exact ?? row
      const missingMonths: number[] = []
      let comparisonCents = 0
      // Vom Mieter unmittelbar an Dritte gezahlte Kosten (#257): dieselbe Monatsregel wie die Staffeln.
      let directChargesCents = 0
      // Ortsüblich und unmittelbar Gezahltes ohne Runden im angebrochenen Monat, nur bei Kauf oder Verkauf
      let [comparisonExact, directExact] = [0, 0]
      for (let m = 1; m <= 12; m++) {
        const mm = `${year}-${pad(m)}`
        if (monthShare(own, mm).days === 0) continue
        if (!schedule.some((e) => e.from <= mm)) missingMonths.push(m)
        comparisonCents += rateInMonth(schedule, own, mm)
        directChargesCents += rateInMonth(t.directCharges ?? [], own, mm)
        const part = monthShare(own, mm).days / monthShare(t, mm).days
        comparisonExact += rateInMonth(schedule, t, mm) * part
        directExact += rateInMonth(t.directCharges ?? [], t, mm) * part
      }
      // Tage in einer Zeit der Eigennutzung zählen nicht (#259): Dort ist die Wohnung privat und nicht vermietet.
      const tFrom = own.start > from ? own.start : from
      const tTo = own.end !== null && own.end < to ? own.end : to
      // **Zeit ohne Umlagen aus der Abrechnung (#1423):** außerhalb der Abrechnung, und die Zeit danach, denn die Abrechnung bucht nur den
      // ersten vermieteten Abschnitt (#1452). Miete und ortsübliche Miete zählen weiter. Vereinbarte Vorauszahlungen zählen dort mit ihrem
      // Soll, wie bei einer Wohnung, die das ganze Jahr außerhalb ist. Ohne sie weiß Mietfuchs nicht, was der Mieter zahlt, und schätzt es
      // nicht; beantwortet ist es mit einem Betrag unter „Direkt gezahlte Kosten“, der in dieser Zeit beginnt (auch 0 €).
      const billed = statement ? input.billedDays?.(t.id) ?? null : null
      const held: Span | null = tFrom <= tTo ? { from: tFrom, to: tTo } : null
      const awayIn = (r: Span): readonly Span[] => (statement && input.billedDays ? minus(minus(r, union(usageRanges(u, 'eigen', r))), billed) : usageRanges(u, 'ausgenommen', r))
      const away = held === null || input.statements === null ? [] : awayIn(held)
      const sollIn = (r: Span): SollFields & { exactCents: number } => sollWithin(row, t, { start: r.from, end: r.to }, year, true)
      const awaySoll = away.map((r) => { const s = sollIn(r); return { r, prepaid: s.prepaymentYearCents + (s.heatingPrepaymentYearCents ?? 0), known: s } })
      const awayCharges = statement ? awaySoll.reduce((a, x) => a + x.prepaid, 0) : 0
      const chargesSource = statement ? 'settlement' as const : 'soll' as const
      const settledCharges = (statement ? (input.chargesOf ? input.chargesOf(statement) : statement.totalShareCents) : 0) + awayCharges
      const chargesCents = (statement ? roundShare(settledCharges) : soll.prepaymentYearCents + (soll.heatingPrepaymentYearCents ?? 0)) + soll.flatRateYearCents
      // Der Stellplatz als eigener Posten (#829) gehört zum Entgelt wie in einer Kaltmiete, die ihn einschließt; die
      // ortsübliche Miete ist dann die einer Wohnung mit Stellplatz (Auslegung, im Lexikon genannt).
      const entgeltCents = soll.baseRentYearCents + (soll.parkingRentYearCents ?? 0) + chargesCents + directChargesCents
      const days = daysIn(tenancySpan(own), { from, to }) - (tFrom <= tTo ? usageDays(u, tFrom, tTo).eigen : 0)
      const complete = missingMonths.length === 0 && comparisonCents > 0
      // In ganzen Cent verglichen, nicht über die Gleitkommaquote: 594 € von 900 € sind genau die Grenze. Bei Kauf oder Verkauf im
      // Jahr ohne Runden (#1330), dort fängt der kleine Abzug die Gleitkommareste.
      const entgeltExact = (exact?.exactCents ?? 0) + settledCharges + directExact
      // **Eine Quote für Einordnung, Anzeige und Kürzung** (#1438): Aus den Cent gerechnet, wich die Kürzung dort von der genannten Quote ab.
      const quote = complete ? (exact ? entgeltExact / comparisonExact : entgeltCents / comparisonCents) : null
      const below = (percent: number): boolean => (exact ? entgeltExact * 100 < percent * comparisonExact - 1e-3 : entgeltCents * 100 < percent * comparisonCents)
      // Beginnt die Zeit ohne Umlagen schon vor dem Kauf oder vor dem Jahr, gilt auch ein Betrag aus ihrem früheren Teil. Am Kauftag kann
      // die Wohnung schon wieder dazugehören: Dann zählt die ganze Zeit seit dem Wechsel (#1423).
      const begins = (r: Span): string => {
        if (r.from !== tFrom || t.start >= tFrom) return r.from
        const first = awayIn({ from: t.start > from ? t.start : from, to: r.to }).find((x) => x.to >= r.from)?.from ?? r.from
        return first === from ? usageRanges(u, 'ausgenommen', { from: t.start, to: r.to }).find((x) => x.to >= first && x.from <= first)?.from ?? first : first
      }
      const open = t.costModel !== undefined && t.costModel !== 'settlement' ? [] : awaySoll.filter((x) => x.prepaid === 0
        && !(t.directCharges ?? []).some((e) => e.from >= begins(x.r).slice(0, 7) && e.from <= x.r.to.slice(0, 7)))
      const unbilled = open.map(({ r }) => {
        // Der Monat, ab dem wieder die Abrechnung gilt: Bis dahin gilt ein Betrag für diese Zeit, danach liefe er weiter und zählte doppelt.
        const next = held !== null && r.to < held.to ? dayAfter(monthEnd(r.to)).slice(0, 7) : null
        return { ...r, ...(next !== null && next.startsWith(`${year}`) ? { until: next } : {}) }
      })
      // **Vorauszahlung und Eintrag für dieselbe Zeit:** Beide zählen, denn „direkt gezahlt“ heißt an Dritte und zusätzlich. Version 0.29.0 zählte
      // die Vorauszahlung in einer Zeit außerhalb nicht, wenn die Wohnung sonst dazugehörte; wer sie deshalb eingetragen hat, muss es erfahren.
      const twiceCents = awaySoll.reduce((a, x) => a + (x.prepaid > 0 && (begins(x.r) > t.start || (held !== null && x.r.to < held.to)) ? directSince(t, begins(x.r).slice(0, 7), x.r, year) : 0), 0)
      // **Ein Eintrag für eine Zeit ohne Umlagen läuft weiter**, bis ein neuer beginnt: Gilt wieder die Abrechnung, zählt er neben ihr. Ob der
      // Mieter wirklich weiter direkt zahlt, weiß Mietfuchs nicht; gerechnet wird wie eingetragen, und die Karte nennt den Betrag.
      const last = billed === null ? undefined : usageRanges(u, 'ausgenommen', { from: t.start, to: billed.from }).filter((x) => x.to < billed.from).at(-1)
      const afterReturn = billed === null || last === undefined ? 0 : (() => {
        // Im Jahr der Rückkehr bleibt auch die übrige Zeit ohne Umlagen.
        const until = `${last.to.slice(0, 4)}-12-31` < billed.from ? dayAfter(`${last.to.slice(0, 4)}-12-31`) : billed.from
        const own = clip({ from: billed.from, to: billed.to }, owned)
        return own === null ? 0 : directSince(t, last.from.slice(0, 7), own, year, until.slice(0, 7))
      })()
      // **Mehr als die ortsübliche Warmmiete abzüglich dessen, was für diese Zeit schon zählt, setzt Mietfuchs für die fehlenden Umlagen nie
      // an.** Bleibt die Quote auch damit unter der Grenze, wird gekürzt, und der Hinweis bleibt; sonst höbe ein einziger Tag die Kürzung auf.
      const missingMost = open.reduce((a, { r, known }) => {
        const span = { start: r.from, end: r.to }
        const months = Array.from({ length: 12 }, (_, i) => `${year}-${pad(i + 1)}`).filter((mm) => monthShare(span, mm).days > 0)
        return a + Math.max(0, months.reduce((b, mm) => b + rateInMonth(schedule, span, mm) - rateInMonth(t.directCharges ?? [], span, mm), 0) - known.exactCents)
      }, 0)
      // **Heizt der Mieter selbst**, fehlt sein Brennstoff, bis er eingetragen ist. Ein Betrag nur für eine Zeit ohne Umlagen sagt darüber für
      // die übrige Zeit nichts (Durchsicht): Beantwortet ist es dort mit einem Betrag, der zu ihrem Beginn schon gilt oder in ihr beginnt.
      // Der Betrag, der den für die Zeit ohne Umlagen beendet, zählt nur, wenn die übrige Zeit mit ihm anfängt.
      const heatingFrom = ((): string | null => {
        if (t.heatingModel !== 'selfSupply') return null
        const steps = t.directCharges ?? []
        const first = held === null ? undefined : minus(held, union([...away, ...usageRanges(u, 'eigen', held)]))[0]?.from.slice(0, 7)
        if (steps.length === 0) return first ?? tFrom.slice(0, 7)
        if (away.length === 0 || first === undefined) return null
        const ends = away.map((r) => dayAfter(monthEnd(r.to)).slice(0, 7))
        const elsewhere = steps.filter((e) => !away.some((r) => e.from >= begins(r).slice(0, 7) && e.from <= r.to.slice(0, 7)))
        return elsewhere.some((e) => e.from <= first || !ends.includes(e.from)) ? null : first
      })()
      const reaches = (percent: number): boolean => (exact ? !((entgeltExact + missingMost) * 100 < percent * comparisonExact - 1e-3) : !((entgeltCents + missingMost) * 100 < percent * comparisonCents))
      let verdict: CheapRentVerdict
      if (quote === null) verdict = 'incomplete'
      // Heizt der Mieter selbst und ist nichts eingetragen, fehlt der Teil, den er dem Versorger zahlt; mit Eintrag wird
      // normal gerechnet (Entscheidung in PR #422).
      else if (heatingFrom !== null && below(limits.paid)) verdict = 'lowerBound'
      else if (unbilled.length > 0 && ((below(limits.split) && reaches(limits.split)) || (below(limits.paid) && reaches(limits.paid)))) verdict = 'lowerBound'
      else if (below(limits.split)) verdict = 'split'
      else if (below(limits.paid)) verdict = 'forecast'
      else verdict = 'paid'
      // Je Monat Miete durch ortsübliche Miete: Ändert sie sich im Jahr und läge ein Abschnitt allein unter der Grenze, steht der Durchschnitt da.
      const monthly = Array.from({ length: 12 }, (_, i) => `${year}-${pad(i + 1)}`).flatMap((mm) => { const x = rateInMonth(schedule, own, mm); return x > 0 ? [rateInMonth(t.baseRents ?? [], own, mm) / x] : [] })
      const lowest = Math.min(...monthly)
      if (quote !== null && Math.max(...monthly) - lowest > 1e-3 && (quote + lowest - soll.baseRentYearCents / comparisonCents) * 100 < limits.paid) averaged.push(t.tenantName)
      if (verdict === 'split' && quote !== null) {
        const rate = 1 - Math.max(0, quote)
        unpaid += rate * days / ownedDays
        splits.push({ tenancyId: t.id, tenantName: t.tenantName, rate, days })
      }
      tenancies.push({
        tenancyId: t.id, tenantName: t.tenantName, days, baseRentCents: soll.baseRentYearCents,
        ...(soll.parkingRentYearCents !== undefined ? { parkingRentCents: soll.parkingRentYearCents } : {}), chargesCents, chargesSource,
        directChargesCents, entgeltCents, comparisonCents, quotePercent: quote === null ? null : floor2(quote), verdict, missingMonths,
        ...(awayCharges > 0 ? { prepaidOutsideCents: awayCharges } : {}),
        ...(twiceCents > 0 ? { directWithPrepaidCents: twiceCents } : {}),
        ...(afterReturn > 0 && billed !== null ? { directAfterReturn: { from: (billed.from > owned.from ? billed.from : owned.from).slice(0, 7), cents: afterReturn } } : {}),
        ...(verdict !== 'paid' && verdict !== 'incomplete' && unbilled.length > 0 ? { unbilled } : {}),
        ...(verdict === 'lowerBound' && heatingFrom !== null && away.length > 0 ? { heatingFrom } : {}),
      })
    }
    const sources = schedule.filter((e) => e.from <= `${year}-12` && !schedule.some((o) => o.from > e.from && o.from <= `${year}-01`))
    // Überschneiden sich zwei Mietverhältnisse (#204, ein Fehler der Erfassung), könnten die Tage zusammen mehr als das
    // Jahr ergeben; mehr als alles ist nicht unentgeltlich.
    unpaid = Math.min(1, unpaid)
    return { unitId: u.id, unitName: u.name, paidFactor: 1 - unpaid, gratuitousCents: 0, unallocated: [], tenancies, sources, unpaid, splits, ...(averaged.length > 0 ? { averaged: averagedText(averaged, input.owned !== undefined && input.owned !== null) } : {}) }
  })

  cutItems(input, units, year, ownedDays, cuts, (item, period) => (period && !period.partly
    ? [{ label: 'Zeitraum', value: `Die Abrechnung dieser Kosten geht vom ${germanDate(period.from)} bis ${germanDate(period.to)}. Gekürzt ist nach den Mietverhältnissen dieser Zeit.`, term: 'cheapRent' }]
    : input.owned || period
    ? [{ label: 'Besitzzeit', value: `Kauf oder Verkauf im ${period ? 'Zeitraum' : 'Jahr'}: Gerechnet ist mit der Zeit vom ${germanDate((period ?? owned).from)} bis ${germanDate((period ?? owned).to)}.${item.key === 'amounts' ? ' Ein Einzelbetrag gilt dabei für die Tage, an denen das Mietverhältnis läuft und die Wohnung vermietet ist; steht an der Position ein Leistungszeitraum, nur für dessen Tage.' : ''}`, term: 'cheapRent' }]
    : []))

  // Eine Karte nur für ein anderes Jahr steht da, wenn sie etwas sagt.
  const shown = units.filter((u) => checked.some((x) => x.id === u.unitId) || u.gratuitousCents !== 0 || u.notes !== undefined)
  if (shown.length === 0) return null
  for (const u of shown) if (u.averaged) u.notes = [u.averaged, ...u.notes ?? []]
  return {
    report: {
      law: { split: limits.split, paid: limits.paid, cite: version?.source.cite ?? estgCheapRent.norm, text: estgCheapRent.describe(limits) },
      units: shown.map(({ unpaid: _, splits: __, averaged: ___, ...u }) => u),
      ...(input.owned ? { owned } : {}),
    },
    cuts,
  }
}

const averagedText = (names: readonly string[], owned: boolean): string => `Die Miete oder die ortsübliche Miete hat sich im Jahr geändert (${names.join(', ')}). Die Quote ist der Durchschnitt der vermieteten Zeit ${owned ? 'in Ihrer Besitzzeit' : 'im Jahr'}, nicht der einzelnen Zeiträume. Das ist eine Auslegung.`

type AsideKind = Placed['asideKind'] | NonNullable<Placed['idle']>['kind']
const ASIDE_TEXT: Record<AsideKind, (name: string) => string> = {
  carried: (name) => `Anteil ${name}, den laut Abrechnung Sie tragen,`,
  later: (name) => `nach demselben Schlüssel für die übrige Zeit von ${name}`,
  aloof: (name) => `Anteil ${name}, dessen Wohnung oder Zimmer an der Position nicht teilnimmt,`,
  idle: (name) => `Anteil ${name} an der Zeit, in der auf dieser Seite des Vorwegabzugs niemand etwas trägt,`,
  nobody: (name) => `Anteil ${name} an der Zeit, in der der Schlüssel für niemanden etwas misst,`,
  side: (name) => `Anteil ${name} nach dem Vorwegabzug für Gewerbe,`,
  measured: (name) => `gemessener Verbrauch in der übrigen Zeit von ${name}`,
}
const asideText = (cents: number, t: { tenantName: string; rate: number }, kind: AsideKind): string => `${fmtCents(roundShare(cents))} ${ASIDE_TEXT[kind](t.tenantName)} × ${fmtPct(t.rate)}`

// **Mietverhältnisse, die im Zeitraum einer Abrechnung bestanden, aber nicht im Steuerjahr (#1604):** Ihr Anteil gehört zu den Kosten dieses Jahres, eine
// Quote haben sie nur in einem anderen. Es zählt das nächstgelegene Jahr des Zeitraums, in dem sie bestanden und eine Quote feststeht (Auslegung).
// `open`: In keinem steht eine fest; der Anteil bleibt ungekürzt, und Karte und Rechenweg sagen es.
type OtherYear = { unitId: string; tenancyId: string; split?: Split; open?: string }
function otherYears(input: CheapRentInput, units: readonly WorkUnit[]): (period: Span) => OtherYear[] {
  const quoted = new Set(units.flatMap((u) => u.tenancies.map((t) => t.tenancyId)))
  const known = new Map<string, OtherYear | null | 'unknown'>()
  // `null`: nichts zu kürzen; `unknown`: Dort steht keine Quote fest.
  const quoteIn = (t: CheapTenancy, year: number): OtherYear | null | 'unknown' => {
    const key = `${t.id}|${year}`
    const before = known.get(key)
    if (before !== undefined) return before
    const report = input.quotesOf?.(year)
    // Vor 2012 gab es keine solche Regel; ohne Bericht fragt der Aufrufer nach keinem anderen Jahr.
    const quote = report?.law == null ? undefined : report.units.find((u) => u.unitId === t.unitId)?.tenancies.find((x) => x.tenancyId === t.id)
    const found = report?.law == null ? null
      : quote === undefined || quote.verdict === 'incomplete' || quote.verdict === 'lowerBound' ? 'unknown' as const
      : quote.verdict !== 'split' ? null
      : { unitId: t.unitId, tenancyId: t.id, split: { tenancyId: t.id, tenantName: t.tenantName, rate: 1 - Math.max(0, quote.entgeltCents / quote.comparisonCents), days: 0, earlier: { year, quotePercent: quote.quotePercent } } }
    known.set(key, found)
    return found
  }
  return (period) => input.tenancies.flatMap((t): OtherYear[] => {
    if (quoted.has(t.id) || !input.units.some((u) => u.id === t.unitId && (u.localRents ?? []).length > 0)) return []
    const held = clip(tenancySpan(t), period)
    if (held === null) return []
    const [first, last] = [Number(held.from.slice(0, 4)), Number(held.to.slice(0, 4))]
    const years = Array.from({ length: last - first + 1 }, (_, i) => first + i).filter((y) => y !== input.year).sort((a, b) => Math.abs(a - input.year) - Math.abs(b - input.year))
    if (years[0] === undefined) return []
    for (const y of years) { const found = quoteIn(t, y); if (found !== 'unknown') return found === null ? [] : [found] }
    return [{ unitId: t.unitId, tenancyId: t.id, open: `Für ${t.tenantName} steht in der Anlage V ${years[0]} keine Quote fest, etwa weil dort die ortsübliche Miete oder die Umlagen fehlen. Der Anteil an Kosten, deren Abrechnung nicht ganz im Steuerjahr liegt, bleibt deshalb ungekürzt, und Sie ziehen womöglich zu viel ab. Bitte ergänzen Sie die Angabe für ${years[0]}.` }]
  })
}

// **Mietverhältnisse, die auch im Steuerjahr bestehen:** Es bleibt bei der Quote des Steuerjahrs (`quoteYear`), denn § 21 Abs. 2 EStG bestimmt sie je
// Veranlagungszeitraum, und die Kosten zählen im Jahr der Zahlung (§ 11 EStG; Auslegung). Stand im Jahr der Kosten eine andere Quote fest, nennt ein Hinweis den
// anderen Betrag (#1604). Reicht der Zeitraum in mehrere Jahre, zählen deren Tage; ein Jahr ohne feststehende Quote rechnet mit der des Steuerjahrs.
type OtherQuote = { unitId: string; tenancyId: string; tenantName: string; delta: number; high: boolean; text: string }
// Ab diesem Unterschied der Jahressumme einer Wohnung steht der Hinweis auf der Karte und im Druck. Schon andere Umlagen verschieben die Quote jedes Jahr ein
// wenig; Unterschiede von Cent bis wenigen Euro verdeckten dort die wichtigen Hinweise. Der Rechenweg jeder Position nennt auch sie.
const OTHER_QUOTE_CARD_CENTS = 1000
// Was der Hinweis in Rechenweg und Karte gemeinsam sagt. Bei Gutschriften sind die Beträge negativ: Zu viel abgezogen ist, wo mehr unentgeltlich wäre, mit Vorzeichen.
function otherQuoteText(what: string, quotes: readonly OtherQuote[], quoteYear: number, other: number, booked: number, where: string): string {
  // Hat die Quote die Grenze zur Kürzung überschritten, fällt sie ganz weg; das sagt der Satz ausdrücklich.
  const names = [...new Set(quotes.map((x) => x.tenancyId))]
  const high = [...new Map(quotes.filter((x) => x.high && x.delta > 0).map((x) => [x.tenancyId, x.tenantName])).values()]
  return `${what} entfallen ganz oder teilweise auf ein anderes Jahr, und dort galt eine andere Quote: ${[...new Set(quotes.map((x) => x.text))].join('; ')}. Mietfuchs rechnet mit der Quote aus ${quoteYear}, weil sie je Steuerjahr gilt; das ist eine Auslegung. Mit der Quote des Jahres, auf das die Kosten entfallen, wären ${where}${fmtCents(other)} statt ${fmtCents(booked)} unentgeltlich.${high.length > 0 ? ` Im Jahr ${quoteYear} ist die Quote so hoch, dass Mietfuchs für ${names.length === 1 ? 'dieses Mietverhältnis' : andList(high)} nichts kürzt.` : ''}${other > booked ? ' Sie ziehen womöglich zu viel ab.' : ''} Bitte klären Sie das mit Ihrem Steuerberater.`
}
function otherQuotes(input: CheapRentInput, units: readonly WorkUnit[], quoteYear: number, period: Span): OtherQuote[] {
  const settled = (q: CheapRentTenancy | undefined): q is CheapRentTenancy => q !== undefined && q.comparisonCents > 0 && q.verdict !== 'incomplete' && q.verdict !== 'lowerBound'
  const rateOf = (q: CheapRentTenancy): number => (q.verdict === 'split' ? 1 - Math.max(0, q.entgeltCents / q.comparisonCents) : 0)
  const percent = (q: CheapRentTenancy): string => fmtPct((q.quotePercent ?? floor2(q.entgeltCents / q.comparisonCents)) / 100)
  return units.flatMap((u) => u.tenancies.flatMap((own): OtherQuote[] => {
    const t = input.tenancies.find((x) => x.id === own.tenancyId)
    const held = t === undefined ? null : clip(tenancySpan(t), period)
    if (held === null || !settled(own)) return []
    const [first, last] = [Number(held.from.slice(0, 4)), Number(held.to.slice(0, 4))]
    const found = Array.from({ length: last - first + 1 }, (_, i) => first + i).flatMap((y) => {
      const report = y === quoteYear ? null : input.quotesOf?.(y)
      const quote = report?.law == null ? undefined : report.units.find((x) => x.unitId === u.unitId)?.tenancies.find((x) => x.tenancyId === own.tenancyId)
      const delta = settled(quote) ? ((rateOf(quote) - rateOf(own)) * daysIn(held, { from: yearStart(y), to: `${y}-12-31` })) / spanDays(held) : 0
      return settled(quote) && delta !== 0 ? [{ delta, text: `${y} ${percent(quote)}` }] : []
    })
    return found.length === 0 ? [] : [{ unitId: u.unitId, tenancyId: own.tenancyId, tenantName: own.tenantName, delta: found.reduce((a, x) => a + x.delta, 0), high: own.verdict !== 'split', text: `${own.tenantName} ${found.map((x) => x.text).join(' und ')} statt ${percent(own)} im Jahr ${quoteYear}` }]
  }))
}

function cutItems(input: CheapRentInput, units: WorkUnit[], quoteYear: number, ownedDays: number, cuts: Map<string, CheapRentCut>, notes: (item: CheapItem, period: PlacedItem['period'], fromOther: boolean) => CalcStep[]): void {
  // Die Kürzung je Position. Umlagefähiges, das die Abrechnung dem Mietverhältnis zubucht: sein Anteil laut Abrechnung ×
  // (1 − Quote); der Anteil deckt schon nur seine Tage (Durchsicht S1: Einzelbeträge, Verbrauch, Personen folgen so ihrem
  // Schlüssel). Sonst: Betrag × Gewicht der Wohnung (direkt 1, sonst Fläche) × (1 − Quote) × Tage / Tage des Jahres.
  const inYear: readonly WorkUnit[] = units.filter((u) => u.unpaid > 0)
  const others = otherYears(input, units)
  const openNotes = new Map<WorkUnit, Set<string>>()
  // Je Wohnung die Positionen, die mit der Quote ihres Jahres anders gekürzt wären, und beide Summen
  const differs = new Map<WorkUnit, { items: string[]; quotes: OtherQuote[]; other: number; booked: number }>()
  const partOf = (p: Placed, item: CheapItem): number => p.share + p.aside + (p.rest ?? 0) + p.area * item.amountCents
  const said = new Map<WorkUnit, Map<CutReason, string[]>>()
  // Was von der Kürzung einer Wohnung auf ein Mietverhältnis eines anderen Jahres entfällt
  const earlier = new Map<WorkUnit, Map<Split, number>>()
  const cutOf = (placed: PlacedItem | null, item: CheapItem, splits: readonly Split[]): number => splits.reduce((a, t) => {
    const p = placed?.of.get(t.tenancyId)
    return p === undefined ? a : a + partOf(p, item) * t.rate
  }, 0)
  for (const item of input.items) {
    const usual = input.placed?.(item.id) ?? null
    const elsewhere = usual?.period ? others(usual.period) : []
    // Wer im Steuerjahr nicht bestand, hat dort keine Karte; seine Wohnung bekommt eine, sobald von ihm etwas zu kürzen ist.
    const cardOf = (unitId: string): WorkUnit => {
      const own = units.find((x) => x.unitId === unitId)
      if (own !== undefined) return own
      const made: WorkUnit = { unitId, unitName: input.units.find((x) => x.id === unitId)?.name ?? '', paidFactor: 1, gratuitousCents: 0, unallocated: [], tenancies: [], sources: [], unpaid: 0, splits: [] }
      units.push(made)
      return made
    }
    const reduced = elsewhere.length === 0 ? inYear : [...new Set([...inYear, ...elsewhere.flatMap((x) => (x.split ? [cardOf(x.unitId)] : []))])]
    const open: string[] = []
    for (const x of elsewhere) {
      const p = usual?.of.get(x.tenancyId)
      if (x.open === undefined || p === undefined || roundShare(partOf(p, item)) === 0) continue
      open.push(x.open)
      openNotes.set(cardOf(x.unitId), (openNotes.get(cardOf(x.unitId)) ?? new Set()).add(x.open))
    }
    const openSteps = open.map((value) => ({ label: 'Hinweis', value, term: 'cheapRent' as const }))
    const splitsOf = (u: WorkUnit): readonly Split[] => (elsewhere.length === 0 ? u.splits : [...u.splits, ...elsewhere.flatMap((x) => (x.unitId === u.unitId && x.split ? [x.split] : []))])
    const all = reduced.flatMap(splitsOf)
    const raws: { unit: WorkUnit; raw: number; why: string; leer: boolean; settled?: true }[] = []
    const reasons = new Map<WorkUnit, CutReason>()
    // Dass der Mieter die Kosten nicht trägt, steht neben jedem anderen Grund.
    const carried = new Set<WorkUnit>()
    // Ebenso, dass ein Teil am nicht umgelegten Rest dazukommt
    const rested = new Set<WorkUnit>()
    // Ebenso, dass ein Teil zu einem Mietverhältnis eines anderen Jahres gehört
    const fromOther = new Set<WorkUnit>()
    const reasonsOf = (u: WorkUnit): CutReason[] => { const own = reasons.get(u); return [...(own === undefined ? [] : [own]), ...(carried.has(u) ? ['carried' as const] : []), ...(rested.has(u) ? ['rest' as const] : []), ...(fromOther.has(u) ? ['otherYear' as const] : [])] }
    // Wohnungen, von denen ein Teil nach Fläche dazukommt, während die Abrechnung die Position kennt
    const beside = new Set<WorkUnit>()
    const filled = usual === null ? null : input.placed?.(item.id, new Set(all.map((t) => t.tenancyId))) ?? null
    // Was nach Fläche an die eine Wohnung geht, fehlt auch einer anderen gekürzten. Dadurch darf die Kürzung zusammen nie sinken.
    const placed = filled !== null && Math.abs(cutOf(filled, item, all)) >= Math.abs(cutOf(usual, item, all)) ? filled : usual
    for (const u of reduced) {
      const unit = input.units.find((x) => x.id === u.unitId)
      if (!unit) continue
      const splits = splitsOf(u)
      const period = placed?.period
      const daysOf = (t: Split): number => { const own = input.tenancies.find((x) => x.id === t.tenancyId); return period === undefined || own === undefined ? t.days : daysIn(tenancySpan(own), period) }
      const leer = splits.reduce((a, t) => a + daysOf(t), 0) < (period === undefined ? ownedDays : spanDays(period))
      // Keines der gekürzten Mietverhältnisse bestand im Zeitraum dieser Abrechnung.
      if (period !== undefined && splits.every((t) => daysOf(t) === 0)) continue
      // Der Anteil an der Zeit, der nach Fläche geht, mal der Kürzung; `real` mit dem Rest der Abrechnung, wo eine Angabe fehlt
      let [byArea, real, full, known] = [placed === null ? u.unpaid : 0, 0, 0, false]
      for (const t of splits) {
        const p = placed?.of.get(t.tenancyId)
        if (placed === null) continue
        if (!p) continue
        known = true
        if (elsewhere.some((x) => x.split === t) && roundShare(partOf(p, item)) !== 0) fromOther.add(u)
        if (p.share) {
          const compare = p.compare ?? p.said
          const same = !placed.moved || roundShare(p.share) === roundShare(compare)
          raws.push({ unit: u, raw: (roundShare(p.share) === roundShare(p.said) ? p.said : p.share) * t.rate, why: `${fmtCents(roundShare(p.share))}${same ? '' : ` statt ${fmtCents(roundShare(compare))}`} Anteil ${t.tenantName} laut Abrechnung × ${fmtPct(t.rate)}`, leer: false, settled: true })
          if (!same) reasons.set(u, placed.reason ?? 'shifted')
        }
        // Was auf eine Zeit ohne Menge entfällt, steht für sich, damit gemessener Verbrauch nicht so heißt (#1589).
        for (const [cents, kind] of [[p.aside - (p.idle?.cents ?? 0), p.asideKind], ...(p.idle ? [[p.idle.cents, p.idle.kind] as const] : [])] as const) {
          if (roundShare(cents) === 0) continue
          raws.push({ unit: u, raw: cents * t.rate, why: asideText(cents, t, kind), leer: false, settled: true })
          if (kind === 'carried') carried.add(u)
          if (kind === 'idle' || kind === 'side' || kind === 'nobody') reasons.set(u, kind)
        }
        if (p.rest !== undefined && roundShare(p.rest) !== 0) {
          raws.push({ unit: u, raw: p.rest * t.rate, why: `${fmtCents(roundShare(p.rest))} Anteil ${t.tenantName} am nicht umgelegten Rest, nach Wohnfläche und Tagen, × ${fmtPct(t.rate)}`, leer: false, settled: true })
          rested.add(u)
        }
        byArea += p.nominal * t.rate
        real += p.area * t.rate
        full += p.area
        if (placed.all && !p.silent) reasons.set(u, period?.later ? 'sold' : placed.all === 'undistributed' && item.key === 'meter' ? 'unread' : placed.all)
        else if (p.missing) reasons.set(u, 'missing')
      }
      if (item.key === 'direct' && item.directUnitId) {
        const rate = placed === null ? Math.min(1, byArea) : byArea
        if (item.directUnitId === unit.id && rate > 0) raws.push({ unit: u, raw: item.amountCents * rate, why: `${fmtCents(item.amountCents)} direkt ${unit.name} × ${fmtPct(rate)}`, leer })
        continue
      }
      const participants = participantsOf(item)
      const affected = participants ? input.units.filter((x) => participants.includes(x.id)) : input.units
      if (!affected.some((x) => x.id === unit.id)) continue
      // Eine fehlende Fläche zählt nach Verbrauch mit der durchschnittlichen der übrigen (`estimatedAreas`, #1609).
      const sizeOf = (x: { id: string; areaM2: number }): number => placed?.sizes?.get(x.id) ?? (x.areaM2 || 0)
      const area = affected.reduce((a, x) => a + sizeOf(x), 0)
      const agreed = placed?.agreed ? agreedPortion(item, unit.id) : null
      if (agreed === null && (!(sizeOf(unit) > 0) || !(area > 0))) {
        if (placed === null || !known) u.unallocated.push({ costItemId: item.id, description: item.description })
        // Keine der Einheiten, unter denen dieser Teil aufgeht, hat eine Fläche: zu gleichen Teilen (#1502)
        else if (real > 0) {
          raws.push({ unit: u, raw: item.amountCents * real, why: `${fmtCents(roundShare(item.amountCents * full))} zu gleichen Teilen, ohne eingetragene Fläche (${unit.name}) × ${fmtPct(full === 0 ? 0 : real / full)}`, leer })
          if (!placed.all) beside.add(u)
        }
        continue
      }
      if (byArea === 0) continue
      const portion = agreed ?? sizeOf(unit) / area
      const rate = placed === null ? Math.min(1, byArea) : byArea / portion
      const raw = placed === null ? item.amountCents * portion * rate : item.amountCents * real
      // Vereinbarte Anteile sagen selbst, was auf die Wohnung entfällt, auch wenn die Abrechnung sie nicht oder nicht ganz kennt.
      const what = agreed === null ? `${fmtNum(sizeOf(unit))}/${fmtNum(area)} m² (${unit.name})` : `${fmtPct(agreed)} vereinbarter Anteil (${unit.name})`
      const factor = Math.abs(raw - item.amountCents * portion * rate) > 1 ? ` × ${fmtPct(real / byArea)} (${real < byArea ? 'nur dieser Teil ist übrig' : 'mit dem Teil, den die Abrechnung keiner Wohnung zuordnet'})` : ''
      if (placed?.sided) raws.push({ unit: u, raw, why: `${fmtCents(roundShare(item.amountCents * full))} nach Fläche und Tagen auf dieser Seite des Vorwegabzugs für Gewerbe (${unit.name}) × ${fmtPct(full === 0 ? 0 : real / full)}`, leer })
      else raws.push({ unit: u, raw, why: `${fmtCents(item.amountCents)} × ${what} × ${fmtPct(rate)}${factor}`, leer })
      if (placed !== null && !placed.all) {
        beside.add(u)
        if (agreed !== null) reasons.set(u, 'agreed')
      }
    }
    const deductible = input.deductible(item.id) ?? item.amountCents
    const clamped = (raw: number): number => { const c = roundShare(raw); return deductible >= 0 ? Math.min(Math.max(c, 0), deductible) : Math.max(Math.min(c, 0), deductible) }
    const total = raws.reduce((a, r) => a + r.raw, 0)
    const cents = clamped(total)
    const differing = placed?.period === undefined ? [] : otherQuotes(input, units, quoteYear, placed.period).flatMap((x) => {
      const p = placed.of.get(x.tenancyId)
      const raw = p === undefined ? 0 : partOf(p, item) * x.delta
      return roundShare(raw) === 0 ? [] : [{ ...x, raw }]
    })
    const whole = differing.reduce((a, x) => a + x.raw, total)
    const otherCents = clamped(whole)
    const hinted: WorkUnit[] = []
    if (otherCents !== cents) {
      openSteps.push({ label: 'Hinweis', value: otherQuoteText(`„${item.description}“: Diese Kosten`, differing, quoteYear, otherCents, cents, ''), term: 'cheapRent' as const })
      // Endet die Kürzung am abziehbaren Teil, schrumpft jeder Anteil im selben Verhältnis.
      const scale = otherCents === roundShare(whole) ? 1 : otherCents / whole
      for (const u of units) {
        const quotes = differing.filter((x) => x.unitId === u.unitId)
        if (quotes.length === 0) continue
        const raw = raws.reduce((a, r) => a + (r.unit === u ? r.raw : 0), 0) + quotes.reduce((a, x) => a + x.raw, 0)
        const sums = differs.get(u) ?? { items: [], quotes: [], other: 0, booked: 0 }
        differs.set(u, { ...sums, items: [...sums.items, item.description], quotes: [...sums.quotes, ...quotes], other: sums.other + roundShare(raw * scale) })
        hinted.push(u)
      }
    }
    if (raws.length === 0) { if (openSteps.length > 0) cuts.set(item.id, { cents: 0, steps: openSteps }); continue }
    if (raws.some((r) => r.settled) && raws.some((r) => !r.settled)) for (const u of beside) {
      const reason = reasons.get(u)
      if (reason === undefined || reason === 'shifted') reasons.set(u, 'alongside')
    }
    if (cents === 0) { if (openSteps.length > 0) cuts.set(item.id, { cents: 0, steps: openSteps }); continue }
    for (const unit of new Set(raws.map((r) => r.unit))) {
      for (const reason of reasonsOf(unit)) {
        const list = said.get(unit) ?? new Map<CutReason, string[]>()
        said.set(unit, list)
        list.set(reason, [...list.get(reason) ?? [], item.description])
      }
    }
    // Auf die Wohnungen nach ihrem Anteil, der Rest an die letzte; nur für die Summe je Wohnung.
    let left = cents
    const perUnit = new Map<WorkUnit, number>()
    raws.forEach((r, i) => {
      const part = i === raws.length - 1 ? left : roundShare(cents * r.raw / total)
      r.unit.gratuitousCents += part
      left -= part
      perUnit.set(r.unit, (perUnit.get(r.unit) ?? 0) + part)
    })
    for (const u of hinted) { const sums = differs.get(u); if (sums) sums.booked += perUnit.get(u) ?? 0 }
    for (const u of fromOther) {
      const partsOf = splitsOf(u).map((t) => { const p = placed?.of.get(t.tenancyId); return { t, raw: p === undefined ? 0 : partOf(p, item) * t.rate } })
      const whole = partsOf.reduce((a, x) => a + x.raw, 0)
      const list = earlier.get(u) ?? new Map<Split, number>()
      earlier.set(u, list)
      if (whole !== 0) for (const { t, raw } of partsOf) if (t.earlier) list.set(t, (list.get(t) ?? 0) + ((perUnit.get(u) ?? 0) * raw) / whole)
    }
    cuts.set(item.id, {
      cents,
      steps: [
        // Ein Teil, von dem nichts übrig bleibt, erklärt nichts
        ...raws.filter((r) => roundShare(r.raw) !== 0).map((r) => ({ label: 'Verbilligte Vermietung', value: `${r.why} = ${fmtCents(roundShare(r.raw))} unentgeltlich (§ 21 Abs. 2 EStG)`, term: 'cheapRent' as const })),
        ...[...new Set(raws.flatMap((r) => reasonsOf(r.unit).map((reason) => reasonText(reason, r.unit.unitName, [item.description]))))].map((value) => ({ label: 'Hinweis', value, term: 'cheapRent' as const })),
        ...(raws.some((r) => r.leer) ? [{ label: 'Hinweis', value: 'Tage ohne verbilligtes Mietverhältnis, auch Leerstand, zählen als entgeltlich; das ist eine Auslegung von Mietfuchs.', term: 'cheapRent' as const }] : []),
        ...[...new Set(raws.flatMap((r) => r.unit.averaged ?? []))].map((value) => ({ label: 'Hinweis', value, term: 'cheapRent' as const })),
        ...openSteps,
        ...notes(item, placed?.period, fromOther.size > 0),
        { label: 'unentgeltlicher Teil, nicht abziehbar', value: fmtCents(cents), term: 'cheapRent' as const },
      ],
    })
  }
  for (const [unit, list] of said) unit.notes = [...list].map(([reason, descriptions]) => reasonText(reason, unit.unitName, descriptions))
  for (const [unit, list] of earlier) {
    const rows = [...list].flatMap(([t, cents]) => (t.earlier === undefined || roundShare(cents) === 0 ? [] : [{ tenancyId: t.tenancyId, tenantName: t.tenantName, year: t.earlier.year, quotePercent: t.earlier.quotePercent, gratuitousCents: roundShare(cents) }]))
    if (rows.length > 0) unit.earlier = rows
  }
  for (const [unit, { items, quotes, other, booked }] of differs) {
    if (Math.abs(other - booked) < OTHER_QUOTE_CARD_CENTS) continue
    const text = otherQuoteText(`${[...new Set(items)].map((d) => `„${d}“`).join(', ')}: Diese Kosten`, quotes, quoteYear, other, booked, 'für diese Wohnung ')
    openNotes.set(unit, (openNotes.get(unit) ?? new Set()).add(text))
  }
  for (const [unit, list] of openNotes) unit.notes = [...unit.notes ?? [], ...list]
}

// Kein Tag im Besitz (verkauft am 01.01. oder früher, #1161): Die Kosten gehören zur Vermietung davor und werden mit dem
// entgeltlichen Anteil jenes Jahres gekürzt, Umlagefähiges nach dem Schlüssel seiner Abrechnung in der Besitzzeit (#1604), also wie bei Zahlung vor dem Verkauf. Fehlt er, bleibt es ungekürzt, und der Bericht sagt es (`quoteYear: null`).
function afterSale(input: CheapRentInput, rented: readonly CheapUnit[], law: NonNullable<CheapRentReport['law']>): { report: CheapRentReport; cuts: Map<string, CheapRentCut> } | null {
  const cuts = new Map<string, CheapRentCut>()
  const last = input.lastOwned
  const units = input.units.filter((u) => (u.localRents ?? []).length > 0).map((u): WorkUnit => {
    const before = last?.units.find((x) => x.unitId === u.id)
    const unpaid = before ? 1 - before.paidFactor : 0
    return {
      unitId: u.id, unitName: u.name, paidFactor: 1 - unpaid, gratuitousCents: 0, unallocated: [], tenancies: before?.tenancies ?? [], sources: before?.sources ?? [],
      unpaid, // Ohne Abrechnung zählt `unpaid`, die Tage braucht dann niemand.
      splits: (before?.tenancies ?? []).flatMap((t) => (t.verdict === 'split' ? [{ tenancyId: t.tenancyId, tenantName: t.tenantName, rate: 1 - Math.max(0, t.entgeltCents / t.comparisonCents), days: 1 }] : [])),
    }
  })
  const quoted = last ? `Gekürzt ist mit der Quote aus ${last.year}, dem letzten Jahr Ihres Besitzes` : 'Eine Quote aus dem letzten Jahr Ihres Besitzes gibt es nicht'
  cutItems(input, units, last?.year ?? input.year, 1, cuts, (_, period, fromOther) => [{ label: 'Besitzzeit', value: `Das Objekt war schon verkauft oder übertragen. ${period ? `Gerechnet ist ${period.later ? '' : 'nach der Abrechnung dieser Kosten '}mit der Zeit vom ${germanDate(period.from)} bis ${germanDate(period.to)}. ` : ''}${quoted}${fromOther ? '; für ein Mietverhältnis, das es dann nicht mehr gab, gilt die seines Jahres' : ''}. Das ist eine Auslegung von Mietfuchs.`, term: 'cheapRent' }])
  // Eine durchgehend selbst genutzte Wohnung ohne Mietverhältnis und ohne Aussage bekommt keine leere Karte.
  const shown = units.filter((u) => rented.some((x) => x.id === u.unitId) || u.tenancies.length > 0 || u.gratuitousCents !== 0 || u.earlier !== undefined || u.notes !== undefined)
  return shown.length === 0 ? null : { report: { law, units: shown.map(({ unpaid: _, splits: __, ...u }) => u), quoteYear: last?.year ?? null }, cuts }
}
