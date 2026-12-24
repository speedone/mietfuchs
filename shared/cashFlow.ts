// Geldfluss vor Finanzierung und nach Raten (#1148, Schritte 2 und 4): die Zeilen, ihre Summen und die Zusammenfassung über Objekte, für Ansicht, Blatt und
// Datei. Der Server zerlegt je Jahr den Bericht der Steuer (server/src/cashFlow.ts); hier wird nur addiert.
//
// **Jede Abweichung ist eine Zeile.** Die Einnahmen beginnen mit den Zahlungen laut Mietkonto, die Kosten mit der Bruttosumme der
// Steuerübersicht; alles, was davon abweicht, steht mit Vorzeichen und Namen darunter. Die Summen sind genau die Summen der Zeilen.
//
// **Zinsen zählen einmal**: Nach dem Geldfluss vor Finanzierung gehen die Jahreswerte der Darlehen ab. Eine Kostenposition, die
// dieselben Zinsen enthält, fällt vorher ganz heraus; andere Finanzierungskosten gehen erst danach ab, ohne ihren privaten Teil.
// Tritt kein Jahreswert an die Stelle einer zugeordneten Position (`uncovered`), zählt sie wie andere Finanzierungskosten. Fehlt ein Jahreswert, steht
// ein Strich mit dem Namen des Darlehens, nie 0, außer der Bericht zählt auf Wunsch die Schätzung (`estimates`, Schritt 5). Eine Summe, die
// auch nur ein geschätztes Darlehen enthält, ist geschätzt (`origin`).
import { estimateReasonText, type LoanEstimateGap } from './loanEstimate.ts'
import { openPayoffText, type LoanFixedEnd, type OpenPayoff } from './loanLife.ts'
import { LOAN_ESTIMATE_LIMITS } from './loans.ts'
import type { FinancingDecision } from './types.ts'
import { nameList, plural } from './wording.ts'

