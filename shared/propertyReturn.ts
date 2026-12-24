// „Rendite und Geldfluss“ (#1148): die Antwort von `GET /api/property-return` und daraus die Zeilen der Ansicht, des Blatts und der
// CSV-Datei. Schritt 1 rechnet die Mietrendite vor Kosten: vereinbarte Kaltmiete des Kalenderjahrs geteilt durch den Kaufpreis.
//
// **Addiert werden Beträge, nie Prozente**: Über mehrere Objekte zählen Miete und Kaufpreis nur der Objekte, die beides haben;
// die übrigen nennt der Hinweis. Sonst stünde die Miete eines Hauses ohne Kaufpreis im Zähler und fehlte im Nenner.
import { germanDate } from './law/register.ts'
import { euroText, FINANCING_BY_TEXT, type CashFlowYear, type LoanFixedEndShare } from './cashFlow.ts'
import { countOf, nameList, plural } from './wording.ts'

// Warum es keinen Kaufpreis gibt, auf den sich die Miete beziehen lässt
export type ReturnGap =
  | 'price' // Kaufpreis fehlt
  | 'rentedPrice' // Eigennutzung, Kaufpreis des vermieteten Teils fehlt
  | 'allSelfUsed' // nichts vermietet, also auch kein vermieteter Teil
  | 'selfUseChanged' // selbst Genutztes wechselt im Jahr oder war anders als beim eingetragenen vermieteten Teil
  | 'noTenancy' // vor dem ersten Mietverhältnis und nichts erfasst: Ob es Leerstand war, weiß niemand
  | 'noRent' // ein Mietverhältnis läuft, seine Kaltmiete ist nicht erfasst
// Gründe, aus denen auch die Miete unbekannt ist: Das Objekt zählt in der Summe weder mit Miete noch mit Kaufpreis
const unknownRent = (y: Pick<PropertyReturnYear, 'gap'>): boolean => y.gap === 'noTenancy' || y.gap === 'noRent'
// Warum es keine Mietrendite nach Kosten gibt, obwohl es die vor Kosten gibt
export type NetGap =
  | 'purchaseCosts' // Kaufnebenkosten fehlen
  | 'wholePrice' // Eigennutzung: Ohne den ganzen Kaufpreis ist der Anteil an den Kaufnebenkosten unbekannt
  | 'inclusive' // die Miete enthält Betriebskosten, die nirgends abgezogen wären
  | 'running' // Miete des ganzen Jahres, Kosten erst zum Teil
  | 'failed' // die Steuer des Jahres rechnet nicht
  | 'nothingRecorded' // weder Zahlung noch Kostenposition im Jahr
// Nicht umgelegte Kosten eines Jahres, ohne abziehbare Vorsteuer (`inputVatCents`). `vatUnknown`: Positionen ohne Angabe der
// enthaltenen Umsatzsteuer trotz steuerpflichtiger Vermietung, sie zählen voll. `vatVacant`: auch für leere Einheiten abgezogen. `financing`: herausgenommen, nur am Text erkannt.
export type OwnCosts = { costsCents: number; inputVatCents?: number; vatUnknown?: number; vatVacant?: true; financing: { description: string; cents: number }[] }
export type PropertyReturnYear = {
  year: number
  // Vereinbarte Kaltmiete samt Stellplatz als eigenem Posten, ohne Umsatzsteuer, nur in der Besitzzeit
  rentCents: number
  priceCents: number | null
  gap?: ReturnGap
  // Nach Kosten (Schritt 2): nicht umgelegte Kosten samt Zuführung zur Rücklage, und Kaufpreis mit Kaufnebenkosten
  net?: { costsCents: number; baseCents: number } & Partial<Omit<OwnCosts, 'costsCents'>>
  netGap?: NetGap
  // Der Kaufpreis ist der des vermieteten Teils
  rentedPart?: true
  // Nur ein Teil des Jahres gehört dem Vermieter: ab bzw. bis zu diesem Tag
  from?: string
  to?: string
  // Erstes Jahr ohne Tag des Übergangs: ab hier ist Miete erfasst
  rentFrom?: string
  // Noch kein Mietverhältnis erfasst, aber eine Zahlung oder Kostenposition: zählt als Leerstand
  noTenancy?: true
  // So viele Wohnungen (Einheiten) hatten bis dahin noch nie ein Mietverhältnis, andere schon
  neverLet?: { count: number; homes: boolean }
  // Mieter zahlen Pauschalen: Eine Unterdeckung ist nicht abgezogen
  flatRate?: true
  // Laufendes Jahr: Miete laut Vertrag bis zum Jahresende
  running?: true
  // Mieter, deren Miete Betriebskosten enthält, und Mieter ohne Kaltmiete in diesem Jahr
  inclusive?: string[]
  withoutRent?: string[]
}
export type PropertyReturn = { propertyId: string; propertyName: string; archivedOn?: string; ownedFrom?: string; years: PropertyReturnYear[]; cash: CashFlowYear[]
  loanEnds?: LoanFixedEndShare[] }

