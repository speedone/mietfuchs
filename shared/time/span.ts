// Zeiträume der gemeinsamen Zeitlogik (#1342): eine Spanne von Tagen, ihr Schnitt, ihre Vereinigung, ihr Rest, und
// die Zeitleiste eines Werts, der sich an Stichtagen ändert. Reine Funktionen. Verglichen und gezählt wird über die
// Nummer der Tage, nie über ihren Text; was kein Tag ist, behandeln alle nach den zwei Regeln in day.ts.

import { canonical, dayNumber, dayOf } from './calendar.ts'
import type { Day } from './day.ts'

// Beide Tage zählen mit: Einzug und Auszug am selben Tag sind ein Tag. **Liegt das Ende vor dem Beginn, hat die
// Spanne keinen Tag**: `days` ist 0, ein Schnitt damit `null`, in einer Vereinigung fällt sie weg. Die Funktionen
// hier geben so eine Spanne nie zurück; „nichts“ ist bei ihnen `null` oder eine leere Liste.
export type Span = { readonly from: Day; readonly to: Day }
// Wie gespeichert (Mietverhältnis, Gerät, Anlage): `to: null` heißt offen. Gerechnet wird nie damit, nur über `clip`.
export type OpenSpan = { readonly from: Day; readonly to: Day | null }

// Aufsteigend, ohne Überschneidung, jede Spanne mit mindestens einem Tag. Lücken sind erlaubt und gemeint.
// **Markiert**: Eine solche Liste entsteht nur hier (`union`, `minus`, `gaps`, `where`, `timeline`), ein von Hand
// gebautes Array ist keine. So misst niemand versehentlich Tage doppelt; wer eine Liste hat, ruft `union`.
declare const ordered: unique symbol
export type Spans = readonly Span[] & { readonly [ordered]: true }
// Lückenlos über ihren Rahmen, ohne Überschneidung, jeder Abschnitt mit seinem Wert.
export type Section<T> = Span & { readonly value: T }
export type Timeline<T> = readonly Section<T>[] & { readonly [ordered]: true }
// Was sich messen und abziehen lässt: nichts, eine Spanne oder eine geordnete Liste.
export type Time = Span | Spans | null

// Die Spannen einer Zeitangabe als Liste; eine einzelne Spanne ohne Tag ist keine.
const NONE: readonly Span[] = []
const isList = (t: Span | Spans): t is Spans => Array.isArray(t)
export const listOf = (t: Time): readonly Span[] => (t === null ? NONE : isList(t) ? t : dayNumber(t.to) < dayNumber(t.from) ? NONE : [t])

// Tage einer Spanne, beide Grenzen eingeschlossen; 0 bei Ende vor Beginn (wie bisher `overlapDays(a, b, a, b)`).
export function days(s: Span): number {
  const n = dayNumber(s.to) - dayNumber(s.from) + 1
  return n > 0 ? n : 0
}

// Die gemeinsamen Tage zweier Spannen, `null` ohne gemeinsamen Tag.
export function cut(a: Span, b: Span): Span | null {
  const aFrom = dayNumber(a.from), bFrom = dayNumber(b.from), aTo = dayNumber(a.to), bTo = dayNumber(b.to)
  const from = aFrom >= bFrom ? aFrom : bFrom
  const to = aTo <= bTo ? aTo : bTo
  return from <= to ? { from: canonical(aFrom >= bFrom ? a.from : b.from, from), to: canonical(aTo <= bTo ? a.to : b.to, to) } : null
}

// Der Teil eines gespeicherten Zeitraums in einem Rahmen; ein offenes Ende reicht bis zum Ende des Rahmens. `null`,
// wenn kein Tag im Rahmen liegt, auch bei einem Zeitraum mit Ende vor dem Beginn.
export function clip(o: OpenSpan, within: Span): Span | null {
  const oFrom = dayNumber(o.from), wFrom = dayNumber(within.from), wTo = dayNumber(within.to)
  const oTo = o.to === null ? wTo : dayNumber(o.to)
  const from = oFrom >= wFrom ? oFrom : wFrom
  const to = oTo <= wTo ? oTo : wTo
  return from <= to ? { from: canonical(oFrom >= wFrom ? o.from : within.from, from), to: canonical(o.to !== null && oTo <= wTo ? o.to : within.to, to) } : null
}

// Tage eines gespeicherten Zeitraums in einem Rahmen: `days(clip(o, within))`, 0 ohne gemeinsamen Tag. Die häufigste
// Frage des Kerns (belegte Tage im Abrechnungszeitraum, bisher `overlapDays`), deshalb ohne Zwischenobjekt.
export function daysIn(o: OpenSpan, within: Span): number {
  const oFrom = dayNumber(o.from), wFrom = dayNumber(within.from), wTo = dayNumber(within.to)
  const oTo = o.to === null ? wTo : dayNumber(o.to)
  const n = (oTo <= wTo ? oTo : wTo) - (oFrom >= wFrom ? oFrom : wFrom) + 1
  return n > 0 ? n : 0
}

