// Ablesungen eines Zählers: Segmente, Verbrauch im Zeitraum, Tagesabdeckung (Schritt 7 des Umbaus, #1344). Ohne Zustand
// außer den beiden Speichern für eingefrorene Listen; bindet calc.ts nicht ein.
import { dayAfter, dayBefore, dayNumber } from '../../../shared/time/day.ts'
import { cut, days as spanDays, minus, union, type Span, type Spans } from '../../../shared/time/span.ts'
import { orderReadings } from '../../../shared/readingOrder.ts'
import { unitScale, type UnitScale } from '../../../shared/meterUnits.ts'
import type { Notice, NoticeSubject } from '../../../shared/types.ts'
import { compareText } from '../apportion.ts'
import { TODO } from '../noticeParts.ts'
import type { SnapshotMeter, SnapshotReading, SnapshotUnit } from '../snapshot.ts'
import { fmtDay, makeNotice, type NoticeCode } from './notices.ts'

const NF_MAX3 = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 3 })

// Rundung einer Ablesung (drei Nachkommastellen, wie `fmtMeter` zeigt), Grenze der Warnung `meter.sub-exceeds-main`
// bei ganz gemessenen Wohnungen (Durchsicht K3)
export const READING_ROUNDING = 0.001
// Zählerstände haben mehr Nachkommastellen als Geld: Ein Wasserzähler zeigt drei. Mit `fmtNum`
// (zwei Stellen) meldete die Warnung unten bei 150,001 gegen 150,004 einen „Unterschied von 0“
// und widerspräche sich damit selbst.
export function fmtMeter(n: number): string {
  return NF_MAX3.format(n)
}

const meterSubject = (reading: SnapshotReading): NoticeSubject => ({ kind: 'meter', id: reading.meterId })

export type MeterSegment = { from: string, to: string, delta: number, days: number }

