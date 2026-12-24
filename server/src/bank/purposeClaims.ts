// Die Forderungen, die ein Verwendungszweck nennt (#1220). Rein. Das Schreiben zur Forderung und sein QR-Code bitten um
// „<Art>: <Grund> vom <Tag>, <Wohnung>“, bei mehreren um „<Art> vom <Tag>, <Art> vom <Tag>, <Wohnung>“ oder „Forderungen laut
// Schreiben vom <Tag>, <Wohnung>“ (client/src/claimLetter.ts, `purposeOf`), die Ratenvereinbarung um „Rate <Beschriftung>,
// <Wohnung>“ (client/src/installmentLetter.ts); wer eine Form dort ändert, ändert sie hier. Ein langer Grund ist mit „...“
// gekürzt. Die Beschriftung der Forderung hat dieselbe Form (server/src/tenantClaims.ts).
//
// **Im Zweifel keine Forderung** (Durchsicht zu PR #1229): „Miete unter Vorbehalt wegen Wasserschaden vom 03.11.2026“ und
// „Miete Familie Schaden vom 01.12.2026“ sind Mieten. Deshalb wird nur gegen die Forderungen verglichen, die es beim
// Mietverhältnis gibt (auch beglichene), mit Art, Grund und Tag; die Art allein zählt nur in der Aufzählung mehrerer oder ohne
// druckbaren Grund. Die Art beginnt an einer Wortgrenze, davor steht nichts als ein Name oder „Rate“ (`PLAIN_NAME`), und
// weder davor noch dahinter ein Wort der Miete.
//
// Verglichen werden nur Buchstaben und Ziffern: Banken liefern den Zweck groß, ohne Umlaute und mit Umbrüchen mitten im Wort.
// #1250: Hat die Forderung eine Nummer, steht „Nr. <Nummer>, “ davor und gehört zu ihr. Allein nennt nur die eigene, lange Form
// (`isOwnClaimNumber`) eine Forderung; eine „12“ aus einem anderen Programm steht auch in „Miete 12/2026“.
// Der Grund ist freier Text („Miete November 2026“); er entscheidet nie über einen Monat der Miete (match.ts).

import { isOwnClaimNumber } from '../../../shared/claimNumber.ts'

type Labelled = { designation: string; label: string; openCents: number; number?: string }
export type NamedClaims<C> = {
  claims: C[]
  // Hat der ganze Zweck die Form von Mietfuchs? `false`: Daneben steht noch etwas, etwa die Miete.
  pure: boolean
}

// Schlüssel zum Vergleichen und je Zeichen seine Stelle im Text. Umlaute zählen wie ihr Grundbuchstabe, auch als „ue“.
function keyed(text: string): { key: string; at: number[] } {
  let key = ''
  const at: number[] = []
  let source = ''
  for (let i = 0; i < text.length; i++) {
    for (const ch of (text[i] ?? '').toLowerCase().replace('ß', 'ss').normalize('NFD').replace(/[^a-z0-9]/g, '')) {
      if (ch === 'e' && /[aou]/.test(source)) { source = ''; continue }
      key += ch
      source = ch
      at.push(i)
    }
  }
  return { key, at }
}
const keyOf = (text: string): string => keyed(text).key

const LABEL = /^([^:]+): (.*) vom (\d{2}\.\d{2}\.\d{4})$/s
const ARREARS = 'mietruckstand'
// „Mietrückstand aus einem anderen Programm“ steht im Zweck kurz.
const kindsOf = (kind: string): string[] => (kind.startsWith(ARREARS) ? [kind, ARREARS] : [kind])
const LIST = /(?:(?:schaden|schlussel|kleinreparatur|sonstiges|mietruckstand(?:auseinemanderenprogramm)?)vom\d{8}){2,}/g
const BY_LETTER = /forderungenlautschreibenvom\d{8}/g

