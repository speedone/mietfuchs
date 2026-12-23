// „Rendite und Geldfluss“ (#1148): die Antwort von `GET /api/property-return` und daraus die Zeilen der Ansicht, des Blatts und der
// CSV-Datei. Schritt 1 rechnet die Mietrendite vor Kosten: vereinbarte Kaltmiete des Kalenderjahrs geteilt durch den Kaufpreis.
//
// **Addiert werden Beträge, nie Prozente**: Über mehrere Objekte zählen Miete und Kaufpreis nur der Objekte, die beides haben;
// die übrigen nennt der Hinweis. Sonst stünde die Miete eines Hauses ohne Kaufpreis im Zähler und fehlte im Nenner.
import { germanDate } from './law/register.ts'
import type { CashFlowYear } from './cashFlow.ts'
import { andList } from './wording.ts'

// Warum es keinen Kaufpreis gibt, auf den sich die Miete beziehen lässt
export type ReturnGap =
  | 'price' // Kaufpreis fehlt
  | 'rentedPrice' // Eigennutzung, Kaufpreis des vermieteten Teils fehlt
  | 'allSelfUsed' // nichts vermietet, also auch kein vermieteter Teil
  | 'selfUseChanged' // selbst Genutztes wechselt im Jahr oder war anders als beim eingetragenen vermieteten Teil
// Warum es keine Mietrendite nach Kosten gibt, obwohl es die vor Kosten gibt
export type NetGap =
  | 'purchaseCosts' // Kaufnebenkosten fehlen
  | 'wholePrice' // Eigennutzung: Ohne den ganzen Kaufpreis ist der Anteil an den Kaufnebenkosten unbekannt
  | 'inclusive' // die Miete enthält Betriebskosten, die nirgends abgezogen wären
  | 'running' // Miete des ganzen Jahres, Kosten erst zum Teil
  | 'failed' // die Steuer des Jahres rechnet nicht
export type PropertyReturnYear = {
  year: number
  // Vereinbarte Kaltmiete samt Stellplatz als eigenem Posten, ohne Umsatzsteuer, nur in der Besitzzeit
  rentCents: number
  priceCents: number | null
  gap?: ReturnGap
  // Nach Kosten (Schritt 2): nicht umgelegte Kosten samt Zuführung zur Rücklage, und Kaufpreis mit Kaufnebenkosten
  net?: { costsCents: number; baseCents: number }
  netGap?: NetGap
  // Der Kaufpreis ist der des vermieteten Teils
  rentedPart?: true
  // Nur ein Teil des Jahres gehört dem Vermieter: ab bzw. bis zu diesem Tag
  from?: string
  to?: string
  // Erstes Jahr ohne Tag des Übergangs: ab hier ist Miete erfasst
  rentFrom?: string
  // Seit dem Kauf noch kein Mietverhältnis erfasst: zählt als Leerstand
  noTenancy?: true
  // Laufendes Jahr: Miete laut Vertrag bis zum Jahresende
  running?: true
  // Mieter, deren Miete Betriebskosten enthält, und Mieter ohne Kaltmiete in diesem Jahr
  inclusive?: string[]
  withoutRent?: string[]
}
export type PropertyReturn = { propertyId: string; propertyName: string; archivedOn?: string; ownedFrom?: string; years: PropertyReturnYear[]; cash: CashFlowYear[] }

// `priceCents` in einer Summe: nur der Objekte, die im Jahr Miete und Kaufpreis haben
export type ReturnRow = { year: number; rentCents: number; priceCents: number | null; yieldHundredths: number | null
  // Nach Kosten nur über die Objekte, die es ergeben; `rentCents` ist deren Miete
  net: { rentCents: number; costsCents: number; baseCents: number } | null; netHundredths: number | null; notes: string[] }

// Hundertstel Prozent, kaufmännisch gerundet; `null` ohne Kaufpreis, nie 0
export const yieldOf = (rentCents: number, priceCents: number | null): number | null =>
  (priceCents === null || priceCents <= 0 ? null : Math.round((rentCents * 10000) / priceCents))
// Ohne Zeichen, für die Datei: „6,60“
export const yieldNumber = (hundredths: number): string => {
  const abs = Math.abs(hundredths)
  return `${hundredths < 0 ? '-' : ''}${Math.floor(abs / 100)},${String(abs % 100).padStart(2, '0')}`
}
export const yieldText = (hundredths: number | null): string => (hundredths === null ? '-' : `${yieldNumber(hundredths)} %`)

const GAP_TEXT: Record<ReturnGap, string> = {
  price: 'Kaufpreis fehlt',
  rentedPrice: 'Kaufpreis des vermieteten Teils fehlt',
  allSelfUsed: 'ganz selbst genutzt',
  selfUseChanged: 'was Sie selbst nutzen, hat sich geändert, dafür gibt es keinen passenden Kaufpreis',
}
const NET_GAP_TEXT: Record<NetGap, string> = {
  purchaseCosts: 'Kaufnebenkosten fehlen (0 eintragen, wenn es keine gab)',
  wholePrice: 'für den Anteil an den Kaufnebenkosten fehlt der ganze Kaufpreis',
  inclusive: 'die Miete enthält Betriebskosten',
  running: 'erst, wenn das Jahr vorbei ist',
  failed: 'die Kosten dieses Jahres lassen sich nicht rechnen',
}
const capital = (t: string): string => t.charAt(0).toUpperCase() + t.slice(1)
export const RUNNING_NOTE = 'Laufendes Jahr: Miete laut Vertrag bis 31.12.'