// Ablesungen eines Zählers → Verbrauchssegmente zwischen aufeinanderfolgenden Ablesungen.
// Konvention: eine Ablesung gilt zum Tagesende ihres Datums. Bei Zählerwechsel trägt die
// Ablesung replacement=true: oldEndValue = Endstand des alten Geräts, value = Startstand des neuen.
export function meterSegments(readings: SnapshotReading[]): { segments: MeterSegment[], notices: Notice[], warnings: string[] } {
  // Nach dem Tag; mehrere Zählerwechsel eines Tages in der Reihenfolge, in der ihre Stände aneinander anschließen (#1361).
  const sorted = orderReadings(readings)
  const segments: MeterSegment[] = []
  const notices: Notice[] = []
  const warn = (code: NoticeCode, text: string, subject?: NoticeSubject) => notices.push(makeNotice(code, text, subject))
  // Je Tag die Menge, die zwischen Ablesungen desselben Tages herausfällt (#69, unten begründet).
  const lostPerDay = new Map<string, number>()
  for (let i = 1; i < sorted.length; i++) {
    const r0 = sorted[i - 1]
    const r1 = sorted[i]
    // **Ein Zählerwechsel ohne Endstand des alten Geräts ist keine Angabe, sondern eine Lücke**
    // (#83). Er wird mit `replacement` gekennzeichnet, und der letzte Stand des alten Geräts
    // steht in `oldEndValue`. Fehlt das Feld, las ein `?? 0` es als Null, und aus einem
    // Zählerstand von 980 wurde ein Segment von minus 980; gemessen ergab das einen
    // Jahresverbrauch von minus 910. Das ist nicht bloß eine falsche Zahl: Beim
    // Verbrauchsschlüssel geht sie in die Verteilbasis ein und verschiebt die Anteile aller
    // Mieter, ohne dass irgendwo etwas auffällt.
    //
    // **Gefragt wird nach `null` und nicht nach dem Wert**, denn genau dieses Zusammenwerfen war
    // der Fehler. Ein ausdrücklich eingetragener Endstand von 0 ist eine Angabe: Der alte Zähler
    // stand auf null, lief also rückwärts, und dafür gibt es die Meldung weiter unten.
    //
    // Verteilt wird nichts, und erfunden erst recht nichts. Wie viel das alte Gerät bis zum
    // Wechsel verbraucht hat, weiß nur der Vermieter; das neue rechnet ab seinem Startstand
    // normal weiter. Dieselbe Haltung wie bei zwei Ablesungen am selben Tag (#69).
    //
    // **Und dieselbe Folge: Bezahlt wird die Lücke von einem anderen Mieter**, nicht vom
    // Vermieter. Gemessen an zwei Wohnungen mit 2.000 € Wasser sinkt der Anteil des Mieters mit
    // der Lücke von 802,40 € auf 540,15 €, während der andere 1.459,85 € statt 1.197,60 € zahlt.
    // Deshalb ist die Meldung das Einzige, was den Vermieter darauf stößt: Auf der Abrechnung
    // liest sich der Rechenweg völlig plausibel.
    //
    // **Steht ein solcher Wechsel als allererste Ablesung des Zählers da, gibt es keine
    // Meldung**, denn die Schleife beginnt beim zweiten Eintrag. Das ist richtig so: Ohne
    // Vorgänger fehlt nichts, es gibt keinen Zeitraum, über den das alte Gerät gelaufen wäre.
    if (r1.replacement && r1.oldEndValue == null) {
      warn('meter.replacement-without-end',
        `Zählerwechsel am ${fmtDay(r1.date)} ohne Endstand des alten Geräts - der Verbrauch bis zum ` +
          `Wechsel lässt sich nicht bestimmen und wird nicht verteilt. ${TODO}Bitte den Endstand nachtragen.`,
        meterSubject(r1),
      )
      continue
    }

    const delta = r1.replacement ? (r1.oldEndValue ?? 0) - r0.value : r1.value - r0.value
    const days = dayNumber(r1.date) - dayNumber(r0.date)

    // **Ablesungen am selben Tag: die Differenz verschwindet, und das wird gesagt** (#69).
    //
    // Ein Segment entsteht nur, wenn mindestens ein Tag dazwischenliegt, sonst müsste durch null
    // geteilt werden, um tagesanteilig zu verteilen. Das ist richtig. Bisher fiel die Differenz
    // dabei aber ersatzlos und ohne Meldung unter den Tisch.
    //
    // **Wer das bezahlt, ist nachgemessen, und es ist nicht der Vermieter.** Beim
    // Verbrauchsschlüssel ist die Verteilbasis die Summe des *gemessenen* Verbrauchs: Fehlt bei
    // einem Zähler etwas, schrumpfen Zähler und Nenner gemeinsam, und `largestRemainder` verteilt
    // den Rechnungsbetrag trotzdem vollständig. Gemessen an zwei Wohnungen mit je 100 m³ und
    // 2.000 € Wasser, mit einem Tippfehler von 10 m³ bei Mieter A: A zahlt 947,37 € statt
    // 1.000 €, **B zahlt 1.052,63 €**, der Vermieter trägt in beiden Fällen nichts. Liegt die
    // Doppelablesung am Zähler einer selbstgenutzten Wohnung, dreht es sich um und der Vermieter
    // zahlt zu wenig. Das ist schlimmer als ein Verlust beim Vermieter: Ein Mieter bekommt eine
    // zugestellte Abrechnung mit zu viel darauf, und niemandem fällt es auf.
    //
    // **Verteilt wird trotzdem nicht.** Das Haus hat für zwei Einträge zum selben Stichtag eine
    // ausformulierte Regel, nämlich „es gilt der letzte“ (`lastPerFrom` in schedule.ts), und sie
    // käme hier auf das Richtige: Bei einer Korrektur gölte der zweite Stand, beim Zählerwechsel
    // der `oldEndValue`. Sie greift hier aus zwei Gründen trotzdem nicht.
    //
    // Erstens bräuchte sie eine Ausnahme, nämlich dass die Wechsel-Ablesung immer gewinnt. Sonst
    // löschte eine zufällige Eingabereihenfolge - erst der Wechsel, dann eine gewöhnliche
    // Ablesung desselben Tages - den `oldEndValue` und mit ihm den ganzen Zählerwechsel. Das wäre
    // eine neue Regel, und neue Regeln über Geld werden nicht nebenbei eingeführt.
    //
    // Zweitens, und das wiegt schwerer: Eine Doppelablesung liegt am wahrscheinlichsten auf einer
    // Grenze, also am 31. Dezember oder am Auszugstag. Dort gehören die beiden Nachbarsegmente
    // **verschiedenen Mietern**. Die Menge einem davon zuzuschlagen hieße, still einen von beiden
    // auszuwählen, und welcher der richtige ist, weiß nur der Vermieter. Ihn zu fragen ist die
    // einzige Antwort, die nicht rät.
    //
    // **Eine Meldung je Tag, nicht je Paar.** Bei drei Ablesungen am selben Tag stünde sonst
    // zweimal wortgleich dasselbe da, und das Wort „zwei“ stimmte nicht mehr. Summiert ergibt
    // sich genau die Menge, die am Ende fehlt: Bei 150, 160, 150 heben sich die beiden Sprünge
    // auf, es fehlt nichts, und es gibt zu Recht keine Meldung.
    //
    // **Hier gilt diese Meldung und nicht die über negativen Verbrauch**, auch wenn die Differenz
    // negativ ist. Jene spricht von einem Zähler, der über die Zeit zurückläuft, und über null
    // Tage gibt es diese Zeit nicht; ihr Wortlaut wäre an dieser Stelle in beiden Hälften falsch
    // („zwischen dem 30.06. und dem 30.06.“ ist kein Zeitraum, und „Zählerwechsel markieren“ ist
    // gerade beim markierten Zählerwechsel der falsche Rat).
    if (days === 0) {
      if (delta !== 0) lostPerDay.set(r0.date, (lostPerDay.get(r0.date) ?? 0) + delta)
      continue
    }

    if (delta < 0) {
      warn('meter.negative', `Negativer Verbrauch zwischen dem ${fmtDay(r0.date)} und dem ${fmtDay(r1.date)} (${fmtMeter(delta)}) - Ablesung prüfen oder Zählerwechsel markieren.`, meterSubject(r1))
    }
    segments.push({ from: r0.date, to: r1.date, delta, days })
  }
  for (const [date, lost] of lostPerDay) {
    // Heben sich mehrere Sprünge desselben Tages auf, fehlt nichts.
    if (lost === 0) continue
    warn('meter.same-day',
      `Mehrere Ablesungen am ${fmtDay(date)}: Die Stände unterscheiden sich um ${fmtMeter(Math.abs(lost))}, ` +
        'und diese Menge wird nicht verteilt, weil zwischen ihnen kein Tag liegt. ' +
        `${TODO}Bitte eine der Ablesungen prüfen.`,
      sorted[0] && meterSubject(sorted[0]),
    )
  }
  return { segments, notices, warnings: notices.map((n) => n.text) }
}

// Verbrauch im Zeitraum [from, to] (inklusive Tage). Segmente werden tagesanteilig
// interpoliert - liegt eine Ablesung genau auf der Zeitraumgrenze (z. B. Zwischenablesung
// beim Mieterwechsel), ist die Aufteilung exakt.
export function consumptionInPeriod(readings: SnapshotReading[], from: string, to: string): number {
  const segments = segmentsOf(readings)
  let sum = 0
  const pStart = dayNumber(from) - 1 // Zeitraum beginnt nach Tagesende des Vortags
  const pEnd = dayNumber(to)
  for (const s of segments) {
    const s0 = dayNumber(s.from)
    const s1 = dayNumber(s.to)
    const overlap = Math.min(pEnd, s1) - Math.max(pStart, s0)
    if (overlap <= 0) continue
    sum += s.delta * (overlap / s.days)
  }
  return sum
}

