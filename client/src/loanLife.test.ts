// Wie lange ein Darlehen besteht (shared/loanLife.ts, #1148): die Wahrheitstabelle aller Kombinationen aus Ende, Ablösung,
// Restschuld laut Bank und Konditionen. Daneben die Invariante: Bericht, Jahrestabelle, Karte „Jahresauszüge der Bank“ und die
// Erinnerung an das Ende der Zinsbindung sagen je Jahr dasselbe, und kein Jahr mit offener Restschuld zeigt den vollen Geldfluss.
import { expect, test } from 'vitest'
import { loanEstimatesOf, loanFlowsOf } from '../../server/src/loanFlow.ts'
import { cashRows, noLines, type CashRow } from '../../shared/cashFlow.ts'
import { loanEnd, openFixedRateEnd } from '../../shared/loanLife.ts'
import type { Loan, LoanRepayment, LoanYear } from '../../shared/types.ts'
import { loanTable } from './loanEstimateView'
import { askedAfterEnd, missingYearValues } from './loanStatements'

const TODAY = '2026-12-31'
const YEARS = [2022, 2023, 2024, 2025, 2026]
const FLOW = 2_640_000
const FIXED = '2028-06-30'
// 300.000 €, 3,8 %, Rate 1.450 €: Mitte 2023 sind rund 278.000 € offen
const loanOf = (over: Partial<Loan>): Loan => ({
  id: 'L', label: 'Kauf', lender: null, iban: null, amountCents: 30_000_000, paidOutOn: '2020-01-01', firstPaymentOn: null, endsOn: null, note: null,
  splits: [{ validFrom: null, parts: [{ propertyId: 'p', unitId: null, amountCents: null }] }], terms: [], years: [], repayments: [], files: [], ...over,
})
const terms = (known: boolean): Loan['terms'] =>
  [{ validFrom: null, rateMilli: known ? 3_800 : null, paymentCents: known ? 145_000 : null, repaymentKind: known ? 'annuity' : null, fixedUntil: FIXED }]
const payoff = (date: string, amountCents: number): LoanRepayment => ({ id: date, kind: 'payoff', date, amountCents, newLoanId: null })
const balance = (year: number, balanceCents: number): LoanYear => ({ year, interestCents: null, principalCents: null, balanceCents })

function report(l: Loan, year: number, estimates: boolean): CashRow {
  const loans = loanFlowsOf([l], 'p', year, loanEstimatesOf([l], 2020, TODAY))
  const row = cashRows([{ name: 'Haus', years: [{ year, ok: true, lines: { ...noLines(), rent: FLOW }, financing: [], undated: [], ...(loans.length > 0 ? { loans } : {}) }] }], false, estimates)[0]
  if (!row) throw new Error(`${year} fehlt`)
  return row
}
const CONFLICT = /„Ende des Darlehens“|Laut Bank besteht später/
// - zu Ende, s geschätzt, ? Jahreswerte fehlen, ! sie fehlen und der Bericht nennt den Widerspruch
function stateOf(l: Loan, year: number): string {
  if (missingYearValues(l, year).length === 0) return '-'
  const r = report(l, year, true)
  if (r.after?.origin === 'estimate') return 's'
  return CONFLICT.test(r.notes.join(' ')) ? '!' : '?'
}
// Kein Darlehen kostet etwas; eine Sondertilgung ist eingetragen und zählt in jedem Fall
const full = (r: CashRow): boolean => !r.withLoans || (r.after !== null && r.after.leftCents !== null && r.after.leftCents + r.after.extraCents === FLOW)
const states = (l: Loan): string => YEARS.map((y) => stateOf(l, y)).join('')