export const INCOME_LINES = ['rent', 'backPayments', 'refunds', 'offsetBefore', 'claims', 'beforePurchase', 'acquirer'] as const
export const COST_LINES = ['taxCosts', 'withdrawal', 'costsBeforePurchase', 'financing', 'loanInterest', 'loanOther', 'reserve', 'private'] as const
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
  loanInterest: 'Als Zinsen eines Darlehens zugeordnet, zählen unten',
  loanOther: 'Als andere Finanzierungskosten zugeordnet, zählen unten',
  reserve: 'Zuführung zur Erhaltungsrücklage',
  private: 'Privater Teil bei Eigennutzung',
}
// Eine Position, die der Bericht nennt: `period` ist der Abrechnungszeitraum, in dem sie steht, für den Sprung
export type CashItem = { costItemId: string; description: string; period: string; cents: number }
export type DecidedItem = CashItem & { decision: Exclude<FinancingDecision, 'none'>; loanId: string | null; loanLabel: string | null; uncovered?: true }
// Was ein Darlehen in einem Jahr für ein Objekt kostet. `null` heißt nicht eingetragen. `source`: der Wert der Bank oder geschätzt,
// je Jahr und Darlehen ganz das eine oder ganz das andere. `restCents`: was vom ganzen Darlehen privat oder nicht zugeordnet ist.
export type LoanFlow = {
  loanId: string; label: string; source: 'bank' | 'estimate'
  interestCents: number | null; principalCents: number | null; extraCents: number; restCents: number | null
  approximate?: true
  // Tilgungszuschuss und Ablösung: kein Geldfluss, nur genannt
  events?: { id: string; kind: 'grant' | 'payoff'; date: string; cents: number; newLabel: string | null }[]
  // Nur ohne jeden Bankwert im Jahr: die Schätzung aus den Konditionen oder warum es keine gibt
  estimate?: LoanFlowEstimate | LoanEstimateGap
}
export type LoanFlowEstimate = {
  // Im laufenden Jahr der letzte gerechnete Tag
  until: string | null
  interestCents: number; principalCents: number; restCents: number
  approximate?: true
  // In der Tilgung enthalten: die Schlusszahlung am Ende des Darlehens
  finalCents?: number
  // Die eingetragene Ablösung liegt über der geschätzten Restschuld
  payoff?: 'excess'
}
// Restschuld am Ende der Zinsbindung, ganz und als Anteil des Objekts
export type LoanFixedEndShare = { loanId: string; label: string } & (Extract<LoanFixedEnd, { balanceCents: number }> & { ownCents: number } | Extract<LoanFixedEnd, LoanEstimateGap>)
export const hasAmounts = (l: LoanFlow): boolean => (l.interestCents ?? 0) !== 0 || (l.principalCents ?? 0) !== 0 || l.extraCents !== 0
export type CashFlowYear =
  | {
    year: number; ok: true; lines: CashLines
    running?: true
    // Miete vereinbart, aber keine einzige Zahlung im Jahr: Die Einnahmen sind unbekannt, nicht 0
    gap?: 'noPayments'
    financing: CashItem[]
    decided?: DecidedItem[]
    // Was nach den Raten abgeht, und der private Teil, der nicht zählt
    financingCosts?: { cents: number; privateCents: number }
    loans?: LoanFlow[]
    // Ablösungen, zu denen noch etwas offen ist, auch in Jahren, die deshalb als schuldenfrei gelten
    openPayoffs?: (OpenPayoff & { loanId: string; label: string })[]
    // Das ganze Jahr selbst bewohnt: Darlehen gibt es, ihre Raten sind privat und zählen nicht
    ownHome?: true
    // Nur einen Teil des Jahres ganz selbst bewohnt: Die Raten zählen trotzdem ganz, der Bericht sagt es
    ownPart?: true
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
  // Der Geldfluss nach Raten; `withLoans`: In diesem Jahr gibt es ein Darlehen oder andere Finanzierungskosten
  after: AfterLoans | null
  withLoans: boolean
  // Welchem Darlehen ein Jahreswert fehlt, für den Weg zur Eingabe
  missingLoans: { id: string; label: string }[]
  notes: string[]
}
export type AfterLoans = {
  interestCents: number | null; principalCents: number | null; extraCents: number; otherCents: number; leftCents: number | null
  // Geldfluss vor Finanzierung durch Zinsen und Tilgung, in Hundertstel Prozent, abgerundet: Fehlt ein Cent, sind es nicht 100 %; `null` ohne Raten
  coverageHundredths: number | null
  // Zählt nicht mit; über mehrere Objekte jedes Darlehen nur einmal
  restCents: number | null
  // Woher Zinsen und Tilgung stammen: `estimate`, sobald ein Darlehen geschätzt ist; `null`, wo sie fehlen oder es kein Darlehen gibt
  origin: 'bank' | 'estimate' | null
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
    ...note((y) => (y.ownHome ? 1 : 0), () => 'Ganz selbst bewohnt: Die Raten der Darlehen sind privat und zählen nicht.'),
    // Nur wenn Raten zählen, von der Bank oder geschätzt
    ...note((y) => (y.ownPart && (y.loans ?? []).some(hasAmounts) ? 1 : 0), () => 'Einen Teil des Jahres ganz selbst bewohnt: Die Raten der Darlehen zählen trotzdem für das ganze Jahr.'),
    ...note((y) => y.fromDepositCents ?? 0, (c) => `Davon ${euroText(c)} aus einbehaltener Kaution.`),
    ...note((y) => y.caretakerCents ?? 0, (c) => `Davon ${euroText(c)} mit Hauswartvergütung verrechnet, ohne Zahlungseingang.`),
    ...note((y) => y.afterSaleCents ?? 0, (c) => `Nach dem Übergang beim Verkauf bezahlt und mitgezählt: ${euroText(c)}.`),
    ...note((y) => (y.vat ? 1 : 0), () => 'Umsatzsteuer ist in Einnahmen und Kosten enthalten, Ihre Zahlungen an das Finanzamt fehlen.'),
  ]
}

const total = (values: readonly (number | null)[]): number | null => (values.includes(null) ? null : values.reduce<number>((a, v) => a + (v ?? 0), 0))
const once = (loans: readonly LoanFlow[]): LoanFlow[] => [...new Map(loans.map((l) => [l.loanId, l])).values()]

function afterOf(loans: readonly LoanFlow[], otherCents: number, flowCents: number | null): AfterLoans {
  const interestCents = total(loans.map((l) => l.interestCents))
  const principalCents = total(loans.map((l) => l.principalCents))
  const extraCents = loans.reduce((a, l) => a + l.extraCents, 0)
  const rates = total([interestCents, principalCents])
  return {
    interestCents, principalCents, extraCents, otherCents, restCents: total(once(loans).map((l) => l.restCents)),
    leftCents: flowCents === null || rates === null ? null : flowCents - rates - extraCents - otherCents,
    coverageHundredths: flowCents === null || rates === null || rates <= 0 ? null : Math.floor((flowCents * 10000) / rates),
    origin: loans.length === 0 || (interestCents === null && principalCents === null) ? null : loans.some((l) => l.source === 'estimate') ? 'estimate' : 'bank',
  }
}