// Wasser (Entwurf 5.3, G-B8): Beim Kaltwasser zählen die Warmwasserzähler der Wohnungen mit, denn
// die Wasserkosten des Warmwassers gehören dazu, soweit sie nicht gesondert abgerechnet werden
// (§ 8 Abs. 2 HeizkostenV), und der Hauptzähler misst beides. Ob eine Wohnung einen Zähler hat
// (#116), sagt aber nur ein Kaltwasserzähler: Mit nur einem Warmwasserzähler fehlt ihr Kaltwasser,
// und es kommt über den Hauptzähler.
// **Nicht mit zählt, was schon durch den Kaltwasserzähler lief** (#1473): Hat die Einheit (beim Zimmer auch ihre Wohnung) laut
// Stammdaten keinen Warmwasseranschluss, erwärmt ein Boiler dort das Wasser, und ihr Warmwasserzähler sitzt hinter ihrem
// Kaltwasserzähler. **Gefragt ist der einzelne Tag**: An Tagen, für die kein Kaltwasserzähler einen Messwert hat (keiner da, nie, erst
// später oder nur bis zu einem Tag abgelesen), zählt der Warmwasserzähler mit, sonst zählte dieses Wasser niemand.
// `measures`: ob der Zähler im Zeitraum für die Sparte zählt; `use`: was er in einer Spanne dafür zählt.
// `behindCold`: ob er hinter einem Kaltwasserzähler sitzt; dann fehlt mit ihm kein Messwert, den nicht schon jener vermisst.
export type TypeUse = { measures: (type: string, m: SnapshotMeter) => boolean, behindCold: (type: string, m: SnapshotMeter) => boolean, use: (type: string, m: SnapshotMeter, from: string, to: string) => number }
export function typeUseIn(units: readonly SnapshotUnit[], meters: readonly SnapshotMeter[], flatOf: (unitId: string) => string | undefined, readingsOf: (meterId: string) => SnapshotReading[],
  period: { from: string, to: string }): TypeUse {
  const ownBoiler = new Set(units.filter((u) => (u.noConnection ?? []).includes('warmwasser')).map((u) => u.id))
  // Die Tage im Zeitraum, an denen der Warmwasserzähler `m` allein misst; `null`: ein gewöhnlicher Zähler, er zählt immer.
  const alone = new Map<string, Spans | null>()
  const aloneOf = (type: string, m: SnapshotMeter): Spans | null => {
    if (ownBoiler.size === 0 || type !== 'kaltwasser' || m.type !== 'warmwasser' || !m.unitId) return null
    const known = alone.get(m.id)
    if (known !== undefined) return known
    const ids = [m.unitId, flatOf(m.unitId)].filter((id) => id !== undefined)
    const cold = ids.some((id) => ownBoiler.has(id)) ? meters.filter((x) => x.type === 'kaltwasser' && x.unitId && ids.includes(x.unitId)) : []
    const spans = cold.length === 0 ? null : minus(period, union(cold.flatMap((x) => coveredSpansOf(readingsOf(x.id), period))))
    alone.set(m.id, spans)
    return spans
  }
  return {
    measures: (type, m) => m.type === type || (type === 'kaltwasser' && m.type === 'warmwasser' && aloneOf(type, m)?.length !== 0),
    behindCold: (type, m) => aloneOf(type, m) !== null,
    use: (type, m, from, to) => aloneOf(type, m)?.reduce((a, x) => { const s = cut(x, { from, to }); return s ? a + consumptionInPeriod(readingsOf(m.id), s.from, s.to) : a }, 0)
      ?? consumptionInPeriod(readingsOf(m.id), from, to),
  }
}
// Die Tage im Zeitraum, die ein Zähler misst: je Segment die Tage nach der ersten Ablesung bis zur letzten.
function coveredSpansOf(readings: SnapshotReading[], period: { from: string, to: string }, moving = false): Span[] {
  return segmentsOf(readings).flatMap((seg) => (!(moving && seg.delta === 0) && compareText(seg.from, seg.to) < 0 ? cut({ from: dayAfter(seg.from), to: seg.to }, period) ?? [] : []))
}
export const isHouseMeter = (m: SnapshotMeter): boolean => !m.unitId && !m.heatingPlantId && m.scope !== 'common'
// Die gemeinsame Einheit eines Verbrauchsschlüssels; gefragt werden nur Zähler mit Verbrauch im Zeitraum.
export const keyScale = (meters: readonly SnapshotMeter[], readingsOf: (meterId: string) => SnapshotReading[], from: string, to: string): UnitScale =>
  unitScale(meters.filter((m) => coveredDays(readingsOf(m.id), from, to) > 0), 'relative')

