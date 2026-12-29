// **Welche Zähler einer Wohnung lösen einander ab, welche laufen nebeneinander?** (#1491) Die eine Stelle dafür beim Vorschlag nach § 560: Die
// Hochrechnung aufs Jahr und die Frage, ob alles abgelesen ist, lesen dieselben Stränge. Ein Strang ist eine Messstelle: ein Zähler
// und die, die nach einem Tausch als weiterer Zähler angelegt sind. Zwei Stränge (Küche und Bad) messen dieselbe Zeit zweimal,
// ein Strang nur einmal; wer je Zähler hochrechnet, zählt das Jahr nach einem Tausch doppelt.
// Die Verteilung fragt anderes, nämlich wem Tage fehlen (`meterPlaces`, readings.ts), und urteilt an drei Stellen anders: Ein Zähler ohne jeden Stand
// ist ihr nur einen Hinweis wert, eine Lücke über 14 Tage im Zeitraum bleibt dort ein Tausch mit fehlenden Tagen, und wer bis zum Ende des Zeitraums
// abgelesen ist, gilt dort nicht als abgelöst. Beträge ändert das nicht, nur ob es einen Vorschlag gibt.
import { compareText } from '../apportion.ts'
import { addDays, dayAfter, dayNumber } from '../../../shared/time/day.ts'
import { cut, days as spanDays, type Span } from '../../../shared/time/span.ts'
import type { SnapshotReading } from '../snapshot.ts'
import { meterSegments, type MeterSegment } from './readings.ts'

// So viele Tage neben der letzten Ablesung des alten beginnt der neue höchstens: Abgelesen wird um den Tausch herum, selten genau an ihm.
// Schwelle und keine Rechtsregel, dieselbe wie in der Verteilung.
const SUCCESSION_DAYS = 14

// `from` und `to`: erste und letzte Ablesung, leer ohne eine. `segments`: was dazwischen gemessen ist.
export type Strand<T> = { readonly items: readonly T[]; readonly from: string; readonly to: string; readonly segments: readonly MeterSegment[] }

// Womit sich zwei Zähler vergleichen lassen: der Faktor in dieselbe Einheit und die Größe einer Zeit, Gradtage bei der Heizung, Tage beim Warmwasser.
export type Measure<T> = { readonly scaleOf: (meter: T) => number; readonly size: (s: Span) => number }

export function strandsOf<T>(meters: readonly T[], readingsOf: (meter: T) => SnapshotReading[], { scaleOf, size }: Measure<T>): Strand<T>[] {
  // `rate`: der Verbrauch je Einheit von `size`. Ein Zähler vom Winter und einer vom ganzen Jahr sind je Tag nicht zu vergleichen.
  type Meter = Strand<T> & { readonly rate: number }
  const read = meters.map((item): Meter => {
    const readings = readingsOf(item)
    const dates = readings.map((r) => r.date).sort(compareText)
    const { segments } = meterSegments(readings)
    const over = segments.reduce((a, x) => a + size({ from: dayAfter(x.from), to: x.to }), 0)
    return { items: [item], from: dates[0] ?? '', to: dates.at(-1) ?? '', segments, rate: over > 0 ? (segments.reduce((a, x) => a + x.delta, 0) * scaleOf(item)) / over : 0 }
  }).sort((a, b) => compareText(a.from, b.from) || a.rate - b.rate || compareText(a.to, b.to))
  // Wer ganz in der Zeit des anderen liegt oder am selben Tag begann, löst ihn nicht ab. Ein früher Tausch, bei dem beide denselben ersten Ablesetag
  // haben, sieht genauso aus wie zwei Stränge, von denen einem der Endstand fehlt: Er bleibt eine Lücke.
  const follows = (next: Meter, last: Meter | undefined): boolean => last !== undefined && last.to !== '' && compareText(next.from, last.from) > 0 && compareText(next.to, last.to) > 0
    && Math.abs(dayNumber(next.from) - dayNumber(last.to)) <= SUCCESSION_DAYS
  const chains: Meter[][] = []
  read.forEach((m, i) => {
    // Unter mehreren endenden der, der zuerst endete: Für ihn läuft die Frist zuerst ab, und der andere findet seinen Nachfolger noch. Endeten
    // mehrere am selben Tag, geht es nach dem Rang im Verbrauch: der kleinste zum kleinsten. Um den Tausch herum zählen beide auch Tage, an denen sie
    // nicht liefen; das verschiebt den Abstand, aber selten die Reihenfolge. Sind es nicht gleich viele, gilt der ähnlichste.
    const open = chains.filter((x) => follows(m, x.at(-1)))
    const first = open.map((x) => x.at(-1)?.to ?? '').sort(compareText)[0]
    const rateOf = (x: readonly Meter[]): number => x.at(-1)?.rate ?? 0
    const ended = open.filter((x) => x.at(-1)?.to === first).sort((a, b) => rateOf(a) - rateOf(b))
    const rivals = read.slice(i).filter((x) => ended.every((y) => follows(x, y.at(-1)))).sort((a, b) => a.rate - b.rate)
    const before = rivals.length === ended.length ? ended[rivals.indexOf(m)] : [...ended].sort((a, b) => Math.abs(rateOf(a) - m.rate) - Math.abs(rateOf(b) - m.rate))[0]
    if (before) before.push(m)
    else chains.push([m])
  })
  return chains.map((chain) => ({ items: chain.flatMap((x) => x.items), from: chain[0]?.from ?? '', to: chain.at(-1)?.to ?? '', segments: chain.flatMap((x) => x.segments) }))
}