// `priceCents` in einer Summe: nur der Objekte, die im Jahr Miete und Kaufpreis haben. `rentCents` null: Die Miete ist unbekannt
export type ReturnRow = { year: number; rentCents: number | null; priceCents: number | null; yieldHundredths: number | null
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
  noTenancy: 'keine Mietverhältnisse erfasst',
  noRent: 'keine Kaltmiete erfasst',
}
const NET_GAP_TEXT: Record<NetGap, string> = {
  purchaseCosts: 'Kaufnebenkosten fehlen (0 eintragen, wenn es keine gab)',
  wholePrice: 'für den Anteil an den Kaufnebenkosten fehlt der ganze Kaufpreis',
  inclusive: 'die Miete enthält Betriebskosten',
  running: 'erst, wenn das Jahr vorbei ist',
  failed: 'die Kosten dieses Jahres lassen sich nicht rechnen',
  nothingRecorded: 'keine Zahlungen und Kosten erfasst',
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
    ...(y.neverLet ? [`Für ${y.neverLet.homes ? countOf(y.neverLet.count, 'Wohnung', 'Wohnungen') : countOf(y.neverLet.count, 'Einheit', 'Einheiten')} ist in diesem Jahr kein Mietverhältnis erfasst.`] : []),
    ...(y.net?.inputVatCents ? [`Nach Kosten ohne abziehbare Vorsteuer von ${euroText(y.net.inputVatCents)}.`] : []),
    ...(y.net?.vatVacant ? ['Bei leer stehenden Einheiten gilt dafür die letzte Vermietung mit Umsatzsteuer weiter; das setzt voraus, dass Sie wieder so vermieten wollen.'] : []),
    ...(y.net?.vatUnknown ? [`Bei ${countOf(y.net.vatUnknown, 'Position', 'Positionen')} fehlt die enthaltene Umsatzsteuer, sie ${plural(y.net.vatUnknown, 'zählt', 'zählen')} mit dem vollen Betrag.`] : []),
    ...(y.net && y.flatRate ? ['Decken die Pauschalen die Betriebskosten nicht, ist der Fehlbetrag nicht abgezogen.'] : []),
  ]
}
// Was aus den nicht umgelegten Kosten herausgenommen ist; in der Kurzform die ersten Positionen und die Zahl der übrigen
function financingNote(items: readonly { description: string; cents: number }[], all: boolean): string[] {
  if (items.length === 0) return []
  const total = items.reduce((a, i) => a + i.cents, 0)
  return [`Nach Kosten ohne vermutliche Finanzierung von ${euroText(total)}, erkannt nur an der Beschreibung: ${nameList([...new Set(items.map((i) => `„${i.description}“`))], all)}.`]
}