function agree(l: Loan, what: string): void {
  const end = loanEnd(l)
  const table = loanTable(l, 'p', TODAY).rows
  for (const year of YEARS) {
    const at = `${what}, ${year}`
    const asked = missingYearValues(l, year).length > 0
    const [plain, guessed] = [report(l, year, false), report(l, year, true)]
    const paid = l.repayments.some((r) => r.date.startsWith(`${year}-`))
    // Karte und Laufzeit
    expect(asked, at).toBe(end === null || end >= `${year}-01-01`)
    // Bericht: Wonach die Karte fragt, das fehlt dort, und umgekehrt
    expect(full(plain), at).toBe(!asked)
    if (!asked) expect(full(guessed), at).toBe(true)
    if (asked) expect(plain.notes.some((n) => n.includes('fehlen')), at).toBe(true)
    if (!asked && !paid) expect(plain.withLoans, at).toBe(false)
    // Mit Schätzung nur dann voller Geldfluss, wenn sie das Darlehen als getilgt sieht, und dann steht dabei, dass es eine ist
    if (asked && full(guessed)) expect(guessed.notes.join(' '), at).toMatch(/Schätzung/)
    // Jahrestabelle: Sie nennt eine Zahl oder einen Grund, nach dem Ende keines von beiden
    const row = table.find((r) => (r.kind === 'none' ? r.from <= year && year <= r.to : r.row.year === year))
    if (l.terms.some((t) => t.rateMilli !== null)) {
      if (guessed.after?.origin === 'estimate' && asked && !full(guessed)) expect(row?.kind, at).toBe('estimate')
      if (!asked && !paid && !l.years.some((y) => y.year === year)) expect(row, at).toBeUndefined()
      if (row?.kind === 'none') expect(asked, at).toBe(true)
    }
    // Nach dem eingetragenen Ende sagt die Karte, warum sie noch fragt
    if (asked && l.endsOn !== null && year > Number(l.endsOn.slice(0, 4))) expect(askedAfterEnd(l, year), at).not.toBeNull()
    // Offene Restschuld laut Bank in diesem Jahr oder danach (über eine Rate hinaus): nie voller Geldfluss
    if (l.years.some((y) => y.year >= year && (y.balanceCents ?? 0) > 1_000_000)) expect([asked, full(guessed)], at).toEqual([true, false])
  }
  // Erinnerung an das Ende der Zinsbindung
  expect(openFixedRateEnd(l), what).toBe(end !== null && end <= FIXED ? null : FIXED)
}

const END = '2023-06-30'
const PAYOFFS: Record<string, LoanRepayment[]> = {
  keine: [], voll: [payoff('2023-07-10', 28_000_000)], teilweise: [payoff('2023-05-15', 10_000_000)],
  spät: [payoff('2025-02-15', 28_000_000)], 'spät, teilweise': [payoff('2025-02-15', 10_000_000)],
}
const BALANCES: Record<string, LoanYear[]> = {
  keine: [], 'null vor': [balance(2022, 0)], 'offen vor': [balance(2022, 28_300_000)], 'null im': [balance(2023, 0)], 'eine Rate im': [balance(2023, 145_000)],
  'offen im': [balance(2023, 17_000_000)], 'null nach': [balance(2024, 0)], 'offen nach': [balance(2024, 17_000_000)],
}
// Ablösung | Restschuld laut Bank vor, im, nach dem Endjahr 2023 | Ende 30.06.2023, Konditionen bekannt | Ende, Konditionen
// unbekannt | ohne Ende, bekannt | ohne Ende, unbekannt. Je Zelle die Jahre 2022 bis 2026, `F`: Der Bericht fragt, ob die
// Ablösung vollständig war. Ein Jahr mit eingetragener Restschuld ist `?`, denn dort fehlen die Zinsen, und geschätzt wird nicht.
// Ohne Konditionen ist die Rate unbekannt, und auch eine kleine Restschuld im Endjahr gilt als offen.
const TABLE = `
keine | keine | ss--- | ??--- | sssss | ?????
keine | null vor | ?---- | ?---- | ?---- | ?----
keine | offen vor | ?s--- | ??--- | ?ssss | ?????
keine | null im | s?--- | ??--- | s?--- | ??---
keine | eine Rate im | s?--- | ??!!! | s?sss | ?????
keine | offen im | s?!!! | ??!!! | s?sss | ?????
keine | null nach | ss--- | ??--- | ss?-- | ???--
keine | offen nach | s!?!! | ?!?!! | ss?ss | ?????
voll | keine | ss--- | ??--- | ss--- | ??---
voll | null vor | ?---- | ?---- | ?---- | ?----
voll | offen vor | ?s--- | ??--- | ?s--- | ??---
voll | null im | s?--- | ??--- | s?--- | ??---
voll | eine Rate im | s?--- | ??!!! | s?sss | ?????
voll | offen im | s?!!! | ??!!! | s?sss | ?????
voll | null nach | ss--- | ??--- | ss--- | ??---
voll | offen nach | s!?!! | ?!?!! | s!?ss | ?????
teilweise | keine | ss--- | ??--- | sssss | ??---F
teilweise | null vor | ?---- | ?---- | ?---- | ?----
teilweise | offen vor | ?s--- | ??--- | ?ssss | ?????
teilweise | null im | s?--- | ??--- | s?--- | ??---
teilweise | eine Rate im | s?--- | ??!!! | s?sss | ?????
teilweise | offen im | s?!!! | ??!!! | s?sss | ?????
teilweise | null nach | ss--- | ??--- | ss?-- | ??---F
teilweise | offen nach | s!?!! | ?!?!! | ss?ss | ?????
spät | keine | s!!!- | ?!!!- | ssss- | ????-
spät | null vor | ?---- | ?---- | ?---- | ?----
spät | offen vor | ?!!!- | ?!!!- | ?sss- | ????-
spät | null im | s?--- | ??--- | s?--- | ??---
spät | eine Rate im | s?--- | ??!!- | s?ss- | ????-
spät | offen im | s?!!- | ??!!- | s?ss- | ????-
spät | null nach | s!?-- | ?!?-- | ss?-- | ???--
spät | offen nach | s!?!- | ?!?!- | ss?s- | ????-
spät, teilweise | keine | s!!!! | ?!!!-F | sssss | ????-F
spät, teilweise | null vor | ?---- | ?---- | ?---- | ?----
spät, teilweise | offen vor | ?!!!! | ?!!!! | ?ssss | ?????
spät, teilweise | null im | s?--- | ??--- | s?--- | ??---
spät, teilweise | eine Rate im | s?--- | ??!!- | s?ss- | ????-
spät, teilweise | offen im | s?!!! | ??!!! | s?sss | ?????
spät, teilweise | null nach | s!?-- | ?!?-- | ss?-- | ???--
spät, teilweise | offen nach | s!?!! | ?!?!! | ss?ss | ?????`

