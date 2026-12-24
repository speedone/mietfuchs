// Geldfluss vor Finanzierung (#1148, Schritt 2): die Zeilen, ihre Summen und die Zusammenfassung über Objekte, für Ansicht, Blatt und
// Datei. Der Server zerlegt je Jahr den Bericht der Steuer (server/src/cashFlow.ts); hier wird nur addiert.
//
// **Jede Abweichung ist eine Zeile.** Die Einnahmen beginnen mit den Zahlungen laut Mietkonto, die Kosten mit der Bruttosumme der
// Steuerübersicht; alles, was davon abweicht, steht mit Vorzeichen und Namen darunter. Die Summen sind genau die Summen der Zeilen.
import { nameList, plural } from './wording.ts'

export const INCOME_LINES = ['rent', 'backPayments', 'refunds', 'offsetBefore', 'claims', 'beforePurchase', 'acquirer'] as const
export const COST_LINES = ['taxCosts', 'withdrawal', 'costsBeforePurchase', 'financing', 'reserve', 'private'] as const
export type CashLine = (typeof INCOME_LINES)[number] | (typeof COST_LINES)[number]
export type CashLines = Record<CashLine, number>
export const CASH_LABELS: Record<CashLine, string> = {
  rent: 'Mieten und Vorauszahlungen',
  backPayments: 'Nachzahlungen aus Abrechnungen',
  refunds: 'Ausgezahlte Guthaben aus Abrechnungen',
  offsetBefore: 'Mit Hauswartvergütung verrechnet, nicht im Mietkonto',
  claims: 'Zahlungen auf sonstige Forderungen',
  beforePurchase: 'Vor dem Übergang beim Kauf eingegangen, nicht gezählt',
  acquirer: 'Nach dem Verkauf eingegangene Miete des Erwerbers',
  taxCosts: 'Kosten laut Steuerübersicht, vor Kürzungen',
  withdrawal: 'Aus der Erhaltungsrücklage bezahlt',
  costsBeforePurchase: 'Vor dem Übergang beim Kauf bezahlt, nicht gezählt',
  financing: 'Vermutlich Finanzierung (Zinsen, Raten)',
  reserve: 'Zuführung zur Erhaltungsrücklage',
  private: 'Privater Teil bei Eigennutzung',
}
// Eine Position, die der Bericht nennt: `period` ist der Abrechnungszeitraum, in dem sie steht, für den Sprung
export type CashItem = { costItemId: string; description: string; period: string; cents: number }
export type CashFlowYear =
  | {
    year: number; ok: true; lines: CashLines
    running?: true
    // Miete vereinbart, aber keine einzige Zahlung im Jahr: Die Einnahmen sind unbekannt, nicht 0
    gap?: 'noPayments'
    financing: CashItem[]
    undated: CashItem[]
    // Vor dem Übergang beim Kauf bezahlt: zählt nicht, je Position genannt
    beforePurchase?: CashItem[]
    // Enthalten und kein Zahlungseingang des Jahres
    fromDepositCents?: number
    caretakerCents?: number
    // Bezahlt nach dem Übergang beim Verkauf, zählt mit
    afterSaleCents?: number
    // Mietverhältnisse ohne jede Zahlung neben solchen mit
    withoutPayment?: number
    rentElsewhere?: true
    vat?: true
  }
  | { year: number; ok: false; error: string }
type Known = Extract<CashFlowYear, { ok: true }>

export const noLines = (): CashLines => Object.fromEntries([...INCOME_LINES, ...COST_LINES].map((k) => [k, 0])) as CashLines
const sum = (l: CashLines, keys: readonly CashLine[]): number => keys.reduce((a, k) => a + l[k], 0)
export const incomeOf = (l: CashLines): number => sum(l, INCOME_LINES)
export const costsOf = (l: CashLines): number => sum(l, COST_LINES)
export const flowOf = (l: CashLines): number => incomeOf(l) - costsOf(l)

export type CashRow = {
  year: number
  lines: CashLines | null
  incomeCents: number | null
  costsCents: number | null
  flowCents: number | null
  notes: string[]
}

export const euroText = (cents: number): string => {
  const abs = Math.abs(cents)
  return `${cents < 0 ? '-' : ''}${String(Math.floor(abs / 100)).replace(/\B(?=(\d{3})+$)/g, '.')},${String(abs % 100).padStart(2, '0')} €`
}
const NO_PAYMENTS = 'Miete vereinbart, aber keine Zahlung erfasst.'
export const CASH_RUNNING_NOTE = 'Laufendes Jahr: Geldfluss nur, soweit bisher erfasst.'