const RENT_WORD = /miet(?!er(?:in|n|s)?(?!\p{L})|shaus|wohnung|einheit|partei|objekt)|pacht/u
const RENT_KEY = /miete(?!r|inheit)|mietzahl|mietzins/
const PLAIN_NAME = /^[\p{L}\s.,&+'/:-]*$/u
const NOT_A_NAME = /(?<!\p{L})(?:januar|februar|märz|maerz|april|mai|juni|juli|august|september|oktober|november|dezember|jan|feb|mrz|apr|jun|jul|aug|sept?|okt|nov|dez|und|für|fuer|wegen|trotz|ohne|mit|minus|plus|kein|keine|nach|abz|abzgl|abzüglich|abzueglich|inkl|inklusive|zzgl|danke|minderung|vorbehalt|nebenkosten|nk|heizkosten|abschlag|dauerauftrag|wohnung|whg|garage|stellplatz)(?!\p{L})/u
const REMARK = /(?<!\p{L})(?:bitte|trotz|wegen|minderung|gemindert|vorbehalt|beheben|behoben|zurück|zurueck|zurückgegeben|zurueckgegeben|gemeldet|noch offen)(?!\p{L})/u
const namesRent = (text: string): boolean => RENT_WORD.test(text.toLowerCase()) || RENT_KEY.test(keyOf(text))

export function claimsInPurpose<C extends Labelled>(purpose: string, claims: readonly C[]): NamedClaims<C> | null {
  if (claims.length === 0) return null
  const { key, at } = keyed(purpose)
  const startsWord = (from: number): boolean => from === 0 || !/[\p{L}\p{N}]/u.test(purpose[(at[from] ?? 0) - 1] ?? '')
  const spans: { from: number; to: number }[] = []
  const lists = [...key.matchAll(LIST)].map((m) => ({ from: m.index, to: m.index + m[0].length })).filter((s) => startsWord(s.from))
  spans.push(...lists)

  const byLabel = claims.filter((c) => {
    const m = LABEL.exec(c.label)
    if (!m) return false
    const reason = keyOf(m[2] ?? '')
    const day = `vom${keyOf(m[3] ?? '')}`
    let hit = false
    for (let end = key.indexOf(day); end >= 0; end = key.indexOf(day, end + 1)) {
      const to = end + day.length
      for (const kind of kindsOf(keyOf(m[1] ?? ''))) {
        if (lists.some((s) => s.from <= end && to <= s.to) && key.slice(0, end).endsWith(kind)) hit = true
        const from = startOf(key, end, kind, reason, /\.\.|…/.test(purpose.slice(at[end - 1] ?? 0, at[end])))
        // Ohne Grund zählt die Art nur ganz am Anfang: „Schaden vom …“ hinter einem Vornamen ist ein Name.
        if (from === null || !startsWord(from) || (reason === '' && from !== 0)) continue
        spans.push({ from, to })
        hit = true
      }
    }
    return hit
  })
  // Ein Schreiben über mehrere Forderungen, von denen eine eine Nummer hat, nennt nicht diese eine.
  const letters = byLabel.length > 0 ? [] : [...key.matchAll(BY_LETTER)].map((m) => ({ from: m.index, to: m.index + m[0].length })).filter((s) => startsWord(s.from))
  spans.push(...letters)
  const byNumber = letters.length > 0 ? [] : claims.filter((c) => {
    if (c.number === undefined || !isOwnClaimNumber(c.number)) return false
    const wanted = keyOf(c.number)
    // Tragen zwei Forderungen dieselbe Nummer, gilt die, die der Zweck mit Art, Grund und Tag nennt.
    if (!byLabel.includes(c) && byLabel.some((l) => l.number !== undefined && keyOf(l.number) === wanted)) return false
    let hit = false
    for (let from = key.indexOf(wanted); from >= 0; from = key.indexOf(wanted, from + 1)) {
      const to = from + wanted.length
      if (!startsWord(from) || /[\p{L}\p{N}]/u.test(purpose[(at[to - 1] ?? 0) + 1] ?? '')) continue
      spans.push({ from, to })
      hit = true
    }
    return hit
  })
  const named = claims.filter((c) => byLabel.includes(c) || byNumber.includes(c))
  if (spans.length === 0) return null
  // „Nr. <Nummer>, “ unmittelbar davor: die einer genannten Forderung, bei „laut Schreiben“ irgendeiner.
  const prefixes = (letters.length > 0 ? claims : named).flatMap((c) => (c.number !== undefined && keyOf(c.number) !== '' ? [`nr${keyOf(c.number)}`] : []))
  for (const s of spans) {
    const prefix = prefixes.find((p) => key.slice(0, s.from).endsWith(p) && startsWord(s.from - p.length))
    if (prefix !== undefined) s.from -= prefix.length
  }

  // Was neben den Forderungen steht: davor nur ein Name, dahinter alles außer der Miete und Bemerkungen.
  spans.sort((a, b) => a.from - b.from)
  const first = spans[0]?.from ?? 0
  const before = purpose.slice(0, at[first] ?? 0).toLowerCase()
  const rest: string[] = []
  let done = first
  for (const s of spans) {
    if (s.from > done) rest.push(purpose.slice((at[done - 1] ?? -1) + 1, at[s.from]))
    done = Math.max(done, s.to)
  }
  rest.push(purpose.slice((at[done - 1] ?? -1) + 1))
  const pure = PLAIN_NAME.test(before) && !NOT_A_NAME.test(before) && !namesRent(before) && rest.every((r) => !namesRent(r) && !REMARK.test(r.toLowerCase()))
  return named.length === 0 && !pure ? null : { claims: named, pure }
}

// Wo „<Art><Grund>“ beginnt, das unmittelbar vor `end` steht, auch mit gekürztem Grund; `null`, wenn es dort nicht steht.
function startOf(key: string, end: number, kind: string, reason: string, shortened: boolean): number | null {
  for (let n = reason.length; n >= (shortened ? Math.min(1, reason.length) : reason.length); n--) {
    const wanted = kind + reason.slice(0, n)
    if (key.slice(0, end).endsWith(wanted)) return end - wanted.length
  }
  return null
}