// Mit Schätzung gerechnet: Ein Darlehen ohne Bankwert zählt mit seiner Schätzung, wo es eine gibt
const estimated = (l: LoanFlow): LoanFlow => {
  if (l.estimate === undefined || 'reason' in l.estimate) return l
  const { approximate: _bank, ...rest } = l
  const { interestCents, principalCents, restCents, approximate } = l.estimate
  return { ...rest, source: 'estimate', interestCents, principalCents, restCents, ...(approximate ? { approximate } : {}) }
}

const day = (iso: string): string => iso.split('-').reverse().join('.')
// Die Hinweise zu den Darlehen: was fehlt, was genähert ist, was nur genannt wird und wo eine Kostenposition von der Bank abweicht
function loanNotes(counted: readonly { name: string; y: Known }[], several: boolean, allNames: boolean, open: number, estimates: boolean): string[] {
  const loans = counted.flatMap(({ y }) => y.loans ?? [])
  const names = (list: readonly LoanFlow[]): string => nameList(once(list).map((l) => `„${l.label}“`), allNames)
  const missing = (list: readonly LoanFlow[], what: string): string[] => (list.length > 0 ? [`${what}: ${names(list)}.`] : [])
  const events = new Map<string, NonNullable<LoanFlow['events']>[number] & { label: string }>()
  for (const l of loans) for (const e of l.events ?? []) events.set(e.id, { ...e, label: l.label, cents: e.cents + (events.get(e.id)?.cents ?? 0) })
  const differing = counted.flatMap(({ name, y }) => {
    const items = (y.decided ?? []).filter((d) => d.decision === 'interest')
    return [...new Set(items.map((d) => d.loanId))].flatMap((id) => {
      const mine = items.filter((d) => d.loanId === id)
      const loan = y.loans?.find((l) => l.loanId === id)
      const booked = mine.reduce((a, d) => a + d.cents, 0)
      const what = `${several ? `${name}: ` : ''}„${mine[0]?.loanLabel ?? ''}“: Zinsen als Kostenposition ${euroText(booked)}, `
      if (mine.some((d) => d.uncovered)) return [`${what}auf dieses Objekt entfällt in diesem Jahr aber kein Teil des Darlehens. Die Position zählt deshalb als andere Finanzierungskosten. ` +
        'Prüfen Sie ihr Jahr und ihre Zuordnung oder beim Darlehen Laufzeit und Aufteilung.']
      if (!loan || loan.interestCents === null || loan.interestCents === booked) return []
      return [`${what}${loan.source === 'estimate' ? 'laut Schätzung' : 'laut Bank'} ${euroText(loan.interestCents)}. Gezählt ist ${loan.source === 'estimate' ? 'die Schätzung' : 'der Wert der Bank'}.`]
    })
  })
  const guessed = loans.flatMap((l) => (l.source === 'estimate' && l.estimate && !('reason' in l.estimate) ? [{ l, e: l.estimate }] : []))
  const until = guessed.find(({ e }) => e.until !== null)?.e.until
  // Fehlt ein anderes Darlehen, steht bei der Tilgung ein Strich, und es ist nichts darin enthalten
  const finals = loans.some((l) => l.principalCents === null) ? [] : guessed.filter(({ e }) => (e.finalCents ?? 0) > 0)
  // Je Grund ein Satz mit den Darlehen, für die er gilt. Passt das eingetragene Ende nicht, steht das auch ohne Schätzung da:
  // Sonst wäre unklar, warum nach dem Ende noch Werte fehlen.
  const wrongEnd = (g: LoanEstimateGap): boolean => ['paidOffLate', 'balanceAfterEnd', 'balanceAfterZero'].includes(g.reason)
  const gaps = new Map<string, LoanFlow[]>()
  for (const l of loans) if (l.estimate && 'reason' in l.estimate && l.estimate.reason !== 'payoffShort' && (estimates || wrongEnd(l.estimate))) { const text = estimateReasonText(l.estimate); gaps.set(text, [...(gaps.get(text) ?? []), l]) }
  const excess = guessed.filter(({ e }) => e.payoff === 'excess').map(({ l }) => l)
  const privateCents = counted.reduce((a, { y }) => a + (y.financingCosts?.privateCents ?? 0), 0)
  return [
    ...(guessed.length > 0 ? [`Schätzung aus den Konditionen, kein Wert der Bank${until ? `, gerechnet bis ${day(until)}` : ''}: ${names(guessed.map(({ l }) => l))}.`] : []),
    ...[...gaps].map(([text, list]) => `${estimates ? 'Keine Schätzung möglich für ' : ''}${names(list)}: ${text}`),
    ...(finals.length > 0 ? [`In der Tilgung enthalten ist die geschätzte Schlusszahlung am Ende des Darlehens von ${euroText(finals.reduce((a, { e }) => a + (e.finalCents ?? 0), 0))}: ${names(finals.map(({ l }) => l))}. Hat ein neues Darlehen sie bezahlt, tragen Sie eine „Ablösung“ am selben Tag ein, dann zählt sie nicht.`] : []),
    ...(excess.length > 0 ? [`Die eingetragene Ablösung liegt über der geschätzten Restschuld: ${names(excess)}. Prüfen Sie Betrag, Konditionen und „Ende des Darlehens“.`] : []),
    ...missing(loans.filter((l) => l.interestCents === null && l.principalCents === null), 'Zinsen und Tilgung fehlen'),
    ...missing(loans.filter((l) => l.interestCents === null && l.principalCents !== null), 'Zinsen fehlen (0 eintragen, wenn es keine gab)'),
    ...missing(loans.filter((l) => l.interestCents !== null && l.principalCents === null), 'Tilgung fehlt (0 eintragen, wenn es keine gab)'),
    ...(loans.some((l) => l.approximate) ? [`Näherung: Die Aufteilung hat sich in diesem Jahr geändert, Zinsen und Tilgung sind nach Tagen geteilt: ${names(loans.filter((l) => l.approximate))}.`] : []),
    ...differing,
    ...(privateCents !== 0 ? [`Von den anderen Finanzierungskosten zählt der private Teil bei Eigennutzung nicht mit: ${euroText(privateCents)}.`] : []),
    ...(open > 0 ? [`Noch nicht zugeordnet und nicht abgezogen: vermutliche Finanzierung von ${euroText(open)}.`] : []),
    ...[...events.values()].filter((e) => e.cents !== 0).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0)).map((e) => (e.kind === 'grant'
      ? `Tilgungszuschuss am ${day(e.date)} („${e.label}“): ${euroText(e.cents)}. Er mindert die Schuld und ist kein Geldfluss.`
      : `Ablösung am ${day(e.date)} („${e.label}“${e.newLabel === null ? '' : ` durch „${e.newLabel}“`}): ${euroText(e.cents)}. Das neue Darlehen bezahlt sie, sie ist kein Geldfluss.`)),
  ]
}