test('Wahrheitstabelle: Ende, Ablösung, Restschuld laut Bank und Konditionen', () => {
  const got = Object.entries(PAYOFFS).flatMap(([p, repayments]) => Object.entries(BALANCES).map(([b, years]) => {
    const cells = ([[END, true], [END, false], [null, true], [null, false]] as const).map(([endsOn, known]) => {
      const l = loanOf({ endsOn, repayments, years, terms: terms(known) })
      agree(l, `Ablösung ${p}, Restschuld ${b}, Ende ${endsOn}, Konditionen ${known}`)
      const asks = YEARS.some((y) => report(l, y, false).notes.some((n) => n.includes('viel kleiner als der Darlehensbetrag')))
      return `${states(l)}${asks ? 'F' : ''}`
    })
    return [p, b, ...cells].join(' | ')
  }))
  expect(got).toEqual(TABLE.trim().split('\n'))
})

test('Zufall: Bericht, Jahrestabelle, Karte und Erinnerung sind sich in jedem Jahr einig', () => {
  const seen = { ended: 0, open: 0, late: 0, conflict: 0 }
  for (let seed = 1; seed <= 1500; seed++) {
    let st = (seed * 48271) % 2147483647
    const rnd = (): number => (st = (st * 48271) % 2147483647) / 2147483647
    const int = (n: number): number => Math.floor(rnd() * n)
    const date = (): string => `${2021 + int(6)}-${String(1 + int(12)).padStart(2, '0')}-${String(1 + int(28)).padStart(2, '0')}`
    const l = loanOf({
      endsOn: rnd() < 0.6 ? date() : null, terms: terms(rnd() < 0.6),
      years: [2021, ...YEARS].flatMap((y) => (rnd() < 0.25 ? [balance(y, [0, 145_000, 5_000_000, 17_000_000, 28_000_000][int(5)] ?? 0)] : [])),
      repayments: Array.from({ length: int(4) }, (_, i) => ({ ...payoff(date(), [2_000_000, 10_000_000, 28_000_000][int(3)] ?? 0), id: `r${i}`, kind: rnd() < 0.7 ? 'payoff' as const : 'extra' as const })),
    })
    agree(l, `Startwert ${seed} ${JSON.stringify([l.endsOn, l.terms[0]?.rateMilli, l.years.map((y) => [y.year, y.balanceCents]), l.repayments.map((r) => [r.kind, r.date, r.amountCents])])}`)
    const all = states(l)
    if (all.endsWith('-')) seen.ended++
    else seen.open++
    if (all.includes('!')) seen.conflict++
    if (all.includes('!-')) seen.late++
  }
  for (const [k, n] of Object.entries(seen)) expect(n, k).toBeGreaterThan(20)
})