// **Welche Einheiten einen Zähler dieser Sparte haben** (#116, #573, #1405), die eine Regel für die Abrechnung (`consumptionFor`)
// und die Besitzzeit (`keyUsageOf` in calc.ts): Eine Einheit ist gemessen mit einem im Zeitraum abgelesenen Zähler genau dieser
// Sparte (ein Warmwasserzähler misst das Kaltwasser mit, macht die Wohnung aber nicht zur gemessenen, G-B8), und ein Zimmer auch
// über den Zähler seiner Wohnung: Sein Verbrauch steckt dann dort und nicht im Rest des Hauptzählers. Ein angelegter, im Zeitraum
// nie abgelesener Zähler ist kein Zähler; ein abgelesener, der 0 zeigt, ist einer.
export function measuredUnitIds(meters: readonly SnapshotMeter[], type: string, from: string, to: string, readingsOf: (meterId: string) => SnapshotReading[],
  roomsOf: ReadonlyMap<string, readonly { id: string }[]>): Set<string> {
  const ids = new Set<string>()
  for (const m of meters) if (m.unitId && m.type === type && coveredDays(readingsOf(m.id), from, to) > 0) ids.add(m.unitId)
  for (const [flatId, rooms] of roomsOf) if (ids.has(flatId)) for (const r of rooms) ids.add(r.id)
  return ids
}

// Tage im Zeitraum [from, to], die Segmente des Zählers abdecken (#116). Eine Ablesung gilt
// zum Tagesende, ein Segment deckt also die Tage nach seiner ersten Ablesung bis einschließlich
// seiner letzten. Eine Lücke, etwa ein Zählerwechsel ohne Endstand, deckt nichts ab.
//
// Für eine eingefrorene Liste gemerkt (#651): `readingsOf` in `computeSettlement` gibt je Zähler dieselbe
// eingefrorene Liste, und dieselbe Frage kommt dort für Schlüssel, Hinweise und Leerstand mehrfach. Eine offene
// Liste wird jedes Mal neu gerechnet.
const COVERED_DAYS = new WeakMap<readonly SnapshotReading[], Map<string, number>>()
export function coveredDays(readings: SnapshotReading[], from: string, to: string): number {
  if (!Object.isFrozen(readings)) return coveredDaysOf(readings, from, to)
  let byRange = COVERED_DAYS.get(readings)
  if (!byRange) COVERED_DAYS.set(readings, (byRange = new Map()))
  const key = `${from}|${to}`
  const hit = byRange.get(key)
  if (hit !== undefined) return hit
  const days = coveredDaysOf(readings, from, to)
  byRange.set(key, days)
  return days
}
// Die Segmente einer eingefrorenen Liste gemerkt (#651), wie `coveredDays`: Verbrauch und Tagesabdeckung fragen dieselbe
// Liste eines Zählers je Position und Mietverhältnis. Eingefroren, weil alle Aufrufer dieselben Segmente bekommen; eine
// offene Liste wird jedes Mal neu zerlegt.
const SEGMENTS = new WeakMap<readonly SnapshotReading[], readonly MeterSegment[]>()
function segmentsOf(readings: SnapshotReading[]): readonly MeterSegment[] {
  if (!Object.isFrozen(readings)) return meterSegments(readings).segments
  const hit = SEGMENTS.get(readings)
  if (hit) return hit
  const segments = Object.freeze(meterSegments(readings).segments.map((seg) => Object.freeze(seg)))
  SEGMENTS.set(readings, segments)
  return segments
}
// **Eine Ablesung gilt zum Tagesende**: Die Tage eines Segments beginnen am Tag nach der früheren Ablesung. Die Tage von
// `after` (ausschließlich) bis `until` im Zeitraum [from, to]; über die Nummern, ohne den Tag danach als Text (#1084).
export function daysAfterIn(after: string, until: string, from: string, to: string): number {
  const n = Math.min(dayNumber(until), dayNumber(to)) - Math.max(dayNumber(after) + 1, dayNumber(from)) + 1
  return n > 0 ? n : 0
}
function coveredDaysOf(readings: SnapshotReading[], from: string, to: string): number {
  return segmentsOf(readings).reduce(
    (a, seg) => a + daysAfterIn(seg.from, seg.to, from, to),
    0,
  )
}