// Auch in Jahren ohne Darlehen: Gerade dort sieht der Geldfluss nach einer unklaren Ablösung zu gut aus
const openPayoffNotes = (counted: readonly { y: Known }[]): string[] =>
  [...new Map(counted.flatMap(({ y }) => y.openPayoffs ?? []).map((p) => [p.loanId, `„${p.label}“: ${openPayoffText(p)}`])).values()]

// Je Jahr eine Zeile, für ein Objekt oder mehrere. Ein Objekt ohne Geldfluss zählt mit keiner Zahl und wird genannt: Sonst stünden
// seine Kosten in der Summe und die Einnahmen fehlten.
export function cashRows(parts: readonly { name: string; ownedFrom?: string; years: readonly CashFlowYear[] }[], allNames = false, estimates = false): CashRow[] {
  const several = parts.length > 1
  const counting = (y: CashFlowYear): CashFlowYear => (estimates && y.ok && y.loans ? { ...y, loans: y.loans.map(estimated) } : y)
  const years = [...new Set(parts.flatMap((p) => p.years.map((y) => y.year)))].sort((a, b) => a - b)
  return years.map((year): CashRow => {
    const cells = parts.flatMap((p) => p.years.filter((y) => y.year === year).map((y) => ({ name: p.name, y: counting(y) })))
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
    const loans = counted.flatMap(({ y }) => y.loans ?? [])
    const withLoans = loans.length > 0 || counted.some(({ y }) => y.financingCosts !== undefined)
    const flowCents = whole.length > 0 ? flowOf(lines) : null
    return {
      year, lines: counted.length > 0 ? lines : null, incomeCents: whole.length > 0 ? incomeOf(lines) : null, costsCents: counted.length > 0 ? costsOf(lines) : null,
      flowCents, withLoans, after: counted.length > 0 ? afterOf(loans, counted.reduce((a, { y }) => a + (y.financingCosts?.cents ?? 0), 0), flowCents) : null,
      missingLoans: once(loans).filter((l) => l.interestCents === null || l.principalCents === null).map((l) => ({ id: l.loanId, label: l.label })),
      notes: [...missing, ...own, ...openPayoffNotes(counted), ...(withLoans ? loanNotes(counted, several, allNames, -lines.financing, estimates) : []), ...(known.some(({ y }) => y.running) ? [CASH_RUNNING_NOTE] : [])],
    }
  })
}

