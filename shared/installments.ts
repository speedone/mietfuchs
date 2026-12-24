// Ratenvereinbarung (#988): was Server und Oberfläche gleich rechnen müssen. Rein, in UTC.

const pad = (n: number, w = 2): string => String(n).padStart(w, '0')
const lastDay = (year: number, month0: number): number => new Date(Date.UTC(year, month0 + 1, 0)).getUTCDate()

// Der Tag `months` Monate nach `day` ('JJJJ-MM-TT'); gibt es den Tag im Zielmonat nicht, dessen letzter Tag. Gezählt wird
// immer vom ersten Tag aus, damit aus dem 31.01. nicht über den 28.02. der 28.03. wird.
export function monthAfter(day: string, months: number): string {
  const y = Number(day.slice(0, 4))
  const m = Number(day.slice(5, 7)) - 1 + months
  const year = y + Math.floor(m / 12)
  const month0 = ((m % 12) + 12) % 12
  const d = Math.min(Number(day.slice(8, 10)), lastDay(year, month0))
  return `${pad(year, 4)}-${pad(month0 + 1)}-${pad(d)}`
}

// Der Vorschlag „n gleiche Raten ab“: Monatsabstand ab `firstDue`, je Rate der abgerundete Teil, der Rest-Cent auf der
// letzten Rate. Mehr Raten als Cent gibt es nicht (eine Rate unter 1 Cent wäre keine).
export function equalRates(totalCents: number, count: number, firstDue: string): { dueOn: string; cents: number }[] {
  if (!Number.isInteger(totalCents) || !Number.isInteger(count) || count < 1 || totalCents < count) {
    throw new RangeError('Je Rate mindestens 1 Cent: mehr Raten als Cent gibt es nicht.')
  }
  const each = Math.floor(totalCents / count)
  return Array.from({ length: count }, (_, k) => ({
    dueOn: monthAfter(firstDue, k),
    cents: k === count - 1 ? totalCents - each * (count - 1) : each,
  }))
}

// Was von einer Rate noch zu zahlen ist: ohne den Teil auf Monaten, die das Mietkonto nicht mehr führt (#1185).
export const rateOpenCents = (r: { cents: number; paidCents: number; untrackedCents?: number }): number => r.cents - r.paidCents - (r.untrackedCents ?? 0)

// Was Zahlungen belegen und was sich anders erledigt hat (#1289): `paidCents` ist vereinbart minus noch offen und enthält auch,
// was in eine Abrechnung überging oder nachgetragen wurde. Eine Regel für Fenster, Blätter und Schnittstelle.
export type PaidParts = { paid: number; otherwise: number }
export const paidParts = (v: { paidCents: number; explainedCents?: number }): PaidParts => {
  const paid = Math.min(v.paidCents, v.explainedCents ?? v.paidCents)
  return { paid, otherwise: v.paidCents - paid }
}
// Je Rate: Zahlungen zuerst auf die ältesten Raten, wie sonst (§ 366 Abs. 2 BGB)
export function ratePaidParts(v: { paidCents: number; explainedCents?: number; rates: readonly { paidCents: number }[] }): PaidParts[] {
  let left = v.explainedCents === undefined ? Infinity : paidParts(v).paid
  return v.rates.map((r) => {
    const paid = Math.min(r.paidCents, left)
    left -= paid
    return { paid, otherwise: r.paidCents - paid }
  })
}