// Die Tage, die mindestens eine der Spannen deckt: sortiert, Überschneidendes und unmittelbar Anschließendes
// zusammengefasst. Die Eingabe darf ungeordnet sein; ein Eintrag mit Ende vor dem Beginn fällt weg.
export function union(list: readonly Span[]): Spans {
  const numbered: { from: number; to: number; s: Span }[] = []
  for (const s of list) {
    const from = dayNumber(s.from), to = dayNumber(s.to)
    if (from <= to) numbered.push({ from, to, s })
  }
  numbered.sort((a, b) => a.from - b.from)
  const out: Span[] = []
  let reach = NaN // Nummer des letzten Tages der letzten Spanne
  for (const x of numbered) {
    const last = out[out.length - 1]
    if (last !== undefined && x.from <= reach + 1) {
      if (x.to > reach) {
        out[out.length - 1] = { from: last.from, to: canonical(x.s.to, x.to) }
        reach = x.to
      }
    } else {
      out.push({ from: canonical(x.s.from, x.from), to: canonical(x.s.to, x.to) })
      reach = x.to
    }
  }
  return out as readonly Span[] as Spans
}

// Die Tage von `a`, die `b` nicht deckt.
export function minus(a: Time, b: Time): Spans {
  const out: Span[] = []
  const cover = listOf(b)
  let i = 0
  for (const s of listOf(a)) {
    const sFrom = dayNumber(s.from), sTo = dayNumber(s.to)
    // Der erste noch freie Tag von `s`, als Nummer und als Text
    let cursor = sFrom
    let cursorText = canonical(s.from, sFrom)
    while (i < cover.length && dayNumber((cover[i] as Span).to) < sFrom) i++
    for (let j = i; j < cover.length && cursor <= sTo; j++) {
      const x = cover[j] as Span
      const xFrom = dayNumber(x.from), xTo = dayNumber(x.to)
      if (xFrom > sTo) break
      if (xFrom > cursor) out.push({ from: cursorText, to: dayOf(xFrom - 1) })
      if (xTo >= cursor) {
        cursor = xTo + 1
        if (cursor <= sTo) cursorText = dayOf(cursor)
      }
    }
    if (cursor <= sTo) out.push({ from: cursorText, to: canonical(s.to, sTo) })
  }
  return out as readonly Span[] as Spans
}

// Die Lücken von `a` im Rahmen: Tage des Rahmens, die keine Spanne deckt.
export const gaps = (a: Time, within: Span): Spans => minus(within, a)

// Die Zeitleiste eines Werts im Rahmen. `base` gilt, bis ein Wechsel etwas anderes sagt; jeder Wechsel gilt ab seinem
// Tag, auch einer vor dem Rahmen oder an dessen erstem Tag (er bestimmt dann den ersten Abschnitt). Zwei Wechsel am
// selben Tag: Der in der Liste spätere gilt. Ein Wechsel auf den Wert, der schon gilt (`===`), teilt nicht. Die
// Wechsel dürfen ungeordnet sein. Ein Rahmen mit Ende vor dem Beginn hat keinen Abschnitt.
export function timeline<T>(within: Span, base: T, changes: readonly { readonly from: Day; readonly value: T }[]): Timeline<T> {
  const first = dayNumber(within.from), last = dayNumber(within.to)
  const sorted = changes.map((c) => ({ at: dayNumber(c.from), value: c.value })).sort((a, b) => a.at - b.at)
  const out: Section<T>[] = []
  if (first <= last) {
    let cursor = canonical(within.from, first)
    let value = base
    for (let i = 0; i < sorted.length; i++) {
      const c = sorted[i] as { at: number; value: T }
      if (c.at > last) break
      if (sorted[i + 1]?.at === c.at) continue
      if (c.at > first && c.value !== value) {
        out.push({ from: cursor, to: dayOf(c.at - 1), value })
        cursor = dayOf(c.at)
      }
      value = c.value
    }
    out.push({ from: cursor, to: canonical(within.to, last), value })
  }
  return out as readonly Section<T>[] as Timeline<T>
}

// Die Tage einer Zeitleiste, deren Wert die Bedingung erfüllt; aneinandergrenzende Abschnitte sind zusammengefasst.
export function where<T>(t: Timeline<T>, keep: (value: T) => boolean): Spans {
  const out: Span[] = []
  let open = false
  for (const s of t) {
    const last = out[out.length - 1]
    if (!keep(s.value)) open = false
    else if (open && last !== undefined) out[out.length - 1] = { from: last.from, to: s.to }
    else {
      out.push({ from: s.from, to: s.to })
      open = true
    }
  }
  return out as readonly Span[] as Spans
}