export const CASH_TITLE = 'Geldfluss vor Finanzierung, vor Einkommensteuer'
export const FINANCING_BY_TEXT = 'Zinsen und Raten eines Darlehens unter den Kosten nimmt Mietfuchs heraus: jede Position, die Sie der Finanzierung zuordnen, sonst jede, deren Beschreibung danach klingt. Was so nicht zu erkennen ist, zählt als Kosten.'
export const CASH_NOTE = 'Einnahmen am Tag der Zahlung, Kosten im selben Jahr wie auf der Seite Steuer. Kautionen zählen nicht, entgangene Miete auch nicht. ' +
  'Anders als der steuerliche Überschuss kennt der Geldfluss keine Zehn-Tage-Regel, verteilt keine Kosten auf mehrere Jahre und zählt die Zuführung zur Erhaltungsrücklage. ' +
  'Kaufpreis und Kaufnebenkosten sind nicht enthalten; Zinsen, Tilgung und Einkommensteuer gehen davon noch ab. Sobald ein Darlehen eingetragen ist, zieht der Geldfluss nach Raten Zinsen und Tilgung ab. ' +
  FINANCING_BY_TEXT
export const EARLY_NOTE = 'Der Tag der Zahlung oder das Jahr liegt vor dem Übergang beim Kauf, deshalb zählen diese Positionen nicht. ' +
  'Haben Sie eine davon selbst bezahlt, etwa eine Renovierung vor dem Einzug, geht sie zusätzlich von Ihrem Geldfluss ab.'
export const FINANCING_NOTE = 'Erkannt nur an der Beschreibung: Diese Positionen nennen Zinsen, eine Rate oder andere Kosten eines Darlehens. Sie zählen hier nicht zu den Kosten. ' +
  'Ordnen Sie jede zu, dann zählt sie an der richtigen Stelle. In der Steuerübersicht bleiben sie, wie sie sind.'
export const DECIDED_NOTE = 'Diese Positionen haben Sie der Finanzierung zugeordnet. Bei „Zinsen eines Darlehens“ zählt der Jahreswert des Darlehens, laut Bank oder auf Wunsch geschätzt, und die Position nicht noch einmal. Entfällt in dem Jahr kein Teil des Darlehens auf das Objekt, zählt sie wie andere Finanzierungskosten; die gehen nach den Raten ab, ohne den privaten Teil bei Eigennutzung. ' +
  'In der Steuerübersicht bleiben sie, wie sie sind.'
export const AFTER_TITLE = 'Geldfluss nach Raten, vor Einkommensteuer'
export const AFTER_NOTE = 'Zinsen und Tilgung sind die Jahreswerte, die Sie beim Darlehen aus dem Auszug der Bank eingetragen haben, bei einem geteilten Darlehen der Anteil des Objekts. ' +
  'Was auf selbst genutzte Räume entfällt, gehört als privater Teil in die Aufteilung des Darlehens. Ein Tilgungszuschuss und eine Ablösung durch ein neues Darlehen sind kein Geldfluss, eine Sondertilgung ist einer. ' +
  'Die Deckung sagt, wie viel Prozent von Zinsen und Tilgung der Geldfluss vor Finanzierung trägt; Sondertilgungen und andere Finanzierungskosten zählen dabei nicht.'
export const UNDATED_NOTE = 'Ohne Angabe zählt eine Position im Jahr ihrer Abrechnung. Haben Sie sie in einem anderen Jahr bezahlt, tragen Sie das Zahlungsdatum ein.'
export const ESTIMATE_NOTE = 'Wo „Schätzung“ steht, enthält die Zahl mindestens ein Darlehen, dessen Zinsen und Tilgung Mietfuchs für dieses Jahr aus den Konditionen gerechnet hat. ' +
  `Ein Wert der Bank geht immer vor: Tragen Sie ihn ein, entfällt die Schätzung dieses Jahres. Nicht enthalten sind ${LOAN_ESTIMATE_LIMITS}. Für die Steuererklärung taugt die Schätzung nicht.`
export const LOAN_ENDS_TITLE = 'Restschuld am Ende der Zinsbindung'
export const LOAN_ENDS_NOTE = 'Aus den Konditionen gerechnet, ab der letzten Restschuld laut Bank oder, wo keine eingetragen ist, ab dem Darlehensbetrag, unabhängig von den gewählten Jahren. Mit diesem Betrag fragen Sie nach dem Anschlusszins.'
