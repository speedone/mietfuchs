// Ablesungen eines Zählers: Segmente, Verbrauch im Zeitraum, Tagesabdeckung (Schritt 7 des Umbaus, #1344). Ohne Zustand
// außer den beiden Speichern für eingefrorene Listen; bindet calc.ts nicht ein.
import { dayNumber } from '../../../shared/time/day.ts'
import { orderReadings } from '../../../shared/readingOrder.ts'
import { unitScale, type UnitScale } from '../../../shared/meterUnits.ts'
import type { Notice, NoticeSubject } from '../../../shared/types.ts'
import { compareText } from '../apportion.ts'
import { TODO } from '../noticeParts.ts'
import type { SnapshotMeter, SnapshotReading } from '../snapshot.ts'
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
export const measuresType = (type: string, m: SnapshotMeter): boolean => m.type === type || (type === 'kaltwasser' && m.type === 'warmwasser')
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

// Wie viele Tage die Zähler einer Einheit zusammen abdecken. Zähler laufen **nebeneinander**
// (Küche und Bad, jeder muss das ganze Jahr abdecken) oder **nacheinander** (ein Tausch, als neuer
// Zähler angelegt statt als Wechsel; sie decken es gemeinsam ab), und oft beides zugleich. Deshalb
// werden die Zähler zu Ketten sortiert: Ein Zähler hängt sich an eine Kette, deren letzter Zähler
// endete, bevor er begann; sonst beginnt er eine neue. Jede Kette steht für eine Messstelle, und
// jede muss das Jahr abdecken, es zählt also die kürzeste Kette (zweite Integrationsdurchsicht).
// Ein Zähler, der vor dem Jahr endete, ist Geschichte und fällt weg; ein Zähler ohne jede Ablesung
// zählt als Messstelle ohne Abdeckung, sonst gälte ein vergessenes Bad als gemessen.
export function unitCoveredDays(readingsPerMeter: SnapshotReading[][], from: string, to: string): number {
  const spans: { from: string, to: string, days: number }[] = []
  for (const readings of readingsPerMeter) {
    const segs = meterSegments(readings).segments
    const first = segs[0]
    const last = segs[segs.length - 1]
    if (!first || !last) return 0
    const days = coveredDays(readings, from, to)
    if (days === 0 && compareText(last.to, from) < 0) continue
    spans.push({ from: first.from, to: last.to, days })
  }
  if (spans.length === 0) return 0
  spans.sort((a, b) => compareText(a.from, b.from) || compareText(a.to, b.to))
  const chains: { to: string, days: number }[] = []
  for (const sp of spans) {
    const chain = chains.find((c) => compareText(c.to, sp.from) <= 0)
    if (chain) {
      chain.to = sp.to
      chain.days += sp.days
    } else {
      chains.push({ to: sp.to, days: sp.days })
    }
  }
  return Math.min(...chains.map((c) => c.days))
}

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