// **Welche Messstellen eine Einheit für eine Sparte hat, und welche Tage ihnen fehlen** (#1470, #1471, #1474): die eine Regel für
// Kalt- und Warmwasserzähler, Hauptzähler und Verbrauchsbericht. `lists`: die Ablesungen der Zähler **einer** Einheit und Art. Zähler laufen
// nebeneinander (Küche und Bad, jeder muss den Zeitraum abdecken) oder nacheinander (ein Tausch, als neuer Zähler angelegt); wer
// nacheinander läuft, ist eine Messstelle (`places`).
//   1. **Abgelöst** ist ein Zähler, wenn ein anderer später begann, und zwar höchstens `READING_EDGE_DAYS` Tage neben seiner letzten Ablesung;
//      jeder neue löst nur einen ab. Endete der alte vor dem Zeitraum und begann der neue danach, ist der Abstand gleich. Endet der
//      alte erst im Zeitraum, darf auch mehr Zeit dazwischen liegen; ihre Tage fehlen. Laufen zwei länger zugleich, sind es zwei Messstellen.
//      Wer bis zum Ende des Zeitraums abgelesen ist, ist darin nicht abgelöst. Beim Hauptzähler (`main`) gilt er als an diesem Tag
//      beendet: Ein zweiter, der kurz davor dazukommt, nimmt dem vollen keinen Tag. So ändert keine spätere Ablesung den Zeitraum. Zwei
//      Hauptzähler dürfen beliebig lange zugleich laufen (#1545), sonst verwürfe ein neuer den, der das ganze Jahr misst: Zusammen decken
//      sie die Tage ab, die einer von beiden misst, und ihr Verbrauch zählt zusammen. Im selben Rohr laufen nie zwei gleichzeitig; was beide
//      zeigen, ist also der Verbrauch, auch wenn ein Stand den falschen Tag trägt. Decken beide den Zeitraum ab, sind es zwei Messstellen,
//      ebenso, wenn sie schon davor nebeneinander maßen (`parallelMains`): Dann fehlt einem ein Stand, und der andere ersetzt ihn nicht. Dasselbe gilt,
//      wenn der jüngere an keinem Tag des Zeitraums misst: Nach einem Tausch täte er es.
//   2. Sonst fehlt der Stand, wenn der letzte weniger als eine Länge des Zeitraums vor dessen Beginn liegt, auch wenn es der einzige ist.
//   3. Liegt er so lange oder länger zurück, ist es ein früherer Zähler (`former`): Er zählt nicht mit, die Abrechnung nennt ihn.
//   4. Wer erst am Ende des Zeitraums oder später beginnt, ist keine Messstelle, ebenso wenig einer ohne jede Ablesung.
// Beginnen zwei am selben Tag, schließt zuerst der an, der gemessen hat; ein Zähler mit nur einem Stand hat es nicht.
// Zahlen in `places` und `former` sind Stellen in `lists`. `replaced`: wer nach Punkt 1 abgelöst wurde. Ob das stimmt oder der neue eine
// weitere Messstelle ist, weiß nur der Vermieter; mit `'strict'` gilt Punkt 1 nur für einen Tausch im Zeitraum.
export type MeterPlace = { meters: number[], missing: Spans, first: string, last: string }
// Die Regel für Hauptzähler; `sub`: für Zwischenzähler ohne Wohnung, von denen mehrere nebeneinander gewöhnlich sind.
export type MainRule = 'main' | 'sub' | null
export type MeterPlaces = { places: MeterPlace[], former: number[], replaced: { old: number, by: number }[] }
export function meterPlaces(lists: readonly SnapshotReading[][], period: { from: string, to: string }, rule: 'strict' | MainRule = null): MeterPlaces {
  const strict = rule === 'strict'
  const single = (sp: { from: string, to: string }): number => (sp.from === sp.to ? 1 : 0)
  // Zuletzt die Kennung: Die Reihenfolge der Datensätze entscheidet nichts.
  const meterId = (sp: { id: number }): string => lists[sp.id]?.[0]?.meterId ?? ''
  const spans = lists.flatMap((readings, id) => {
    const dates = readings.map((r) => r.date).sort(compareText)
    const [first, last] = [dates[0], dates[dates.length - 1]]
    return first === undefined || last === undefined || compareText(first, period.to) >= 0 ? [] : [{ id, from: first, to: last }]
  }).sort((a, b) => compareText(a.from, b.from) || single(a) - single(b) || compareText(a.to, b.to) || compareText(meterId(a), meterId(b)))
  const chains: { ids: number[], from: string, to: string, begin: string }[] = []
  const replaced: MeterPlaces['replaced'] = []
  const days = (a: string, b: string): number => dayNumber(b) - dayNumber(a)
  const old = (day: string): boolean => days(day, period.from) >= spanDays(period)
  const missingOf = (ids: readonly number[]): Spans => minus(period, union(ids.flatMap((id) => coveredSpansOf(lists[id] ?? [], period))))
  const moves = (ids: readonly number[], next: number): number => (ids.some((id) => daysBothMove(lists[id], lists[next], period) > 0) ? 1 : 0)
  // Wie viele Tage dem Hauptzähler `c` am Ende fehlen, wenn ihn keiner ablöst (#1580).
  const lacks = (c: { to: string }): number => Math.max(0, days(c.to, period.to))
  // Welcher von mehreren Hauptzählern der abgelöste ist: zuerst der, ohne dessen Ablösung der Hauptzähler nicht mehr gilt, dann einer, der neben dem
  // neuen stillsteht. Bei gleichem Rang der, dem am Ende die meisten Tage fehlen: Wer bis zum Ende misst, braucht keinen Nachfolger.
  const rank = (c: { ids: number[], to: string }, next: number): number => (lacks(c) > readingSlackDays(spanDays(period)) ? 0 : moves(c.ids, next) === 0 ? 1 : 2)
  for (const sp of spans) {
    const close = (list: typeof chains): typeof chains => list.sort((a, b) => Math.abs(days(a.to, sp.from)) - Math.abs(days(b.to, sp.from)))
    const near = strict ? [] : close(chains.filter((c) => {
      const toEnd = compareText(c.to, period.to) >= 0
      return compareText(c.from, sp.from) < 0 && (rule === 'main' || rule === 'sub' || !toEnd) && Math.abs(days(toEnd ? period.to : c.to, sp.from)) <= READING_EDGE_DAYS
    }))
    const inside = chains.find((c) => compareText(c.to, sp.from) <= 0 && compareText(c.to, period.from) >= 0)
    // Vor dem Zeitraum zu Ende und danach ein neuer: Der alte hat dort nichts mehr zu messen, und was der neue auslässt, fehlt bei ihm. Einen
    // früheren Zähler (Punkt 3) löst nur ab, wer selbst vor dem Zeitraum begann.
    const before = strict ? [] : close(chains.filter((c) => compareText(c.to, sp.from) < 0 && (compareText(sp.from, period.from) < 0 || !old(c.to))))
    // Kommen mehrere in Frage, entscheiden `rank` und die fehlenden Tage, sonst der zuletzt begonnene. Zwei am selben Tag begonnene lösen einander nicht ab.
    const beside = rule !== 'main' || coveredSpansOf(lists[sp.id] ?? [], period).length === 0 ? undefined : chains.filter((c) => compareText(c.begin, sp.from) < 0 && compareText(c.to, sp.from) > 0 && !c.ids.some((id) => parallelMains(lists[id] ?? [], lists[sp.id] ?? [], period)) && (missingOf(c.ids).length > 0 || missingOf([sp.id]).length > 0))
      .sort((a, b) => rank(a, sp.id) - rank(b, sp.id) || lacks(b) - lacks(a) || compareText(b.begin, a.begin))[0]
    // Ein Hauptzähler, der bis zum Ende misst, gilt dort nur als abgelöst, wenn kein anderer vorher aufhört (#1580). `before` geht `beside` vor: Ohne
    // Nachfolger fehlte dem, der vor dem Zeitraum endete, das ganze Jahr, dem daneben messenden nur das Ende.
    const chain = (rule === 'main' ? near.find((c) => lacks(c) > 0) ?? inside : undefined) ?? near[0] ?? inside ?? before[0] ?? beside
    if (!chain) { chains.push({ ids: [sp.id], from: sp.from, to: sp.to, begin: sp.from }); continue }
    const last = chain.ids[chain.ids.length - 1]
    if (last !== undefined) replaced.push({ old: last, by: sp.id })
    chain.ids.push(sp.id)
    chain.begin = sp.from
    if (compareText(sp.to, chain.to) > 0) chain.to = sp.to
  }
  return {
    places: chains.filter((c) => !old(c.to)).map((c) => ({ meters: c.ids, first: c.from, last: c.to, missing: missingOf(c.ids) })),
    former: chains.filter((c) => old(c.to)).flatMap((c) => c.ids.slice(-1)),
    replaced,
  }
}
// **Welche Zwischenzähler den Zeitraum decken** (#1554), jeder für sich oder zusammen mit dem, der ihn ohne Lücke ablöst: Der neue beginnt genau am Tag
// der letzten Ablesung des alten, und jeder löst nur einen ab. `lists`: die Ablesungen der Zwischenzähler **einer** Position mit demselben Ziel, die
// Antwort in derselben Reihenfolge. Anders als `meterPlaces` nimmt sie nichts an: Mehrere Zwischenzähler nebeneinander sind gewöhnlich, und bei einer
// Lücke oder gemeinsamen Tagen fragt die Abrechnung nach (`meter.sub-incomplete`).
export function swappedCoverage(lists: readonly SnapshotReading[][], period: { from: string, to: string }): boolean[] {
  const spans = lists.flatMap((readings, id) => {
    const dates = readings.map((r) => r.date).sort(compareText)
    const [first, last] = [dates[0], dates[dates.length - 1]]
    return first === undefined || last === undefined ? [] : [{ id, first, last, meterId: readings[0]?.meterId ?? '' }]
  }).sort((a, b) => compareText(a.first, b.first) || compareText(a.last, b.last) || compareText(a.meterId, b.meterId))
  const chains: { ids: number[], to: string }[] = []
  for (const x of spans) {
    const before = x.first === x.last ? undefined : chains.find((c) => c.to === x.first)
    if (!before) { chains.push({ ids: [x.id], to: x.last }); continue }
    before.ids.push(x.id)
    before.to = x.last
  }
  const whole = new Set(chains.filter((c) => minus(period, union(c.ids.flatMap((id) => coveredSpansOf(lists[id] ?? [], period)))).length === 0).flatMap((c) => c.ids))
  return lists.map((_, id) => whole.has(id))
}
// **Maßen zwei Hauptzähler schon vor dem Zeitraum nebeneinander** (zwei Hausanschlüsse, #1545), oder ist es ein Tausch, bei dem ein Stand den
// falschen Tag trägt? Eine Überschneidung im Vorjahr allein sagt das nicht, die gibt es auch nach einem Tausch. Bei ihm können aber nur zwei Stände falsch
// datiert sein, der letzte des alten und der erste des neuen; alle anderen gelten. Zählte der alte also nach einem Stand noch weiter, bis zu dem der neue schon
// gezählt hatte, liefen beide zugleich. Der Stand muss vor dem Zeitraum liegen: Kommt der zweite erst darin dazu, zählt die Summe. Reichen die
// Stände dafür nicht, zählt, ob beide davor fast einen ganzen Zeitraum lang zugleich abgelesen sind; so spät trägt kaum jemand einen Endstand ein.
function parallelMains(old: SnapshotReading[], by: SnapshotReading[], period: { from: string, to: string }): boolean {
  const moving = (list: SnapshotReading[]): MeterSegment[] => segmentsOf(list).filter((x) => x.delta !== 0 && compareText(x.from, period.to) < 0)
  const [lastOfOld, firstOfNew] = [moving(old).at(-1), moving(by)[0]]
  if (!lastOfOld || !firstOfNew) return false
  if (compareText(firstOfNew.to, period.from) < 0 && compareText(lastOfOld.from, firstOfNew.to) >= 0) return true
  const length = spanDays(period)
  return compareText(firstOfNew.from, period.from) < 0 && daysBothMove(old, by, { from: firstOfNew.from, to: dayBefore(period.from) }) >= length - readingSlackDays(length)
}
// An wie vielen gemeinsamen Tagen des Zeitraums zeigen zwei Zähler beide Verbrauch? Ein stillstehender tut es nicht.
const daysBothMove = (a: SnapshotReading[] | undefined, b: SnapshotReading[] | undefined, period: { from: string, to: string }): number =>
  daysOfSpans(union(coveredSpansOf(a ?? [], period, true).flatMap((x) => coveredSpansOf(b ?? [], period, true).flatMap((y) => cut(x, y) ?? []))))