function notesOf(y: PropertyReturnYear): string[] {
  const span = y.from && y.to ? `Nur ${germanDate(y.from)} bis ${germanDate(y.to)}, nicht hochgerechnet.` : y.from ? `Nur ab ${germanDate(y.from)}, nicht hochgerechnet.` : y.to ? `Nur bis ${germanDate(y.to)}, nicht hochgerechnet.` : null
  return [
    ...(span ? [span] : []),
    ...(y.noTenancy ? ['Noch kein Mietverhältnis erfasst, als Leerstand gezählt.'] : []),
    ...(y.rentFrom ? [`Miete erst ab ${germanDate(y.rentFrom)} erfasst, nicht hochgerechnet.`] : []),
    ...(y.rentedPart ? ['Kaufpreis des vermieteten Teils.'] : []),
    ...(y.inclusive ? [`Miete enthält Betriebskosten: ${y.inclusive.join(', ')}.`] : []),
    ...(y.withoutRent ? [`Ohne Kaltmiete: ${y.withoutRent.join(', ')}.`] : []),
  ]
}

// Je Jahr eine Zeile, für ein Objekt oder die Summe mehrerer
export function returnRows(parts: readonly PropertyReturn[]): ReturnRow[] {
  const several = parts.length > 1
  const years = [...new Set(parts.flatMap((p) => p.years.map((y) => y.year)))].sort((a, b) => a - b)
  return years.map((year): ReturnRow => {
    const cells = parts.flatMap((p) => p.years.filter((y) => y.year === year).map((y) => ({ name: p.propertyName, y })))
    const priced = cells.filter(({ y }) => y.priceCents !== null)
    const counted = priced.length > 0 ? priced : cells
    const rentCents = counted.reduce((a, { y }) => a + y.rentCents, 0)
    const priceCents = priced.length > 0 ? priced.reduce((a, { y }) => a + (y.priceCents ?? 0), 0) : null
    // Je Grund ein Satz mit allen Objekten: Bei vielen Häusern stünde er sonst in jedem Jahr je Haus da
    const gaps = [...new Set(cells.flatMap(({ y }) => (y.gap ? [y.gap] : [])))]
    const missing = gaps.map((gap) => (several
      ? `${priced.length > 0 ? 'Ohne ' : ''}${andList(cells.filter(({ y }) => y.gap === gap).map((c) => c.name))}: ${GAP_TEXT[gap]}.`
      : `${capital(GAP_TEXT[gap])}.`))
    // Ein Objekt, das in diesem Jahr keine Zeile hat, fehlt der Summe: benannt, außer es gehörte dem Vermieter da noch nicht oder nicht mehr
    const silent = several ? parts.filter((p) => {
      const first = p.years[0]?.year
      return (first === undefined || year < first) && !(p.ownedFrom !== undefined && Number(p.ownedFrom.slice(0, 4)) > year)
    }).map((p) => p.propertyName) : []
    if (silent.length > 0) missing.push(`Ohne ${andList(silent)}: keine Kaltmiete erfasst.`)
    const netted = priced.flatMap(({ y }) => (y.net ? [{ rent: y.rentCents, ...y.net }] : []))
    const net = netted.length === 0 ? null : netted.reduce((a, n) => ({ rentCents: a.rentCents + n.rent, costsCents: a.costsCents + n.costsCents, baseCents: a.baseCents + n.baseCents }), { rentCents: 0, costsCents: 0, baseCents: 0 })
    const netGaps = [...new Set(priced.flatMap(({ y }) => (y.netGap ? [y.netGap] : [])))].map((gap) => (several
      ? `Nach Kosten ohne ${andList(priced.filter(({ y }) => y.netGap === gap).map((c) => c.name))}: ${NET_GAP_TEXT[gap]}.`
      : `Rendite nach Kosten: ${NET_GAP_TEXT[gap]}.`))
    const own = counted.flatMap(({ name, y }) => notesOf(y).map((n) => (several ? `${name}: ${n}` : n)))
    return { year, rentCents, priceCents, yieldHundredths: yieldOf(rentCents, priceCents), net, netHundredths: net && yieldOf(net.rentCents - net.costsCents, net.baseCents), notes: [...missing, ...netGaps, ...own, ...(cells.some(({ y }) => y.running && !y.to) ? [RUNNING_NOTE] : [])] }
  })
}

// Was die Zahlen sind und was nicht: an der Ansicht und auf dem Blatt
export const RETURN_FORMULA = 'Mietrendite vor Kosten = vereinbarte Kaltmiete des Kalenderjahres ÷ Kaufpreis × 100'
export const NET_FORMULA = 'Mietrendite nach Kosten = (Kaltmiete - nicht umgelegte Kosten) ÷ (Kaufpreis + Kaufnebenkosten) × 100'
export const RETURN_NOTE = 'Kaltmiete laut Vertrag, mit Stellplätzen und ohne Vorauszahlungen, Pauschalen und Umsatzsteuer, gleich ob sie gezahlt ist; eine Minderung ist nicht abgezogen. Leerstand senkt sie. ' +
  'Der Kaufpreis ist der eingetragene, nicht der heutige Wert. ' +
  'Nicht umgelegte Kosten sind die Positionen „Nicht umlagefähig“ und die Zuführung zur Erhaltungsrücklage. Betriebskosten, die bei Leerstand an Ihnen hängen bleiben, Zinsen und Steuern sind nicht abgezogen.'