// Je Hinweis ein Satz für alle Objekte, die er betrifft: Beträge und Anzahlen addiert, davor die Namen
function notesOf(counted: readonly { name: string; y: Known }[], several: boolean, allNames: boolean): string[] {
  const note = (amountOf: (y: Known) => number, text: (sum: number) => string): string[] => {
    const hit = counted.filter(({ y }) => amountOf(y) !== 0)
    return hit.length === 0 ? [] : [`${several ? `${nameList(hit.map((c) => c.name), allNames)}: ` : ''}${text(hit.reduce((a, { y }) => a + amountOf(y), 0))}`]
  }
  return [
    ...note((y) => y.withoutPayment ?? 0, (n) => `Für ${n} ${plural(n, 'Mietverhältnis', 'Mietverhältnisse')} ist keine Zahlung erfasst, die Einnahmen sind vermutlich zu niedrig.`),
    ...note((y) => (y.rentElsewhere ? 1 : 0), () => 'Mieten aus einem anderen Programm fehlen.'),
    ...note((y) => y.fromDepositCents ?? 0, (c) => `Davon ${euroText(c)} aus einbehaltener Kaution.`),
    ...note((y) => y.caretakerCents ?? 0, (c) => `Davon ${euroText(c)} mit Hauswartvergütung verrechnet, ohne Zahlungseingang.`),
    ...note((y) => y.afterSaleCents ?? 0, (c) => `Nach dem Übergang beim Verkauf bezahlt und mitgezählt: ${euroText(c)}.`),
    ...note((y) => (y.vat ? 1 : 0), () => 'Umsatzsteuer ist in Einnahmen und Kosten enthalten, Ihre Zahlungen an das Finanzamt fehlen.'),
  ]
}

// Je Jahr eine Zeile, für ein Objekt oder mehrere. Ein Objekt ohne Geldfluss zählt mit keiner Zahl und wird genannt: Sonst stünden
// seine Kosten in der Summe und die Einnahmen fehlten.
export function cashRows(parts: readonly { name: string; ownedFrom?: string; years: readonly CashFlowYear[] }[], allNames = false): CashRow[] {
  const several = parts.length > 1
  const years = [...new Set(parts.flatMap((p) => p.years.map((y) => y.year)))].sort((a, b) => a - b)
  return years.map((year): CashRow => {
    const cells = parts.flatMap((p) => p.years.filter((y) => y.year === year).map((y) => ({ name: p.name, y })))
    const known = cells.flatMap(({ name, y }) => (y.ok ? [{ name, y }] : []))
    const whole = known.filter(({ y }) => y.gap === undefined)
    const counted = whole.length > 0 ? whole : known
    const lines = noLines()
    for (const { y } of counted) for (const k of Object.keys(lines) as CashLine[]) lines[k] += y.lines[k]
    const silent = known.filter(({ y }) => y.gap !== undefined).map((c) => c.name)
    const missing = [
      ...(silent.length > 0 ? [several ? `${whole.length > 0 ? 'Ohne ' : ''}${nameList(silent, allNames)}: ${NO_PAYMENTS}` : NO_PAYMENTS] : []),
      ...cells.flatMap(({ name, y }) => (y.ok ? [] : [several ? `${whole.length > 0 ? 'Ohne ' : ''}${name}: ${y.error}` : y.error])),
    ]
    // Wie in der Mietrendite: Was in diesem Jahr keine Zeile hat, ist genannt, außer es war noch nicht gekauft
    const absent = several ? parts.filter((p) => {
      const first = p.years[0]?.year
      return (first === undefined || year < first) && !(p.ownedFrom !== undefined && Number(p.ownedFrom.slice(0, 4)) > year)
    }).map((p) => p.name) : []
    if (absent.length > 0) missing.push(`Ohne ${nameList(absent, allNames)}: keine Zahlungen und Kosten der Vermietung erfasst.`)
    const own = notesOf(counted, several, allNames)
    return {
      year, lines: counted.length > 0 ? lines : null, incomeCents: whole.length > 0 ? incomeOf(lines) : null, costsCents: counted.length > 0 ? costsOf(lines) : null,
      flowCents: whole.length > 0 ? flowOf(lines) : null, notes: [...missing, ...own, ...(known.some(({ y }) => y.running) ? [CASH_RUNNING_NOTE] : [])],
    }
  })
}

export const CASH_TITLE = 'Geldfluss vor Finanzierung, vor Einkommensteuer'
export const FINANCING_BY_TEXT = 'Zinsen und Raten eines Darlehens erkennt Mietfuchs nur an der Beschreibung der Position und nimmt sie heraus; was so nicht zu erkennen ist, zählt als Kosten.'
export const CASH_NOTE = 'Einnahmen am Tag der Zahlung, Kosten im selben Jahr wie auf der Seite Steuer. Kautionen zählen nicht, entgangene Miete auch nicht. ' +
  'Anders als der steuerliche Überschuss kennt der Geldfluss keine Zehn-Tage-Regel, verteilt keine Kosten auf mehrere Jahre und zählt die Zuführung zur Erhaltungsrücklage. ' +
  'Kaufpreis und Kaufnebenkosten sind nicht enthalten; Zinsen, Tilgung und Einkommensteuer gehen davon noch ab. ' +
  FINANCING_BY_TEXT
export const EARLY_NOTE = 'Der Tag der Zahlung oder das Jahr liegt vor dem Übergang beim Kauf, deshalb zählen diese Positionen nicht. ' +
  'Haben Sie eine davon selbst bezahlt, etwa eine Renovierung vor dem Einzug, geht sie zusätzlich von Ihrem Geldfluss ab.'
export const FINANCING_NOTE = 'Erkannt nur an der Beschreibung: Diese Positionen nennen Zinsen, eine Rate oder andere Kosten eines Darlehens. Sie zählen hier nicht zu den Kosten. ' +
  'Stimmt das bei einer nicht, ändern Sie ihre Beschreibung. In der Steuerübersicht bleiben sie, wie sie sind.'
export const UNDATED_NOTE = 'Ohne Angabe zählt eine Position im Jahr ihrer Abrechnung. Haben Sie sie in einem anderen Jahr bezahlt, tragen Sie das Zahlungsdatum ein.'