// Wie viele Tage die Zähler einer Einheit (`main`: die Hauptzähler) zusammen abdecken: die der schlechtesten Messstelle.
export function unitCoveredDays(readingsPerMeter: SnapshotReading[][], from: string, to: string, rule: 'main' | null = null): number {
  const { places } = meterPlaces(readingsPerMeter, { from, to }, rule)
  return places.length === 0 ? 0 : Math.min(...places.map((p) => spanDays({ from, to }) - daysOfSpans(p.missing)))
}

// Welche Tage die Hauptzähler zusammen abdecken, nach derselben Regel: Ein Tausch, ein früherer oder ein künftiger Zähler nimmt keinen weg.
// `at`: der Zähler, dem ein Stand fehlt (Stelle in `mains`), `null` ohne fehlende Tage.
export function mainCoverage(mains: readonly SnapshotReading[][], period: { from: string, to: string }): { window: Spans, days: number, at: number | null } {
  const { places } = meterPlaces(mains, period, 'main')
  const window = places.length === 0 ? union([]) : minus(period, union(places.flatMap((p) => [...p.missing])))
  const days = daysOfSpans(window)
  return { window, days, at: days === spanDays(period) ? null : places.find((p) => p.missing.length > 0)?.meters.at(-1) ?? 0 }
}

