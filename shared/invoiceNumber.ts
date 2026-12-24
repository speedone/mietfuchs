// Rechnungsnummer und Kurzzeichen (#316, Spezifikation 5.6, Plan S1-3.2). Nicht aus einer Zähltabelle, sondern
// abgeleitet: `{Objekt}-{Art}-{Zeitraum}-{Mietverhältnis}-{JJJJMMTThhmmss des Ausstellens, UTC}`, etwa
// `HS4K-B-2026-M7K3-20270115093012`. Das genügt UStAE 14.5 Abs. 10 und 11 (Buchstaben und Ziffern, Lücken erlaubt, eigener
// Kreis je Objekt, eindeutig zuzuordnen). Gegen Wiederholung sichert das Archiv der ausgestellten Rechnungen: Ist eine
// Nummer vergeben (Uhr zurückgestellt), nimmt `nextFreeNumber` die nächste Sekunde.
import type { InvoiceKind } from './types.ts'

// Großbuchstaben und Ziffern ohne 0 und 1, weil sie sich mit O und I verwechseln lassen.
export const CODE_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ23456789'
const CODE_LENGTH = 4
// 34⁴ = 1.336.336 Kurzzeichen; so viele Versuche reichen bei jedem denkbaren Bestand.
const MAX_TRIES = 10000

// Ein neues Kurzzeichen für ein Objekt oder Mietverhältnis, das noch nicht vergeben ist. Vergeben wird es beim ersten
// Bedarf und nie geändert (5.2). `random` liefert Zahlen in [0, 1) und wird hereingereicht, damit Tests sich wiederholen.
export function newCode(taken: ReadonlySet<string>, random: () => number): string {
  for (let i = 0; i < MAX_TRIES; i++) {
    let code = ''
    for (let k = 0; k < CODE_LENGTH; k++) {
      code += CODE_ALPHABET[Math.min(CODE_ALPHABET.length - 1, Math.floor(random() * CODE_ALPHABET.length))] ?? 'A'
    }
    if (!taken.has(code)) return code
  }
  throw new Error('Es ließ sich kein freies Kurzzeichen finden.')
}

export type InvoiceNumberParts = { propertyCode: string; kind: InvoiceKind; period: string; tenancyCode: string; issuedOn: string; at: string }

const pad = (n: number): string => String(n).padStart(2, '0')
// Gezählt wird auf einer eigenen Uhr in UTC (Kalendertag und Uhrzeit als Ziffern), damit keine Zeitumstellung dazwischenkommt.
const stamp = (ms: number): string => {
  const d = new Date(ms)
  return `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}`
}
const secondOf = (p: Pick<InvoiceNumberParts, 'issuedOn' | 'at'>): number => {
  const at = new Date(p.at)
  const ms = Date.parse(`${p.issuedOn}T${pad(at.getHours())}:${pad(at.getMinutes())}:${pad(at.getSeconds())}Z`)
  if (!Number.isFinite(ms)) throw new Error(`Kein lesbarer Zeitpunkt: ${p.issuedOn}, ${p.at}`)
  return ms
}

// Die Nummer: der Tag der Ausstellung (`issuedOn`, örtlich wie das Rechnungsdatum, #1231) und die örtliche Uhrzeit von `at`
// (Zeitpunkt in ISO-Form); Millisekunden zählen nicht.
export function invoiceNumber(p: InvoiceNumberParts): string {
  return `${p.propertyCode}-${p.kind}-${p.period}-${p.tenancyCode}-${stamp(secondOf(p))}`
}

// Die erste freie Nummer ab `at`, Sekunde für Sekunde.
export function nextFreeNumber(p: InvoiceNumberParts, taken: ReadonlySet<string>): string {
  let ms = secondOf(p)
  for (;;) {
    const n = `${p.propertyCode}-${p.kind}-${p.period}-${p.tenancyCode}-${stamp(ms)}`
    if (!taken.has(n)) return n
    ms += 1000
  }
}

// Satz zur Frist der Rechnung (#316, S1-7.1) für „Demnächst fällig“ und die Kalenderdatei.
export const INVOICE_DUE_SENTENCE = 'Bis zu diesem Tag ist die Rechnung an den Mieter mit Umsatzsteuer auszustellen (§ 14 Abs. 2 Satz 2 UStG); wer das versäumt, handelt ordnungswidrig (§ 26a Abs. 2 Nr. 1 UStG). Fehlt nur eine Angabe, stellen Sie die Rechnung auf der Seite Abrechnung aus.'