// Die Stränge, die über den Zeitraum etwas sagen müssen. **Nicht dabei** ist
// - ein Zähler, dessen erster Stand am letzten Tag des Zeitraums oder danach liegt: Er misst erst seitdem;
// - ein früherer, dessen letzter Stand eine Zeitraumlänge oder länger vor dem Zeitraum liegt;
// - einer, der vor dem Zeitraum endete und nach dessen Ende ein anderer begann, gleich wie viele Tage dazwischen liegen. Jeder neue ersetzt nur einen.
// Endete er kürzer davor und liefen die übrigen schon neben ihm, ist eher der Stand vergessen: Das ist eine Lücke, wie ein Zähler ohne jeden Stand.
export function strandsIn<T>(meters: readonly T[], readingsOf: (meter: T) => SnapshotReading[], period: Span, measure: Measure<T>): Strand<T>[] {
  const begun = meters.filter((m) => { const list = readingsOf(m); return list.length === 0 || list.some((r) => compareText(r.date, period.to) < 0) })
  const strands = strandsOf(begun, readingsOf, measure).filter((s) => s.to === '' || dayNumber(period.from) - dayNumber(s.to) < spanDays(period))
  const [ended, running] = [strands.filter((s) => s.to !== '' && compareText(s.to, period.from) < 0), strands.filter((s) => s.to === '' || compareText(s.to, period.from) >= 0)]
  // Der zuletzt beendete zuerst: Für ihn kommen die wenigsten in Frage.
  const free = [...running]
  const forgotten = ended.sort((a, b) => compareText(b.to, a.to)).filter((s) => {
    const next = free.findIndex((x) => compareText(x.from, s.to) > 0)
    if (next >= 0) free.splice(next, 1)
    return next < 0
  })
  return [...forgotten, ...running]
}

// **Aus welchen Tagen stammt der Verbrauch jedes Abschnitts?** Wie die Segmente, nur in der Überlappung am Tausch jeder Tag einmal: Der alte Zähler
// kann nach dem Ausbau erst abgelesen, der neue vor dem Einbau angelegt sein. Der Tag des Tauschs liegt dort, wo beide je Einheit von
// `size` (Gradtage) gleich viel zählen; sonst stünde die gemeinsame Zeit doppelt in der Heizzeit. `share`: der Teil des Abschnitts, der in `within`
// liegt. Nach Tagen des ganzen Abschnitts, wie `consumptionInPeriod` ihn teilt. `once`: Der Abschnitt ist gekürzt, weil der andere die Tage zählt.
export type Piece = { readonly of: Span | null; readonly share: number; readonly once: boolean }
export function piecesOf(strand: readonly { readonly readings: SnapshotReading[]; readonly scale: number }[], within: Span, size: (s: Span) => number): Piece[] {
  const meters = strand.map(({ readings, scale }) => meterSegments(readings).segments.map((x) => {
    const span = { from: dayAfter(x.from), to: x.to }
    const own = cut(span, within)
    return { of: span as Span | null, days: spanDays(span), used: x.delta * scale, share: own ? spanDays(own) / spanDays(span) : 0 }
  }))
  type Part = (typeof meters)[number][number]
  const sizeOf = (list: readonly Part[]): number => list.reduce((a, x) => a + (x.of ? size(x.of) : 0), 0)
  const usedOf = (list: readonly Part[]): number => list.reduce((a, x) => a + x.used, 0)
  const cutTo = (list: readonly Part[], keep: Span): Part[] => list.map((x) => ({ ...x, of: x.of && cut(x.of, keep) }))
  for (let i = 1; i < meters.length; i += 1) {
    const [before, after] = [meters[i - 1] ?? [], meters[i] ?? []]
    const [start, end] = [after.find((x) => x.of)?.of?.from, before.findLast((x) => x.of)?.of?.to]
    if (start === undefined || end === undefined || compareText(start, end) > 0) continue
    // Verglichen wird nur, was die Überlappung berührt; davor und danach ändert sich nichts.
    const touches = (x: Part): boolean => x.of !== null && cut(x.of, { from: start, to: end }) !== null
    let best: { off: number; before: Part[]; after: Part[] } | null = null
    for (let n = dayNumber(start) - 1; n <= dayNumber(end); n += 1) {
      const last = addDays(start, n - dayNumber(start))
      const [a, b] = [cutTo(before, { from: '0001-01-01', to: last }), cutTo(after, { from: dayAfter(last), to: '9999-12-31' })]
      const [oldOnes, newOnes] = [a.filter((_, k) => { const x = before[k]; return x !== undefined && touches(x) }), b.filter((_, k) => { const x = after[k]; return x !== undefined && touches(x) })]
      const off = Math.abs(usedOf(oldOnes) * sizeOf(newOnes) - usedOf(newOnes) * sizeOf(oldOnes))
      if (best === null || off < best.off) best = { off, before: a, after: b }
    }
    if (best) [meters[i - 1], meters[i]] = [best.before, best.after]
  }
  return meters.flat().map(({ of, share, days }) => ({ of, share, once: !of || spanDays(of) < days }))
}