// Zu welchen Hauptzählern die Abrechnung etwas fragt, wenn an ihnen Geld hängt (Stellen in `mains`): früheren, und abgelösten, ohne deren
// Ablösung Tage fehlten. Zu zweien, die zugleich laufen, fragt `lateSwaps`. Wer bis zum Ende des Zeitraums abgelesen ist, braucht keinen Stand mehr.
export function mainDoubts(mains: readonly SnapshotReading[][], period: { from: string, to: string }): Pick<MeterPlaces, 'former' | 'replaced'> {
  const { former, replaced } = meterPlaces(mains, period, 'main')
  const lacking = new Set(replaced.length === 0 ? [] : meterPlaces(mains, period, 'strict').places.filter((p) => p.missing.length > 0).flatMap((p) => p.meters))
  return { former, replaced: replaced.filter((r) => lacking.has(r.old) && daysBothMove(mains[r.old], mains[r.by], period) === 0 && !(mains[r.old] ?? []).some((x) => compareText(x.date, period.to) >= 0)) }
}

// **Tausch mit Abstand** (#1496): Der alte endete vor dem Zeitraum, und der neue begann mehr als `READING_EDGE_DAYS` Tage danach. Das kann ein
// Tausch sein oder ein vergessener Zähler neben einem neuen; gerechnet wird wie beim Tausch, gesagt wird es immer. `recent`: Der neue misst noch
// nicht den ganzen Zeitraum davor (`previous`). Dann warnen Abrechnung und Cockpit, später ist es ein ruhiger Hinweis.
// `overlap` (#1510): Der alte endet im Zeitraum, aber erst nach dem ersten Stand des neuen. Das gibt es bei einem Tausch kaum, bei einem
// zweiten Zähler neben einem vergessenen Jahresstand schon. Beim Hauptzähler (#1545), sobald beide an einem gemeinsamen Tag Verbrauch zeigen, auch
// wenn der alte bis zum Ende abgelesen ist: Gezählt werden beide, aber ein Stand kann den falschen Tag tragen oder einer fehlen.
// Ebenso, wenn sie es im Zeitraum davor mehr als wenige Tage taten (ein Tausch mit spätem Endstand oder ein vergessener Anschluss), und wenn dem jüngeren
// Stände bis zum Ende fehlen, das der ältere erreicht. `long`: Das sind mehr als die wenigen Tage am Rand (`readingSlackDays`); dann warnt die Abrechnung.
export type LateSwap<T> = { old: T, by: T, recent: boolean, overlap: boolean, long?: boolean }
export function lateSwaps(lists: readonly SnapshotReading[][], period: { from: string, to: string }, previous: { from: string }, rule: MainRule): LateSwap<number>[] {
  const { replaced } = meterPlaces(lists, period, rule)
  return replaced.flatMap(({ old, by }): LateSwap<number>[] => {
    const last = (lists[old] ?? []).reduce((a, r) => (compareText(r.date, a) > 0 ? r.date : a), '')
    const first = (lists[by] ?? []).reduce((a, r) => (a === '' || compareText(r.date, a) < 0 ? r.date : a), '')
    if (rule === 'main') {
      const slack = readingSlackDays(spanDays(period))
      const days = daysBothMove(lists[old], lists[by], period)
      const before = daysBothMove(lists[old], lists[by], { from: previous.from, to: dayBefore(period.from) }) > slack
      const end = (lists[by] ?? []).reduce((a, r) => (compareText(r.date, a) > 0 ? r.date : a), '')
      const open = compareText(last, period.to) >= 0 && compareText(end, period.to) < 0 && !replaced.some((r) => r.old === by) ? dayNumber(period.to) - dayNumber(end) : 0
      if (days > 0 || before || open > 0) return [{ old, by, recent: true, overlap: true, long: before || days > slack || open > slack }]
      if (compareText(last, period.from) >= 0) return []
    }
    if (compareText(last, period.from) >= 0) return compareText(last, period.to) < 0 && compareText(first, last) < 0 ? [{ old, by, recent: true, overlap: true }] : []
    return dayNumber(first) - dayNumber(last) > READING_EDGE_DAYS ? [{ old, by, recent: compareText(first, previous.from) >= 0, overlap: false }] : []
  })
}

// **Spielraum am Rand** (Ampel „Zählerstände“): Abgelesen wird um den Stichtag herum, selten genau an ihm. Die
// Abrechnung rechnet mit einer Ablesung kurz davor oder danach ohne Hinweis (die fehlenden Tage zählen dort nicht mit,
// hochgerechnet wird nichts, `consumptionInPeriod`), und das Cockpit soll dann nichts verlangen, was der Vermieter
// nicht erfüllen kann. Einem Wohnungszähler dürfen deshalb am Anfang und am Ende zusammen so viele Tage fehlen:
// höchstens `READING_EDGE_DAYS` und höchstens `READING_EDGE_SHARE` der Tage des Zeitraums, abgerundet. Der Anteil
// begrenzt, was dabei an Verbrauch einer Wohnung unverteilt bleibt (im Jahr 14 von 365 Tagen, 3,8 %; im Rumpf von vier
// Monaten wären 14 Tage 11,7 %, erlaubt sind dort 4). Beides sind Schwellen, keine Rechtsregel, deshalb stehen sie hier und nicht im
// Register. In der Abrechnung sagen sie nur, wie viele Tage dem Hauptzähler fehlen dürfen (`restOverGaps`).
// `READING_EDGE_DAYS` ist auch die Frist, in der ein neu angelegter Zähler an seinen Vorgänger anschließt.
export const READING_EDGE_DAYS = 14
const READING_EDGE_SHARE = 0.04
export const readingSlackDays = (periodDays: number): number => Math.min(READING_EDGE_DAYS, Math.floor(periodDays * READING_EDGE_SHARE))