// Je Jahr eine Zeile, für ein Objekt oder die Summe mehrerer. `allNames`: jeder Name in den Hinweisen, für die Datei; auf Bildschirm und
// Blatt stehen bei vielen nur die ersten.
export function returnRows(parts: readonly PropertyReturn[], allNames = false): ReturnRow[] {
  const several = parts.length > 1
  const names = (list: readonly { name: string }[]): string => nameList(list.map((c) => c.name), allNames)
  const years = [...new Set(parts.flatMap((p) => p.years.map((y) => y.year)))].sort((a, b) => a - b)
  return years.map((year): ReturnRow => {
    const cells = parts.flatMap((p) => p.years.filter((y) => y.year === year).map((y) => ({ name: p.propertyName, y })))
    const priced = cells.filter(({ y }) => y.priceCents !== null)
    const counted = priced.length > 0 ? priced : cells.filter(({ y }) => !unknownRent(y))
    const rentCents = counted.length > 0 ? counted.reduce((a, { y }) => a + y.rentCents, 0) : null
    const priceCents = priced.length > 0 ? priced.reduce((a, { y }) => a + (y.priceCents ?? 0), 0) : null
    // Je Grund ein Satz mit allen Objekten: Bei vielen Häusern stünde er sonst in jedem Jahr je Haus da
    const gaps = [...new Set(cells.flatMap(({ y }) => (y.gap ? [y.gap] : [])))]
    const missing = gaps.map((gap) => (several
      ? `${priced.length > 0 || (counted.length > 0 && (gap === 'noTenancy' || gap === 'noRent')) ? 'Ohne ' : ''}${names(cells.filter(({ y }) => y.gap === gap))}: ${GAP_TEXT[gap]}.`
      : `${capital(GAP_TEXT[gap])}.`))
    // Noch nie vermietet, etwa gerade gekauft: sagen, wann aus dem Strich eine Zahl wird
    const waiting = parts.filter((p) => p.years.some((y) => y.year === year && y.gap === 'noTenancy') && p.years.every((y) => y.gap === 'noTenancy' || y.noTenancy)).map((p) => ({ name: p.propertyName }))
    if (waiting.length > 0) missing.push(`${several ? `${names(waiting)}: ` : ''}Leerstand zählt erst in einem Jahr, in dem nach dem Übergang eine Zahlung oder Kostenposition erfasst ist.`)
    // Ein Objekt, das in diesem Jahr keine Zeile hat, fehlt der Summe: benannt, außer es gehörte dem Vermieter da noch nicht oder nicht mehr
    const silent = several ? parts.filter((p) => {
      const first = p.years[0]?.year
      return (first === undefined || year < first) && !(p.ownedFrom !== undefined && Number(p.ownedFrom.slice(0, 4)) > year)
    }).map((p) => ({ name: p.propertyName })) : []
    if (silent.length > 0) missing.push(`Ohne ${names(silent)}: keine Kaltmiete erfasst.`)
    const netted = priced.flatMap(({ y }) => (y.net ? [{ rent: y.rentCents, ...y.net }] : []))
    const net = netted.length === 0 ? null : netted.reduce((a, n) => ({ rentCents: a.rentCents + n.rent, costsCents: a.costsCents + n.costsCents, baseCents: a.baseCents + n.baseCents }), { rentCents: 0, costsCents: 0, baseCents: 0 })
    const netGaps = [...new Set(priced.flatMap(({ y }) => (y.netGap ? [y.netGap] : [])))].map((gap) => (several
      ? `Nach Kosten ohne ${names(priced.filter(({ y }) => y.netGap === gap))}: ${NET_GAP_TEXT[gap]}.`
      : `Rendite nach Kosten: ${NET_GAP_TEXT[gap]}.`))
    // Derselbe Satz einmal, mit allen Objekten davor
    const texts = counted.flatMap(({ name, y }) => notesOf(y).map((text) => ({ name, text })))
    const own = [...new Set(texts.map((t) => t.text))].map((text) => (several ? `${names(texts.filter((t) => t.text === text))}: ${text}` : text))
    const financing = financingNote(priced.flatMap(({ y }) => y.net?.financing ?? []), allNames)
    return { year, rentCents, priceCents, yieldHundredths: rentCents === null ? null : yieldOf(rentCents, priceCents), net, netHundredths: net && yieldOf(net.rentCents - net.costsCents, net.baseCents), notes: [...missing, ...netGaps, ...financing, ...own, ...(counted.some(({ y }) => y.running && !y.to) ? [RUNNING_NOTE] : [])] }
  })
}

// Für Ansicht und Blatt: aufeinanderfolgende Jahre ohne jede Zahl und mit demselben Grund in einer Zeile, „2005 bis 2021“
export type ReturnSpan = ReturnRow & { yearTo: number }
export function mergeGaps(rows: readonly ReturnRow[]): ReturnSpan[] {
  const spans: ReturnSpan[] = []
  for (const r of rows) {
    const last = spans.at(-1)
    const empty = (x: ReturnRow): boolean => (x.rentCents ?? 0) === 0 && x.yieldHundredths === null
    if (last && last.yearTo === r.year - 1 && empty(last) && empty(r) && last.rentCents === r.rentCents && last.notes.join(' ') === r.notes.join(' ')) last.yearTo = r.year
    else spans.push({ ...r, yearTo: r.year })
  }
  return spans
}

// Was die Zahlen sind und was nicht: an der Ansicht und auf dem Blatt
export const RETURN_FORMULA = 'Mietrendite vor Kosten = vereinbarte Kaltmiete des Kalenderjahres ÷ Kaufpreis × 100'
export const NET_FORMULA = 'Mietrendite nach Kosten = (Kaltmiete - nicht umgelegte Kosten) ÷ (Kaufpreis + Kaufnebenkosten) × 100'
export const RETURN_NOTE = 'Kaltmiete laut Vertrag, mit Stellplätzen und ohne Vorauszahlungen, Pauschalen und Umsatzsteuer, gleich ob sie gezahlt ist; eine Minderung ist nicht abgezogen. Leerstand senkt sie. ' +
  'Der Kaufpreis ist der eingetragene, nicht der heutige Wert. ' +
  'Nicht umgelegte Kosten sind die Positionen „Nicht umlagefähig“ und die Zuführung zur Erhaltungsrücklage. Betriebskosten, die bei Leerstand an Ihnen hängen bleiben, Zinsen und Steuern sind nicht abgezogen. ' +
  FINANCING_BY_TEXT