// **Ein Hauptzähler, dem wenige Tage fehlen** (#1483; `readingSlackDays`, etwa am 1. Januar statt am 31. Dezember abgelesen). Im Rest
// steckt der Verbrauch der Tage ohne eigenen Messwert (`gaps`, je Einheit). Verglichen werden Hauptzähler und übrige Zähler
// (`mainUse`, `othersUse`) nur an den Tagen, die der Hauptzähler misst; hat er `MAIN_GAP_SHARE` der Tage ohne Messwert gemessen, gilt
// ihr Verbrauch je Tag auch für die übrigen, höchstens aber, was der Hauptzähler an den fehlenden nach seinem Tagesverbrauch mehr gezeigt
// hätte als die übrigen Zähler: Im Unterschied steckt auch, was an anderen Tagen niemand maß. Sonst `rest: null`: Dann lässt er
// sich nicht belegen. `main` und `others` sind die gemessenen Mengen.
export const MAIN_GAP_SHARE = 0.75
export function restOverGaps(mains: SnapshotReading[][], gaps: readonly Spans[], period: { from: string, to: string }, mainUse: (s: Span) => number, othersUse: (s: Span) => number): { rest: number | null, main: number, others: number } {
  const { window, days } = mainCoverage(mains, period)
  const outside = minus(period, window)
  const over = (of: (s: Span) => number, spans: Spans): number => spans.reduce((a, x) => a + of(x), 0)
  const [main, others] = [over(mainUse, window), over(othersUse, window)]
  const missing = gaps.reduce((a, g) => a + daysOfSpans(g), 0)
  const seen = gaps.reduce((a, g) => a + daysOfSpans(minus(g, outside)), 0)
  const lacking = spanDays(period) - days
  if (lacking > readingSlackDays(spanDays(period)) || missing === 0 || seen < missing * MAIN_GAP_SHARE) return { rest: null, main, others }
  const more = (main - others) * (missing / seen - 1)
  const limit = Math.max(0, (main / days) * lacking - over(othersUse, outside))
  return { rest: main - others + (more > 0 ? Math.min(more, limit) : more), main, others }
}
// Derselbe Rest für einen Teil des Zeitraums (Besitzzeit bei Kauf oder Verkauf), `null` ohne belegbaren: was der Hauptzähler dort an seinen
// Tagen mehr zeigt, und vom Hochgerechneten der Teil, den die Tage ohne Messwert haben, die er ausließ. Fehlt ihm kein Tag, ist `gaps` ohne Belang.
export function restWithin(mains: SnapshotReading[][], gaps: readonly Spans[], period: { from: string, to: string }, mainUse: (s: Span) => number, othersUse: (s: Span) => number): ((s: Span) => number) | null {
  const { window, at } = mainCoverage(mains, period)
  const seen = (s: Span): number => window.reduce((a, x) => { const part = cut(x, s); return a + (part ? mainUse(part) - othersUse(part) : 0) }, 0)
  if (at === null) return seen
  const { rest, main, others } = restOverGaps(mains, gaps, period, mainUse, othersUse)
  if (rest === null) return null
  const unseen = gaps.flatMap((g) => [...minus(g, window)])
  const days = unseen.reduce((a, x) => a + spanDays(x), 0)
  return (s) => seen(s) + (days === 0 ? 0 : ((rest - (main - others)) * unseen.reduce((a, x) => { const part = cut(x, s); return a + (part ? spanDays(part) : 0) }, 0)) / days)
}
const daysOfSpans = (list: Spans): number => list.reduce((a, x) => a + spanDays(x), 0)

// **Die Ablesungen je Zähler, die eine Stelle dafür.** Einmal gruppiert statt bei jeder Frage alle Ablesungen zu
// durchsuchen (#651; bei zehn Jahren und 60 Wohnungen über 20.000 Ablesungen, im Profil rund ein Zehntel der Abrechnung).
// Die Reihenfolge innerhalb eines Zählers bleibt die des Bestands, wie bei einem `filter`; sie entscheidet bei zwei
// Ablesungen am selben Tag. Eingefroren, weil alle Aufrufer dieselbe Liste bekommen (wer sortieren will, kopiert) und
// weil `coveredDays` und der Verbrauch sich nur zu einer eingefrorenen Liste etwas merken. Die leere Liste entsteht je
// Aufruf neu: An einer gemeinsamen hinge der Speicher der Tagesabdeckung für immer.
export function readingsByMeter(readings: readonly SnapshotReading[]): (meterId: string) => SnapshotReading[] {
  const byMeter = new Map<string, SnapshotReading[]>()
  for (const r of readings) {
    const list = byMeter.get(r.meterId)
    if (list) list.push(r)
    else byMeter.set(r.meterId, [r])
  }
  for (const list of byMeter.values()) Object.freeze(list)
  const none: SnapshotReading[] = Object.freeze([]) as unknown as SnapshotReading[]
  return (meterId) => byMeter.get(meterId) ?? none
}
